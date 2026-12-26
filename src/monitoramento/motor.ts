// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — MOTOR DE REGRAS (cérebro, sem WhatsApp e sem banco).
//
// Código puro e testável: recebe mensagens de grupo já coletadas (hoje pelos
// testes; amanhã pelo webhook da Evolution API) e devolve marcações,
// alertas, estados de lote e ranking, sempre com as evidências (a mensagem
// original). NENHUMA função aqui envia mensagem, altera o mapa oficial ou
// libera lote sozinha — quem decide é o administrador.
//
// Regras do Rafael que este motor implementa:
// - Formatos aceitos: "Q15 L06", "QD 15 LT 06", "QUADRA 15 LOTE 06" e variações,
//   "Lote 4/5 Quadra 34" (vários lotes de uma quadra) e o QUADRA-LOTE solto
//   ("34-4", "34-5").
// - Consulta NÃO é reserva/venda.
// - Resposta citando a mensagem de uma venda é a MESMA venda (dedup por
//   citação); mensagem apagada/revogada é ignorada.
// - Para atualização pelo mapa, só valem mensagens DEPOIS do mapa mais
//   recente: marcação anterior fica no histórico, mas não sobrepõe o mapa
//   (filtrarMarcacoesAposMapa).
// - Correção/cancelamento posterior muda o estado preservando o histórico,
//   sem gerar duplicidade falsa.
// - Mesmo cliente comprando vários lotes NÃO é duplicidade. Duplicidade é o
//   mesmo lote marcado para clientes diferentes.
// - Primeira marcação NÃO prova titularidade nem prioridade: ela só abre a
//   bolinha amarela (aguardando confirmação no mapa oficial).
// - Cores: azul = disponível; amarelo = marcado no grupo aguardando
//   confirmação no mapa oficial; vermelho = confirmado no mapa oficial.
// - Reserva tem validade CONFIGURÁVEL (horas, dias ou até o fim do dia);
//   vencida sem cadastro/pagamento e SEM mapa novo posterior vira "reserva
//   vencida — a confirmar" (decisão humana, não libera sozinha).
// - CICLO DA RESERVA COM MAPA NOVO (regra do Rafael, 23/12/2026 16:20):
//   quando chega um mapa atualizado DEPOIS da marcação e o lote NÃO
//   aparece vendido nele, a reserva entra em "EM NEGOCIAÇÃO" (interro-
//   gação — "Em negociação, consultar o corretor") enquanto o prazo da
//   reserva corre; passado o prazo da reserva sem o mapa confirmar, a
//   reserva CAI e o lote volta a disponível (liberada pela regra do
//   prazo). O relógio é a VALIDADE DA RESERVA (expiraEm), não mais o
//   prazo de confirmação de 4h — esse continua valendo só pro ranking
//   e pro alerta de venda sem confirmação.
// - Ranking: só conta marcação CONFIRMADA no mapa oficial (vermelho) dentro
//   do prazo configurável (padrão 4h). Se nenhum mapa novo chegou, não pune.
//   Duplicidade só conta depois de resolvida, para quem ficar com o lote.
// ─────────────────────────────────────────────────────────────────────────────

export type TipoMovimentacao =
  | "marcacao" // reserva/marcação no grupo
  | "venda" // venda declarada no grupo
  | "cancelamento"
  | "liberacao"
  | "correcao"
  | "consulta"
  | "incompleta" // tem lote, mas falta informação para virar marcação
  | "outra"; // sem lote ou sem sentido comercial

export type Confianca = "alta" | "media" | "baixa";

export type EstadoMarcacao =
  | "aguardando_confirmacao"
  | "confirmada" // mapa oficial confirmou (vermelho)
  | "em_negociacao" // mapa novo chegou, o lote NÃO ficou vermelho e a
  // reserva ainda está dentro do prazo: interrogação — "Em negociação,
  // consultar o corretor" (regra de 23/12/2026 16:20)
  | "cancelada"
  | "liberada"
  | "corrigida" // substituída por uma correção posterior
  | "vencida_a_confirmar"
  | "lote_livre"; // o prazo da reserva passou e o lote NÃO ficou
  // vermelho: a marcação não se confirmou e o lote está livre de novo

/** Rótulo exato do estado "em negociação" (regra do Rafael, 23/12/2026). */
export const ROTULO_EM_NEGOCIACAO = "Em negociação — consultar o corretor";

export type TipoAlerta =
  | "duplicidade"
  | "lote_indisponivel_marcado"
  | "venda_sem_confirmacao_mapa"
  | "mapa_sem_marcacao"
  | "reserva_vencida"
  | "baixa_confianca"
  | "lote_livre";

export interface ConfigMonitoramento {
  /** Validade da reserva (marcação) antes de virar "vencida — a confirmar". */
  reservaValidade: { modo: "horas" | "dias" | "fim_do_dia"; valor: number };
  /** Prazo (horas) para a confirmação no mapa contar no ranking e para o
   *  alerta "venda no grupo mas o mapa segue disponível". Padrão do Rafael: 4. */
  prazoConfirmacaoHoras: number;
}

/**
 * RELÓGIO ÚNICO DA RESERVA (23/12/2026, decisão do Rafael: "tudo
 * nas 24h do Painel, configurável"). A fonte da verdade do prazo é
 * a configuração PERSISTIDA do Painel (`config.prazoReservaHoras`
 * do estado `monitoramentoPainel`, padrão 24h, editável pelo
 * admin): o servidor monta a config do motor a partir dela
 * (configMotorDoPainel em server/monitoramentoWebhook.ts) e o
 * gancho do Agente recebe o mesmo número. Este CONFIG_PADRAO é só
 * o FALLBACK honesto — o valor que vale quando nada foi salvo —
 * e por isso carrega as mesmas 24h, nunca um prazo paralelo.
 */
export const CONFIG_PADRAO: ConfigMonitoramento = {
  reservaValidade: { modo: "horas", valor: 24 },
  prazoConfirmacaoHoras: 4,
};

export const COR_BOLINHA = {
  azul: "#2563eb",
  amarelo: "#f59e0b",
  vermelho: "#dc2626",
} as const;
export type CorBolinha = keyof typeof COR_BOLINHA;

/** Ponto do mapa oficial (mesmo formato de mapaPontos / bolinhas.json). */
export interface PontoOficial {
  quadra: string;
  lote: string;
  status: string; // disponivel | reservado | indisponivel | vendido | bloqueado
  xPercent: number;
  yPercent: number;
}

export interface MensagemEntrada {
  /** ID único da mensagem no WhatsApp — nunca processar duas vezes. */
  id: string;
  grupoId: string;
  remetenteNome?: string;
  remetenteJid?: string;
  texto: string;
  dataHora: Date | string;
  /** ID da mensagem citada, quando esta é uma RESPOSTA (reply) a outra.
   *  Resposta citando uma mensagem que já virou marcação é a MESMA
   *  venda/marcação — não conta duas vezes (regra do comando do Rafael). */
  citadaId?: string;
  /** Mensagem apagada/revogada no grupo: é ignorada por completo. */
  apagada?: boolean;
}

export interface Marcacao {
  id: string; // = id da mensagem de origem
  mensagemId: string;
  grupoId: string;
  corretorNome: string;
  corretorJid?: string;
  clienteNome: string | null;
  quadra: string;
  lote: string;
  /** Chave normalizada "quadra-lote" com números sem zero à esquerda. */
  chave: string;
  tipo: "marcacao" | "venda";
  confianca: Confianca;
  /** Empreendimento resolvido da marcação (22/12/2026, grupo multi):
   *  no grupo de empreendimento único é o vínculo do grupo; no grupo
   *  MULTI é o nome identificado NA MENSAGEM. Sem ele, a marcação não
   *  sabe em qual mapa conferir. */
  empreendimento?: string;
  /** Quadra DEDUZIDA do cadastro (23/12/2026): a mensagem citou os
   *  lotes SEM a quadra, o empreendimento era certo e todos os lotes
   *  só existem numa quadra dele — a marcação nasce RESERVA
   *  (tipo "marcacao", amarela) aguardando o mapa oficial firmar,
   *  NUNCA venda. Sem este campo, a quadra veio escrita na mensagem. */
  quadraDeduzida?: boolean;
  /** Mensagem original, guardada como evidência. */
  textoOriginal: string;
  dataHora: Date;
  estado: EstadoMarcacao;
  /** Quando a reserva vence (só para tipo "marcacao"). */
  expiraEm: Date | null;
  /** Quando o mapa oficial confirmou (preenchido no cruzamento). */
  confirmadaEm: Date | null;
  /** Cadastro/pagamento localizado — reserva vencida com cadastro não alerta. */
  temCadastro: boolean;
  /** ID da marcação que esta correção substituiu, quando houver. */
  corrigeId?: string;
}

export interface AlertaGerado {
  tipo: TipoAlerta;
  chave: string;
  quadra: string;
  lote: string;
  /** Resumo neutro, em terceira pessoa (padrão aprovado pelo Rafael). */
  resumo: string;
  marcacaoIds: string[];
  /** Textos originais das mensagens envolvidas (prova). */
  evidencias: string[];
  criadoEm: Date;
}

export interface EstadoLote {
  chave: string;
  quadra: string;
  lote: string;
  statusMapa: string | null;
  corBolinha: CorBolinha;
  corHex: string;
  marcacoesAtivas: Marcacao[];
  /** Alguma marcação vigente do lote está "em negociação" (mapa novo
   *  sem o lote vendido + reserva dentro do prazo): a tela mostra a
   *  interrogação com ROTULO_EM_NEGOCIACAO. A bolinha segue amarela. */
  emNegociacao?: boolean;
}

// ── Normalização ────────────────────────────────────────────────────────────

export function normalizarTexto(texto: string): string {
  return (texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function chaveLote(quadra: string | number, lote: string | number): string {
  const q = parseInt(String(quadra), 10);
  const l = parseInt(String(lote), 10);
  return `${Number.isNaN(q) ? quadra : q}-${Number.isNaN(l) ? lote : l}`;
}

/** Vínculo especial de grupo (22/12/2026): o grupo é GERAL e carrega
 *  marcações de VÁRIOS empreendimentos — o empreendimento de cada
 *  marcação é identificado NA MENSAGEM. Mora no vínculo do grupo
 *  (mon_config) no lugar do nome de um empreendimento. */
export const VINCULO_MULTI = "__MULTI__";

/** Item da área de REVISÃO: mensagem com lote de um grupo MULTI cujo
 *  empreendimento NÃO foi identificado (ou ficou ambíguo). Nada é
 *  marcado — o item guarda o texto original pra classificação manual. */
export interface ItemRevisao {
  mensagemId: string;
  grupoId: string;
  remetenteNome?: string;
  textoOriginal: string;
  dataHora: Date;
  motivo:
    | "sem_empreendimento_identificado"
    | "empreendimento_ambiguo"
    | "quadra_ambigua"
    | "leitura_incerta"
    | "aviso_de_vendido"
    | "liberacao_sem_marcacao"
    | "lote_inexistente";
  /** No motivo ambíguo: os empreendimentos que casaram com o texto.
   *  Na quadra ambígua: as quadras candidatas ("Quadra 1", ...). */
  candidatos?: string[];
}

/** Contexto do grupo dono das mensagens (22/12/2026). Sem contexto,
 *  o motor se comporta como sempre (grupo comum). */
export interface ContextoGrupoMotor {
  modo: "unico" | "multi";
  /** Modo único: empreendimento do grupo (etiqueta as marcações). */
  empreendimento?: string;
  /** Modo multi: nomes conhecidos pra identificar na mensagem. */
  empreendimentosConhecidos?: string[];
  /** Todos os nomes do sistema, sem a trava do grupo: mensagem que cita
   *  outro empreendimento NUNCA é tratada como se não citasse nenhum. */
  todosEmpreendimentos?: string[];
  /** Lotes do CADASTRO por empreendimento (23/12/2026): nome do
   *  empreendimento → pontos {quadra, lote} (mapaPontos + lotesInfo).
   *  Alimenta a DEDUÇÃO de quadra: marcação que cita os lotes SEM a
   *  quadra só vira reserva se todos os lotes existirem numa quadra
   *  só daquele empreendimento; em mais de uma → Revisão. */
  lotesPorEmpreendimento?: Record<
    string,
    Array<{ quadra: string; lote: string }>
  >;
}

/** Distância de edição (Levenshtein) — tolerância a erro de digitação
 *  na identificação do empreendimento ("pais" → PAES). */
function distanciaEdicao(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return 99;
  let anterior: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const atual: number[] = [i];
    for (let j = 1; j <= lb; j++) {
      atual[j] = Math.min(
        anterior[j] + 1,
        atual[j - 1] + 1,
        anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    anterior = atual;
  }
  return anterior[lb];
}

const PALAVRAS_LIGACAO_EMP = new Set(["DE", "DO", "DA", "DOS", "DAS", "E"]);

/** Palavras significativas de um nome de empreendimento: fora as de
 *  ligação; valem palavras com 3+ letras e os números ("2" da etapa). */
function palavrasSignificativas(nomeNormalizado: string): string[] {
  return nomeNormalizado
    .split(" ")
    .filter((p) => p && !PALAVRAS_LIGACAO_EMP.has(p) && (p.length >= 3 || /^\d+$/.test(p)));
}

function palavraCasa(palavraTexto: string, alvo: string): boolean {
  if (palavraTexto === alvo) return true;
  // Número de etapa não tem tolerância: "2" não é "3".
  if (/^\d+$/.test(alvo) || /^\d+$/.test(palavraTexto)) return false;
  return alvo.length >= 4 && distanciaEdicao(palavraTexto, alvo) <= 1;
}

export type IdentificacaoEmpreendimento =
  | { nome: string }
  | { ambiguo: string[] }
  | null;

/**
 * Identifica o empreendimento citado numa mensagem (grupo MULTI).
 * Casa quando: (a) TODAS as palavras significativas do nome aparecem
 * no texto; ou (b) UMA palavra DISTINTIVA aparece — palavra que só
 * existe naquele empreendimento entre os conhecidos ("paes"/"pais"
 * → PAES DE CARVALHO; "mararu" sozinho NÃO identifica, porque mora
 * em vários). Tolerância de 1 erro de digitação em palavras de 4+
 * letras. Casando mais de um, vale o de nome mais específico (o
 * conjunto de palavras contém o do outro: "MARARU VILLE 2" sobre
 * "MARARU VILLE"); sem um único mais específico → ambíguo (nunca
 * chutar). Sem casamento → null.
 */
export function identificarEmpreendimentoNoTexto(
  texto: string,
  empreendimentos: string[],
  opcoes?: { distintivaExata?: boolean }
): IdentificacaoEmpreendimento {
  const nomes = [...new Set((empreendimentos || []).filter(Boolean))];
  if (nomes.length === 0) return null;
  const textoNorm = normalizarTexto(texto);
  const palavrasTexto = textoNorm.split(" ").filter(Boolean);

  const infos = nomes.map((nome) => {
    const sig = palavrasSignificativas(normalizarTexto(nome));
    return { nome, sig };
  });
  // Palavra distintiva: aparece nas significativas de UM só nome.
  const contagem = new Map<string, number>();
  for (const info of infos) {
    for (const p of new Set(info.sig)) contagem.set(p, (contagem.get(p) || 0) + 1);
  }

  const presentes = (alvo: string) => palavrasTexto.some((pt) => palavraCasa(pt, alvo));
  const casados: { nome: string; sig: string[] }[] = [];
  for (const info of infos) {
    if (info.sig.length === 0) continue;
    const todas = info.sig.every(presentes);
    // distintivaExata (nome de ARQUIVO): a palavra distintiva
    // precisa estar escrita IGUAL — com a tolerância de 1 erro,
    // "BELA" (de Bela Vista) casava com "BELO", a distintiva de
    // "Porto Belo", e o arquivo da Bela Vista ficava ambíguo.
    // No caminho de TODAS as palavras a tolerância continua
    // (é ela que casa "sao_bras" com "São Braz").
    // DÍGITO SOZINHO NÃO É DISTINTIVA (correção 23/12/2026):
    // o "1" de "mararu_1_etapa" casava com o "1" de "Céu Azul 1"
    // (único nome com esse dígito) e o mapa do Mararu virava
    // Céu Azul 1. Número de etapa só vale junto do nome inteiro
    // (caminho de TODAS as palavras: "ceu_azul_1" segue casando).
    const distintiva = info.sig.some(
      (p) =>
        !/^\d+$/.test(p) &&
        // "Bom dia" não é o Bom Sossego (caso real, 26/12/2026).
        !/^(BOM|BOA|BONS|BOAS)$/.test(p) &&
        contagem.get(p) === 1 &&
        (opcoes?.distintivaExata ? palavrasTexto.includes(p) : presentes(p))
    );
    if (todas || distintiva) casados.push(info);
  }
  if (casados.length === 0) return null;
  if (casados.length === 1) return { nome: casados[0].nome };
  // Mais específico: o conjunto de palavras contém o de TODOS os
  // outros casados (e é estritamente maior que pelo menos um).
  const maior = casados.find(
    (c) =>
      casados.every(
        (o) => o === c || o.sig.every((p) => c.sig.includes(p))
      ) && casados.some((o) => o !== c && o.sig.length < c.sig.length)
  );
  if (maior) return { nome: maior.nome };
  return { ambiguo: casados.map((c) => c.nome) };
}

/** ── Identificação de mapa pelo NOME DO ARQUIVO (23/12/2026) ──
 *  Os mapas chegam nos grupos como PDF com o empreendimento no
 *  nome ("bela_vista_do_mararu_mapa_lotes_22-12-2026_16h41.pdf").
 *  Limpa o nome (extensão fora, separadores viram espaço) e roda
 *  a MESMA identificação das mensagens MULTI: o casamento é
 *  pelas palavras significativas do nome do empreendimento.
 *
 *  CORREÇÃO 23/12/2026 (cadastro completo): com a lista vinda do
 *  CADASTRO inteiro, os tokens genéricos do nome do arquivo
 *  passaram a atrapalhar — "LOTES" (que vem em TODO mapa) casa
 *  por tolerância de 1 erro com "LOTUS" e fazia "Flor de Lótus"
 *  casar com todos os arquivos, deixando tudo ambíguo. Os
 *  tokens genéricos (os mesmos da assinatura de aprendizado,
 *  MENOS NOVO/NOVA — que são palavra de nome de verdade:
 *  "Nova Canaã", "Campo Novo") saem do texto ANTES de
 *  identificar. */
export function identificarEmpreendimentoNoNomeArquivo(
  nomeArquivo: string,
  empreendimentos: string[]
): IdentificacaoEmpreendimento {
  const limpo = (nomeArquivo || "")
    .replace(/\.pdf$/i, "")
    .replace(/[_\-.]+/g, " ");
  const semGenericos = normalizarTexto(limpo)
    .split(" ")
    .filter(
      (t) =>
        t &&
        (!TOKENS_GENERICOS_ARQUIVO.has(t) || t === "NOVO" || t === "NOVA")
    )
    .join(" ");
  return identificarEmpreendimentoNoTexto(semGenericos, empreendimentos, {
    distintivaExata: true,
  });
}

/** TRAVA POR GRUPO (23/12/2026): restringe os candidatos da
 *  identificação aos empreendimentos daquele grupo — os que o
 *  sistema já conhece do grupo pelos mapas postados nele (e pela
 *  identificação manual na fila). Caso real: no Realiza Monte
 *  Alegre só existem Jussaramia e Chácara Cumaru, mas a palavra
 *  "Cumaru" sozinha casava com o cadastro antigo "Cumaru", de
 *  Santarém, porque contra o cadastro INTEIRO ela é o nome exato
 *  dele — e "Chácara Cumaru" exigia o "Chácara" junto. Com os
 *  candidatos restritos ao grupo, "CUMARU" vira palavra DISTINTIVA
 *  da Chácara Cumaru (é o único nome do grupo que a contém) e a
 *  identificação acerta. Grupo sem empreendimento conhecido
 *  (lista vazia) → devolve os candidatos intactos (busca geral de
 *  sempre). A grafia devolvida é a do CADASTRO (a lista principal);
 *  se nenhum nome do grupo estiver nela (grafia aprendida à mão),
 *  vale a lista do grupo como veio. */
export function restringirAosDoGrupo(
  candidatos: string[],
  doGrupo: string[]
): string[] {
  const grupo = [...new Set((doGrupo || []).filter(Boolean))];
  if (grupo.length === 0) return candidatos;
  const alvo = new Set(grupo.map((n) => normalizarTexto(n)));
  const filtrados = (candidatos || []).filter((n) =>
    alvo.has(normalizarTexto(n))
  );
  return filtrados.length ? filtrados : grupo;
}

const TOKENS_GENERICOS_ARQUIVO = new Set([
  "MAPA",
  "LOTES",
  "LOTE",
  "PLANTA",
  "PDF",
  "ATUALIZADO",
  "ATUALIZADA",
  "VERSAO",
  "FINAL",
  "NOVO",
  "NOVA",
  "CORRIGIDO",
  "CORRIGIDA",
]);

/** Assinatura estável do nome de um arquivo de mapa: a parte do
 *  nome ANTES da data/hora (os arquivos da Realiza terminam em
 *  "_DD-MM-AAAA_HHhMM"), sem os tokens genéricos. É a chave do
 *  APRENDIZADO: quando o Rafael diz de qual empreendimento é um
 *  arquivo, a assinatura fica gravada e o próximo arquivo com a
 *  mesma assinatura é identificado sozinho. */
export function assinaturaNomeArquivoMapa(nomeArquivo: string): string {
  const limpo = (nomeArquivo || "")
    .replace(/\.pdf$/i, "")
    .replace(/[_\-.]+/g, " ");
  const tokens = normalizarTexto(limpo).split(" ").filter(Boolean);
  const parteNome: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const prox = tokens[i + 1] || "";
    const ehComecoDeData =
      (/^\d{1,2}$/.test(t) && /^\d{1,2}$/.test(prox)) ||
      /^\d{4}$/.test(t) ||
      /^\d{1,2}H\d{2}$/.test(t) ||
      /^\d{1,2}:\d{2}$/.test(t);
    if (ehComecoDeData) break;
    parteNome.push(t);
  }
  return parteNome
    .filter((t) => !TOKENS_GENERICOS_ARQUIVO.has(t))
    .join(" ")
    .trim();
}

function horaCurta(d: Date): string {
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}h${m}`;
}

function dataCurta(d: Date): string {
  return `${d.getDate()}/${d.getMonth() + 1} às ${horaCurta(d)}`;
}

function intervaloTexto(a: Date, b: Date): string {
  const min = Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
  if (min < 60) return `${min} minuto${min === 1 ? "" : "s"} depois`;
  const horas = Math.floor(min / 60);
  const resto = min % 60;
  if (horas < 24) {
    return resto > 0
      ? `${horas} hora${horas === 1 ? "" : "s"} e ${resto} minuto${resto === 1 ? "" : "s"} depois`
      : `${horas} hora${horas === 1 ? "" : "s"} depois`;
  }
  const dias = Math.floor(horas / 24);
  return `${dias} dia${dias === 1 ? "" : "s"} depois`;
}

// ── Extração de quadra/lote ─────────────────────────────────────────────────

export function extrairQuadraLote(
  texto: string
): { quadra: string; lote: string } | null {
  const t = normalizarTexto(texto);
  const padroes: RegExp[] = [
    /QUADRA\s*(\d{1,3})\s*[,;]?\s*LOTE\s*(\d{1,3})/,
    /\bQD\.?\s*(\d{1,3})\s*[,;]?\s*LT\.?\s*(\d{1,3})/,
    /\bQ\.?\s*(\d{1,3})\s*[,;]?\s*L\.?\s*(\d{1,3})\b/,
  ];
  for (const re of padroes) {
    const m = t.match(re);
    if (m) return { quadra: m[1], lote: m[2] };
  }
  // Ordem invertida: "LOTE 06 QUADRA 15" / "LOTE 06 DA QUADRA 15".
  const inv = t.match(/LOTE\s*(\d{1,3})\s*(?:DA\s+)?QUADRA\s*(\d{1,3})/);
  if (inv) return { quadra: inv[2], lote: inv[1] };
  return null;
}

// ── Leitor geral de lote/quadra (25/12/2026) ────────────────────────────────
const NUM_LOTE =
  "\\d{1,3}(?![\\d\\u00AA\\u00BA\\u00B0]|\\.\\d|\\s*(?:X\\s*\\d|X\\b|M2|MIL\\b|REAIS|PARCELA|ETAPA|HORAS?\\b))";
const SEP_LOTE = "(?:\\s*(?:,|/|;|&)\\s*(?:E\\s+)?|\\s+(?:E|AO?|ATE)\\s+|\\s*-\\s*|\\s+)";
const LISTA_LOTE = `${NUM_LOTE}(?:${SEP_LOTE}${NUM_LOTE})*`;
const RE_QUADRA_GERAL =
  /\b(?:QUADRAS?|QDRA|QUADA)\s*(?:N[O\u00BA\u00B0]?\.?\s*)?[:.]?\s*(\d{1,3}|[A-Z])\b|\bQD?\.?\s*:?\s*(\d{1,3})\b|\bQ\.?\s?([A-Z])\b/g;

/** "1,2 e 5" → [1,2,5]; "1 a 4" → [1,2,3,4]. null = não dá pra saber. */
function abrirListaDeLotes(lista: string): string[] | null {
  const partes = lista.match(/\d{1,3}|-|\b(?:A|AO|ATE)\b/g) || [];
  const saida: number[] = [];
  const grafia = new Map<number, string>();
  let faixa: "" | "faixa" | "traco" = "";
  for (const p of partes) {
    if (p === "-") {
      faixa = "traco";
      continue;
    }
    if (!/^\d/.test(p)) {
      faixa = "faixa";
      continue;
    }
    const n = parseInt(p, 10);
    if (!grafia.has(n)) grafia.set(n, p);
    if (faixa && saida.length) {
      const ini = saida[saida.length - 1];
      // "3-6" pode ser lista ou faixa: só vale quando é o seguinte.
      if (faixa === "traco" && Math.abs(n - ini) !== 1) return null;
      if (Math.abs(n - ini) > 30) return null;
      const passo = n >= ini ? 1 : -1;
      for (let i = ini + passo; i !== n; i += passo) saida.push(i);
    }
    faixa = "";
    saida.push(n);
  }
  return [...new Set(saida)].filter((n) => n > 0).map((n) => grafia.get(n) || String(n));
}

const UNIDADES = "UMA?|DOIS|DUAS|TRES|QUATRO|CINCO|SEIS|SETE|OITO|NOVE";
const VALOR_EXTENSO: Record<string, number> = {
  UM: 1, UMA: 1, DOIS: 2, DUAS: 2, TRES: 3, QUATRO: 4, CINCO: 5, SEIS: 6, SETE: 7, OITO: 8, NOVE: 9,
  DEZ: 10, ONZE: 11, DOZE: 12, TREZE: 13, QUATORZE: 14, CATORZE: 14, QUINZE: 15, DEZESSEIS: 16,
  DEZESSETE: 17, DEZOITO: 18, DEZENOVE: 19, VINTE: 20, TRINTA: 30, QUARENTA: 40, CINQUENTA: 50,
  SESSENTA: 60, SETENTA: 70, OITENTA: 80, NOVENTA: 90,
};
const PALAVRA_NUMERO = `(?:(?:VINTE|TRINTA|QUARENTA|CINQUENTA|SESSENTA|SETENTA|OITENTA|NOVENTA)(?:\\s+E\\s+(?:${UNIDADES}))?|DEZ|ONZE|DOZE|TREZE|QUATORZE|CATORZE|QUINZE|DEZESSEIS|DEZESSETE|DEZOITO|DEZENOVE|${UNIDADES})\\b`;
const RE_LISTA_EXTENSO = new RegExp(
  `\\b(LOTES?|QUADRAS?)\\s+((?:${PALAVRA_NUMERO}|\\d{1,3}\\b)(?:(?:\\s*[,/]\\s*|\\s+(?:E|A|AO|ATE)\\s+)(?:${PALAVRA_NUMERO}|\\d{1,3}\\b))*)`, "g");

/** "LOTE VINTE E CINCO QUADRA DOIS" → "LOTE 25 QUADRA 2". Só mexe no
 *  número logo depois de LOTE ou QUADRA. */
function numerosPorExtenso(t: string): string {
  return t.replace(RE_LISTA_EXTENSO, (_m, p, lista: string) =>
    `${p} ${lista.replace(new RegExp(`\\b${PALAVRA_NUMERO}`, "g"), (w) =>
      String(w.split(/\s+E\s+/).reduce((soma, x) => soma + (VALOR_EXTENSO[x.trim()] || 0), 0)))}`
  );
}

/** "QUADRA 2/3": duas quadras juntas. Não dá pra saber de qual é cada
 *  lote → conferência, nunca só a primeira. */
const RE_DUAS_QUADRAS = new RegExp(
  `\\b(?:QUADRAS?|QD?)\\.?\\s*\\d{1,3}\\s*(?:/|,|&|\\s+E\\s+|\\s+OU\\s+)\\s*${NUM_LOTE}(?!\\s*(?:DA\\s+)?(?:QUADRA|Q)\\b)`);

function lerLotesEQuadras(texto: string): {
  itens: { quadra: string; lote: string }[];
  incerto: boolean;
} {
  const nada = { itens: [], incerto: false };
  let t = numerosPorExtenso(texto);
  // "Vendi 10 da 2": lote 10 da quadra 2.
  if (t.length <= 80 && !/LOTE|QUADRA/.test(t) && temPalavraDeVenda(t)) {
    t = t.replace(new RegExp(`(^|[^\\w$.,/])(${LISTA_LOTE})\\s+DA\\s+(\\d{1,2})(?![\\d\\u00AA\\u00BA\\u00B0/]|\\s*(?:PARCELA|ETAPA|X\\b|H\\b))`), "$1LOTE $2 QUADRA $3");
  }
  if (/\b(?:LOTES?|LTS?|L)\b/.test(t) && RE_DUAS_QUADRAS.test(t)) return { itens: [], incerto: true };
  const quadras = [...t.matchAll(RE_QUADRA_GERAL)].map((m) => ({
    ini: m.index!,
    fim: m.index! + m[0].length,
    quadra: m[1] || m[2] || m[3],
  }));
  if (quadras.length === 0) return nada;
  // Apaga as quadras do texto (mesmo tamanho) pra um número de quadra
  // nunca ser lido como lote.
  let limpo = t;
  for (const q of quadras) {
    limpo = limpo.slice(0, q.ini) + "#".repeat(q.fim - q.ini) + limpo.slice(q.fim);
  }
  let listas = [
    ...limpo.matchAll(
      new RegExp(`\\b(?:LOTES?|LTS?|LOTS?)\\b\\.?\\s*(?:N[O\u00BA\u00B0]?\\.?\\s*)?:?\\s*(?:DO\\s+)?(${LISTA_LOTE})`, "g")
    ),
    ...limpo.matchAll(new RegExp(`\\b(?:LT|L)\\.?\\s?(${NUM_LOTE})`, "g")),
  ].map((m) => ({ ini: m.index!, fim: m.index! + m[0].length, bruto: m[1] }));
  listas = listas
    .filter(
      (l, i) => !listas.some((o, j) => j < i && l.ini >= o.ini && l.ini < o.fim)
    )
    .sort((a, b) => a.ini - b.ini);
  if (listas.length === 0) {
    // Sem a palavra LOTE: só a lista colada na quadra ("20, 29 quadra
    // 37" / "Quadra 36 8,9,10"). Dos dois lados = incerto.
    if (quadras.length !== 1) return { itens: [], incerto: quadras.length > 1 && /\d/.test(limpo) };
    const q = quadras[0];
    const antes = limpo
      .slice(0, q.ini)
      .match(new RegExp(`(?:^|[^\\w$.,/])(${LISTA_LOTE})\\s*[,;:.-]?\\s*(?:DA\\s+)?$`));
    const depois = limpo
      .slice(q.fim)
      .match(new RegExp(`^\\s*[,;:.-]?\\s*(${LISTA_LOTE})`));
    if (antes && depois) return { itens: [], incerto: true };
    const achado = antes || depois;
    if (!achado) return nada;
    listas = [{ ini: 0, fim: 0, bruto: achado[1] }];
  }
  const itens: { quadra: string; lote: string }[] = [];
  const por = (quadra: string, bruto: string): boolean => {
    const lotes = abrirListaDeLotes(bruto);
    if (!lotes) return false;
    for (const lote of lotes) {
      if (!itens.some((i) => i.quadra === quadra && i.lote === lote)) {
        itens.push({ quadra, lote });
      }
    }
    return true;
  };
  const quadrasUnicas = quadras
    .map((q) => q.quadra)
    .filter((q, i, a) => a.findIndex((o) => parteComparavel(o) === parteComparavel(q)) === i);
  if (quadrasUnicas.length === 1) {
    for (const l of listas) if (!por(quadrasUnicas[0], l.bruto)) return { itens: [], incerto: true };
    return { itens, incerto: false };
  }
  // Várias quadras: só quando lote e quadra se alternam, um pra um.
  const ordem = [
    ...quadras.map((q) => ({ t: "Q", ini: q.ini })),
    ...listas.map((l) => ({ t: "L", ini: l.ini })),
  ].sort((a, b) => a.ini - b.ini).map((x) => x.t).join("");
  if (!/^(?:(?:QL)+|(?:LQ)+)$/.test(ordem)) return { itens: [], incerto: true };
  for (let i = 0; i < listas.length; i++) {
    if (!por(quadras[i].quadra, listas[i].bruto)) return { itens: [], incerto: true };
  }
  return { itens, incerto: false };
}

/** O texto fala em marcar/vender um lote numerado, mas a leitura não
 *  é segura → conferência, nunca marcação. */
export function leituraIncerta(texto: string): boolean {
  const t = normalizarTexto(texto);
  if (t.length > 200) return false;
  return lerLotesEQuadras(t).incerto && temPalavraDeVenda(t);
}

/** "VENDIDO" e os erros comuns de digitação ("venddio", "vendio"). */
export function temPalavraDeVenda(t: string): boolean {
  if (/VENDID|\bVENDI\b|\bVENDEMOS\b|VENDA FECHADA|FECHOU|COMPROU|CADASTRO (ENVIADO|FEITO|PRONTO)/.test(t)) return true;
  return t.split(/[^A-Z]+/).some(
    (p) =>
      p.length >= 6 &&
      p.length <= 9 &&
      p.startsWith("VEN") &&
      !/^VEND(E|IA|A)/.test(p) &&
      (distanciaEdicao(p, "VENDIDO") <= 2 || distanciaEdicao(p, "VENDIDOS") <= 2)
  );
}

const RE_LIBERACAO =
  /LIBERAD|LIBEREI|LIBERA\b|DISPONIVEL (NOVAMENTE|DE NOVO|(PARA|PRA) VENDA)|VOLTOU PARA (O MAPA|VENDA)|LIVRES? (PARA|PRA|P\/?) ?VENDA|(ESTA|TA|FICOU) LIVRE\b/;

/**
 * Extrai TODOS os lotes citados na mensagem (uma mensagem pode marcar
 * vários lotes de uma vez). Formatos:
 * - os clássicos de extrairQuadraLote ("Q15 L06", "QUADRA 15 LOTE 06"...);
 * - "Lote 4/5 Quadra 34" → quadra 34, lotes 4 e 5 (vários lotes, 1 quadra);
 * - "Lote 09, 10 Quadra 03" → quadra 03, lotes 9 e 10 (lista por vírgula,
 *   com "e" opcional antes do último: "Lotes 09, 10 e 11 Quadra 03");
 * - formato QUADRA-LOTE solto: "34-4", "34-5" (todos os pares do texto).
 * O formato QUADRA-LOTE solto só é tentado quando nenhum padrão explícito
 * QUADRA/LOTE aparece — é a convenção dos grupos ("Lote 4/5 Quadra 34"
 * equivale a 34-4 e 34-5).
 */
export function extrairLotes(
  texto: string
): { quadra: string; lote: string }[] {
  const t = normalizarTexto(texto);

  // Leitor geral (25/12/2026): lote/quadra em qualquer ordem ou linha,
  // listas por vírgula, barra, "e" ou espaço, faixas ("1 a 6"), "Q 10",
  // quadra em letra. Só quando ele não acha nada valem os antigos.
  const geral = lerLotesEQuadras(t);
  if (geral.incerto) return [];
  if (geral.itens.length > 0) return geral.itens;

  // Vários lotes de uma quadra: "LOTE 4/5 QUADRA 34" / "LOTES 4/5/6 QUADRA 34".
  const multi = t.match(
    /LOTES?\s+(\d{1,3}(?:\s*\/\s*\d{1,3})+)\s+(?:DA\s+)?QUADRA\s+(\d{1,3})/
  );
  if (multi) {
    return multi[1]
      .split("/")
      .map((l) => ({ quadra: multi[2], lote: l.trim() }));
  }

  // Vários lotes de uma quadra separados por VÍRGULA (e "e" antes do
  // último): "LOTE 09, 10 QUADRA 03" / "LOTES 09, 10 E 11 QUADRA 03" /
  // "LOTE 09 E 10 QUADRA 03" (23/12/2026 — as marcações reais do
  // Realiza Monte Alegre das 08:59 e 09:00 caíram como sem_marcacao
  // porque só a barra "/" era aceita como separador de lista; o
  // padrão exige 2+ números, então o lote único segue intocado).
  const multiVirgula = t.match(
    /LOTES?\s+(\d{1,3}(?:\s*,\s*\d{1,3})+(?:\s*,?\s+E\s+\d{1,3})?|\d{1,3}\s+E\s+\d{1,3})\s+(?:DA\s+)?QUADRA\s+(\d{1,3})/
  );
  if (multiVirgula) {
    return multiVirgula[1]
      .split(/\s*,\s*|\s+E\s+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => ({ quadra: multiVirgula[2], lote: l }));
  }

  const unico = extrairQuadraLote(texto);
  if (unico) return [unico];

  // QUADRA-LOTE solto: todos os pares "34-4" do texto, sem repetir.
  const pares = [...t.matchAll(/\b(\d{1,3})-(\d{1,3})\b/g)];
  const vistos = new Set<string>();
  const saida: { quadra: string; lote: string }[] = [];
  for (const p of pares) {
    const k = `${p[1]}-${p[2]}`;
    if (!vistos.has(k)) {
      vistos.add(k);
      saida.push({ quadra: p[1], lote: p[2] });
    }
  }
  return saida;
}

/**
 * Lotes citados SEM quadra (23/12/2026): "LOTE 60, 59, 58, 57",
 * "LOTE 09 E 10", "LOTES 4/5", "LOTE 23". Só é chamada quando
 * extrairLotes NÃO achou nenhum padrão com quadra — quem tem quadra
 * segue o caminho de sempre. Devolve os números na ordem do texto,
 * sem repetir. É a matéria-prima da dedução de quadra: sozinha, ela
 * NÃO marca nada (sem empreendimento certo + quadra única no
 * cadastro, a mensagem vai pra Revisão ou segue sem marcação).
 */
export function extrairLotesSemQuadra(texto: string): string[] {
  const t = normalizarTexto(texto);
  const m = t.match(
    /\bLOTES?\s+(\d{1,3}(?:\s*[,/]\s*\d{1,3})*(?:\s*,?\s+E\s+\d{1,3})?)/
  );
  if (!m) return [];
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const parte of m[1].split(/\s*[,/]\s*|\s+E\s+/)) {
    const n = parte.trim();
    if (!n || vistos.has(n)) continue;
    vistos.add(n);
    saida.push(n);
    if (saida.length >= 20) break;
  }
  return saida;
}

/**
 * EXPANSÃO DOS LOTES DE UMA MENSAGEM JÁ CLASSIFICADA (reconciliação
 * 23/12/2026): o `resultado` gravado em mon_mensagens guarda só a
 * chave do PRIMEIRO lote ("2-56"), mas a mensagem pode marcar
 * vários ("Lote 56, 55, 54, 53 / Quadra 02"). Quem lê o resultado
 * (GET /painel, derivação pras mon_*) precisa dos lotes TODOS —
 * senão a página conta mensagens onde o Rafael conta lotes.
 *
 * Reconstrói os itens a partir do texto com os MESMOS extratores
 * da classificação (extrairLotes; sem quadra no texto, os lotes de
 * extrairLotesSemQuadra entram na quadra da chave principal — é o
 * caso da quadra deduzida). TRAVA DE FÉ: o primeiro item extraído
 * TEM que ser a chave principal gravada; se o extrator divergir
 * dela, devolve só a principal — a classificação gravada é a
 * verdade, a expansão nunca inventa lote que ela não marcou.
 * Sem repetição de chave dentro da mesma mensagem.
 */
export function expandirItensDaMarcacao(
  texto: string,
  chavePrincipal: string,
  /** Lista gravada pela classificação (25/12/2026): quando existe, ela
   *  manda — já vem sem os lotes que não existem no mapa. */
  lotesGravados?: unknown
): Array<{ quadra: string; lote: string; chave: string }> {
  if (Array.isArray(lotesGravados) && lotesGravados.length) {
    return [...new Set(lotesGravados.map(String))].flatMap((chave) => {
      const i = chave.indexOf("-");
      return i > 0 && i < chave.length - 1
        ? [{ quadra: chave.slice(0, i), lote: chave.slice(i + 1), chave }]
        : [];
    });
  }
  const corte = (chavePrincipal || "").indexOf("-");
  if (corte <= 0) return [];
  const quadraPrincipal = chavePrincipal.slice(0, corte).trim();
  const lotePrincipal = chavePrincipal.slice(corte + 1).trim();
  if (!quadraPrincipal || !lotePrincipal) return [];
  const principal = {
    quadra: quadraPrincipal,
    lote: lotePrincipal,
    chave: chaveLote(quadraPrincipal, lotePrincipal),
  };
  let brutos = extrairLotes(texto || "");
  if (brutos.length === 0) {
    brutos = extrairLotesSemQuadra(texto || "").map((l) => ({
      quadra: quadraPrincipal,
      lote: l,
    }));
  }
  const itens: Array<{ quadra: string; lote: string; chave: string }> = [];
  const vistos = new Set<string>();
  for (const b of brutos) {
    const chave = chaveLote(b.quadra, b.lote);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const [q, l] = chave.split("-");
    itens.push({ quadra: q, lote: l, chave });
  }
  if (itens.length === 0 || itens[0].chave !== principal.chave) {
    return [principal];
  }
  return itens;
}

/** Parte comparável de quadra/lote: número sem zero à esquerda;
 *  texto (quadra em letra) em maiúsculas. Mesmo critério de
 *  chaveLote, separado por parte. */
function parteComparavel(v: string | number): string {
  const s = String(v ?? "").trim();
  return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s.toUpperCase();
}

export type DeducaoQuadra =
  | { quadra: string }
  | { ambiguas: string[] }
  | null;

/**
 * DEDUÇÃO DE QUADRA (23/12/2026): dados os lotes citados sem quadra
 * e os pontos do cadastro de UM empreendimento, decide:
 *  - todos os lotes existem em UMA ÚNICA quadra → { quadra } (a
 *    grafia devolvida é a do cadastro);
 *  - os lotes se espalham por mais de uma quadra, ou algum lote não
 *    consta no cadastro → { ambiguas } com as quadras candidatas
 *    (a mensagem vai pra Revisão — NUNCA chutar);
 *  - sem pontos do cadastro → null (nada a deduzir).
 */
export function deduzirQuadraUnica(
  lotes: string[],
  pontos: Array<{ quadra: string; lote: string }> | undefined
): DeducaoQuadra {
  if (!pontos || pontos.length === 0 || lotes.length === 0) return null;
  // quadra comparável → grafia original do cadastro
  const grafia = new Map<string, string>();
  const quadrasPorLote = new Map<string, Set<string>>();
  for (const p of pontos) {
    const qc = parteComparavel(p.quadra);
    if (!grafia.has(qc)) grafia.set(qc, String(p.quadra));
    const lc = parteComparavel(p.lote);
    const set = quadrasPorLote.get(lc) ?? new Set<string>();
    set.add(qc);
    quadrasPorLote.set(lc, set);
  }
  let intersecao: Set<string> | null = null;
  const candidatas = new Set<string>();
  for (const lote of lotes) {
    const qs = quadrasPorLote.get(parteComparavel(lote));
    if (!qs) return { ambiguas: [] };
    for (const q of qs) candidatas.add(q);
    intersecao =
      intersecao === null
        ? new Set(qs)
        : new Set([...intersecao].filter((q) => qs.has(q)));
    if (intersecao.size === 0) break;
  }
  if (intersecao && intersecao.size === 1) {
    const [unica] = [...intersecao];
    return { quadra: grafia.get(unica) ?? unica };
  }
  return {
    ambiguas: [...candidatas]
      .map((q) => grafia.get(q) ?? q)
      .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })),
  };
}

/** Pontos do cadastro de um empreendimento no contexto do motor
 *  (a chave do mapa é o nome do cadastro; a busca tolera grafia). */
function pontosDoEmpreendimento(
  contexto: ContextoGrupoMotor | undefined,
  empreendimento: string | undefined
): Array<{ quadra: string; lote: string }> | undefined {
  const mapa = contexto?.lotesPorEmpreendimento;
  if (!mapa || !empreendimento) return undefined;
  if (mapa[empreendimento]) return mapa[empreendimento];
  const alvo = normalizarTexto(empreendimento);
  for (const [nome, pontos] of Object.entries(mapa)) {
    if (normalizarTexto(nome) === alvo) return pontos;
  }
  return undefined;
}

// ── Extração do cliente ─────────────────────────────────────────────────────

const CLIENTE_BLOQUEADOS = new Set([
  "MIM", "HOJE", "AMANHA", "ONTEM", "FAVOR", "CLIENTE", "GRUPO", "MAPA",
  "ELE", "ELA", "ISSO", "ESSE", "ESSA", "AQUI", "AGORA", "DEPOIS",
  "LOTE", "QUADRA", "CEDO", "TARDE", "NOITE", "POR",
]);

function capitalizarNome(bruto: string): string {
  return bruto
    .toLowerCase()
    .replace(/(^|\s)([a-zà-ú])/g, (_s, ini: string, ch: string) => ini + ch.toUpperCase());
}

function limparNomeCapturado(bruto: string): string | null {
  // Corta o nome na primeira palavra bloqueada (ex.: "CARLOS HOJE CEDO").
  const palavras = bruto.split(" ").filter(Boolean);
  const uteis: string[] = [];
  for (const p of palavras) {
    if (CLIENTE_BLOQUEADOS.has(p)) {
      if (uteis.length === 0) return null;
      break;
    }
    uteis.push(p);
  }
  if (uteis.length === 0) return null;
  return capitalizarNome(uteis.join(" "));
}

export function extrairCliente(texto: string): string | null {
  const original = (texto || "").replace(/\s+/g, " ").trim();

  // 1) Rótulo explícito: "Cliente: Carlos Silva".
  const mRotulo = original.match(
    /(?:cliente|comprador|nome)\s*[:\-]\s*([A-ZÀ-Ú][a-zà-ú]+(?:\s+(?:de\s+|da\s+|do\s+)?[A-ZÀ-Ú][a-zà-ú]+){0,2})/i
  );
  if (mRotulo) {
    const nome = limparNomeCapturado(normalizarTexto(mRotulo[1]));
    if (nome) return nome;
  }

  // 2) "para (o/a) (cliente) Nome" sobre o texto normalizado (maiúsculas,
  //    sem acento), exigindo palavras de 2+ letras para não capturar o "Q"
  //    de "Q16" nem pedaços da frase seguinte.
  const t = normalizarTexto(original);
  const mPara = t.match(
    /PARA\s+(?:O\s+|A\s+)?(?:CLIENTE\s+)?([A-Z]{2,}(?:\s+(?:DE\s+|DA\s+|DO\s+|DOS\s+|DAS\s+)?[A-Z]{2,}){0,2})/
  );
  if (mPara) {
    const nome = limparNomeCapturado(mPara[1]);
    if (nome) return nome;
  }
  return null;
}

// ── Classificação do tipo de movimentação ───────────────────────────────────

export interface Classificacao {
  tipo: TipoMovimentacao;
  confianca: Confianca;
  /** Primeiro lote citado (compatibilidade); a lista completa vai em `lotes`. */
  quadra: string | null;
  lote: string | null;
  /** Todos os lotes citados na mensagem (pode ser mais de um). */
  lotes: { quadra: string; lote: string }[];
  /** Lotes citados SEM quadra (23/12/2026): matéria-prima da
   *  dedução — só preenchido quando `lotes` veio vazio. */
  lotesSemQuadra: string[];
  clienteNome: string | null;
  motivo: string;
}

export function classificarMensagem(texto: string): Classificacao {
  const t = normalizarTexto(texto);
  const lotes = extrairLotes(texto);
  const ql = lotes[0] ?? null;
  const lotesSemQuadra =
    lotes.length === 0 ? extrairLotesSemQuadra(texto) : [];
  const cliente = extrairCliente(texto);
  const base = {
    quadra: ql?.quadra ?? null,
    lote: ql?.lote ?? null,
    lotes,
    lotesSemQuadra,
    clienteNome: cliente,
  };

  const temVerboVenda = temPalavraDeVenda(t);
  const temVerboMarcacao = /RESERV|MARCAD|MARQUEI|SEGURA|BLOQUEI/.test(t);

  if (!ql) {
    // Correção pode vir sem lote novo (ex.: só troca o nome do cliente).
    if (/CORRECAO|CORRIGINDO|RETIFIC|NA VERDADE|ERRATA|CORRIGE\b/.test(t)) {
      return {
        ...base,
        tipo: "correcao",
        confianca: "media",
        motivo: "Correção sem lote novo citado — vale para a marcação vigente do corretor.",
      };
    }
    // Lotes citados SEM quadra (23/12/2026): a classificação segue
    // as MESMAS regras de verbo/cliente do caminho com quadra — o
    // que muda é o destino no processamento: sem quadra escrita, a
    // marcação só nasce como RESERVA se a quadra for deduzida do
    // cadastro (única possível); senão, Revisão.
    if (lotesSemQuadra.length > 0) {
      if (/CANCELAD|CANCELEI|CANCELA\b|DESISTI|DESISTEN/.test(t)) {
        return { ...base, tipo: "cancelamento", confianca: "alta", motivo: "Palavra de cancelamento/desistência (sem quadra citada)." };
      }
      if (RE_LIBERACAO.test(t)) {
        return { ...base, tipo: "liberacao", confianca: "alta", motivo: "Palavra de liberação (sem quadra citada)." };
      }
      const pareceConsultaSq =
        /DISPONIVEL\s*\?|TEM (O |A )?(LOTE|QUADRA|ALGUM)|ALGUEM TEM|CONSULT|DISPONIBILIDADE|AINDA TEM|SOBROU ALGUM/.test(t) ||
        (t.includes("?") && /DISPONIVEL|TEM\b|LIVRE/.test(t));
      if (pareceConsultaSq && !temVerboVenda && !temVerboMarcacao) {
        return { ...base, tipo: "consulta", confianca: "alta", motivo: "Pergunta de disponibilidade — consulta não é reserva nem venda." };
      }
      if (temVerboVenda) {
        return { ...base, tipo: "venda", confianca: cliente ? "alta" : "media", motivo: "Verbo de venda/cadastro na mensagem, sem quadra citada — quadra a deduzir do cadastro." };
      }
      if (temVerboMarcacao) {
        return { ...base, tipo: "marcacao", confianca: cliente ? "alta" : "media", motivo: "Verbo de reserva/marcação na mensagem, sem quadra citada — quadra a deduzir do cadastro." };
      }
      if (cliente) {
        return { ...base, tipo: "marcacao", confianca: "media", motivo: "Lotes e cliente citados, sem quadra nem verbo — marcação a confirmar, quadra a deduzir." };
      }
      return {
        ...base,
        tipo: "incompleta",
        confianca: "baixa",
        motivo: "Só os lotes, sem quadra, verbo nem cliente — informação incompleta, vai para conferência.",
      };
    }
    return {
      ...base,
      tipo: "outra",
      confianca: "baixa",
      motivo: "Sem quadra/lote identificável na mensagem.",
    };
  }

  if (/CANCELAD|CANCELEI|CANCELA\b|DESISTI|DESISTEN/.test(t)) {
    return { ...base, tipo: "cancelamento", confianca: "alta", motivo: "Palavra de cancelamento/desistência." };
  }
  if (RE_LIBERACAO.test(t)) {
    return { ...base, tipo: "liberacao", confianca: "alta", motivo: "Palavra de liberação." };
  }
  if (/CORRECAO|CORRIGINDO|RETIFIC|NA VERDADE|ERRATA|CORRIGE\b/.test(t)) {
    return { ...base, tipo: "correcao", confianca: "alta", motivo: "Palavra de correção." };
  }
  // Consulta: pergunta sobre disponibilidade, sem verbo de venda/marcação.
  const pareceConsulta =
    /DISPONIVEL\s*\?|TEM (O |A )?(LOTE|QUADRA|ALGUM)|ALGUEM TEM|CONSULT|DISPONIBILIDADE|AINDA TEM|SOBROU ALGUM/.test(t) ||
    (t.includes("?") && /DISPONIVEL|TEM\b|LIVRE/.test(t));
  if (pareceConsulta && !temVerboVenda && !temVerboMarcacao) {
    return { ...base, tipo: "consulta", confianca: "alta", motivo: "Pergunta de disponibilidade — consulta não é reserva nem venda." };
  }
  if (temVerboVenda) {
    return {
      ...base,
      tipo: "venda",
      confianca: cliente ? "alta" : "media",
      motivo: "Verbo de venda/cadastro na mensagem.",
    };
  }
  if (temVerboMarcacao) {
    return {
      ...base,
      tipo: "marcacao",
      confianca: cliente ? "alta" : "media",
      motivo: "Verbo de reserva/marcação na mensagem.",
    };
  }
  if (cliente) {
    return {
      ...base,
      tipo: "marcacao",
      confianca: "media",
      motivo: "Quadra/lote e cliente citados, sem verbo explícito — tratado como marcação a confirmar.",
    };
  }
  return {
    ...base,
    tipo: "incompleta",
    confianca: "baixa",
    motivo: "Só quadra/lote, sem verbo nem cliente — informação incompleta, vai para conferência.",
  };
}

// ── Validade da reserva ─────────────────────────────────────────────────────

export function calcularExpiracao(
  dataMarcacao: Date,
  config: ConfigMonitoramento
): Date {
  const { modo, valor } = config.reservaValidade;
  const d = new Date(dataMarcacao);
  if (modo === "horas") return new Date(d.getTime() + valor * 3600_000);
  if (modo === "dias") return new Date(d.getTime() + valor * 24 * 3600_000);
  // fim_do_dia: vence às 23:59:59 do dia da marcação (+ dias extras, se valor > 0)
  const fim = new Date(d);
  fim.setDate(fim.getDate() + Math.max(0, valor));
  fim.setHours(23, 59, 59, 999);
  return fim;
}

// ── Processamento de mensagens (histórico preservado) ───────────────────────

export interface ResultadoProcessamento {
  /** Todas as marcações já vistas, inclusive canceladas/corrigidas (histórico). */
  marcacoes: Marcacao[];
  /** Só as vigentes (aguardando confirmação, confirmadas ou vencidas a confirmar). */
  ativas: Marcacao[];
  consultas: Classificacao[];
  incompletas: Classificacao[];
  /** IDs repetidos ignorados (nunca processar a mesma mensagem 2x). */
  ignoradasDuplicadas: number;
  /** Respostas citando uma mensagem que já virou marcação: são a MESMA
   *  venda/marcação, ignoradas para não contar duas vezes. */
  ignoradasPorCitacao: number;
  /** Mensagens apagadas/revogadas ignoradas. */
  ignoradasApagadas: number;
  /** Leituras de baixa confiança que pedem conferência humana. */
  baixaConfianca: { mensagem: MensagemEntrada; classificacao: Classificacao }[];
  /** Grupo MULTI (22/12/2026): mensagens com lote cujo empreendimento
   *  não foi identificado (ou ficou ambíguo) — NADA foi marcado; os
   *  itens vão pra área de revisão, pra classificação manual. */
  revisao: ItemRevisao[];
  /** Grupo MULTI: "livre para venda"/cancelamento feito por quem marcou —
   *  mensagens cujas marcações daquele lote deixam de valer. */
  liberacoes: {
    mensagemId: string;
    origemMensagemId: string;
    chave: string;
    tipo: "cancelada" | "liberada";
  }[];
}

const cacheNomes = new Map<string, IdentificacaoEmpreendimento>();
function identificarComCache(texto: string, contexto: ContextoGrupoMotor): IdentificacaoEmpreendimento {
  const nomes = contexto.empreendimentosConhecidos || [];
  const todos = contexto.todosEmpreendimentos || [];
  const k = `${texto}\u0000${nomes.join("|")}\u0000${todos.join("|")}`;
  const salvo = cacheNomes.get(k);
  if (salvo !== undefined) return salvo;
  // A quebra de linha e a pontuação não podem grudar no nome.
  const limpo = (texto || "").replace(/[^\p{L}\p{N}\s]+/gu, " ");
  // Primeiro o nome escrito certo em qualquer lugar do sistema; a
  // tolerância de digitação fica pro grupo.
  let r = identificarEmpreendimentoNoTexto(limpo, nomes);
  if (!r && todos.length) {
    r = identificarEmpreendimentoNoTexto(limpo, todos, { distintivaExata: true });
  }
  if (cacheNomes.size > 4000) cacheNomes.clear();
  cacheNomes.set(k, r);
  return r;
}

/** Pontos do empreendimento somando as etapas dele ("PAES DE CARVALHO"
 *  + "PAES DE CARVALHO 2ª ETAPA"): quem marca não escreve a etapa. */
function pontosDaFamilia(
  contexto: ContextoGrupoMotor | undefined,
  nome: string
): Array<{ quadra: string; lote: string }> | undefined {
  const mapa = contexto?.lotesPorEmpreendimento;
  if (!mapa) return undefined;
  const alvo = normalizarTexto(nome);
  let achou = false;
  const soma: Array<{ quadra: string; lote: string }> = [];
  for (const [n, pontos] of Object.entries(mapa)) {
    const nn = normalizarTexto(n);
    if (nn === alvo || (nn.startsWith(`${alvo} `) && /ETAPA/.test(nn.slice(alvo.length)))) {
      achou = true;
      soma.push(...pontos);
    }
  }
  return achou ? soma : undefined;
}

function lotesExistem(
  itens: { quadra: string; lote: string }[],
  pontos: Array<{ quadra: string; lote: string }> | undefined
): boolean | null {
  if (!pontos || pontos.length === 0) return null;
  const chaves = new Set(pontos.map((p) => `${parteComparavel(p.quadra)}|${parteComparavel(p.lote)}`));
  return itens.every((i) => chaves.has(`${parteComparavel(i.quadra)}|${parteComparavel(i.lote)}`));
}

const PRAZO_VENDIDO_SEPARADO_MS = 5 * 60_000;
/** Mensagem que só diz "Vendido": completa a anterior do mesmo corretor. */
export const soDizVendido = (texto: string) =>
  /^VENDID[OA]S?$/.test(normalizarTexto(texto || "").replace(/[^A-Z ]/g, " ").trim());

const PRAZO_NOME_DO_CORRETOR_MS = 12 * 3600_000;
const PRAZO_NOME_DO_GRUPO_MS = 3 * 3600_000;

export function processarMensagens(
  mensagens: MensagemEntrada[],
  config: ConfigMonitoramento = CONFIG_PADRAO,
  contexto?: ContextoGrupoMotor
): ResultadoProcessamento {
  const ordenadas = [...mensagens].sort(
    (a, b) => new Date(a.dataHora).getTime() - new Date(b.dataHora).getTime()
  );
  const idsVistos = new Set<string>();
  /** IDs de mensagens que de fato viraram marcação (base do dedup por citação). */
  const idsQueViraramMarcacao = new Set<string>();
  const marcacoes: Marcacao[] = [];
  const consultas: Classificacao[] = [];
  const incompletas: Classificacao[] = [];
  const baixaConfianca: ResultadoProcessamento["baixaConfianca"] = [];
  const revisao: ItemRevisao[] = [];
  const liberacoes: ResultadoProcessamento["liberacoes"] = [];
  const multi = contexto?.modo === "multi";
  /** Último empreendimento citado: por corretor e no grupo. */
  const nomePorCorretor = new Map<string, { nome: string; em: number }>();
  let nomeDoGrupo: { nome: string; em: number } | null = null;
  const quem = (m: { remetenteJid?: string; remetenteNome?: string }) =>
    m.remetenteJid || normalizarTexto(m.remetenteNome || "");
  let ignoradasDuplicadas = 0;
  let ignoradasPorCitacao = 0;
  let ignoradasApagadas = 0;

  const ativasDaChave = (chave: string) =>
    marcacoes.filter(
      (m) =>
        m.chave === chave &&
        (m.estado === "aguardando_confirmacao" || m.estado === "vencida_a_confirmar")
    );

  /** Lotes numa mensagem e "Vendido" na seguinte, do mesmo corretor: é uma
   *  marcação só (caso real do Ivanilson, 26/12/2026). */
  const lotesSoltos = new Map<string, { texto: string; em: number }>();
  for (const original of ordenadas) {
    let msg = original;
    if (idsVistos.has(msg.id)) {
      ignoradasDuplicadas++;
      continue;
    }
    idsVistos.add(msg.id);

    // Mensagem apagada/revogada no grupo: ignora por completo.
    if (msg.apagada) {
      ignoradasApagadas++;
      continue;
    }
    // Resposta citando uma mensagem que já virou marcação é a MESMA
    // venda/marcação — não conta duas vezes (regra do comando do Rafael).
    if (msg.citadaId && idsQueViraramMarcacao.has(msg.citadaId)) {
      ignoradasPorCitacao++;
      continue;
    }

    const chaveSolta = `${msg.grupoId}|${quem(msg)}`;
    const solta = lotesSoltos.get(chaveSolta);
    lotesSoltos.delete(chaveSolta);
    if (
      solta &&
      soDizVendido(msg.texto) &&
      new Date(msg.dataHora).getTime() - solta.em <= PRAZO_VENDIDO_SEPARADO_MS
    ) {
      msg = { ...msg, texto: `${solta.texto}\n${msg.texto}` };
    }
    let c = classificarMensagem(msg.texto);
    if (c.tipo === "incompleta" && c.lotes.length > 0 && !msg.texto.includes("?")) {
      lotesSoltos.set(chaveSolta, { texto: msg.texto, em: new Date(msg.dataHora).getTime() });
    }
    const dataHora = new Date(msg.dataHora);
    const corretorNome = msg.remetenteNome || "Corretor não identificado";
    const conferir = (motivo: ItemRevisao["motivo"], candidatos?: string[]) =>
      revisao.push({
        mensagemId: msg.id,
        grupoId: msg.grupoId,
        remetenteNome: msg.remetenteNome,
        textoOriginal: msg.texto,
        dataHora,
        motivo,
        ...(candidatos?.length ? { candidatos } : {}),
      });
    const nomeCitado: IdentificacaoEmpreendimento = multi
      ? identificarComCache(msg.texto, contexto!)
      : null;
    // O que valia ANTES desta mensagem (a própria não conta como conversa).
    const nomeAntesCorretor = nomePorCorretor.get(quem(msg));
    const nomeAntesGrupo = nomeDoGrupo as { nome: string; em: number } | null;
    if (nomeCitado && "nome" in nomeCitado) {
      const agora = { nome: nomeCitado.nome, em: dataHora.getTime() };
      nomePorCorretor.set(quem(msg), agora);
      nomeDoGrupo = agora;
    }
    if (multi) {
      if (leituraIncerta(msg.texto)) {
        conferir("leitura_incerta");
        continue;
      }
      // "Lote 24, está vendido": aviso de alguém, não marcação.
      const tn = normalizarTexto(msg.texto);
      if (
        c.tipo === "venda" &&
        /\b(NAO|NEM)\b.{0,20}VENDID|\b(JA|ESTA|ESTAO|TA|TAO|FOI|FORAM)\b (?:\w+ )?VENDID/.test(tn)
      ) {
        conferir("aviso_de_vendido");
        continue;
      }
      // Só lote, quadra e o nome do empreendimento, sem "vendido": é o
      // jeito curto de marcar. Qualquer outra conversa junto não marca.
      if (
        c.tipo === "incompleta" &&
        c.lotes.length > 0 &&
        // Sem o nome também vale ("Quadra 9 Lote 20", caso real do dia
        // 26/12/2026): o mapa sai da conversa, abaixo. Resposta a outra
        // mensagem, não: pode ser só alguém dizendo qual lote é.
        (nomeCitado ? "nome" in nomeCitado : !msg.citadaId) &&
        !msg.texto.includes("?")
      ) {
        const doNome = nomeCitado && "nome" in nomeCitado ? palavrasSignificativas(normalizarTexto(nomeCitado.nome)) : [];
        const sobra = tn
          .split(/[^A-Z]+/)
          .filter(
            (p) =>
              p.length > 2 &&
              !/^(LOTES?|QUADRAS?|EMPREENDIMENTO|ETAPA)$/.test(p) &&
              !PALAVRAS_LIGACAO_EMP.has(p) &&
              !doNome.some((d) => palavraCasa(p, d))
          );
        if (sobra.length === 0) {
          c = { ...c, tipo: "marcacao", confianca: "media", motivo: "Só lote, quadra e empreendimento — marcação curta." };
        }
      }
    }

    if (c.tipo === "consulta") {
      consultas.push(c);
      continue;
    }
    if (c.tipo === "incompleta" || c.tipo === "outra") {
      incompletas.push(c);
      if (c.tipo === "incompleta") baixaConfianca.push({ mensagem: msg, classificacao: c });
      continue;
    }
    if (c.tipo === "correcao" && (!c.quadra || !c.lote)) {
      // Correção sem lote novo (ex.: só trocou o nome do cliente): atualiza
      // a marcação vigente mais recente do mesmo corretor, sem criar outra.
      const minha = [...marcacoes]
        .reverse()
        .find(
          (m) =>
            normalizarTexto(m.corretorNome) === normalizarTexto(corretorNome) &&
            (m.estado === "aguardando_confirmacao" || m.estado === "vencida_a_confirmar")
        );
      if (minha && c.clienteNome) minha.clienteNome = c.clienteNome;
      continue;
    }
    // Marcação SEM QUADRA (23/12/2026): venda/marcação com lotes
    // citados mas nenhuma quadra — candidata à DEDUÇÃO (abaixo,
    // depois de resolver o empreendimento). Sem contexto de grupo
    // monitorado, vale o comportamento de sempre (nada a deduzir).
    const candidataDeducao =
      !!contexto &&
      c.lotes.length === 0 &&
      c.lotesSemQuadra.length > 0 &&
      (c.tipo === "venda" || c.tipo === "marcacao");
    if (c.lotes.length === 0 && !candidataDeducao) continue;

    // ── GRUPO MULTI (22/12/2026): a mensagem só é processada se
    // IDENTIFICAR o empreendimento (nome/abreviação reconhecível no
    // texto). Sem identificação — ou com o nome casando com mais de
    // um empreendimento — NADA é marcado: a mensagem vai pra área de
    // revisão, com o texto original, pra classificação manual. Grupo
    // de empreendimento único não passa por aqui (comportamento de
    // sempre: o nome não precisa estar na mensagem).
    let empreendimentoResolvido: string | undefined =
      contexto?.modo === "unico" ? contexto.empreendimento : undefined;
    if (contexto?.modo === "multi") {
      const ident = nomeCitado;
      if (ident && "ambiguo" in ident) {
        conferir("empreendimento_ambiguo", ident.ambiguo);
        continue;
      }
      empreendimentoResolvido = ident && "nome" in ident ? ident.nome : undefined;
      if (!empreendimentoResolvido && (c.tipo === "liberacao" || c.tipo === "cancelamento")) {
        // Liberar sem citar o nome: vale o da marcação do próprio corretor.
        const nomes = new Set(
          marcacoes
            .filter(
              (m) =>
                m.estado === "aguardando_confirmacao" &&
                (m.corretorJid || normalizarTexto(m.corretorNome)) === quem(msg) &&
                c.lotes.some((l) => chaveLote(l.quadra, l.lote) === m.chave)
            )
            .map((m) => m.empreendimento)
        );
        if (nomes.size !== 1) {
          conferir("liberacao_sem_marcacao");
          continue;
        }
        empreendimentoResolvido = [...nomes][0];
      }
      if (!empreendimentoResolvido && c.lotes.length > 0) {
        // Sem o nome na mensagem (25/12/2026): vale o último que o próprio
        // corretor citou (12h) ou o último do grupo (3h). Se os dois
        // discordam, só vale quando os lotes existem em um só deles.
        const t0 = dataHora.getTime();
        const doCorretor =
          nomeAntesCorretor && t0 - nomeAntesCorretor.em <= PRAZO_NOME_DO_CORRETOR_MS
            ? nomeAntesCorretor
            : null;
        const doGrupo =
          nomeAntesGrupo && t0 - nomeAntesGrupo.em <= PRAZO_NOME_DO_GRUPO_MS ? nomeAntesGrupo : null;
        const possiveis = [
          ...new Set([doCorretor?.nome, doGrupo?.nome].filter((n): n is string => !!n)),
        ].filter((n) => lotesExistem(c.lotes, pontosDaFamilia(contexto, n)) === true);
        if (possiveis.length === 1) empreendimentoResolvido = possiveis[0];
        else if (possiveis.length > 1) {
          conferir("empreendimento_ambiguo", possiveis);
          continue;
        }
      }
      if (!empreendimentoResolvido) {
        conferir("sem_empreendimento_identificado");
        continue;
      }
      if (
        c.lotes.length > 0 &&
        lotesExistem(c.lotes, pontosDaFamilia(contexto, empreendimentoResolvido)) === false
      ) {
        // Fica só o que existe no mapa; o resto vai pra conferência.
        const pts = pontosDaFamilia(contexto, empreendimentoResolvido);
        const fora = c.lotes.filter((l) => lotesExistem([l], pts) === false);
        conferir("lote_inexistente", fora.map((l) => `Quadra ${l.quadra}, Lote ${l.lote}`));
        c = { ...c, lotes: c.lotes.filter((l) => !fora.includes(l)) };
        if (c.lotes.length === 0) continue;
      }
    }

    if (candidataDeducao) {
      // DEDUÇÃO DE QUADRA (23/12/2026): o empreendimento é certo,
      // mas a mensagem não trouxe a quadra. Consulta o CADASTRO
      // dele: se TODOS os lotes citados só existem numa quadra,
      // nasce RESERVA (amarela, tipo "marcacao") naquela quadra —
      // nunca venda — aguardando o mapa oficial firmar o status
      // pelo cruzamento de sempre (cruzarComMapa). Se os lotes
      // existem em mais de uma quadra (ou não constam), NADA é
      // marcado: Revisão com motivo quadra_ambigua.
      const ded = deduzirQuadraUnica(
        c.lotesSemQuadra,
        pontosDoEmpreendimento(contexto, empreendimentoResolvido)
      );
      if (ded && "quadra" in ded) {
        c.lotesSemQuadra.forEach((lote, idx) => {
          const chaveItem = chaveLote(ded.quadra, lote);
          marcacoes.push({
            id: idx === 0 ? msg.id : `${msg.id}:${chaveItem}`,
            mensagemId: msg.id,
            grupoId: msg.grupoId,
            corretorNome,
            corretorJid: msg.remetenteJid,
            clienteNome: c.clienteNome,
            quadra: ded.quadra,
            lote,
            chave: chaveItem,
            tipo: "marcacao",
            confianca: c.confianca,
            empreendimento: empreendimentoResolvido,
            quadraDeduzida: true,
            textoOriginal: msg.texto,
            dataHora,
            estado: "aguardando_confirmacao",
            expiraEm: calcularExpiracao(dataHora, config),
            confirmadaEm: null,
            temCadastro: false,
          });
        });
        idsQueViraramMarcacao.add(msg.id);
        if (c.confianca === "baixa") {
          baixaConfianca.push({ mensagem: msg, classificacao: c });
        }
      } else {
        revisao.push({
          mensagemId: msg.id,
          grupoId: msg.grupoId,
          remetenteNome: msg.remetenteNome,
          textoOriginal: msg.texto,
          dataHora,
          motivo: "quadra_ambigua",
          ...(ded && "ambiguas" in ded && ded.ambiguas.length
            ? { candidatos: ded.ambiguas.map((q) => `Quadra ${q}`) }
            : {}),
        });
      }
      continue;
    }

    if (c.tipo === "cancelamento" || c.tipo === "liberacao") {
      // Altera o estado da marcação vigente de CADA lote citado (a do
      // cliente citado, se houver; senão a mais recente), PRESERVANDO o
      // histórico.
      for (const item of c.lotes) {
        let candidatas = ativasDaChave(chaveLote(item.quadra, item.lote));
        // Grupo multi: o cancelamento/liberação só alcança marcação
        // do MESMO empreendimento identificado na mensagem.
        if (contexto?.modo === "multi" && empreendimentoResolvido) {
          candidatas = candidatas.filter(
            (m) => !m.empreendimento || m.empreendimento === empreendimentoResolvido
          );
        }
        const alvo =
          (c.clienteNome &&
            candidatas.find(
              (m) => normalizarTexto(m.clienteNome || "") === normalizarTexto(c.clienteNome || "")
            )) ||
          candidatas[candidatas.length - 1];
        if (multi) {
          // Só quem marcou libera a própria marcação.
          const minhas = candidatas.filter(
            (m) => (m.corretorJid || normalizarTexto(m.corretorNome)) === quem(msg)
          );
          if (minhas.length === 0) {
            conferir("liberacao_sem_marcacao");
            break;
          }
          for (const m of minhas) {
            m.estado = c.tipo === "cancelamento" ? "cancelada" : "liberada";
            liberacoes.push({
              mensagemId: msg.id,
              origemMensagemId: m.mensagemId,
              chave: m.chave,
              tipo: m.estado,
            });
          }
          continue;
        }
        if (alvo) alvo.estado = c.tipo === "cancelamento" ? "cancelada" : "liberada";
      }
      continue;
    }

    if (c.tipo === "correcao") {
      // Correção do MESMO corretor: a marcação vigente dele é substituída
      // (fica no histórico como "corrigida"), sem duplicidade falsa. A
      // correção pode mudar o LOTE — por isso, no primeiro lote, se não há
      // vigente dele nesta chave, vale a vigente mais recente dele em
      // qualquer lote do grupo.
      c.lotes.forEach((item, idx) => {
        const chaveItem = chaveLote(item.quadra, item.lote);
        const minhas = ativasDaChave(chaveItem).filter(
          (m) => normalizarTexto(m.corretorNome) === normalizarTexto(corretorNome)
        );
        let anterior = minhas[minhas.length - 1];
        if (!anterior && idx === 0) {
          anterior = [...marcacoes]
            .reverse()
            .find(
              (m) =>
                normalizarTexto(m.corretorNome) === normalizarTexto(corretorNome) &&
                (m.estado === "aguardando_confirmacao" || m.estado === "vencida_a_confirmar")
            );
        }
        if (anterior) anterior.estado = "corrigida";
        marcacoes.push({
          id: idx === 0 ? msg.id : `${msg.id}:${chaveItem}`,
          mensagemId: msg.id,
          grupoId: msg.grupoId,
          corretorNome,
          corretorJid: msg.remetenteJid,
          clienteNome: c.clienteNome ?? anterior?.clienteNome ?? null,
          quadra: item.quadra,
          lote: item.lote,
          chave: chaveItem,
          tipo: "marcacao",
          confianca: c.confianca,
          empreendimento: empreendimentoResolvido,
          textoOriginal: msg.texto,
          dataHora,
          estado: "aguardando_confirmacao",
          expiraEm: calcularExpiracao(dataHora, config),
          confirmadaEm: null,
          temCadastro: false,
          corrigeId: anterior?.id,
        });
      });
      idsQueViraramMarcacao.add(msg.id);
      continue;
    }

    // marcacao | venda — UMA marcação por lote citado (a mensagem pode
    // citar vários: "Lote 4/5 Quadra 34"). A primeira usa o ID da
    // mensagem; as demais usam "id:chave" (mensagemId segue o da origem).
    c.lotes.forEach((item, idx) => {
      const chaveItem = chaveLote(item.quadra, item.lote);
      marcacoes.push({
        id: idx === 0 ? msg.id : `${msg.id}:${chaveItem}`,
        mensagemId: msg.id,
        grupoId: msg.grupoId,
        corretorNome,
        corretorJid: msg.remetenteJid,
        clienteNome: c.clienteNome,
        quadra: item.quadra,
        lote: item.lote,
        chave: chaveItem,
        tipo: c.tipo as "marcacao" | "venda",
        confianca: c.confianca,
        empreendimento: empreendimentoResolvido,
        textoOriginal: msg.texto,
        dataHora,
        estado: "aguardando_confirmacao",
        expiraEm: c.tipo === "marcacao" ? calcularExpiracao(dataHora, config) : null,
        confirmadaEm: null,
        temCadastro: c.tipo === "venda",
      });
    });
    idsQueViraramMarcacao.add(msg.id);
    if (c.confianca === "baixa") baixaConfianca.push({ mensagem: msg, classificacao: c });
  }

  const ativas = marcacoes.filter(
    (m) =>
      m.estado === "aguardando_confirmacao" ||
      m.estado === "em_negociacao" ||
      m.estado === "confirmada" ||
      m.estado === "vencida_a_confirmar"
  );
  return {
    marcacoes,
    ativas,
    consultas,
    incompletas,
    ignoradasDuplicadas,
    ignoradasPorCitacao,
    ignoradasApagadas,
    baixaConfianca,
    revisao,
    liberacoes,
  };
}

/**
 * Regra do comando do Rafael: para efeito de ATUALIZAÇÃO pelo mapa, só
 * valem mensagens enviadas DEPOIS do mapa mais recente. Marcação anterior
 * ao último mapa fica no histórico, mas NÃO sobrepõe o mapa — no
 * cruzamento, o mapa mais novo prevalece.
 */
export function filtrarMarcacoesAposMapa(
  marcacoes: Marcacao[],
  mapaMaisRecenteEm: Date
): Marcacao[] {
  const corte = mapaMaisRecenteEm.getTime();
  return marcacoes.filter((m) => m.dataHora.getTime() > corte);
}

// ── Resumo neutro de duplicidade (terceira pessoa, padrão aprovado) ─────────

export function resumoDuplicidade(a: Marcacao, b: Marcacao): string {
  const [primeira, segunda] = a.dataHora <= b.dataHora ? [a, b] : [b, a];
  const clienteA = primeira.clienteNome || "cliente não informado";
  const clienteB = segunda.clienteNome || "cliente não informado";
  return (
    `${primeira.corretorNome} marcou a Quadra ${primeira.quadra}, Lote ${primeira.lote} ` +
    `para ${clienteA} às ${horaCurta(primeira.dataHora)}. ` +
    `${intervaloTexto(primeira.dataHora, segunda.dataHora)}, ${segunda.corretorNome} ` +
    `marcou o mesmo lote para ${clienteB}, às ${horaCurta(segunda.dataHora)}.`
  );
}

// ── CICLO DA RESERVA: EM NEGOCIAÇÃO × LOTE LIVRE ───────────────────────────
//
// Regra do Rafael (23/12/2026 16:20, substituindo a leitura de 19/12/2026
// que usava o prazo de confirmação de 4h): o relógio da reserva é a
// VALIDADE configurada dela (expiraEm, calculado na marcação a partir de
// config.reservaValidade). Quando chega um mapa oficial NOVO depois da
// marcação:
//   - lote VERMELHO no mapa → confirma (tratado no cruzarComMapa);
//   - lote NÃO vermelho + reserva DENTRO do prazo → EM NEGOCIAÇÃO: a
//     reserva segue viva, o lote ganha a interrogação ("Em negociação,
//     consultar o corretor") — não conta como vendido, não libera;
//   - lote NÃO vermelho + reserva FORA do prazo (vencida) → LIBERADA:
//     a reserva cai e o lote volta a disponível (LOTE LIVRE).
// Sem mapa novo posterior, a reserva que vence continua virando
// "vencida_a_confirmar" (decisão humana) — EXCETO a que já estava
// "em_negociacao": o prazo dela acabar sem mapa novo que a confirme
// libera pela regra do prazo (base "prazo").
// Vale só para MARCAÇÃO/reserva (tipo "marcacao"): uma VENDA declarada
// no grupo não é liberada sozinha pelo sistema — ela segue gerando o
// alerta "venda_sem_confirmacao_mapa" para decisão humana. Reserva com
// cadastro/pagamento localizado (temCadastro) também não é liberada
// por esta regra: segue o caminho "vencida_a_confirmar".

/** Dia de calendário local de uma data, como número comparável. */
function diaLocalMs(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * EXCEÇÃO do Rafael (23/12/2026, ~16:39): a confirmação pelo mapa
 * só vale a partir da atualização do dia SEGUINTE ao da marcação.
 * Marcação de hoje fica amarela hoje mesmo que o mapa de hoje a
 * pinte de vermelho — ela permanece reservada/em negociação até um
 * mapa de dia posterior ou o fim do prazo. Retorna true quando o
 * mapa é de um dia de calendário POSTERIOR ao dia da marcação.
 */
export function mapaDeDiaPosterior(
  marcacaoEm: Date,
  mapaEm: Date | null | undefined
): boolean {
  if (!mapaEm) return false;
  return diaLocalMs(mapaEm) > diaLocalMs(marcacaoEm);
}

export interface EntradaLoteLivre {
  marcacao: Marcacao;
  /** Quando a versão mais recente do mapa oficial chegou; null = sem registro de mapa novo. */
  mapaNovoEm: Date | null;
  /** Status do lote no mapa oficial mais recente (null = não consta/não lido). */
  statusNoMapaNovo: string | null;
  config?: ConfigMonitoramento;
  agora?: Date;
}

export interface AvaliacaoLoteLivre {
  loteLivre: boolean;
  /** A reserva está "em negociação" (mapa novo sem o lote + dentro do prazo). */
  emNegociacao: boolean;
  /** Qual cenário disparou a liberação (ou null quando não liberou). */
  base: "mapa_novo" | "prazo" | null;
  /** Explicação curta da decisão (para log, teste e conferência). */
  motivo: string;
}

export function avaliarLoteLivre(entrada: EntradaLoteLivre): AvaliacaoLoteLivre {
  const agora = entrada.agora ?? new Date();
  const m = entrada.marcacao;
  const nao = (motivo: string): AvaliacaoLoteLivre => ({
    loteLivre: false,
    emNegociacao: false,
    base: null,
    motivo,
  });
  if (m.tipo !== "marcacao") {
    return nao("venda declarada não é liberada automaticamente");
  }
  if (m.estado !== "aguardando_confirmacao" && m.estado !== "em_negociacao") {
    return nao(
      `marcação fora do ciclo da reserva (estado: ${m.estado})`
    );
  }
  // Vermelho em mapa do MESMO dia da marcação ainda NÃO confirma
  // (exceção de 23/12/2026): para o ciclo, esse vermelho não conta
  // como vendido — a reserva segue o ciclo normal (em negociação
  // dentro do prazo; liberada com o prazo vencido). Sem data de
  // mapa (retrato sem versão), o vermelho vale como sempre.
  const vermelhoQueConfirma =
    statusEhVermelho(entrada.statusNoMapaNovo) &&
    (entrada.mapaNovoEm == null ||
      mapaDeDiaPosterior(m.dataHora, entrada.mapaNovoEm));
  if (vermelhoQueConfirma) {
    return nao("o lote está vermelho num mapa de dia posterior ao da marcação — marcação confirmada");
  }
  if (m.temCadastro) {
    return nao("reserva com cadastro localizado não é liberada pela regra — vai a confirmar");
  }
  if (!m.expiraEm) {
    return nao("reserva sem validade calculada — o relógio da regra não corre");
  }
  const expirada = agora.getTime() > m.expiraEm.getTime();
  const mapaPosterior =
    !!entrada.mapaNovoEm && entrada.mapaNovoEm.getTime() > m.dataHora.getTime();
  if (mapaPosterior) {
    if (expirada) {
      return {
        loteLivre: true,
        emNegociacao: false,
        base: "mapa_novo",
        motivo: "mapa novo posterior à marcação, prazo da reserva vencido e lote não ficou vermelho",
      };
    }
    return {
      loteLivre: false,
      emNegociacao: true,
      base: null,
      motivo: "mapa novo posterior à marcação sem o lote vendido e a reserva ainda está no prazo — em negociação",
    };
  }
  if (m.estado === "em_negociacao" && expirada) {
    return {
      loteLivre: true,
      emNegociacao: false,
      base: "prazo",
      motivo: "reserva em negociação chegou ao fim do prazo sem mapa novo que a confirmasse — liberada pela regra do prazo",
    };
  }
  return nao(
    expirada
      ? "sem mapa novo posterior: reserva vencida segue para confirmação humana"
      : "o prazo da reserva ainda não venceu"
  );
}

// ── Cruzamento com o mapa oficial ───────────────────────────────────────────

export interface OpcoesCruzamento {
  /** Pontos da versão ANTERIOR do mapa (para saber o que já era vermelho). */
  pontosAnteriores?: PontoOficial[];
  /** Quando a versão atual do mapa foi gerada/aprovada. Sem mapa novo,
   *  nenhum alerta de prazo é gerado (não pune quem marcou). */
  ultimaVersaoMapaEm?: Date | null;
  agora?: Date;
}

const STATUS_VERMELHO = new Set(["indisponivel", "vendido", "bloqueado"]);

export function statusEhVermelho(status: string | null | undefined): boolean {
  return !!status && STATUS_VERMELHO.has(normalizarTexto(status).toLowerCase());
}

export interface ResultadoCruzamento {
  estados: EstadoLote[];
  alertas: AlertaGerado[];
  /** Marcações com o estado atualizado (confirmada/vencida) — mesmas refs. */
  marcacoes: Marcacao[];
}

export function cruzarComMapa(
  marcacoes: Marcacao[],
  pontos: PontoOficial[],
  config: ConfigMonitoramento = CONFIG_PADRAO,
  opcoes: OpcoesCruzamento = {}
): ResultadoCruzamento {
  const agora = opcoes.agora ?? new Date();
  const mapaAtual = new Map<string, PontoOficial>();
  for (const p of pontos) mapaAtual.set(chaveLote(p.quadra, p.lote), p);
  const mapaAnterior = new Map<string, PontoOficial>();
  for (const p of opcoes.pontosAnteriores ?? []) {
    mapaAnterior.set(chaveLote(p.quadra, p.lote), p);
  }

  const ativas = marcacoes.filter(
    (m) =>
      m.estado === "aguardando_confirmacao" ||
      m.estado === "em_negociacao" ||
      m.estado === "confirmada" ||
      m.estado === "vencida_a_confirmar"
  );
  const porChave = new Map<string, Marcacao[]>();
  for (const m of ativas) {
    const lista = porChave.get(m.chave) ?? [];
    lista.push(m);
    porChave.set(m.chave, lista);
  }

  const alertas: AlertaGerado[] = [];

  // 1) Confirmação no mapa, vencimento de reserva e alertas por marcação.
  for (const m of ativas) {
    const ponto = mapaAtual.get(m.chave);
    const vermelho = statusEhVermelho(ponto?.status);
    const anterior = mapaAnterior.get(m.chave);
    const jaEraVermelho = !!anterior && statusEhVermelho(anterior.status);
    // Só confirma a marcação se o vermelho é NOVO: se o lote já era
    // vermelho na versão anterior, aquele vermelho não confirma nada —
    // é o alerta "lote indisponível marcado de novo" (mais abaixo).
    // E pela exceção de 23/12/2026 (~16:39), o vermelho só confirma
    // quando o mapa é de um dia POSTERIOR ao da marcação — mapa do
    // mesmo dia deixa a marcação amarela (o ciclo abaixo a trata
    // como em negociação/liberada). Sem data de mapa (retrato sem
    // versão datada, ex.: demonstração), confirma como sempre.
    if (
      vermelho &&
      !jaEraVermelho &&
      m.estado !== "confirmada" &&
      (opcoes.ultimaVersaoMapaEm == null ||
        mapaDeDiaPosterior(m.dataHora, opcoes.ultimaVersaoMapaEm))
    ) {
      m.estado = "confirmada";
      m.confirmadaEm = opcoes.ultimaVersaoMapaEm ?? null;
    }
    // CICLO DA RESERVA (regra de 23/12/2026 16:20): avaliado ANTES
    // da reserva vencida. Com mapa novo posterior à marcação e o lote
    // fora do vermelho, quem manda é o ciclo: dentro do prazo da
    // reserva → EM NEGOCIAÇÃO (sem alerta; o estado é o sinal); fora
    // do prazo → LIBERADA (lote_livre). A marcação liberada sai das
    // ativas do lote (a bolinha volta a azul na seção 4) e NÃO conta
    // no ranking (nunca ganha confirmadaEm).
    const avalLivre = avaliarLoteLivre({
      marcacao: m,
      mapaNovoEm: opcoes.ultimaVersaoMapaEm ?? null,
      statusNoMapaNovo: ponto?.status ?? null,
      config,
      agora,
    });
    if (avalLivre.loteLivre) {
      m.estado = "lote_livre";
      const baseTexto =
        avalLivre.base === "mapa_novo"
          ? `O mapa oficial foi atualizado em ${dataCurta(opcoes.ultimaVersaoMapaEm!)} sem o lote ` +
            `ficar vermelho e o prazo da reserva acabou`
          : `A reserva estava em negociação e o prazo acabou sem um mapa novo que a confirmasse`;
      alertas.push({
        tipo: "lote_livre",
        chave: m.chave,
        quadra: m.quadra,
        lote: m.lote,
        resumo:
          `${m.corretorNome} marcou a Quadra ${m.quadra}, Lote ${m.lote}` +
          `${m.clienteNome ? ` para ${m.clienteNome}` : ""} às ${horaCurta(m.dataHora)}. ` +
          `${baseTexto}: a reserva não se confirmou e o lote está livre de novo.`,
        marcacaoIds: [m.id],
        evidencias: [m.textoOriginal],
        criadoEm: agora,
      });
    } else if (avalLivre.emNegociacao && m.estado === "aguardando_confirmacao") {
      m.estado = "em_negociacao";
    }
    // Reserva vencida SEM mapa novo posterior que a enquadre no
    // ciclo: só vira "a confirmar" — NUNCA libera sozinha (decisão
    // humana). Com mapa novo, o ciclo acima já tratou o caso.
    if (
      m.tipo === "marcacao" &&
      m.estado === "aguardando_confirmacao" &&
      m.expiraEm &&
      agora.getTime() > m.expiraEm.getTime() &&
      !m.temCadastro
    ) {
      m.estado = "vencida_a_confirmar";
      alertas.push({
        tipo: "reserva_vencida",
        chave: m.chave,
        quadra: m.quadra,
        lote: m.lote,
        resumo:
          `${m.corretorNome} marcou a Quadra ${m.quadra}, Lote ${m.lote}` +
          `${m.clienteNome ? ` para ${m.clienteNome}` : ""} às ${horaCurta(m.dataHora)} ` +
          `e a reserva passou da validade configurada sem cadastro confirmado. ` +
          `O lote segue marcado como "reserva vencida — a confirmar"; nada foi liberado automaticamente.`,
        marcacaoIds: [m.id],
        evidencias: [m.textoOriginal],
        criadoEm: agora,
      });
    }
    // Lote que JÁ era vermelho na versão anterior marcado de novo.
    if (jaEraVermelho) {
      alertas.push({
        tipo: "lote_indisponivel_marcado",
        chave: m.chave,
        quadra: m.quadra,
        lote: m.lote,
        resumo:
          `${m.corretorNome} marcou a Quadra ${m.quadra}, Lote ${m.lote}` +
          `${m.clienteNome ? ` para ${m.clienteNome}` : ""} às ${horaCurta(m.dataHora)}, ` +
          `mas esse lote já constava como indisponível na versão anterior do mapa oficial.`,
        marcacaoIds: [m.id],
        evidencias: [m.textoOriginal],
        criadoEm: agora,
      });
    }
    // Venda/marcação antiga + mapa NOVO chegou e o lote segue disponível.
    // (Quando o caso já virou LOTE LIVRE, este alerta não se repete;
    // marcação EM NEGOCIAÇÃO também não — o estado dela já é o sinal.)
    if (
      !avalLivre.loteLivre &&
      m.estado !== "em_negociacao" &&
      opcoes.ultimaVersaoMapaEm &&
      ponto &&
      !statusEhVermelho(ponto.status) &&
      opcoes.ultimaVersaoMapaEm.getTime() >
        m.dataHora.getTime() + config.prazoConfirmacaoHoras * 3600_000
    ) {
      alertas.push({
        tipo: "venda_sem_confirmacao_mapa",
        chave: m.chave,
        quadra: m.quadra,
        lote: m.lote,
        resumo:
          `${m.corretorNome} ${m.tipo === "venda" ? "registrou venda" : "marcou"} a Quadra ${m.quadra}, Lote ${m.lote}` +
          `${m.clienteNome ? ` para ${m.clienteNome}` : ""} às ${horaCurta(m.dataHora)}, ` +
          `mas a versão mais recente do mapa oficial (depois do prazo de ${config.prazoConfirmacaoHoras}h) ` +
          `ainda mostra esse lote como disponível.`,
        marcacaoIds: [m.id],
        evidencias: [m.textoOriginal],
        criadoEm: agora,
      });
    }
    if (m.confianca === "baixa") {
      alertas.push({
        tipo: "baixa_confianca",
        chave: m.chave,
        quadra: m.quadra,
        lote: m.lote,
        resumo:
          `A leitura da marcação da Quadra ${m.quadra}, Lote ${m.lote} feita por ${m.corretorNome} ` +
          `ficou com confiança baixa e foi enviada para conferência, sem alterar o mapa.`,
        marcacaoIds: [m.id],
        evidencias: [m.textoOriginal],
        criadoEm: agora,
      });
    }
  }

  // 2) Duplicidade: mesmo lote, clientes DIFERENTES (ou corretores
  //    diferentes com clientes diferentes). Mesmo cliente com vários lotes,
  //    ou repetindo o mesmo lote, NÃO é duplicidade. Marcação que virou
  //    LOTE LIVRE não conta mais como vigente para duplicidade.
  for (const [chave, listaBruta] of porChave) {
    const lista = listaBruta.filter((m) => m.estado !== "lote_livre");
    if (lista.length < 2) continue;
    const ordenadas = [...lista].sort((x, y) => x.dataHora.getTime() - y.dataHora.getTime());
    for (let i = 1; i < ordenadas.length; i++) {
      const a = ordenadas[0];
      const b = ordenadas[i];
      const clientesDiferentes =
        !!a.clienteNome &&
        !!b.clienteNome &&
        normalizarTexto(a.clienteNome) !== normalizarTexto(b.clienteNome);
      if (clientesDiferentes) {
        alertas.push({
          tipo: "duplicidade",
          chave,
          quadra: b.quadra,
          lote: b.lote,
          resumo: resumoDuplicidade(a, b),
          marcacaoIds: [a.id, b.id],
          evidencias: [a.textoOriginal, b.textoOriginal],
          criadoEm: agora,
        });
      }
    }
  }

  // 3) Vermelho NOVO no mapa sem marcação no grupo (mudou sem origem).
  if (opcoes.pontosAnteriores) {
    for (const [chave, ponto] of mapaAtual) {
      if (!statusEhVermelho(ponto.status)) continue;
      const anterior = mapaAnterior.get(chave);
      if (anterior && statusEhVermelho(anterior.status)) continue; // já era vermelho
      if ((porChave.get(chave) ?? []).length > 0) continue; // tem marcação no grupo
      alertas.push({
        tipo: "mapa_sem_marcacao",
        chave,
        quadra: ponto.quadra,
        lote: ponto.lote,
        resumo:
          `A Quadra ${ponto.quadra}, Lote ${ponto.lote} passou a constar como indisponível ` +
          `na nova versão do mapa oficial, sem marcação correspondente nos grupos monitorados.`,
        marcacaoIds: [],
        evidencias: [],
        criadoEm: agora,
      });
    }
  }

  // 4) Estados/cores por lote. Marcação LOTE LIVRE não segura o lote:
  //    sem outra marcação vigente, a bolinha volta a azul (disponível).
  const estados: EstadoLote[] = [];
  const chaves = new Set<string>([...mapaAtual.keys(), ...porChave.keys()]);
  for (const chave of chaves) {
    const ponto = mapaAtual.get(chave);
    const lista = (porChave.get(chave) ?? []).filter((m) => m.estado !== "lote_livre");
    if (!ponto && lista.length === 0) continue;
    const cor: CorBolinha = statusEhVermelho(ponto?.status)
      ? "vermelho"
      : lista.length > 0
        ? "amarelo"
        : "azul";
    const referencia = lista[0] ?? ponto!;
    estados.push({
      chave,
      quadra: referencia.quadra,
      lote: referencia.lote,
      statusMapa: ponto?.status ?? null,
      corBolinha: cor,
      corHex: COR_BOLINHA[cor],
      marcacoesAtivas: lista,
      // Em negociação: bolinha segue amarela, mas a tela mostra a
      // interrogação com o rótulo (regra de 23/12/2026 16:20).
      ...(!statusEhVermelho(ponto?.status) &&
      lista.some((x) => x.estado === "em_negociacao")
        ? { emNegociacao: true }
        : {}),
    });
  }

  return { estados, alertas, marcacoes };
}

// ── Ranking de corretores (regra das 4h do Rafael) ──────────────────────────

export interface EntradaRanking {
  marcacao: Marcacao;
  /** Quando o mapa oficial confirmou; null = ainda não confirmou. */
  confirmadaEm: Date | null;
  /** Duplicidade ainda sem decisão — não conta para ninguém. */
  duplicidadePendente?: boolean;
  /** Depois de resolvida, conta só para quem ficou com o lote. */
  vencedorDuplicidade?: boolean;
}

export interface LinhaRankingMotor {
  corretor: string;
  vendasConfirmadas: number;
}

export function calcularRanking(
  entradas: EntradaRanking[],
  config: ConfigMonitoramento = CONFIG_PADRAO
): LinhaRankingMotor[] {
  const prazoMs = config.prazoConfirmacaoHoras * 3600_000;
  const contagem = new Map<string, number>();
  for (const e of entradas) {
    if (!e.confirmadaEm) continue;
    const delta = e.confirmadaEm.getTime() - e.marcacao.dataHora.getTime();
    if (delta < 0 || delta > prazoMs) continue; // confirmou fora do prazo: não conta
    if (e.duplicidadePendente && !e.vencedorDuplicidade) continue;
    contagem.set(e.marcacao.corretorNome, (contagem.get(e.marcacao.corretorNome) ?? 0) + 1);
  }
  return [...contagem.entries()]
    .map(([corretor, vendasConfirmadas]) => ({ corretor, vendasConfirmadas }))
    .sort((a, b) => b.vendasConfirmadas - a.vendasConfirmadas || a.corretor.localeCompare(b.corretor));
}
