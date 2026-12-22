// ─────────────────────────────────────────────────────────────────────────────
// MODO COLAR do Monitoramento (22/12/2026, desenho aprovado pelo Rafael
// em 22/12/2026 07:50 + prévia em monitoramento-conversa-previa/):
// o usuário cola a conversa do grupo EXATAMENTE como copiou do WhatsApp
// e o sistema interpreta as marcações na própria conversa — entendidas,
// duplicidades (conta UMA vez, pela primeira) e linhas não entendidas
// (avisadas, sem marcar nada). NADA é gravado na leitura: gravar é o
// botão "Aplicar marcações", que chama o servidor (ele persiste com a
// mesma forma do webhook).
//
// Este módulo é PURO (sem rede, sem DOM): a tela usa pra prévia e o
// servidor (server/monitoramentoWebhook.ts) usa pra aplicar — a mesma
// interpretação nos dois lados, sem divergência.
//
// Formatos de linha aceitos (cópia/exportação do WhatsApp):
//   [07:12] Nome: texto
//   [07:12, 22/12/2026] Nome: texto          (iOS)
//   [22/12/2026 07:12:34] Nome: texto        (Android)
//   22/12/2026 07:12 - Nome: texto           (exportar conversa .txt)
//   07:12 Nome: texto / Nome: texto          (cópia simples)
// Linha que não abre mensagem nova CONTINUA a mensagem anterior
// (mensagem de várias linhas). Linha solta sem mensagem anterior vai
// pra `linhasOrfas`. Linhas de sistema do WhatsApp ("saiu do grupo",
// criptografia etc.) são ignoradas de propósito — não são marcação.
// ─────────────────────────────────────────────────────────────────────────────

import {
  CONFIG_PADRAO,
  calcularExpiracao,
  chaveLote,
  classificarMensagem,
  identificarEmpreendimentoNoTexto,
  processarMensagens,
  type ConfigMonitoramento,
  type ContextoGrupoMotor,
  type ItemRevisao,
  type Marcacao,
  type MensagemEntrada,
} from "./motor.js";

/** Hash curto e determinístico (FNV-1a) — o ID da mensagem colada é
 *  derivado do conteúdo: colar a MESMA conversa duas vezes gera os
 *  MESMOS ids, e a deduplicação (servidor e motor) segura a segunda. */
export function hashCurto(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function idMensagemColada(
  grupoId: string,
  remetenteNome: string,
  dataHora: Date,
  texto: string
): string {
  return `col-${hashCurto(`${grupoId}|${remetenteNome}|${dataHora.toISOString()}|${texto}`)}`;
}

const RE_SISTEMA =
  /(criptografia de ponta a ponta|mensagens (s[aã]o|est[aã]o) protegidas|saiu do grupo|entrou no grupo|adicionou voc[eê]|foi adicionad|mudou o (assunto|nome) d|criou o grupo|removeu voc[eê]|n[uú]mero de telefone mudou|ligou|chamada de v)/i;

interface Cabecalho {
  remetente: string;
  texto: string;
  dataHora: Date;
}

function montarData(
  hora: number,
  minuto: number,
  segundo: number,
  dia?: number,
  mes?: number,
  ano?: number
): Date {
  const agora = new Date();
  const d =
    dia && mes && ano
      ? new Date(ano, mes - 1, dia, hora, minuto, segundo)
      : new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), hora, minuto, segundo);
  return d;
}

/** Tenta ler a linha como ABERTURA de mensagem (cabeçalho do WhatsApp).
 *  Devolve null quando a linha não é um cabeçalho. */
function lerCabecalho(linha: string): Cabecalho | null {
  let m: RegExpMatchArray | null;
  // [HH:MM] ou [HH:MM, DD/MM/AAAA] ou [DD/MM/AAAA HH:MM:SS]
  m = linha.match(
    /^\[(\d{1,2}):(\d{2})(?::(\d{2}))?(?:,?\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4}))?\]\s+([^:]{1,80}):\s?([\s\S]*)$/
  );
  if (m) {
    const ano = m[6] ? (m[6].length === 2 ? 2000 + Number(m[6]) : Number(m[6])) : undefined;
    return {
      remetente: m[7].trim(),
      texto: m[8] ?? "",
      dataHora: montarData(Number(m[1]), Number(m[2]), Number(m[3] || 0),
        m[4] ? Number(m[4]) : undefined, m[5] ? Number(m[5]) : undefined, ano),
    };
  }
  m = linha.match(
    /^\[(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:,)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s+([^:]{1,80}):\s?([\s\S]*)$/
  );
  if (m) {
    const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return {
      remetente: m[7].trim(),
      texto: m[8] ?? "",
      dataHora: montarData(Number(m[4]), Number(m[5]), Number(m[6] || 0),
        Number(m[1]), Number(m[2]), ano),
    };
  }
  // DD/MM/AAAA HH:MM - Nome: texto (exportação .txt)
  m = linha.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:,)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s+-\s+([^:]{1,80}):\s?([\s\S]*)$/
  );
  if (m) {
    const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return {
      remetente: m[7].trim(),
      texto: m[8] ?? "",
      dataHora: montarData(Number(m[4]), Number(m[5]), Number(m[6] || 0),
        Number(m[1]), Number(m[2]), ano),
    };
  }
  // HH:MM Nome: texto
  m = linha.match(/^(\d{1,2}):(\d{2})\s+([^:]{1,80}):\s+([\s\S]*)$/);
  if (m) {
    return {
      remetente: m[3].trim(),
      texto: m[4] ?? "",
      dataHora: montarData(Number(m[1]), Number(m[2]), 0),
    };
  }
  // Nome: texto (sem horário) — remetente sem dígitos soltos de hora e
  // com pelo menos um espaço ou letra maiúscula inicial; exige ": ".
  m = linha.match(/^([A-ZÀ-Ú][^:]{1,60}):\s+([\s\S]*)$/);
  if (m && !/^\d/.test(m[1])) {
    return { remetente: m[1].trim(), texto: m[2] ?? "", dataHora: montarData(0, 0, 0) };
  }
  return null;
}

export interface ConversaColada {
  mensagens: MensagemEntrada[];
  /** Linhas que não abriram mensagem nem continuaram nenhuma. */
  linhasOrfas: string[];
  /** Linhas de sistema do WhatsApp ignoradas de propósito. */
  linhasSistema: number;
}

/** Quebra o texto colado em mensagens (formato do motor). */
export function analisarConversaColada(textoBruto: string, grupoId: string): ConversaColada {
  const linhas = String(textoBruto || "").replace(/\r\n?/g, "\n").split("\n");
  const mensagens: MensagemEntrada[] = [];
  const linhasOrfas: string[] = [];
  let linhasSistema = 0;
  let atual: { remetente: string; texto: string; dataHora: Date } | null = null;

  const fecharAtual = () => {
    if (!atual) return;
    const texto = atual.texto.trim();
    if (texto) {
      mensagens.push({
        id: idMensagemColada(grupoId, atual.remetente, atual.dataHora, texto),
        grupoId,
        remetenteNome: atual.remetente,
        texto,
        dataHora: atual.dataHora,
      });
    }
    atual = null;
  };

  for (const linhaBruta of linhas) {
    const linha = linhaBruta.trimEnd();
    if (!linha.trim()) {
      // Linha em branco separa mensagens de várias linhas? No WhatsApp
      // copiado, não: ela faz parte do texto. Mantém como quebra.
      if (atual) atual.texto += "\n";
      continue;
    }
    if (RE_SISTEMA.test(linha) && !lerCabecalho(linha)) {
      linhasSistema++;
      continue;
    }
    const cab = lerCabecalho(linha);
    if (cab) {
      fecharAtual();
      atual = { remetente: cab.remetente, texto: cab.texto, dataHora: cab.dataHora };
      continue;
    }
    if (atual) {
      atual.texto += (atual.texto ? "\n" : "") + linha.trim();
    } else {
      linhasOrfas.push(linha.trim());
    }
  }
  fecharAtual();
  return { mensagens, linhasOrfas, linhasSistema };
}

// ── Interpretação (a "resposta do sistema" da prévia) ───────────────────────

export interface DuplicidadeColagem {
  chave: string;
  quadra: string;
  lote: string;
  empreendimento?: string;
  /** A que CONTA (a primeira marcação do lote na conversa). */
  primeira: Marcacao;
  /** As repetições, que NÃO contam de novo. */
  repetidas: Marcacao[];
}

export interface LinhaNaoEntendida {
  mensagemId: string;
  remetenteNome: string;
  texto: string;
}

export interface InterpretacaoColagem {
  /** Marcações que contam (uma por lote; duplicadas ficam de fora). */
  marcacoes: Marcacao[];
  duplicidades: DuplicidadeColagem[];
  naoEntendidas: LinhaNaoEntendida[];
  /** Grupo multi: tinha lote mas sem empreendimento identificado. */
  revisao: ItemRevisao[];
  /** Consultas ("alguém tem o Q10 L2?") — não são erro nem marcação. */
  consultas: number;
  totalMensagens: number;
  /** IDs das marcações vindas de mensagem INCOMPLETA (só quadra/lote,
   *  sem verbo nem cliente — ex.: "Q22 L8 meu" da prévia aprovada).
   *  No canal AUTOMÁTICO o motor manda essas pra conferência; no
   *  canal COLAR, quem aplica é o Rafael, olhando a interpretação —
   *  por isso elas contam como marcação (confiança baixa, com o selo
   *  "conferir" na tela), como a prévia aprovada mostra. */
  idsDeIncompletas: string[];
}

/**
 * Interpreta a conversa colada com o MOTOR de verdade.
 * Regra da duplicidade AQUI (prévia aprovada): o mesmo lote marcado
 * 2+ vezes na conversa — a primeira conta; as demais são duplicidade,
 * mesmo sendo do mesmo corretor/cliente.
 */
export function interpretarColagem(
  mensagens: MensagemEntrada[],
  contexto?: ContextoGrupoMotor,
  config: ConfigMonitoramento = CONFIG_PADRAO
): InterpretacaoColagem {
  const proc = processarMensagens(mensagens, config, contexto);
  const idsRevisao = new Set(proc.revisao.map((r) => r.mensagemId));
  const idsComMarcacao = new Set(proc.marcacoes.map((m) => m.mensagemId));

  // ── Incompletas COM lote viram marcação (confiança baixa) ──────
  // Ver idsDeIncompletas acima: é o comportamento da prévia aprovada.
  // No grupo MULTI, só sintetiza se o empreendimento for identificado
  // na mensagem; sem identificação, a mensagem vai pra revisão (a
  // regra do multi vale pra ela igual às demais).
  const sintetizadas: Marcacao[] = [];
  const idsDeIncompletas: string[] = [];
  const revisaoExtra: ItemRevisao[] = [];
  for (const msg of mensagens) {
    if (msg.apagada || idsComMarcacao.has(msg.id) || idsRevisao.has(msg.id)) continue;
    const c = classificarMensagem(msg.texto);
    if (c.tipo !== "incompleta" || c.lotes.length === 0) continue;
    let empreendimento: string | undefined =
      contexto?.modo === "unico" ? contexto.empreendimento : undefined;
    if (contexto?.modo === "multi") {
      const ident = identificarEmpreendimentoNoTexto(
        msg.texto,
        contexto.empreendimentosConhecidos || []
      );
      if (!ident || "ambiguo" in ident) {
        revisaoExtra.push({
          mensagemId: msg.id,
          grupoId: msg.grupoId,
          remetenteNome: msg.remetenteNome,
          textoOriginal: msg.texto,
          dataHora: new Date(msg.dataHora),
          motivo:
            ident && "ambiguo" in ident
              ? "empreendimento_ambiguo"
              : "sem_empreendimento_identificado",
          ...(ident && "ambiguo" in ident ? { candidatos: ident.ambiguo } : {}),
        });
        idsRevisao.add(msg.id);
        continue;
      }
      empreendimento = ident.nome;
    }
    const dataHora = new Date(msg.dataHora);
    c.lotes.forEach((item, idx) => {
      const chave = chaveLote(item.quadra, item.lote);
      const marc: Marcacao = {
        id: idx === 0 ? msg.id : `${msg.id}:${chave}`,
        mensagemId: msg.id,
        grupoId: msg.grupoId,
        corretorNome: msg.remetenteNome || "Corretor não identificado",
        corretorJid: msg.remetenteJid,
        clienteNome: c.clienteNome,
        quadra: item.quadra,
        lote: item.lote,
        chave,
        tipo: "marcacao",
        confianca: "baixa",
        empreendimento,
        textoOriginal: msg.texto,
        dataHora,
        estado: "aguardando_confirmacao",
        expiraEm: calcularExpiracao(dataHora, config),
        confirmadaEm: null,
        temCadastro: false,
      };
      sintetizadas.push(marc);
      idsDeIncompletas.push(marc.id);
      idsComMarcacao.add(msg.id);
    });
  }
  const revisao = [...proc.revisao, ...revisaoExtra];
  const vigentes = [...proc.ativas, ...sintetizadas];

  // Duplicidades entre as marcações VIGENTES desta conversa.
  const porChave = new Map<string, Marcacao[]>();
  for (const m of vigentes) {
    const chave = `${m.empreendimento || ""}|${m.chave}`;
    const lista = porChave.get(chave) ?? [];
    lista.push(m);
    porChave.set(chave, lista);
  }
  const duplicidades: DuplicidadeColagem[] = [];
  const idsDuplicados = new Set<string>();
  for (const [chave, lista] of porChave) {
    if (lista.length < 2) continue;
    const ordenadas = [...lista].sort(
      (a, b) => a.dataHora.getTime() - b.dataHora.getTime()
    );
    const [primeira, ...resto] = ordenadas;
    for (const r of resto) idsDuplicados.add(r.id);
    duplicidades.push({
      chave,
      quadra: primeira.quadra,
      lote: primeira.lote,
      empreendimento: primeira.empreendimento,
      primeira,
      repetidas: resto,
    });
  }
  const marcacoes = vigentes.filter((m) => !idsDuplicados.has(m.id));

  // Não entendidas: mensagem que não virou marcação, não foi pra
  // revisão e a classificação não reconheceu como consulta nem como
  // movimentação (marcacao/venda/cancelamento/liberacao/correcao).
  let consultas = 0;
  const naoEntendidas: LinhaNaoEntendida[] = [];
  for (const msg of mensagens) {
    if (msg.apagada) continue;
    if (idsComMarcacao.has(msg.id) || idsRevisao.has(msg.id)) continue;
    const c = classificarMensagem(msg.texto);
    if (c.tipo === "consulta") {
      consultas++;
      continue;
    }
    if (
      c.tipo === "marcacao" ||
      c.tipo === "venda" ||
      c.tipo === "cancelamento" ||
      c.tipo === "liberacao" ||
      c.tipo === "correcao"
    ) {
      // Movimentação reconhecida que não gerou marcação nova (ex.:
      // cancelamento de algo que não estava vigente): foi entendida.
      continue;
    }
    naoEntendidas.push({
      mensagemId: msg.id,
      remetenteNome: msg.remetenteNome || "Participante",
      texto: msg.texto,
    });
  }

  return {
    marcacoes,
    duplicidades,
    naoEntendidas,
    revisao,
    consultas,
    totalMensagens: mensagens.length,
    idsDeIncompletas,
  };
}
