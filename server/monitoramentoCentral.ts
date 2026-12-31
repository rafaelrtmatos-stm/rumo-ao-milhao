// ============================================================
// CENTRAL DO MONITORAMENTO (pedidos do Rafael, 25/12/2026): de um lugar
// só saem o ranking, os horários das reservas, o mapa por corretor e o
// que precisa dele. Conta pura; as rotas ficam no webhook.
//
// Quem vendeu cada lote, nesta ordem:
//   1. o que ele decidiu à mão;
//   2. a venda cadastrada no sistema;
//   3. a marcação do grupo que o mapa confirmou (a PRIMEIRA);
//   4. saiu vermelho no mapa e só um corretor marcou → possível ("?").
// Marcou, venceu e o lote não saiu vendido → perde a pontuação.
// ============================================================
import { encontrarEmpreendimento, statusNormalizado, type LinhaEmpreendimento } from "./cadastroMapaPontos.js";
import { chaveDoLote, type MarcacaoBanco } from "./marcarLote.js";
import { reservaDoPainel, situacaoDoLote, ultimaReservaDoPonto } from "./mapaReservas.js";
import { COR_DO_DONO, coresDosCorretores } from "../src/monitoramento/coresCorretor.js";
import { nomeCurto, nomeDoCorretor } from "../src/monitoramento/marcarTexto.js";
import { extrairLotes, extrairLotesSemQuadra, normalizarTexto } from "../src/monitoramento/motor.js";

export interface CorretorConfig {
  id: string;
  nome: string;
  cor?: string;
  /** Outros nomes e contatos da mesma pessoa. */
  nomes?: string[];
  jids?: string[];
  /** Ids de quem foi juntado a este (decisões antigas continuam valendo). */
  antigos?: string[];
  /** É ele: o aviso de reserva vencendo é só para o dele. */
  dono?: boolean;
}
export interface Decisao { r: string; por?: string; em: string; titulo?: string; mapa?: string; rotulo?: string; lote?: string; antes?: any }
export interface VendaCentral { id: string; empreendimentoId: string; quadra: unknown; lote: unknown; vendedor: string; status: string; data: string }

export type SituacaoCentral = "vendido" | "possivel" | "contando" | "vencida";
export interface LoteCentral {
  emp: string;
  k: string;
  q: string;
  l: string;
  c: string;
  s: SituacaoCentral;
  /** Data que conta no período. */
  em: string;
  fonte: "grupo" | "sistema" | "voce";
  grupo: string;
  /** Vermelho no último mapa em PDF lido. */
  pdf: boolean;
}
export interface HorarioCentral {
  id: string;
  emp: string;
  q: string;
  l: string;
  c: string;
  em: string;
  fim: string;
  s: "contando" | "vendido" | "possivel" | "vencida" | "outro";
  /** Reserva vencida sem destino: a marcação venceu pelo prazo e o
   *  lote NÃO vendeu nem foi reservado de novo depois (nem por outra
   *  marcação, nem direto no mapa). É a aba "Reservas vencidas". */
  semDestino: boolean;
  grupo: string;
  msg: string;
  texto: string;
  /** Trilha da EDITADA nas listas (28/12/2026, prévia aprovada): a
   *  mensagem desta marcação foi editada no grupo — a versão que
   *  vale é ESTA (a linha normal), com a hora da última edição e as
   *  versões anteriores logo abaixo, da mais recente pra mais
   *  antiga. O texto de cada versão anterior vem do evento da
   *  trilha (gravado na edição) ou da linha corrigida da marcação;
   *  quando nenhum dos dois guarda, vai vazio e a tela mostra a
   *  versão sem a citação — nada é inventado. */
  editadaEm?: string;
  anteriores?: { lotes: { q: string; l: string }[]; texto: string }[];
  /** Trilha da APAGADA nas listas (28/12/2026, prévia aprovada): a
   *  mensagem foi apagada no grupo — a marcação foi desfeita e o
   *  lote liberado (o fundo NÃO muda), mas o item FICA na lista,
   *  opaco, com a hora em que apagou. Itens assim têm s "outro" e
   *  nunca entram em Contando/Vencidas: vivem na aba Histórico. */
  apagadaEm?: string;
  /** Tipo da marcação apagada ("venda" | "marcacao"), pra frase do
   *  item ("a venda/a reserva foi desfeita e o lote liberado"). */
  tipoMarcacao?: string;
}
export interface PendenciaCentral {
  id: string;
  /** Decisões que o botão grava (uma por lote). */
  ids: string[];
  t: "dup" | "pos" | "msg";
  titulo: string;
  mapa: string;
  detalhe: string;
  opcoes: { rotulo: string; r: string }[];
  conversa: { jid: string; mensagemId: string } | null;
  em: string;
  partes?: { quadras: string; lotes: string };
  /** Só para ele saber (lote liberado, cancelado): sem botão de marcar. */
  soVer?: boolean;
}

const ABERTA = new Set(["aguardando_confirmacao", "em_negociacao"]);
const comparavel = (n: string) => normalizarTexto(nomeDoCorretor(String(n || "").replace(/\(.*?\)/g, " "))).replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Ele aparece com nomes diferentes (no grupo, nas vendas, como
 *  administrador): junta tudo numa pessoa só, em cinza. */
export function comODono(config: CorretorConfig[], pessoas: { nome: string; jid?: string | null }[], jidsDono: string[]): CorretorConfig[] {
  const marcado = config.find((c) => c.dono);
  if (marcado) return config.map((c) => (c === marcado && !c.cor ? { ...c, cor: COR_DO_DONO } : c));
  const nomeGrupo = pessoas.find((p) => p.jid && jidsDono.includes(p.jid))?.nome;
  if (!nomeGrupo) return config;
  const partes = comparavel(nomeGrupo).split(" ").filter(Boolean);
  const nomes = [...new Set(pessoas.map((p) => p.nome).filter((n) => {
    if (!n) return false;
    const ps = comparavel(n).split(" ");
    return comparavel(n) === partes.join(" ") || (partes.length > 1 && partes.every((x) => ps.includes(x))) || (/\(administrador\)/i.test(n) && ps[0] === partes[0]);
  }))];
  const ja = config.find((c) => (c.jids || []).some((j) => jidsDono.includes(j)) || [c.nome, ...(c.nomes || [])].some((n) => nomes.some((x) => comparavel(x) === comparavel(n))));
  if (ja) return config.map((c) => (c === ja ? { ...c, cor: c.cor || COR_DO_DONO, nomes: [...(c.nomes || []), ...nomes], jids: [...new Set([...(c.jids || []), ...jidsDono])] } : c));
  return [{ id: `n:${partes.join(" ")}`, nome: nomeCurto(nomeDoCorretor(nomeGrupo)), cor: COR_DO_DONO, nomes, jids: jidsDono }, ...config];
}

/** Junta nomes e contatos da mesma pessoa. A Configuração manda; quem não
 *  está nela entra pelo contato, ou pelo nome. */
export function identificarCorretores(
  pessoas: { nome: string; jid?: string | null }[],
  config: CorretorConfig[]
): { lista: { id: string; nome: string; cor: string; nomeOriginal: string; jids: string[] }[]; achar: (nome: string, jid?: string | null) => string } {
  const lista = config.map((c) => ({ ...c, nomes: [c.nome, ...(c.nomes || [])].map(comparavel), jids: [...(c.jids || [])] }));
  const achar = (nome: string, jid?: string | null) => {
    const n = comparavel(nome);
    const c = lista.find((x) => (jid && x.jids.includes(jid)) || (n && x.nomes.includes(n)));
    return c?.id || "";
  };
  for (const p of pessoas) {
    if (!p.nome) continue;
    const id = achar(p.nome, p.jid);
    if (id) {
      const c = lista.find((x) => x.id === id)!;
      if (p.jid && !c.jids.includes(p.jid)) c.jids.push(p.jid);
      continue;
    }
    const n = comparavel(p.nome);
    if (!n) continue;
    lista.push({ id: `n:${n}`, nome: nomeCurto(nomeDoCorretor(p.nome)) || p.nome.trim(), nomes: [n], jids: p.jid ? [p.jid] : [] });
  }
  const cores = coresDosCorretores(lista.map((c) => c.id), Object.fromEntries(lista.filter((c) => c.cor).map((c) => [c.id, c.cor!])));
  return { lista: lista.map((c) => ({ id: c.id, nome: c.nome, cor: cores[c.id], nomeOriginal: c.nome, jids: c.jids })), achar };
}

export const cmpLote = (a: string, b: string) => a.localeCompare(b, "pt", { numeric: true });
export function juntaLotes(ls: string[]): string {
  const n = [...new Set(ls)].sort(cmpLote);
  if (n.length > 2 && n.every((x) => /^\d+$/.test(x)) && Number(n[n.length - 1]) - Number(n[0]) === n.length - 1) return `${n[0]} a ${n[n.length - 1]}`;
  return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`;
}

/** Evento bruto da trilha (linha de mon_historico gravada pelo
 *  webhook ao processar a edição/exclusão da mensagem). */
export interface EventoBrutoCentral { acao: string; em: string; detalhe?: any }
/** Evento da trilha já resolvido pro empreendimento canônico:
 *  a marcação foi editada (saiu de `de`, passou a valer em `para`)
 *  ou apagada (saiu de `de` e o lote liberou). */
export interface EventoCentral {
  emp: string;
  tipo: "editada" | "apagada";
  /** ISO da edição/exclusão (a hora do evento, não a da postagem). */
  em: string;
  de: { q: string; l: string }[];
  para: { q: string; l: string }[];
  /** Quem marcou a mensagem original. */
  por: string;
  /** ISO da postagem original da marcação. */
  marcadaEm: string;
  tipoMarcacao: string;
}

export interface EntradaCentral {
  marcacoes: MarcacaoBanco[];
  vendas: VendaCentral[];
  linhas: LinhaEmpreendimento[];
  corretores: CorretorConfig[];
  decisoes: Record<string, Decisao>;
  agora: Date;
  prazoHoras?: number;
  nomeMapa: (emp: LinhaEmpreendimento) => string;
  /** Trilha de editadas/apagadas (mon_historico), mais novos primeiro. */
  eventos?: EventoBrutoCentral[];
  /** Vermelhos dos mapas em PDF já lidos ("quadra-lote"). Vermelho dentro
   *  do prazo de quem marcou confirma a venda dele. */
  vermelhosPdf?: { empreendimento: string; em: string; lotes: string[] }[];
  /** Lotes que ele guardou no Mapa de reservas: vermelho no PDF não quer
   *  dizer vendido. "empreendimentoId|quadra-lote". */
  guardados?: string[];
}

export function montarCentral(e: EntradaCentral) {
  const prazoMs = (e.prazoHoras || 24) * 3600_000;
  const agora = e.agora.getTime();
  const { lista: corretores, achar } = identificarCorretores(
    // Do primeiro que marcou ao mais novo: a cor de cada um não troca.
    [...[...e.marcacoes].sort((a, b) => +new Date(a.ocorrida_em) - +new Date(b.ocorrida_em)).map((m) => ({ nome: m.corretor_nome || "", jid: m.corretor_jid })), ...e.vendas.map((v) => ({ nome: v.vendedor }))],
    e.corretores
  );
  const nomeC = (id: string) => corretores.find((c) => c.id === id)?.nome || "Sem nome";
  const primeiro = (id: string) => {
    const n = nomeC(id);
    const p = n.split(" ")[0];
    return corretores.filter((c) => c.nome.split(" ")[0] === p).length > 1 ? n : p;
  };

  const status = new Map<string, Map<string, string>>();
  for (const l of e.linhas) {
    const m = new Map<string, string>();
    for (const p of l.data?.mapaPontos || []) m.set(chaveDoLote(p?.quadra, p?.lote), statusNormalizado(p?.status) || "disponivel");
    if (m.size) status.set(l.id, m);
  }
  // Etapas do mesmo lugar (Paes 1ª está inteira dentro da 2ª): o lote vale
  // uma vez, no mapa maior.
  const base = (l: LinhaEmpreendimento) => normalizarTexto(l.data?.nome || "").replace(/\s*\d+\s*[ªºA]?\s*ETAPA.*$/, "").trim();
  const canon = (id: string, k: string): string => {
    const l = e.linhas.find((x) => x.id === id);
    if (!l) return id;
    const irmas = e.linhas.filter((x) => x.id !== id && base(x) === base(l) && status.get(x.id)?.has(k));
    const maior = irmas.sort((a, b) => status.get(b.id)!.size - status.get(a.id)!.size)[0];
    // Lote que só existe na outra etapa (Q42 é da 3ª do Paes): é dela.
    if (maior && status.has(id) && !status.get(id)!.has(k)) return maior.id;
    return maior && status.get(maior.id)!.size > (status.get(id)?.size || 0) ? maior.id : id;
  };
  const nomeMapa = (id: string) => {
    const l = e.linhas.find((x) => x.id === id);
    return l ? e.nomeMapa(l) : "";
  };

  // ── Prova de descida (29/12/2026) ────────────────────────────
  // Uma marcação ABERTA só segura o lote — e só gera timer no
  // Contando — se ela DESCEU pro cadastro: ou a própria linha
  // guarda o carimbo da descida (data.descida.aplicada), ou o
  // histórico da bolinha prova que foi ESTA mensagem que reservou
  // o lote (a derivação pode regravar a linha e apagar o carimbo;
  // o histórico da bolinha é a fonte da verdade, igual na
  // descida). Marcação pendente que NÃO desceu (barrada porque o
  // lote já estava reservado, recado que o cadastro não acolheu)
  // não conta timer: ela vive na Revisão/pendências. Foi o caso
  // da Q11 do Paes: o Contando contava a marcação do Ivanilson
  // pro L16 (que nunca desceu — a reserva do cadastro era a do
  // Rafael) e o recado das 16:14 pro L17 (a reserva real era a
  // das 13:49, já vencida).
  const provasDescida = new Set<string>();
  for (const l of e.linhas) {
    for (const p of l.data?.mapaPontos || []) {
      const hist = Array.isArray((p as any)?.historico) ? (p as any).historico : [];
      for (const h of hist) {
        if (h?.origem !== "monitoramento" || typeof h?.mensagemId !== "string" || !h.mensagemId) continue;
        if (String(h?.para ?? h?.novoStatus ?? "").trim().toLowerCase() !== "reservado") continue;
        provasDescida.add(`${h?.chave || chaveDoLote(p?.quadra, p?.lote)}|${h.mensagemId}`);
        provasDescida.add(`${chaveDoLote(p?.quadra, p?.lote)}|${h.mensagemId}`);
      }
    }
  }
  const desceu = (m: MarcacaoBanco): boolean => {
    if ((m.data as any)?.descida?.aplicada === true) return true;
    const curto = String(m.mensagem_id || "").split(":").pop() || "";
    return !!curto && provasDescida.has(`${chaveDoLote(m.quadra, m.lote)}|${curto}`);
  };

  interface Marca { m: MarcacaoBanco; c: string; ini: number; fim: number; desceu: boolean }
  const porLote = new Map<string, { emp: string; k: string; q: string; l: string; marcas: Marca[] }>();
  const pegar = (emp: string, q: unknown, l: unknown) => {
    const k = chaveDoLote(q, l);
    const id = canon(emp, k);
    const chave = `${id}|${k}`;
    if (!porLote.has(chave)) {
      const [qq, ...ll] = k.split("-");
      porLote.set(chave, { emp: id, k, q: qq, l: ll.join("-"), marcas: [] });
    }
    return porLote.get(chave)!;
  };
  const donos = new Map<string, string>();
  // Reservas canceladas (pedido do Rafael, 28/12/2026): a marcação
  // encerrada com estado "cancelada" — desistência/cancelamento no
  // grupo ou a mensagem da marcação apagada — não segura o lote, mas
  // a chave fica guardada pra classificação do mapa separar, entre os
  // lotes livres de hoje, os que já tiveram uma reserva cancelada.
  const canceladas = new Set<string>();
  // Linhas que a trilha das listas reaproveita (28/12/2026): a
  // cancelada por MENSAGEM APAGADA guarda o texto original da
  // mensagem (o item continua na lista, opaco) e a corrigida guarda
  // o texto da versão anterior de uma edição — agrupadas pela
  // mensagem (mensagem_id = id da linha em mon_mensagens).
  const apagadasPorMensagem = new Map<string, MarcacaoBanco[]>();
  const corrigidasPorMensagem = new Map<string, MarcacaoBanco[]>();
  const guardarLinha = (mapa: Map<string, MarcacaoBanco[]>, m: MarcacaoBanco) => {
    const k = String(m.mensagem_id || "");
    if (!k) return;
    mapa.set(k, [...(mapa.get(k) || []), m]);
  };
  for (const m of [...e.marcacoes].sort((a, b) => +new Date(a.ocorrida_em) - +new Date(b.ocorrida_em))) {
    const texto = /etapa/i.test(m.texto_original || "") ? m.texto_original || "" : "";
    const kd = `${m.empreendimento_id}|${texto}`;
    if (!donos.has(kd)) donos.set(kd, encontrarEmpreendimento(e.linhas, m.empreendimento_id || "", texto)?.id || "");
    const emp = donos.get(kd)!;
    if (m.estado === "cancelada") {
      if (emp) { const k = chaveDoLote(m.quadra, m.lote); canceladas.add(`${canon(emp, k)}|${k}`); }
      if (m.data?.origem === "mensagem_apagada") guardarLinha(apagadasPorMensagem, m);
      continue;
    }
    if (m.estado === "corrigida") { guardarLinha(corrigidasPorMensagem, m); continue; }
    if (m.estado === "liberada" && m.data?.encerradaPor !== "prazo_vencido") continue;
    if (!emp) continue;
    const ini = +new Date(m.ocorrida_em);
    pegar(emp, m.quadra, m.lote).marcas.push({
      m, ini, c: achar(m.corretor_nome || "", m.corretor_jid), fim: m.expira_em ? +new Date(m.expira_em) : ini + prazoMs,
      desceu: desceu(m),
    });
  }
  const guardados = new Set((e.guardados || []).map((g) => {
    const [id, k] = g.split("|");
    return `${canon(id, k)}|${k}`;
  }));
  const noPdf = new Set<string>();
  const vistoVermelho = new Map<string, number[]>();
  const lidos = new Set<string>();
  for (const v of [...(e.vermelhosPdf || [])].sort((a, b) => +new Date(b.em) - +new Date(a.em))) {
    const emp = encontrarEmpreendimento(e.linhas, v.empreendimento, "")?.id;
    if (!emp) continue;
    const ultimo = !lidos.has(emp);
    lidos.add(emp);
    for (const p of v.lotes) {
      const i = p.indexOf("-");
      const k = chaveDoLote(p.slice(0, i), p.slice(i + 1));
      const chave = `${canon(emp, k)}|${k}`;
      if (guardados.has(chave)) continue;
      if (ultimo) noPdf.add(chave);
      vistoVermelho.set(chave, [...(vistoVermelho.get(chave) || []), +new Date(v.em)]);
    }
  }
  const vendaDe = new Map<string, VendaCentral>();
  for (const v of e.vendas) {
    if (/cancel|desist/i.test(v.status || "")) continue;
    for (const lote of String(v.lote ?? "").split(/[,;/]|\se\s/).map((x) => x.trim()).filter(Boolean)) {
      const r = pegar(v.empreendimentoId, v.quadra, lote);
      const kk = `${r.emp}|${r.k}`;
      const antes = vendaDe.get(kk);
      if (!antes || (!antes.vendedor && v.vendedor)) vendaDe.set(kk, v);
    }
  }

  // ── Reserva atual do CADASTRO (a da bolinha) ────────────────
  // A reserva gravada direto no cadastro (botão Reservar do
  // Monitoramento) não tem marcação do grupo por trás: a história
  // dela é o histórico da bolinha — ultimaReservaDoPonto devolve
  // a data em que a reserva atual nasceu. É com ela que a
  // decisão dono: atribui a reserva do painel (ramo próprio no
  // laço abaixo): sem essa data, nada é inventado.
  // Desde 31/12/2026 a bolinha guarda também DE QUEM é a reserva: a do
  // painel manda no nome, e a do próprio Rafael não vence.
  const reservaCadastro = new Map<string, { em: string; c: string; painel: boolean; dele: boolean }>();
  const eleC = corretores.find((c) => e.corretores.some((x) => x.id === c.id && x.dono))?.id || achar("Rafael Tavares") || achar("Rafael Tavares Corretor");
  const venceu = new Map<string, { c: string; em: string }>();
  for (const l of e.linhas) {
    for (const p of l.data?.mapaPontos || []) {
      const st = statusNormalizado(p?.status) || "disponivel";
      const rv = (p as any)?.reservaVencida;
      if (st !== "reservado" && !(st === "disponivel" && rv)) continue;
      const k = chaveDoLote(p?.quadra, p?.lote);
      const chave = `${canon(l.id, k)}|${k}`;
      if (st === "disponivel") {
        const c = achar(rv.corretor || "", rv.corretorJid);
        if (c) { venceu.set(chave, { c, em: rv.marcadaEm || rv.venceuEm || "" }); pegar(l.id, p.quadra, p.lote); }
        continue;
      }
      const s = situacaoDoLote(p, agora), dele = s.classe === "dele" || s.classe === "cliente";
      const em = s.em || ultimaReservaDoPonto(p)?.data;
      if (!em) continue;
      reservaCadastro.set(chave, { em, c: dele ? eleC : achar(s.dono || ""), painel: !!reservaDoPainel(p) && s.classe !== "livre", dele });
      if (dele || reservaDoPainel(p)) pegar(l.id, p.quadra, p.lote);
    }
  }

  const lotes: LoteCentral[] = [];
  const dups: { emp: string; q: string; l: string; k: string; a: Marca; b: Marca }[] = [];
  const poss: { emp: string; q: string; l: string; k: string; a: Marca }[] = [];
  const final = new Map<string, LoteCentral | null>();
  // "De quem é?": lote vendido que ele mesmo atribuiu, com ou sem marcação.
  for (const id of Object.keys(e.decisoes)) {
    const m = /^dono:([^|]+)\|([^-]+)-(.+)$/.exec(id);
    if (m && e.linhas.some((l) => l.id === m[1])) pegar(m[1], m[2], m[3]);
  }
  for (const [chave, x] of porLote) {
    const st = status.get(x.emp)?.get(x.k) || "";
    const vermelho = ["vendido", "indisponivel", "bloqueado"].includes(st) || (st === "reservado" && noPdf.has(chave));
    const venda = vendaDe.get(chave);
    const por = (c: string, s: SituacaoCentral, em: string, fonte: LoteCentral["fonte"], grupo = ""): LoteCentral => ({ emp: x.emp, k: x.k, q: x.q, l: x.l, c, s, em, fonte, grupo, pdf: noPdf.has(chave) });
    const a = x.marcas[0];
    const grupoDe = (m?: Marca) => String(m?.m.data?.grupoJid || String(m?.m.mensagem_id || "").split(":")[0] || "");
    // Outro corretor marcou enquanto a reserva do primeiro valia.
    // Só é dona quem está aberta, no prazo E desceu pro cadastro
    // (29/12/2026): marcação pendente sem descida não segura lote.
    const dona = x.marcas.find((m) => ABERTA.has(m.m.estado) && m.desceu && m.fim > agora) || x.marcas.find((m) => m.m.estado === "confirmada") || a;
    const rival = dona && x.marcas.find((m) => m.c && m.c !== dona.c && m.ini >= dona.ini && m.ini < dona.fim);
    const decidido = (id: string) => {
      const d = e.decisoes[id];
      return d && { ...d, r: e.corretores.find((c) => c.antigos?.includes(d.r))?.id || d.r };
    };
    const decDup = decidido(`dup:${chave}`);
    let r: LoteCentral | null = null;
    const decDono = decidido(`dono:${chave}`);
    // Marcação do grupo com reivindicação válida AGORA (aberta,
    // descida e no prazo, ou confirmada): a autoria da reserva é
    // dela — com a decisão dono: por cima, no ramo da marcação
    // logo abaixo — e a reserva do cadastro não a atropela.
    const reivindicacaoDoGrupo = x.marcas.some((m) => (ABERTA.has(m.m.estado) && m.desceu && m.fim > agora) || m.m.estado === "confirmada");
    const cad = st === "reservado" && !venda ? reservaCadastro.get(chave) : undefined;
    if (cad && (cad.painel || (cad.dele && !decDono && (!vermelho || !dona)))) {
      r = por(cad.c, "contando", cad.em, "voce", grupoDe(dona));
    } else if (decDono && vermelho) {
      const minha = x.marcas.find((m) => m.c === decDono.r);
      r = decDono.r ? por(decDono.r, "vendido", venda?.data || minha?.m.ocorrida_em || "", "voce", grupoDe(minha)) : null;
    } else if (decDono && !venda && st === "reservado" && !reivindicacaoDoGrupo && reservaCadastro.has(chave)) {
      // Reserva do CADASTRO com o corretor escolhido na folha
      // (30/12/2026): o botão Reservar do Monitoramento pergunta
      // "Quem reservou?" e grava a decisão dono: — sem marcação
      // válida do grupo por trás, é ela que atribui a reserva do
      // painel: contando dentro do prazo (data do histórico da
      // bolinha + prazo), vencida depois; r vazio = a reserva
      // vale, sem corretor. Status e prazo não mudam — só a
      // autoria, como nas vendidas e nas reservas de marcação.
      const { em: iniReserva, dele } = reservaCadastro.get(chave)!;
      r = por(decDono.r, (dele && decDono.r === eleC) || +new Date(iniReserva) + prazoMs > agora ? "contando" : "vencida", iniReserva, "voce", "");
    } else if (decDono && dona && !venda) {
      // "Editar quem vendeu" nas RESERVAS (30/12/2026, pedido dele
      // com seleção mista): a decisão dono: também governa a
      // autoria da bolinha reservada — contando (marcação aberta,
      // descida e no prazo) ou vencida — sem mexer no status, no
      // prazo nem no dono da marcação original (o histórico segue
      // com quem marcou; a decisão é a camada que prevalece, igual
      // à das vendidas). r vazio = "sem corretor": a reserva
      // continua valendo, só fica sem atribuição.
      if (ABERTA.has(dona.m.estado) && dona.desceu && dona.fim > agora) r = por(decDono.r, "contando", dona.m.ocorrida_em, "voce", grupoDe(dona));
      // Aberta e DENTRO DO PRAZO, só sem a prova de descida: NÃO é
      // vencida (correção 31/12/2026, caso Q44 do Paes) — é
      // pendência: sem situação na camada do corretor até descer
      // ou o prazo passar. "Vencida" é só com o prazo estourado.
      else if (ABERTA.has(dona.m.estado) && dona.fim > agora) r = null;
      else r = por(decDono.r, "vencida", dona.m.ocorrida_em, "voce", grupoDe(dona));
    } else if (decDup && x.marcas.some((m) => m.c === decDup.r)) {
      const m = x.marcas.find((y) => y.c === decDup.r)!;
      r = por(decDup.r, vermelho ? "vendido" : m.fim > agora ? "contando" : "vencida", m.m.ocorrida_em, "voce", grupoDe(m));
    } else if (venda) {
      r = por(achar(venda.vendedor), "vendido", venda.data, "sistema", grupoDe(a));
    } else if (dona) {
      const outros = new Set(x.marcas.map((m) => m.c));
      if (ABERTA.has(dona.m.estado) && dona.desceu && dona.fim > agora && !vermelho) r = por(dona.c, "contando", dona.m.ocorrida_em, "grupo", grupoDe(dona));
      else if (vermelho && (dona.m.estado === "confirmada" || (vistoVermelho.get(chave) || []).some((t) => t >= dona.ini && t <= dona.fim) || (ABERTA.has(dona.m.estado) && dona.desceu && dona.fim > agora))) r = por(dona.c, "vendido", dona.m.ocorrida_em, "grupo", grupoDe(dona));
      else if (vermelho) {
        const d = decidido(`pos:${chave}`);
        if (d) r = d.r ? por(d.r, "vendido", dona.m.ocorrida_em, "voce", grupoDe(dona)) : null;
        else if (outros.size === 1) {
          r = por(dona.c, "possivel", dona.m.ocorrida_em, "grupo", grupoDe(dona));
          poss.push({ ...x, a: dona });
        } else {
          const ult = x.marcas[x.marcas.length - 1];
          r = por(ult.c, "possivel", ult.m.ocorrida_em, "grupo", grupoDe(ult));
          poss.push({ ...x, a: ult });
        }
      } else if (x.marcas.some((m) => ABERTA.has(m.m.estado) && !m.desceu && m.fim > agora)) {
        // Marcação aberta DENTRO DO PRAZO que ainda não desceu:
        // pendência, nunca "vencida" (correção 31/12/2026, caso
        // Q44 do Paes). Sem situação na camada do corretor até
        // descer ou o prazo passar.
        r = null;
      } else {
        const ult = x.marcas[x.marcas.length - 1];
        r = por(ult.c, "vencida", ult.m.ocorrida_em, "grupo", grupoDe(ult));
      }
    }
    // A reserva venceu e o lote voltou a azul: fica o recado de quem era.
    const v = !r && !vermelho && venceu.get(chave);
    if (v) r = por(v.c, "vencida", v.em, "grupo");
    if (rival && dona && !decDup && !decDono && !venda && (vermelho || dona.fim > agora)) dups.push({ ...x, a: dona, b: rival });
    if (r) lotes.push(r);
    final.set(chave, r);
  }

  // ── Trilha por mensagem (28/12/2026) ─────────────────────────
  // Os eventos brutos agrupados pela mensagem: a chave do detalhe
  // (grupoJid:mensagemId) é o mensagem_id das linhas de
  // mon_marcacoes. É a ponte entre a trilha de mon_historico e os
  // itens das listas — a EDITADA enriquece o item que vale (abaixo,
  // nos horários) e a APAGADA vira item próprio (depois dos
  // horários). Os eventos resolvidos pro histórico do lote seguem
  // na seção própria, mais abaixo, sem mudança.
  interface EventoMsg {
    tipo: "editada" | "apagada"; em: string;
    de: { q: string; l: string }[]; para: { q: string; l: string }[];
    marcadaEm: string; corretorNome: string; tipoMarcacao: string;
    empreendimento: string; textoAntes: string; texto: string;
    grupo: string; msg: string;
  }
  const eventosPorMensagem = new Map<string, EventoMsg[]>();
  for (const ev of e.eventos || []) {
    if (ev.acao !== "editada" && ev.acao !== "apagada") continue;
    const det: any = ev.detalhe || {};
    if (typeof det.mensagemId !== "string" || typeof det.grupoJid !== "string") continue;
    const lotes = (lista: unknown): { q: string; l: string }[] =>
      (Array.isArray(lista) ? lista : []).flatMap((c: unknown) => {
        if (typeof c !== "string") return [];
        const i = c.indexOf("-");
        if (i <= 0 || i === c.length - 1) return [];
        return [{ q: c.slice(0, i), l: c.slice(i + 1) }];
      });
    const item: EventoMsg = {
      tipo: ev.acao, em: ev.em,
      de: lotes(det.deChaves), para: lotes(det.paraChaves),
      marcadaEm: typeof det.marcadaEm === "string" ? det.marcadaEm : "",
      corretorNome: typeof det.corretorNome === "string" ? det.corretorNome : "",
      tipoMarcacao: det.tipoMarcacao === "venda" ? "venda" : "marcacao",
      empreendimento: typeof det.empreendimento === "string" ? det.empreendimento : "",
      textoAntes: typeof det.textoAntes === "string" ? det.textoAntes : "",
      texto: typeof det.texto === "string" ? det.texto : "",
      grupo: det.grupoJid, msg: det.mensagemId,
    };
    const chaveMsg = `${det.grupoJid}:${det.mensagemId}`;
    eventosPorMensagem.set(chaveMsg, [...(eventosPorMensagem.get(chaveMsg) || []), item]);
  }
  for (const lista of eventosPorMensagem.values()) lista.sort((a, b) => +new Date(a.em) - +new Date(b.em));

  // ── Horários: uma linha por marcação ─────────────────────────
  const horarios: HorarioCentral[] = [];
  for (const [chave, x] of porLote) {
    const r = final.get(chave);
    for (const m of x.marcas) {
      const p = /^([^:]+@g\.us):(.+)$/.exec(m.m.mensagem_id || "");
      const conta = ABERTA.has(m.m.estado) && m.desceu && m.fim > agora && r?.s === "contando" && r.c === m.c;
      // Aberta e dentro do prazo (tenha descido ou não): ainda NÃO
      // venceu — sem resultado no lote, a linha é "outro", nunca
      // "vencida" (correção 31/12/2026, caso Q44 do Paes).
      const abertaNoPrazo = ABERTA.has(m.m.estado) && m.fim > agora;
      // Vencida sem destino: venceu pelo prazo (liberada por
      // prazo_vencido, ou aberta com o prazo já estourado) e o lote
      // não teve outro destino: o resultado final não é venda nem
      // reserva contando, e a bolinha hoje não está vendida nem
      // reservada (reserva nova pelo site/manual também tira da aba).
      const st = status.get(x.emp)?.get(x.k) || "";
      const venceu = (m.m.estado === "liberada" && m.m.data?.encerradaPor === "prazo_vencido") || (ABERTA.has(m.m.estado) && m.fim <= agora);
      // Quem nunca desceu nunca FOI uma reserva: não vira "reserva
      // vencida" quando o prazo da marcação passa (29/12/2026).
      const semDestino = venceu && m.desceu && !(r && r.s !== "vencida") && !["vendido", "indisponivel", "bloqueado", "reservado"].includes(st);
      // Trilha da EDITADA: a mensagem desta marcação foi editada no
      // grupo — esta linha é a versão que VALE; a hora da última
      // edição e as versões anteriores (da mais recente pra mais
      // antiga) vão junto pro item mostrar a cadeia. Só entra se o
      // lote desta linha está no destino da última edição (é a
      // versão atual da mensagem).
      const evsMsg = eventosPorMensagem.get(String(m.m.mensagem_id || "")) || [];
      const eds = evsMsg.filter((ev) => ev.tipo === "editada");
      let editadaEm: string | undefined;
      let anteriores: HorarioCentral["anteriores"];
      if (eds.length) {
        const ultima = eds[eds.length - 1];
        const kEste = chaveDoLote(x.q, x.l);
        if (ultima.para.some((y) => chaveDoLote(y.q, y.l) === kEste)) {
          editadaEm = ultima.em;
          const corrigidas = corrigidasPorMensagem.get(String(m.m.mensagem_id || "")) || [];
          anteriores = [...eds].reverse().map((ev) => ({
            lotes: ev.de,
            // O texto da versão anterior: primeiro o que o evento
            // guardou na edição; sem ele, o da linha corrigida da
            // marcação (quando a troca preservou a linha antiga);
            // sem nenhum dos dois, vazio — a tela mostra a versão
            // sem a citação.
            texto: (ev.textoAntes || String(corrigidas.find((cm) => ev.de.some((y) => chaveDoLote(y.q, y.l) === chaveDoLote(cm.quadra, cm.lote)))?.texto_original || "")).slice(0, 160),
          }));
        }
      }
      horarios.push({
        id: m.m.id, emp: x.emp, q: x.q, l: x.l, c: m.c, em: m.m.ocorrida_em, fim: new Date(m.fim).toISOString(),
        s: conta ? "contando" : r && r.c === m.c && r.s !== "contando" ? (r.s as any) : r || abertaNoPrazo ? "outro" : "vencida",
        semDestino,
        grupo: p?.[1] || String(m.m.data?.grupoJid || ""), msg: p?.[2] || "", texto: String(m.m.texto_original || "").slice(0, 160),
        ...(editadaEm ? { editadaEm, anteriores } : {}),
      });
    }
  }
  horarios.sort((a, b) => +new Date(b.em) - +new Date(a.em));

  // ── Itens da APAGADA nas listas (28/12/2026) ─────────────────
  // A marcação desfeita pela mensagem apagada não entra nas linhas
  // acima (a linha cancelada não segura o lote — o fundo NÃO muda),
  // mas o item FICA na lista da aba Histórico, opaco, com a hora em
  // que apagou: um item por lote do que a mensagem marcava. O texto
  // vem da linha cancelada da marcação (ela guarda o original) ou
  // do texto que o evento guardou; sem nenhum dos dois, o item
  // entra sem citação — nada é inventado. Sem empreendimento
  // reconhecido, o item não entra (igual aos eventos resolvidos).
  for (const [chaveMsg, evs] of eventosPorMensagem) {
    const ap = [...evs].reverse().find((ev) => ev.tipo === "apagada");
    if (!ap || !ap.de.length) continue;
    const empBase = encontrarEmpreendimento(e.linhas, ap.empreendimento, "")?.id;
    if (!empBase) continue;
    const linhasAp = apagadasPorMensagem.get(chaveMsg) || [];
    const emAp = ap.marcadaEm || linhasAp[0]?.ocorrida_em || "";
    if (!emAp) continue;
    const cAp = linhasAp[0]
      ? achar(linhasAp[0].corretor_nome || "", linhasAp[0].corretor_jid)
      : achar(ap.corretorNome || "");
    const textoAp = String(linhasAp[0]?.texto_original || ap.texto || "").slice(0, 160);
    const fimAp = ap.tipoMarcacao === "marcacao" ? new Date(+new Date(emAp) + prazoMs).toISOString() : emAp;
    for (const loteAp of ap.de) {
      const k = chaveDoLote(loteAp.q, loteAp.l);
      const linhaLote = linhasAp.find((cm) => chaveDoLote(cm.quadra, cm.lote) === k);
      horarios.push({
        id: linhaLote?.id || `apagada:${chaveMsg}:${k}`,
        emp: canon(empBase, k), q: loteAp.q, l: loteAp.l, c: cAp, em: emAp, fim: fimAp,
        s: "outro", semDestino: false, grupo: ap.grupo, msg: ap.msg, texto: textoAp,
        apagadaEm: ap.em, tipoMarcacao: ap.tipoMarcacao,
      });
    }
  }
  horarios.sort((a, b) => +new Date(b.em) - +new Date(a.em));

  // ── Precisa de você ──────────────────────────────────────────
  const quando = (iso: string) => {
    const d = new Date(+new Date(iso) - 3 * 3600_000).toISOString();
    return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`;
  };
  const conversa = (m: Marca) => {
    const p = /^([^:]+@g\.us):(.+)$/.exec(m.m.mensagem_id || "");
    return p ? { jid: p[1], mensagemId: p[2] } : null;
  };
  const pend: PendenciaCentral[] = [];
  const agrupar = <T extends { emp: string; q: string; l: string; k: string }>(l: T[], ch: (t: T) => string) => {
    const g = new Map<string, T[]>();
    for (const t of l) g.set(ch(t), [...(g.get(ch(t)) || []), t]);
    return [...g.values()];
  };
  const titulo = (l: { q: string; l: string }[]) => {
    const qs = [...new Set(l.map((x) => x.q))].sort(cmpLote);
    return qs.map((q) => `Q${q}, LT${juntaLotes(l.filter((x) => x.q === q).map((x) => x.l))}`).join(" · ");
  };
  for (const g of agrupar(dups, (d) => `${d.emp}|${d.a.m.mensagem_id}|${d.b.m.mensagem_id}`)) {
    const { a, b, emp } = g[0];
    pend.push({
      id: `dup:${emp}|${g.map((d) => d.k).join(",")}`, ids: g.map((d) => `dup:${d.emp}|${d.k}`), t: "dup", titulo: titulo(g), mapa: nomeMapa(emp),
      detalhe: `1º ${nomeC(a.c)}, ${quando(a.m.ocorrida_em)} · 2º ${nomeC(b.c)}, ${quando(b.m.ocorrida_em)}`,
      opcoes: [{ rotulo: `Fica com ${primeiro(a.c)}`, r: a.c }, { rotulo: `Fica com ${primeiro(b.c)}`, r: b.c }],
      conversa: conversa(b) || conversa(a), em: b.m.ocorrida_em,
    });
  }
  for (const g of agrupar(poss, (d) => `${d.emp}|${d.a.c}`)) {
    const { a, emp } = g[0];
    pend.push({
      id: `pos:${emp}|${a.c}`, ids: g.map((d) => `pos:${d.emp}|${d.k}`), t: "pos",
      titulo: g.length > 6 ? `${g.length} lotes de ${nomeC(a.c)}` : titulo(g), mapa: nomeMapa(emp),
      detalhe: `${g.length > 6 ? `${titulo(g)}. ` : ""}${g.length > 1 ? "Estão vendidos" : "Está vendido"} no mapa. ${nomeC(a.c)} marcou${g.length > 1 ? "" : ` ${quando(a.m.ocorrida_em)}`}.`,
      opcoes: [{ rotulo: `Foi ${primeiro(a.c)}`, r: a.c }, { rotulo: "Não foi", r: "" }],
      conversa: conversa(a), em: a.m.ocorrida_em,
    });
  }
  // ── Trilha de editadas/apagadas (28/12/2026) ─────────────────
  // Os eventos que o webhook gravou em mon_historico quando
  // processou a edição ou a exclusão da mensagem da marcação,
  // resolvidos pro empreendimento canônico de cada lote (etapa
  // absorvida conta no mapa maior, igual às marcações). Sem
  // empreendimento reconhecido, o evento não entra — nada é
  // inventado.
  const eventos: EventoCentral[] = [];
  for (const ev of e.eventos || []) {
    if (ev.acao !== "editada" && ev.acao !== "apagada") continue;
    const det: any = ev.detalhe || {};
    const empBase = encontrarEmpreendimento(
      e.linhas,
      typeof det.empreendimento === "string" ? det.empreendimento : "",
      ""
    )?.id;
    if (!empBase) continue;
    const lotesDe = (lista: unknown): { q: string; l: string; chave: string }[] =>
      (Array.isArray(lista) ? lista : []).flatMap((c: unknown) => {
        if (typeof c !== "string") return [];
        const i = c.indexOf("-");
        if (i <= 0 || i === c.length - 1) return [];
        return [{ q: c.slice(0, i), l: c.slice(i + 1), chave: c }];
      });
    const grupos = new Map<string, { de: { q: string; l: string }[]; para: { q: string; l: string }[] }>();
    const grupoDe = (emp: string) => {
      if (!grupos.has(emp)) grupos.set(emp, { de: [], para: [] });
      return grupos.get(emp)!;
    };
    for (const x of lotesDe(det.deChaves)) grupoDe(canon(empBase, x.chave)).de.push({ q: x.q, l: x.l });
    for (const x of lotesDe(det.paraChaves)) grupoDe(canon(empBase, x.chave)).para.push({ q: x.q, l: x.l });
    for (const [emp, g] of grupos) {
      if (!g.de.length && !g.para.length) continue;
      eventos.push({
        emp,
        tipo: ev.acao,
        em: ev.em,
        de: g.de,
        para: g.para,
        por: typeof det.corretorNome === "string" ? det.corretorNome : "",
        marcadaEm: typeof det.marcadaEm === "string" ? det.marcadaEm : "",
        tipoMarcacao: det.tipoMarcacao === "venda" ? "venda" : "marcacao",
      });
    }
  }
  eventos.sort((a, b) => +new Date(b.em) - +new Date(a.em));

  pend.sort((a, b) => (a.t === b.t ? +new Date(b.em) - +new Date(a.em) : a.t === "dup" ? -1 : 1));
  // Mapa inteiro dentro de outro (a 1ª etapa está na 2ª): não aparece à parte.
  const absorvidos = e.linhas.filter((l) => {
    const ks = [...(status.get(l.id)?.keys() || [])];
    return ks.length > 0 && ks.every((k) => canon(l.id, k) !== l.id);
  }).map((l) => l.id);
  return { corretores, lotes, horarios, pendencias: pend, absorvidos, comPdf: [...lidos], canceladas: [...canceladas], eventos };
}

// ── Ajustes da aba Configuração ─────────────────────────────────
export interface AjusteGrupo { ler: boolean; pdf: boolean; emps: string[] }
export interface AjustesMonitor {
  /** Marcou, venceu e não saiu vendido → aparece o "perdeu". */
  rankingPerde: boolean;
  mostrarDuvida: boolean;
  contarDuvida: boolean;
  /** Mapa em PDF que chega no grupo atualiza as bolinhas. */
  bolinhasPdf: boolean;
  /** Tabela de preço em PDF NÃO conta como mapa (era "Fixo"). */
  ignorarTabelaPreco: boolean;
  /** Vendido com venda confirmada não volta a livre pelo mapa:
   *  só ele libera (era "Fixo" — é o selo de divergência). */
  vendidoNuncaVolta: boolean;
  grupos: Record<string, AjusteGrupo>;
}
/** Blocos do Painel do Monitoramento que ele ordena pela
 *  engrenagem (29/12/2026) — os MESMOS ids do cliente
 *  (src/monitoramento/ordemBlocos.ts); os testes prendem os dois
 *  lados. A ordem salva é DE CADA usuário: o servidor guarda e
 *  devolve só os ids que ele salvou (a junção com a ordem padrão
 *  é conta do cliente, em ordenarBlocos). */
export const BLOCOS_MONITORAMENTO_IDS = ["vencendo", "ranking", "horarios", "precisa", "mapa", "mapas", "grupos"] as const;
/** Limpa a ordem vinda da tela: só ids conhecidos, sem repetir,
 *  na ordem em que vieram. Qualquer outra coisa vira []. */
export function normalizarOrdemBlocos(v: unknown): string[] {
  const conhecidos = new Set<string>(BLOCOS_MONITORAMENTO_IDS as readonly string[]);
  const vistos = new Set<string>();
  const saida: string[] = [];
  if (Array.isArray(v)) {
    for (const x of v) {
      if (typeof x === "string" && conhecidos.has(x) && !vistos.has(x)) {
        vistos.add(x);
        saida.push(x);
      }
    }
  }
  return saida;
}
export function normalizarAjustes(b: any): AjustesMonitor {
  const sim = (v: unknown, padrao: boolean) => (typeof v === "boolean" ? v : padrao);
  const grupos: Record<string, AjusteGrupo> = {};
  for (const [jid, g] of Object.entries<any>(b?.grupos && typeof b.grupos === "object" ? b.grupos : {})) {
    if (!jid.endsWith("@g.us") || !g) continue;
    grupos[jid] = { ler: sim(g.ler, true), pdf: sim(g.pdf, true), emps: Array.isArray(g.emps) ? g.emps.filter((x: unknown) => typeof x === "string" && x) : [] };
  }
  return { rankingPerde: sim(b?.rankingPerde, true), mostrarDuvida: sim(b?.mostrarDuvida, true), contarDuvida: sim(b?.contarDuvida, false), bolinhasPdf: sim(b?.bolinhasPdf, true), ignorarTabelaPreco: sim(b?.ignorarTabelaPreco, true), vendidoNuncaVolta: sim(b?.vendidoNuncaVolta, true), grupos };
}
export function normalizarCorretores(b: any): CorretorConfig[] {
  const lista = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 80)))] : []);
  const ids = new Set<string>();
  return (Array.isArray(b) ? b : []).slice(0, 200).flatMap((c: any) => {
    const id = String(c?.id || "").slice(0, 80);
    const nome = String(c?.nome || "").trim().slice(0, 60);
    if (!id || !nome || ids.has(id)) return [];
    ids.add(id);
    return [{ id, nome, ...(/^#[0-9a-f]{6}$/i.test(c.cor || "") ? { cor: c.cor } : {}), nomes: lista(c.nomes), jids: lista(c.jids), antigos: lista(c.antigos), ...(c.dono === true ? { dono: true } : {}) }];
  });
}

/** Mensagem que o leitor não marcou: os botões prontos para resolver. */
export function sugestoesDaMensagem(
  texto: string,
  mapas: { id: string; nome: string }[],
  linhas: LinhaEmpreendimento[]
): { rotulo: string; emp: string; quadras: string; lotes: string }[] {
  const { quadras, lotes } = partesDaMensagem(texto);
  if (!quadras.length || !lotes.length) return [];
  const existe = (emp: string, qs: string[]) => {
    const l = linhas.find((x) => x.id === emp);
    const ks = new Set((l?.data?.mapaPontos || []).map((p: any) => chaveDoLote(p?.quadra, p?.lote)));
    return qs.every((q) => lotes.every((n) => ks.has(chaveDoLote(q, n))));
  };
  const cabem = mapas.filter((m) => existe(m.id, quadras));
  const ls = lotes.join(",");
  if (quadras.length === 1) return cabem.slice(0, 3).map((m) => ({ rotulo: m.nome, emp: m.id, quadras: quadras[0], lotes: ls }));
  const alvo = cabem[0] || mapas.find((m) => quadras.some((q) => existe(m.id, [q])));
  if (!alvo) return [];
  return [
    ...quadras.filter((q) => existe(alvo.id, [q])).map((q) => ({ rotulo: `Quadra ${q}`, emp: alvo.id, quadras: q, lotes: ls })),
    ...(cabem.length ? [{ rotulo: "As duas", emp: alvo.id, quadras: quadras.join(","), lotes: ls }] : []),
  ];
}
export function partesDaMensagem(texto: string): { quadras: string[]; lotes: string[] } {
  const itens = extrairLotes(texto);
  if (itens.length) return { quadras: [...new Set(itens.map((i) => i.quadra))], lotes: [...new Set(itens.map((i) => i.lote))] };
  const t = normalizarTexto(texto);
  const m = /\b(?:QUADRAS?|QD?)\.?\s*(\d{1,3})\s*(?:\/|,|&|\s+E\s+|\s+OU\s+)\s*(\d{1,3})\b/.exec(t);
  return { quadras: m ? [m[1], m[2]] : [], lotes: extrairLotesSemQuadra(texto) };
}
