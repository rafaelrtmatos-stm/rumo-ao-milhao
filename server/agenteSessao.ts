// ============================================================
// AGENTE DOS MAPAS — SESSÃO E PACOTE DE LIGAÇÃO (Fase 2, 23/12/2026).
//
// Desenho do Rafael: o agente (uma Muse) se liga ao Rumo por um
// PACOTE DE LIGAÇÃO gerado pelo admin no Painel: um arquivo de
// instruções (agenteInstrucoes.ts) + um CÓDIGO/CHAVE de sessão.
// Este módulo é o coração da ligação:
//
// - A chave crua NUNCA é guardada: o sistema guarda só o HASH
//   (sha256) dela. A chave aparece UMA vez — na resposta de quem
//   gerou o pacote — pra ser copiada/colada na conta nova.
// - SESSÃO ÚNICA: só existe UMA sessão de agente ativa por vez.
//   Gerar um pacote novo ENCERRA a anterior na hora (a chave velha
//   morre). O agente antigo, na próxima tentativa de agir, recebe
//   "sessão encerrada — outro agente assumiu" e não grava mais
//   nada — a trava é o hash que não confere mais, não a boa
//   vontade dele. É a proteção contra duplicidade do Rafael.
// - RELATO DE PASSAGEM: o sistema mantém o que o agente já
//   processou (por grupo: até onde leu; pendências; última
//   atualização). A sessão nova lê o relato ao se conectar e
//   continua do ponto exato, sem refazer nem pular nada.
//
// Persistência: quem chama injeta a "loja" (ler/gravar o estado).
// Em produção a loja é a tabela mon_config via service role
// (agenteSessaoStore.ts) — NUNCA o app_config 'shared', que o
// GET /api/config devolve pra qualquer usuário logado. Nos testes,
// a loja é em memória. Sem loja disponível, o gestor trabalha em
// memória e o status diz isso (persistido: false) — nada fingido.
// ============================================================

import { createHash, randomBytes, timingSafeEqual } from "crypto";

// ── Tipos ─────────────────────────────────────────────────────

export interface SessaoAgente {
  /** ID público da sessão (não é segredo). */
  id: string;
  /** sha256 hex da chave — a chave crua nunca é persistida. */
  hashChave: string;
  criadaEm: string; // ISO
  expiraEm: string; // ISO
  ativa: boolean;
  encerradaEm?: string; // ISO
  motivoEncerramento?: "substituida" | "revogada" | "expirada";
}

export interface ProgressoGrupoAgente {
  /** ID da última mensagem processada naquele grupo. */
  ultimaMensagemId?: string;
  /** ISO da última mensagem processada naquele grupo. */
  ultimaEm?: string;
  /** Quantas mensagens o agente já processou naquele grupo. */
  processadas: number;
}

export interface RelatoPassagem {
  geradoEm: string; // ISO
  /** Total de mensagens processadas pela(s) sessão(ões) até aqui. */
  totalProcessadas: number;
  porGrupo: Record<string, ProgressoGrupoAgente>;
  /** Pendências que a próxima sessão precisa conhecer. */
  pendencias: string[];
  /** ISO da última atualização gravada pelo agente. */
  ultimaAtualizacao?: string;
}

export interface TentativaSessaoEncerrada {
  em: string; // ISO
  sessaoId: string;
  /** O que a sessão morta tentou fazer ("conectar", "acao"...). */
  acao: string;
}

export interface EstadoAgente {
  sessaoAtual: SessaoAgente | null;
  /** Sessões já encerradas (só id/hash/motivo — pra reconhecer a
   *  chave velha e responder "sessão encerrada" em vez de um erro
   *  genérico, e pra auditoria). */
  sessoesEncerradas: SessaoAgente[];
  relato: RelatoPassagem;
  tentativas: TentativaSessaoEncerrada[];
}

export interface LojaEstadoAgente {
  ler(): Promise<EstadoAgente | null>;
  gravar(estado: EstadoAgente): Promise<boolean>;
}

/** Loja em memória (testes e fallback honesto sem persistência). */
export function criarLojaMemoriaAgente(): LojaEstadoAgente & {
  atual: () => EstadoAgente | null;
} {
  let estado: EstadoAgente | null = null;
  return {
    async ler() {
      return estado ? structuredClone(estado) : null;
    },
    async gravar(novo: EstadoAgente) {
      estado = structuredClone(novo);
      return true;
    },
    atual: () => (estado ? structuredClone(estado) : null),
  };
}

// ── Chave e hash ──────────────────────────────────────────────

const PREFIXO_CHAVE = "agente_";

/** Gera a chave crua da sessão (256 bits, base64url). */
export function gerarChaveSessaoAgente(): string {
  return PREFIXO_CHAVE + randomBytes(32).toString("base64url");
}

export function hashChaveSessaoAgente(chave: string): string {
  return createHash("sha256").update(String(chave || ""), "utf8").digest("hex");
}

function hashConfere(hashA: string, hashB: string): boolean {
  const a = Buffer.from(String(hashA || ""));
  const b = Buffer.from(String(hashB || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function relatoVazio(agoraIso: string): RelatoPassagem {
  return { geradoEm: agoraIso, totalProcessadas: 0, porGrupo: {}, pendencias: [] };
}

function estadoInicial(agoraIso: string): EstadoAgente {
  return {
    sessaoAtual: null,
    sessoesEncerradas: [],
    relato: relatoVazio(agoraIso),
    tentativas: [],
  };
}

// ── Resultado da validação ────────────────────────────────────

export type ResultadoValidacaoSessao =
  | { ok: true; sessao: SessaoAgente }
  | {
      ok: false;
      motivo: "sem_sessao" | "chave_invalida" | "sessao_encerrada" | "sessao_expirada";
      /** Mensagem pronta pra devolver ao agente (pt-BR). */
      mensagem: string;
    };

export const MENSAGEM_SESSAO_ENCERRADA =
  "sessão encerrada — outro agente assumiu";

// ── O gestor ──────────────────────────────────────────────────

export interface OpcoesGestorAgente {
  loja: LojaEstadoAgente;
  /** Validade padrão da chave de sessão, em horas. */
  validadeHorasPadrao?: number;
  /** Relógio injetável (testes). */
  agora?: () => Date;
}

export function criarGestorSessoesAgente(opcoes: OpcoesGestorAgente) {
  const loja = opcoes.loja;
  const validadePadrao = opcoes.validadeHorasPadrao ?? 24 * 30; // 30 dias
  const agora = opcoes.agora ?? (() => new Date());
  /** Se a última gravação persistiu de verdade. */
  let persistindo = true;

  async function lerEstado(): Promise<EstadoAgente> {
    const lido = await loja.ler().catch(() => null);
    return lido ?? estadoInicial(agora().toISOString());
  }

  async function gravarEstado(estado: EstadoAgente): Promise<void> {
    persistindo = await loja.gravar(estado).catch(() => false);
  }

  /**
   * Gera um pacote de ligação novo: encerra a sessão atual (se
   * houver) NA HORA, cria a nova e devolve a chave crua UMA vez.
   * O relato de passagem é herdado do estado (é o mesmo objeto —
   * ele atravessa as sessões, é o "o que já foi feito" do sistema).
   */
  async function gerarPacote(opcoesPacote?: {
    validadeHoras?: number;
  }): Promise<{
    chave: string;
    sessao: Omit<SessaoAgente, "hashChave">;
    relato: RelatoPassagem;
    persistido: boolean;
  }> {
    const estado = await lerEstado();
    const agoraDate = agora();
    const agoraIso = agoraDate.toISOString();
    if (estado.sessaoAtual?.ativa) {
      estado.sessoesEncerradas.unshift({
        ...estado.sessaoAtual,
        ativa: false,
        encerradaEm: agoraIso,
        motivoEncerramento: "substituida",
      });
      // Auditoria enxuta: no máximo as 10 últimas sessões mortas.
      estado.sessoesEncerradas = estado.sessoesEncerradas.slice(0, 10);
    }
    const chave = gerarChaveSessaoAgente();
    const validadeHoras = opcoesPacote?.validadeHoras ?? validadePadrao;
    const sessao: SessaoAgente = {
      id: `sessao-${agoraDate.getTime().toString(36)}-${randomBytes(3).toString("hex")}`,
      hashChave: hashChaveSessaoAgente(chave),
      criadaEm: agoraIso,
      expiraEm: new Date(agoraDate.getTime() + validadeHoras * 3600_000).toISOString(),
      ativa: true,
    };
    estado.sessaoAtual = sessao;
    estado.relato = { ...estado.relato, geradoEm: agoraIso };
    await gravarEstado(estado);
    const { hashChave: _omitido, ...sessaoPublica } = sessao;
    return {
      chave,
      sessao: sessaoPublica,
      relato: structuredClone(estado.relato),
      persistido: persistindo,
    };
  }

  /**
   * Valida uma chave apresentada. Chave da sessão ATIVA e dentro
   * da validade → ok. Chave de uma sessão ENCERRADA → motivo
   * "sessao_encerrada" (e a tentativa fica registrada no
   * histórico, com a ação tentada). Qualquer outra → inválida.
   */
  async function validarChave(
    chave: string,
    acao = "conectar"
  ): Promise<ResultadoValidacaoSessao> {
    const estado = await lerEstado();
    const hash = hashChaveSessaoAgente(chave || "");
    const atual = estado.sessaoAtual;
    if (atual?.ativa && hashConfere(hash, atual.hashChave)) {
      if (agora().getTime() > new Date(atual.expiraEm).getTime()) {
        estado.sessaoAtual = {
          ...atual,
          ativa: false,
          encerradaEm: agora().toISOString(),
          motivoEncerramento: "expirada",
        };
        estado.sessoesEncerradas.unshift(estado.sessaoAtual);
        estado.sessoesEncerradas = estado.sessoesEncerradas.slice(0, 10);
        await gravarEstado(estado);
        return {
          ok: false,
          motivo: "sessao_expirada",
          mensagem:
            "sessão expirada — peça ao Rafael um pacote de ligação novo no Painel do Monitoramento.",
        };
      }
      return { ok: true, sessao: atual };
    }
    const morta = estado.sessoesEncerradas.find((s) =>
      hashConfere(hash, s.hashChave)
    );
    if (morta) {
      estado.tentativas.unshift({
        em: agora().toISOString(),
        sessaoId: morta.id,
        acao,
      });
      estado.tentativas = estado.tentativas.slice(0, 50);
      await gravarEstado(estado);
      return { ok: false, motivo: "sessao_encerrada", mensagem: MENSAGEM_SESSAO_ENCERRADA };
    }
    if (!atual) {
      return {
        ok: false,
        motivo: "sem_sessao",
        mensagem:
          "nenhuma sessão de agente ativa — o Rafael precisa gerar o pacote de ligação no Painel do Monitoramento.",
      };
    }
    return {
      ok: false,
      motivo: "chave_invalida",
      mensagem: "chave de sessão não reconhecida.",
    };
  }

  /**
   * A sessão ativa registra progresso: o relato é atualizado
   * (por grupo, total, pendências, última atualização). É o que
   * a PRÓXIMA sessão vai ler na passagem de bastão.
   */
  async function registrarProgresso(
    chave: string,
    progresso: {
      grupoJid?: string;
      ultimaMensagemId?: string;
      ultimaEm?: string;
      processadasNoGrupo?: number;
      totalProcessadas?: number;
      pendencias?: string[];
      ultimaAtualizacao?: string;
    }
  ): Promise<ResultadoValidacaoSessao & { relato?: RelatoPassagem }> {
    const validacao = await validarChave(chave, "registrar_progresso");
    if (!validacao.ok) return validacao;
    const estado = await lerEstado();
    const relato: RelatoPassagem = { ...estado.relato, geradoEm: agora().toISOString() };
    if (progresso.grupoJid) {
      const anterior = relato.porGrupo[progresso.grupoJid] || { processadas: 0 };
      relato.porGrupo = {
        ...relato.porGrupo,
        [progresso.grupoJid]: {
          ultimaMensagemId: progresso.ultimaMensagemId ?? anterior.ultimaMensagemId,
          ultimaEm: progresso.ultimaEm ?? anterior.ultimaEm,
          processadas:
            progresso.processadasNoGrupo ??
            anterior.processadas + (progresso.ultimaMensagemId ? 1 : 0),
        },
      };
    }
    if (typeof progresso.totalProcessadas === "number") {
      relato.totalProcessadas = progresso.totalProcessadas;
    } else if (progresso.ultimaMensagemId) {
      relato.totalProcessadas += 1;
    }
    if (Array.isArray(progresso.pendencias)) {
      relato.pendencias = progresso.pendencias.slice(0, 50);
    }
    if (progresso.ultimaAtualizacao) {
      relato.ultimaAtualizacao = progresso.ultimaAtualizacao;
    }
    estado.relato = relato;
    await gravarEstado(estado);
    return { ...validacao, relato: structuredClone(relato) };
  }

  /** Admin encerra a sessão atual (a chave morre na hora). */
  async function revogarSessao(): Promise<{ haviaSessaoAtiva: boolean; persistido: boolean }> {
    const estado = await lerEstado();
    const havia = !!estado.sessaoAtual?.ativa;
    if (estado.sessaoAtual?.ativa) {
      estado.sessoesEncerradas.unshift({
        ...estado.sessaoAtual,
        ativa: false,
        encerradaEm: agora().toISOString(),
        motivoEncerramento: "revogada",
      });
      estado.sessoesEncerradas = estado.sessoesEncerradas.slice(0, 10);
      estado.sessaoAtual = null;
    }
    await gravarEstado(estado);
    return { haviaSessaoAtiva: havia, persistido: persistindo };
  }

  /** Status pro bloco do Agente (admin): SEM hash, SEM chave. */
  async function status(): Promise<{
    sessaoAtiva: {
      id: string;
      desde: string;
      expiraEm: string;
    } | null;
    relato: RelatoPassagem;
    tentativasSessaoEncerrada: TentativaSessaoEncerrada[];
    persistido: boolean;
  }> {
    const estado = await lerEstado();
    const atual = estado.sessaoAtual;
    return {
      sessaoAtiva:
        atual?.ativa
          ? { id: atual.id, desde: atual.criadaEm, expiraEm: atual.expiraEm }
          : null,
      relato: structuredClone(estado.relato),
      tentativasSessaoEncerrada: structuredClone(estado.tentativas),
      persistido: persistindo,
    };
  }

  return { gerarPacote, validarChave, registrarProgresso, revogarSessao, status };
}

export type GestorSessoesAgente = ReturnType<typeof criarGestorSessoesAgente>;
