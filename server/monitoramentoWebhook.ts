// ============================================================
// MONITORAMENTO — WEBHOOK DA EVOLUTION API (estrutura pronta,
// conexão viva por último).
//
// Rotas (montadas nos dois hosts, igual ao Contratos):
//   GET  /api/monitoramento/status   → estado da conexão
//   POST /api/monitoramento/webhook  → recebe events da Evolution
//
// Enquanto a Evolution não existir (Oracle), o status responde
// "aguardando_conexao" e o webhook responde 503 "não
// configurado" — nada finge estar lendo grupo.
//
// SEGURANÇA:
// - O webhook NÃO usa o login do Rumo (quem chama é a Evolution,
//   de servidor para servidor). Ele valida um segredo próprio,
//   MONITORAMENTO_WEBHOOK_SECRET, comparado em tempo constante.
//   Sem a variável, o webhook não aceita nada.
// - NENHUM segredo no código (o repositório é público).
// - SOMENTE LEITURA: este módulo não envia mensagem de WhatsApp,
//   não apaga nada e não altera mapa oficial. Ele guarda a
//   mensagem bruta e roda o motor de regras
//   (src/monitoramento/motor.ts).
//
// DEDUPLICAÇÃO: o ID da mensagem (key.id do WhatsApp) é a chave —
// a mesma mensagem nunca é processada duas vezes, mesmo se a
// Evolution reenviar o evento. A guarda definitiva fica na
// tabela mon_mensagens (migration 002, UNIQUE grupo+mensagem);
// aqui há também um índice em memória para a sessão atual.
// Além do ID: resposta citando a mensagem de uma venda é a MESMA
// venda (o motor deduplica pelo contextInfo.stanzaId) e mensagem
// apagada (protocolMessage REVOKE) é marcada e ignorada.
//
// PERSISTÊNCIA: com a migration 002 aplicada e
// MONITORAMENTO_USER_ID definido (usuário dono dos dados), cada
// mensagem bruta é gravada em mon_mensagens via service role.
// Sem isso, o processamento acontece em memória (testes) e nada
// é inventado: o status mostra o que está configurado.
// ============================================================

import { Router } from "express";
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "crypto";
import {
  processarMensagens,
  CONFIG_PADRAO,
  type MensagemEntrada,
} from "../src/monitoramento/motor.js";

// ── Estado em memória (sessão do servidor) ──────────────────
interface GrupoEstado {
  mensagens: MensagemEntrada[];
  ids: Set<string>;
}
const gruposEstado = new Map<string, GrupoEstado>();
let totalRecebidas = 0;
let totalIgnoradasDuplicadas = 0;

function estadoDoGrupo(grupoJid: string): GrupoEstado {
  let g = gruposEstado.get(grupoJid);
  if (!g) {
    g = { mensagens: [], ids: new Set<string>() };
    gruposEstado.set(grupoJid, g);
  }
  return g;
}

// ── Segredo do webhook ──────────────────────────────────────
function segredoConfere(req: any): boolean {
  const esperado = process.env.MONITORAMENTO_WEBHOOK_SECRET || "";
  if (!esperado) return false;
  const recebido =
    (req.headers["x-monitoramento-secret"] as string) ||
    (req.headers["apikey"] as string) ||
    ((req.headers.authorization as string) || "").replace(/^Bearer\s+/i, "") ||
    (req.query?.secret as string) ||
    "";
  const a = Buffer.from(String(recebido));
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ── Persistência best-effort da mensagem bruta ──────────────
async function persistirMensagemBruta(reg: {
  id: string;
  grupoJid: string;
  mensagemId: string;
  remetenteJid?: string;
  remetenteNome?: string;
  texto: string;
  tipoMidia: string;
  recebidaEm: Date;
  resultado: unknown;
}): Promise<boolean> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const userId = process.env.MONITORAMENTO_USER_ID;
  if (!url || !serviceKey || !userId) return false;
  try {
    const supabase = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await supabase.from("mon_mensagens").upsert(
      {
        id: reg.id,
        user_id: userId,
        grupo_jid: reg.grupoJid,
        mensagem_id: reg.mensagemId,
        remetente_jid: reg.remetenteJid ?? null,
        remetente_nome: reg.remetenteNome ?? null,
        texto_original: reg.texto || null,
        tipo_midia: reg.tipoMidia,
        recebida_em: reg.recebidaEm.toISOString(),
        processada: true,
        resultado: reg.resultado as any,
      },
      { onConflict: "id", ignoreDuplicates: true }
    );
    return !error;
  } catch {
    return false;
  }
}

// ── Extração do formato da Evolution (messages.upsert) ─────
interface MensagemEvolution {
  mensagemId: string;
  grupoJid: string;
  remetenteJid?: string;
  remetenteNome?: string;
  texto: string;
  tipoMidia: string;
  dataHora: Date;
  /** ID da mensagem citada (resposta/reply) — dedup por citação no motor. */
  citadaId?: string;
  /** Mensagem apagada/revogada (protocolMessage REVOKE) — motor ignora. */
  apagada?: boolean;
}

function extrairMensagensEvolution(body: any): MensagemEvolution[] {
  const data = body?.data;
  const itens = Array.isArray(data) ? data : data ? [data] : [];
  const saida: MensagemEvolution[] = [];
  for (const item of itens) {
    const key = item?.key ?? {};
    const remoteJid: string = key.remoteJid || "";
    if (!key.id || !remoteJid.endsWith("@g.us")) continue; // só grupos
    const msg = item?.message ?? {};
    const ts = Number(item?.messageTimestamp) || Math.floor(Date.now() / 1000);
    const base = {
      mensagemId: key.id,
      grupoJid: remoteJid,
      remetenteJid: key.participant || key.remoteJid,
      remetenteNome: item?.pushName || undefined,
      dataHora: new Date(ts * 1000),
    };
    // Mensagem apagada: chega como protocolMessage do tipo REVOKE,
    // apontando para a mensagem original (protocolMessage.key.id).
    const proto = msg.protocolMessage;
    if (proto && (proto.type === "REVOKE" || proto.type === 0)) {
      saida.push({
        ...base,
        texto: "",
        tipoMidia: "apagada",
        citadaId: proto.key?.id || undefined,
        apagada: true,
      });
      continue;
    }
    let texto = "";
    let tipoMidia = "outro";
    // Resposta citando outra mensagem: o ID citado vem no contextInfo.
    let citadaId: string | undefined;
    if (typeof msg.conversation === "string") {
      texto = msg.conversation;
      tipoMidia = "texto";
    } else if (typeof msg.extendedTextMessage?.text === "string") {
      texto = msg.extendedTextMessage.text;
      tipoMidia = "texto";
      const stanzaId = msg.extendedTextMessage?.contextInfo?.stanzaId;
      if (typeof stanzaId === "string" && stanzaId) citadaId = stanzaId;
    } else if (msg.documentMessage) {
      texto = msg.documentMessage.caption || "";
      tipoMidia = "documento";
    } else if (msg.imageMessage) {
      texto = msg.imageMessage.caption || "";
      tipoMidia = "imagem";
    } else if (msg.audioMessage) {
      tipoMidia = "audio";
    }
    saida.push({ ...base, texto, tipoMidia, citadaId });
  }
  return saida;
}

// ── Router ──────────────────────────────────────────────────
export function createMonitoramentoRouter() {
  const router = Router();

  router.get("/monitoramento/status", (_req: any, res: any) => {
    const webhookConfigurado = !!process.env.MONITORAMENTO_WEBHOOK_SECRET;
    const evolutionConfigurada = !!process.env.EVOLUTION_API_URL;
    res.json({
      ok: true,
      conectado: false,
      estado: evolutionConfigurada ? "evolution_configurada" : "aguardando_conexao",
      mensagem: evolutionConfigurada
        ? "Evolution configurada; aguardando a escolha dos grupos para ligar a leitura."
        : "Aguardando conexão: a Evolution API ainda não foi instalada/configurada.",
      webhookConfigurado,
      evolutionConfigurada,
      persistenciaConfigurada: !!process.env.MONITORAMENTO_USER_ID,
      mensagensRecebidas: totalRecebidas,
      mensagensIgnoradasDuplicadas: totalIgnoradasDuplicadas,
      gruposComMensagens: gruposEstado.size,
      geradoEm: new Date().toISOString(),
    });
  });

  router.post("/monitoramento/webhook", async (req: any, res: any) => {
    if (!process.env.MONITORAMENTO_WEBHOOK_SECRET) {
      return res.status(503).json({
        error:
          "Monitoramento não configurado no servidor: falta MONITORAMENTO_WEBHOOK_SECRET.",
      });
    }
    if (!segredoConfere(req)) {
      return res.status(401).json({ error: "Segredo do webhook inválido." });
    }

    const evento = req.body?.event;
    if (evento && evento !== "messages.upsert") {
      return res.json({ ok: true, ignorado: "evento_nao_monitorado", evento });
    }

    const mensagens = extrairMensagensEvolution(req.body);
    const resultados: any[] = [];

    for (const m of mensagens) {
      const grupo = estadoDoGrupo(m.grupoJid);
      if (grupo.ids.has(m.mensagemId)) {
        totalIgnoradasDuplicadas++;
        resultados.push({ mensagemId: m.mensagemId, ignorada: "duplicada" });
        continue;
      }
      grupo.ids.add(m.mensagemId);
      totalRecebidas++;

      const entrada: MensagemEntrada = {
        id: m.mensagemId,
        grupoId: m.grupoJid,
        remetenteNome: m.remetenteNome,
        remetenteJid: m.remetenteJid,
        texto: m.texto,
        dataHora: m.dataHora,
        citadaId: m.citadaId,
        apagada: m.apagada,
      };
      grupo.mensagens.push(entrada);
      if (grupo.mensagens.length > 5000) {
        grupo.mensagens.splice(0, grupo.mensagens.length - 5000);
      }

      // Roda o motor sobre o histórico do grupo (deduplicado por ID, por
      // citação e sem mensagens apagadas). A marcação é localizada pelo
      // mensagemId — uma mensagem pode gerar várias (vários lotes).
      const processamento = processarMensagens(grupo.mensagens, CONFIG_PADRAO);
      const marcacao = processamento.marcacoes.find(
        (x) => x.mensagemId === m.mensagemId
      );
      const persistida = await persistirMensagemBruta({
        id: `${m.grupoJid}:${m.mensagemId}`,
        grupoJid: m.grupoJid,
        mensagemId: m.mensagemId,
        remetenteJid: m.remetenteJid,
        remetenteNome: m.remetenteNome,
        texto: m.texto,
        tipoMidia: m.tipoMidia,
        recebidaEm: m.dataHora,
        resultado: marcacao
          ? { tipo: marcacao.tipo, confianca: marcacao.confianca, chave: marcacao.chave }
          : {
              tipo: m.apagada
                ? "apagada"
                : m.tipoMidia === "documento"
                  ? "documento_mapa"
                  : "sem_marcacao",
            },
      });

      resultados.push({
        mensagemId: m.mensagemId,
        grupoJid: m.grupoJid,
        tipoMidia: m.tipoMidia,
        ...(m.apagada ? { ignorada: "apagada" } : {}),
        marcacao: marcacao
          ? {
              tipo: marcacao.tipo,
              quadra: marcacao.quadra,
              lote: marcacao.lote,
              cliente: marcacao.clienteNome,
              confianca: marcacao.confianca,
              estado: marcacao.estado,
            }
          : null,
        persistidaNoBanco: persistida,
      });
    }

    return res.json({
      ok: true,
      recebidas: mensagens.length,
      resultados,
    });
  });

  return router;
}
