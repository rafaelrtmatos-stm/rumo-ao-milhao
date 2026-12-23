// ============================================================
// AGENTE DOS MAPAS — ROTAS (Fase 2, 23/12/2026).
//
// Montado ao lado do router do Monitoramento (server.ts e
// api/index.ts), com o MESMO resolvedor de usuário. Dois públicos,
// e mais ninguém:
//
// ADMIN (login do Rafael, isAdmin) — o pacote de ligação é
// ferramenta do admin; usuário comum nem recebe estes dados
// (mesma regra da carta de Conexão e das permissões da aba
// WhatsApp: a trava é NO SERVIDOR, não na tela):
//   POST /monitoramento/agente/pacote    → gera o pacote: devolve
//        a chave UMA vez + as instruções; gerar de novo encerra
//        a sessão anterior na hora (passagem de bastão).
//   GET  /monitoramento/agente/sessao    → status: sessão ativa
//        (desde quando), relato, tentativas de sessão encerrada.
//        SEM hash e SEM chave nesta resposta.
//   GET  /monitoramento/agente/instrucoes→ o arquivo de instruções.
//   POST /monitoramento/agente/revogar   → encerra a sessão atual.
//
// SESSÃO DO AGENTE (cabeçalho x-agente-chave, ou corpo .chave):
//   POST /monitoramento/agente/conectar  → valida a chave e
//        devolve instruções + RELATO DE PASSAGEM. Chave de sessão
//        encerrada → 401 com "sessão encerrada — outro agente
//        assumiu" (e a tentativa fica registrada no histórico).
//   POST /monitoramento/agente/acao      → a sessão ativa registra
//        progresso e/ou pede a decisão do motor pra um contexto
//        de marcação (agenteMotor.ts). Sessão encerrada NÃO
//        registra nada: recebe o mesmo 401 e para.
// ============================================================

import { Router } from "express";
import {
  criarGestorSessoesAgente,
  criarLojaMemoriaAgente,
  MENSAGEM_SESSAO_ENCERRADA,
  type GestorSessoesAgente,
  type ResultadoValidacaoSessao,
} from "./agenteSessao.js";
import { criarLojaSessaoAgenteProducao } from "./agenteSessaoStore.js";
import { documentoInstrucoesAgente, VERSAO_INSTRUCOES_AGENTE } from "./agenteInstrucoes.js";
import {
  decidirAcoesDaMensagem,
  decidirAcaoPdf,
  type EntradaDecisaoAgente,
} from "./agenteMotor.js";
import type { ResolvedorUsuarioMon, UsuarioResolvidoMon } from "./monitoramentoWebhook.js";

let gestorPadrao: GestorSessoesAgente | null = null;
function gestorAgente(): GestorSessoesAgente {
  if (!gestorPadrao) {
    // Produção: mon_config via service role, com queda honesta
    // pra memória do processo se o banco estiver indisponível
    // (o status reporta persistido:false nesse caso).
    gestorPadrao = criarGestorSessoesAgente({
      loja: criarLojaSessaoAgenteProducao(),
    });
  }
  return gestorPadrao;
}

/** Só pros testes: injeta um gestor com loja em memória. */
export function __definirGestorAgenteParaTeste(g: GestorSessoesAgente | null) {
  gestorPadrao = g;
}
export function __gestorMemoriaParaTeste(): GestorSessoesAgente {
  return criarGestorSessoesAgente({ loja: criarLojaMemoriaAgente() });
}

function chaveDaRequisicao(req: any): string {
  return (
    (req.headers["x-agente-chave"] as string) ||
    (req.body?.chave as string) ||
    ""
  ).trim();
}

export function createAgenteRouter(getUser?: ResolvedorUsuarioMon) {
  const router = Router();

  function exigirAdmin(req: any, res: any): UsuarioResolvidoMon | null {
    if (!getUser) {
      res.status(503).json({
        error: "Autenticação não ligada neste servidor para as rotas do agente.",
      });
      return null;
    }
    const u = getUser(req);
    if (!u) {
      res.status(401).json({ error: "Não autenticado." });
      return null;
    }
    if (!u.isAdmin) {
      res.status(403).json({ error: "Somente o administrador acessa o pacote de ligação do agente." });
      return null;
    }
    return u;
  }

  // ── ADMIN: gerar o pacote de ligação ────────────────────────
  router.post("/monitoramento/agente/pacote", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const validadeHoras =
      typeof req.body?.validadeHoras === "number" && req.body.validadeHoras > 0
        ? Math.min(req.body.validadeHoras, 24 * 90)
        : undefined;
    const pacote = await gestorAgente().gerarPacote({ validadeHoras });
    // A chave crua aparece SÓ aqui, uma única vez. Nunca em log,
    // nunca em outra rota: o sistema guarda apenas o hash dela.
    return res.json({
      ok: true,
      chave: pacote.chave,
      sessao: pacote.sessao,
      relato: pacote.relato,
      persistido: pacote.persistido,
      versaoInstrucoes: VERSAO_INSTRUCOES_AGENTE,
      instrucoes: documentoInstrucoesAgente(),
      aviso:
        "Copie a chave agora: ela não é mostrada de novo. Gerar outro pacote encerra esta sessão na hora.",
    });
  });

  // ── ADMIN: status da sessão (sem hash, sem chave) ───────────
  router.get("/monitoramento/agente/sessao", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const status = await gestorAgente().status();
    return res.json({ ok: true, ...status });
  });

  // ── ADMIN: o arquivo de instruções ──────────────────────────
  router.get("/monitoramento/agente/instrucoes", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    return res.json({
      ok: true,
      versao: VERSAO_INSTRUCOES_AGENTE,
      instrucoes: documentoInstrucoesAgente(),
    });
  });

  // ── ADMIN: revogar a sessão atual ───────────────────────────
  router.post("/monitoramento/agente/revogar", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const r = await gestorAgente().revogarSessao();
    return res.json({ ok: true, ...r });
  });

  // ── SESSÃO: conectar (valida + relato de passagem) ──────────
  router.post("/monitoramento/agente/conectar", async (req: any, res: any) => {
    const chave = chaveDaRequisicao(req);
    if (!chave) {
      return res.status(401).json({ error: "chave de sessão não apresentada." });
    }
    const v = await gestorAgente().validarChave(chave, "conectar");
    if (!v.ok) {
      const falha = v as Extract<ResultadoValidacaoSessao, { ok: false }>;
      return res.status(401).json({
        error: falha.mensagem,
        motivo: falha.motivo,
        ...(falha.motivo === "sessao_encerrada"
          ? { mensagem: MENSAGEM_SESSAO_ENCERRADA }
          : {}),
      });
    }
    const status = await gestorAgente().status();
    return res.json({
      ok: true,
      sessao: { id: v.sessao.id, desde: v.sessao.criadaEm, expiraEm: v.sessao.expiraEm },
      relato: status.relato,
      versaoInstrucoes: VERSAO_INSTRUCOES_AGENTE,
      instrucoes: documentoInstrucoesAgente(),
    });
  });

  // ── SESSÃO: registrar progresso / pedir decisão do motor ────
  router.post("/monitoramento/agente/acao", async (req: any, res: any) => {
    const chave = chaveDaRequisicao(req);
    if (!chave) {
      return res.status(401).json({ error: "chave de sessão não apresentada." });
    }
    const corpo = req.body || {};
    // Progresso primeiro: ele valida a sessão e já devolve 401
    // com a mensagem certa quando a sessão morreu — sessão
    // encerrada não registra NADA.
    if (corpo.progresso && typeof corpo.progresso === "object") {
      const r = await gestorAgente().registrarProgresso(chave, corpo.progresso);
      if (!r.ok) {
        const falha = r as Extract<ResultadoValidacaoSessao, { ok: false }>;
        return res.status(401).json({ error: falha.mensagem, motivo: falha.motivo });
      }
      return res.json({ ok: true, relato: r.relato });
    }
    const v = await gestorAgente().validarChave(chave, "acao");
    if (!v.ok) {
      const falha = v as Extract<ResultadoValidacaoSessao, { ok: false }>;
      return res.status(401).json({ error: falha.mensagem, motivo: falha.motivo });
    }
    // Decisão do motor pra um contexto (marcação/revisão/apagada/
    // liberação/PDF): a camada de decisão é pura — quem chama
    // injeta o estado do lote; a APLICAÇÃO no cadastro segue o
    // pipeline do Monitoramento (webhook + Painel), sem duplicar.
    const decisoes: unknown[] = [];
    if (corpo.contextoMarcacao && typeof corpo.contextoMarcacao === "object") {
      const c = corpo.contextoMarcacao as EntradaDecisaoAgente;
      decisoes.push(
        ...decidirAcoesDaMensagem({ ...c, agora: new Date(c.agora || Date.now()) })
      );
    }
    if (corpo.contextoPdf && typeof corpo.contextoPdf === "object") {
      decisoes.push(
        ...decidirAcaoPdf({
          empreendimentoIdentificado:
            corpo.contextoPdf.empreendimentoIdentificado ?? null,
          nomeArquivo: String(corpo.contextoPdf.nomeArquivo || ""),
        })
      );
    }
    return res.json({ ok: true, decisoes });
  });

  return router;
}
