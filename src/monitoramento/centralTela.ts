import { COR_DO_DONO } from "./coresCorretor";
// Contas da tela do Monitoramento (26/12/2026): filtros do ranking,
// períodos e a bolinha de cada lote no mapa por corretor. Sem React.
import type { Bola } from "./MapaToque";
import { porNome } from "../lib/porNome";

/** Ordem da lista do seletor do Mapa por corretor (pedido dele,
 *  01/01/2027, print das 23:05): o empreendimento do ÚLTIMO PDF —
 *  o de leitura automática mais recente, pelo `mapasAuto` da
 *  Central — aparece PRIMEIRO na lista; os demais seguem na ordem
 *  alfabética de sempre. Sem PDF recente de ninguém (ou com o do
 *  mais recente fora da lista), a lista é a alfabética de sempre.
 *  É só a ORDEM de exibição: a lista original não muda e a memória
 *  do último mapa olhado (ultimoMapa.ts) continua mandando em qual
 *  mapa a tela abre. */
export function ordemDoSeletorDeMapas<T extends { id: string; nome?: string | null }>(devs: readonly T[], mapasAuto?: { emp: string; em: string }[]): T[] {
  const alfabetica = porNome(devs);
  let primeiro: T | undefined;
  let maior = -Infinity;
  for (const m of mapasAuto || []) {
    const t = Date.parse(m.em);
    if (!Number.isFinite(t) || t <= maior) continue;
    const achado = alfabetica.find((x) => x.id === m.emp);
    if (achado) { maior = t; primeiro = achado; }
  }
  return primeiro ? [primeiro, ...alfabetica.filter((x) => x !== primeiro)] : alfabetica;
}

export interface CorretorTela { id: string; nome: string; cor: string; nomes?: string[]; jids?: string[]; antigos?: string[]; dono?: boolean }
export interface LoteTela { emp: string; k: string; q: string; l: string; c: string; s: "vendido" | "possivel" | "contando" | "vencida"; em: string; fonte: string; grupo: string; pdf?: boolean }
export interface HorarioTela {
  id: string; emp: string; q: string; l: string; c: string; em: string; fim: string; s: "contando" | "vendido" | "possivel" | "vencida" | "outro"; semDestino?: boolean; grupo: string; msg: string; texto: string;
  /** Trilha nas listas (28/12/2026): a mensagem foi EDITADA —
   *  editadaEm é a hora da última edição e anteriores traz as
   *  versões anteriores (mais recente primeiro), com os lotes que
   *  valiam e o texto da versão quando o registro guarda. */
  editadaEm?: string;
  anteriores?: { lotes: { q: string; l: string }[]; texto: string }[];
  /** A mensagem foi APAGADA no grupo: o item fica na lista
   *  (Histórico), opaco, com a hora em que apagou; a marcação foi
   *  desfeita e o lote liberado. */
  apagadaEm?: string;
  /** "venda" | "marcacao" — só nos itens de apagada, pra frase do
   *  desfecho ("a venda/a reserva foi desfeita..."). */
  tipoMarcacao?: string;
}
export interface PendenciaTela {
  id: string; ids: string[]; t: "dup" | "pos" | "msg"; titulo: string; mapa: string; detalhe: string;
  opcoes: { rotulo: string; r: string }[]; conversa: { jid: string; mensagemId: string } | null; em: string;
  partes?: { quadras: string; lotes: string }; soVer?: boolean;
}
export interface GrupoTela { jid: string; nome: string; ler: boolean; pdf: boolean; emps: string[] }
/** O mesmo formato de server/atualizacaoMapas.ts. dias: 0 = segunda. */
export interface QuandoAtualiza { modo: "manual" | "horas" | "auto"; horas: string[]; dias: number[]; ate: string | null }
export interface AjustesTela { rankingPerde: boolean; mostrarDuvida: boolean; contarDuvida: boolean; bolinhasPdf: boolean; ignorarTabelaPreco: boolean; vendidoNuncaVolta: boolean; grupos: Record<string, { ler: boolean; pdf: boolean; emps: string[] }> }
export interface HistoricoTela { id: string; r: string; em: string; por: string; lote: string; titulo: string; mapa: string; rotulo: string; fixo?: boolean }
/** Trilha de editadas/apagadas (28/12/2026): a mensagem da marcação
 *  foi editada (saiu de `de`, passou a valer em `para`) ou apagada
 *  (saiu de `de` e o lote liberou). Vem de mon_historico via
 *  central — só o que o pipeline processou de verdade. */
export interface EventoTela {
  emp: string; tipo: "editada" | "apagada"; em: string;
  de: { q: string; l: string }[]; para: { q: string; l: string }[];
  por: string; marcadaEm: string; tipoMarcacao?: string;
}
export interface CentralTela {
  admin: boolean; agora: string;
  corretores: CorretorTela[]; lotes: LoteTela[]; horarios: HorarioTela[]; pendencias: PendenciaTela[]; historico: HistoricoTela[];
  /** Eventos de edição/exclusão de marcações, mais novos primeiro. */
  eventos?: EventoTela[];
  empreendimentos: { id: string; nome: string }[];
  /** Mapas que já tiveram um PDF lido. */
  comPdf?: string[];
  /** Lotes com reserva cancelada ("emp|Q-L"): a marcação terminou com
   *  estado "cancelada" no servidor (desistência/cancelamento no grupo
   *  ou mensagem da marcação apagada). Só pra classificação do mapa
   *  separar, entre os livres de hoje, os que já tiveram uma reserva
   *  cancelada — quem manda no lote continua sendo a bolinha. */
  canceladas?: string[];
  mapas: { id: string; emp: string; nome: string; em: string; arquivo: string; grupo: string; vermelhos: number; erro: string; salvo?: boolean }[];
  /** Última importação AUTOMÁTICA (mapa de grupo) por
   *  empreendimento — é o horário que o cartãozinho do canto do
   *  mapa mostra (correção dele, 01/01/2027: importação manual
   *  não move esse relógio). Ausente em respostas antigas. */
  mapasAuto?: { emp: string; em: string; /** Há um PDF mais novo no grupo, ainda não lido. */ novo?: string }[];
  /** Quando cada mapa atualiza (01/01/2027); sem escolha = só quando ele toca. */
  atualizacaoMapas?: Record<string, QuandoAtualiza>;
  grupos: GrupoTela[]; ajustes: AjustesTela; prazoHoras: number; avisoMin: number;
  /** Ordem dos blocos do Painel que ESTE usuário salvou no
   *  servidor (ordem dele, 29/12/2026 — engrenagem → Configurações
   *  do Monitoramento). Ausente/vazia = a ordem de sempre
   *  (ordemBlocos.ts). A junção com a padrão é conta do cliente. */
  ordemBlocos?: string[];
}

export const PERIODOS = ["Hoje", "Ontem", "7 dias", "30 dias", "Este mês", "Tudo", "Personalizado"] as const;
export interface Filtro { mapas: string[]; periodo: string; de: string; ate: string; corretores: string[]; grupos: string[] }
export const FILTRO_INICIAL: Filtro = { mapas: [], periodo: "Tudo", de: "", ate: "", corretores: [], grupos: [] };

/** Dia de Santarém (UTC-3), "2026-12-25". */
export const diaDe = (quando: string | number): string => {
  const t = +new Date(quando);
  return Number.isFinite(t) ? new Date(t - 3 * 3600_000).toISOString().slice(0, 10) : "";
};
export function faixaDoPeriodo(f: { periodo: string; de: string; ate: string }, agora: number): [string, string] | null {
  const hoje = diaDe(agora), atras = (n: number) => diaDe(agora - n * 86_400_000);
  switch (f.periodo) {
    case "Hoje": return [hoje, hoje];
    case "Ontem": return [atras(1), atras(1)];
    case "7 dias": return [atras(6), hoje];
    case "30 dias": return [atras(29), hoje];
    case "Este mês": return [`${hoje.slice(0, 8)}01`, hoje];
    case "Personalizado": return [f.de || "0000", f.ate || "9999"];
    default: return null;
  }
}
export const noPeriodo = (em: string, fx: [string, string] | null) => {
  if (!fx) return true; // "Tudo" inclui a venda sem data
  const d = diaDe(em);
  return !!d && d >= fx[0] && d <= fx[1];
};

export interface LinhaRanking { c: CorretorTela; vendidos: LoteTela[]; possiveis: LoteTela[]; perdeu: LoteTela[]; total: number }
export function ranking(d: CentralTela, f: Filtro, agora: number): LinhaRanking[] {
  const fx = faixaDoPeriodo(f, agora);
  const doGrupo = new Set(d.grupos.filter((g) => f.grupos.includes(g.jid)).flatMap((g) => g.emps));
  const base = d.lotes.filter((l) =>
    (!f.mapas.length || f.mapas.includes(l.emp)) &&
    (!f.grupos.length || (l.grupo ? f.grupos.includes(l.grupo) : doGrupo.has(l.emp))) &&
    noPeriodo(l.em, fx));
  return d.corretores
    .filter((c) => !f.corretores.length || f.corretores.includes(c.id))
    .map((c) => {
      const meus = base.filter((l) => l.c === c.id);
      const vendidos = meus.filter((l) => l.s === "vendido");
      // "Contar como venda" vale mesmo com o "?" escondido no mapa (31/12/2026).
      const possiveis = d.ajustes.mostrarDuvida || d.ajustes.contarDuvida ? meus.filter((l) => l.s === "possivel") : [];
      const perdeu = d.ajustes.rankingPerde ? meus.filter((l) => l.s === "vencida") : [];
      return { c, vendidos, possiveis, perdeu, total: vendidos.length + (d.ajustes.contarDuvida ? possiveis.length : 0) };
    })
    .filter((x) => x.total + x.possiveis.length + x.perdeu.length > 0)
    .sort((a, b) => b.total - a.total || b.possiveis.length - a.possiveis.length || a.perdeu.length - b.perdeu.length || a.c.nome.localeCompare(b.c.nome, "pt"));
}

/** Quem vendeu escolhido agora e ainda não devolvido pelo servidor
 *  (31/12/2026): a bolinha muda na hora e a gravação vai por trás. */
export interface DonoPendente { emp: string; k: string; q: string; l: string; r: string; vermelho: boolean }
/** Mesma regra do servidor (decisão dono:): no vermelho vira venda do
 *  escolhido, na reserva só troca a autoria; r vazio = sem corretor. */
export function aplicarDonosPendentes(lotes: LoteTela[], pend: DonoPendente[]): LoteTela[] {
  if (!pend.length) return lotes;
  const chave = (x: { emp: string; k: string }) => `${x.emp}|${x.k}`;
  const m = new Map(lotes.map((l) => [chave(l), l]));
  for (const p of pend) {
    const id = chave(p), v = m.get(id);
    if (p.vermelho) {
      if (!p.r) m.delete(id);
      else m.set(id, { ...(v || { emp: p.emp, k: p.k, q: p.q, l: p.l, em: "", grupo: "" }), c: p.r, s: "vendido", fonte: "voce" });
    } else if (v) m.set(id, { ...v, c: p.r, fonte: "voce" });
  }
  return [...m.values()];
}

const cmp = (a: string, b: string) => a.localeCompare(b, "pt", { numeric: true });
/** ["1","2","3","7"] → "1 a 3, 7". */
export function juntarLotes(ls: string[]): string {
  const n = [...new Set(ls)].sort(cmp), o: string[] = [];
  for (let i = 0; i < n.length; i++) {
    let j = i;
    while (/^\d+$/.test(n[j]) && Number(n[j + 1]) === Number(n[j]) + 1) j++;
    o.push(j - i > 1 ? `${n[i]} a ${n[j]}` : j > i ? `${n[i]}, ${n[j]}` : n[i]);
    i = j;
  }
  return o.join(", ");
}
export function porQuadra(ls: { q: string; l: string }[]): [string, string][] {
  const m = new Map<string, string[]>();
  for (const x of ls) m.set(x.q, [...(m.get(x.q) || []), x.l]);
  return [...m.entries()].sort((a, b) => cmp(a[0], b[0])).map(([q, l]) => [`Q${q}`, juntarLotes(l)]);
}

// ── Mapa por corretor ───────────────────────────────────────────
export const AZUL = "#1f5ee9", VERMELHO = "#e02020", CINZA = "#64748b";
export type TipoPonto = "vendido" | "possivel" | "contando" | "vencida" | "semCorretor" | "reservado" | "livre";
export interface PontoCorretor { tipo: TipoPonto; c: string; lote?: LoteTela }
const STATUS = (v: unknown) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const parte = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");

export function pontosPorCorretor(dev: any, lotes: LoteTela[], vencidas: boolean, duvida: boolean): Record<string, PontoCorretor> {
  const meus = new Map(lotes.filter((l) => l.emp === dev?.id).map((l) => [l.k, l]));
  const saida: Record<string, PontoCorretor> = {};
  for (const p of (dev?.mapaPontos || []) as any[]) {
    const k = `${parte(p?.quadra)}-${parte(p?.lote)}`;
    const s = STATUS(p?.status), l = meus.get(k);
    const vermelho = /^(vendid|indisponiv|bloquead)/.test(s);
    if (l && l.s === "vencida" && !vermelho) saida[k] = vencidas ? { tipo: "vencida", c: l.c, lote: l } : { tipo: /^reservad/.test(s) && !p?.reservaVencida ? "reservado" : "livre", c: "" };
    else if (l && (l.s !== "possivel" || duvida) && l.s !== "vencida") saida[k] = { tipo: l.s as TipoPonto, c: l.c, lote: l };
    else if (vermelho || l?.s === "possivel") saida[k] = { tipo: "semCorretor", c: "" };
    else saida[k] = { tipo: /^reservad/.test(s) ? "reservado" : "livre", c: "" };
  }
  return saida;
}
/** Só os lotes marcados ou vendidos no período. "Tudo" (null) devolve todos. */
export const pontosNoPeriodo = (ps: Record<string, PontoCorretor>, fx: [string, string] | null) =>
  fx ? Object.fromEntries(Object.entries(ps).filter(([, p]) => p.lote?.em && noPeriodo(p.lote.em, fx))) : ps;
/** `duvida` = chave "Mostrar ? no mapa": desligada, vermelho liso (31/12/2026). */
export function bolaDoPonto(p: PontoCorretor, cor: (id: string) => string, duvida = true): Bola {
  const semDono: Bola = duvida ? { cor: VERMELHO, marca: "duvida" } : { cor: VERMELHO };
  switch (p.tipo) {
    case "vendido": return p.c ? { cor: cor(p.c), metade: VERMELHO } : semDono;
    case "possivel": return duvida ? { cor: cor(p.c), metade: VERMELHO, marca: "duvida" } : semDono;
    case "contando": return { cor: cor(p.c), marca: "contando" };
    case "vencida": return { cor: AZUL, marca: "vencida" };
    case "semCorretor": return semDono;
    case "reservado": return { cor: CINZA };
    default: return { cor: AZUL };
  }
}
/** Tipos de bolinha que recebem atribuição no "Editar quem vendeu"
 *  em lote (30/12/2026): vendida, possível venda, vendida sem
 *  corretor e reservada (contando ou vencida). Livre — e a reservada
 *  sem marcação por trás (tipo "reservado", que não tem lote na
 *  Central) — ficam de fora: não há venda nem reserva marcada pra
 *  atribuir, e nada nelas muda. */
export const TIPOS_QUEM_VENDEU: TipoPonto[] = ["vendido", "possivel", "semCorretor", "contando", "vencida"];
export function dividirSelecaoQuemVendeu<T extends { tipo: TipoPonto }>(itens: T[]): { entram: T[]; fora: T[] } {
  const entram: T[] = [], fora: T[] = [];
  for (const i of itens) (TIPOS_QUEM_VENDEU.includes(i.tipo) ? entram : fora).push(i);
  return { entram, fora };
}
export function contarPontos(ps: Record<string, PontoCorretor>) {
  const porC = new Map<string, Record<"vendido" | "possivel" | "contando" | "vencida", number>>();
  let sem = 0, livre = 0, reservado = 0;
  for (const p of Object.values(ps)) {
    if (p.tipo === "semCorretor" || (p.tipo === "vendido" && !p.c)) sem++;
    else if (p.tipo === "livre") livre++;
    else if (p.tipo === "reservado") reservado++;
    else {
      const o = porC.get(p.c) || { vendido: 0, possivel: 0, contando: 0, vencida: 0 };
      o[p.tipo as "vendido"]++;
      porC.set(p.c, o);
    }
  }
  return { porC, sem, livre, reservado };
}

// ── Filtro de corretores + classificação do mapa (28/12/2026) ────
/** Chaves "Q-L" dos lotes DESTE mapa que já tiveram reserva cancelada. */
export function canceladasDoMapa(d: CentralTela, emp: string): Set<string> {
  const s = new Set<string>();
  for (const x of d.canceladas || []) {
    const i = x.lastIndexOf("|");
    if (i > 0 && x.slice(0, i) === emp) s.add(x.slice(i + 1));
  }
  return s;
}
/** Status da bolinha no funil único de filtros (28/12/2026): cada
 *  bolinha cai em UMA destas linhas — as mesmas da antiga
 *  classificação do mapa, que virou a seção de status do filtro. */
export type StatusBolinha = "vendidos" | "contando" | "vencidas" | "canceladas" | "livres";
/** A linha do status de uma bolinha: vendido sem corretor e possível
 *  venda contam como vendidos (no mapa estão vermelhos); reservado
 *  pelo sistema (site/manual, sem marcação de corretor) conta nos
 *  reservados; lote livre que já teve reserva cancelada sai dos
 *  livres pras canceladas. É a mesma conta da classificação — uma
 *  fonte só, pra o número ao lado do status no filtro bater sempre
 *  com o total do mapa. */
export function statusDaBolinha(k: string, p: PontoCorretor, canceladas: ReadonlySet<string>): StatusBolinha {
  if (p.tipo === "vendido" || p.tipo === "semCorretor" || p.tipo === "possivel") return "vendidos";
  if (p.tipo === "contando" || p.tipo === "reservado") return "contando";
  if (p.tipo === "vencida") return "vencidas";
  if (canceladas.has(k)) return "canceladas";
  return "livres";
}
/** A bolinha fica acesa no funil único (corretores + status):
 *  seção sem nada marcado (null) NÃO restringe — mostra tudo daquela
 *  seção, como sempre foi; com os dois marcados, vale a interseção.
 *  Sem corretor (livre, reservado do sistema, vendido sem corretor),
 *  filtro de corretor ligado apaga — igual ao filtro de um corretor
 *  só que existia antes. */
export function pontoVisivelNoFiltro(p: PontoCorretor, marcados: ReadonlySet<string> | null, statusMarcados: ReadonlySet<StatusBolinha> | null, statusDoPonto: StatusBolinha): boolean {
  if (statusMarcados && !statusMarcados.has(statusDoPonto)) return false;
  if (!marcados) return true;
  return !!p.c && marcados.has(p.c);
}
/** A seção do funil está TODA marcada? (opção "Selecionar todos /
 *  Desmarcar todos" de cada seção, pedido do Rafael, 30/12/2026).
 *  A conta olha as MARCAS da seção — as mesmas que o contador
 *  "N marcados" do cabeçalho conta: seção limpa (null) ou parcial
 *  NÃO está toda marcada (tem item fora da seleção); só está toda
 *  marcada quando a lista de marcas cobre TODOS os itens da seção.
 *  Cada seção decide a sua, sem olhar a outra. */
export function secaoTodaMarcada<T>(marcados: readonly T[] | null, todos: readonly T[]): boolean {
  return !!marcados && todos.length > 0 && todos.every((t) => marcados.includes(t));
}
/** O estado da seção depois do toque na opção de marcar/desmarcar
 *  todos (30/12/2026): toda marcada → "Desmarcar todos" LIMPA a
 *  seção, de volta ao null (o estado de nada marcado, que não
 *  restringe — o mapa mostra tudo); qualquer outro estado →
 *  "Selecionar todos" marca a LISTA CHEIA de itens da seção (no
 *  mapa acende tudo da seção, igual ao null, mas as marcas ficam
 *  explícitas: o contador mostra o total e a opção vira "Desmarcar
 *  todos"). Seção sem itens nunca gera lista vazia de marcas (lista
 *  vazia apagaria o mapa — o null é quem diz "nada marcado"). */
export function alternarTodosDaSecao<T>(marcados: readonly T[] | null, todos: readonly T[]): T[] | null {
  if (!todos.length) return null;
  return secaoTodaMarcada(marcados, todos) ? null : [...todos];
}
/** Toque numa caixinha (30/12/2026): a tela mostra vazia a seção sem
 *  nada marcado, então o primeiro toque marca SÓ aquele item. Tirou o
 *  último → null (nada marcado = o mapa mostra tudo). */
export function alternarItemDaSecao<T>(marcados: readonly T[] | null, item: T): T[] | null {
  const base = marcados ?? [];
  const novo = base.includes(item) ? base.filter((x) => x !== item) : [...base, item];
  return novo.length ? novo : null;
}
export interface ClassificacaoMapa { vendidos: number; contando: number; vencidas: number; canceladas: number; livres: number; totalLivres: number; total: number }
/** Classificação do mapa (prévia aprovada em 28/12/2026): cada bolinha
 *  cai em UMA linha e as linhas fecham no total de lotes do mapa.
 *  Vendido sem corretor e possível venda contam como vendidos (no
 *  mapa estão vermelhos); reservado pelo sistema (site/manual, sem
 *  marcação de corretor) conta nos reservados; lote livre que já teve
 *  reserva cancelada sai dos livres pras canceladas. A última linha
 *  soma tudo que voltou a estar livre: livres + vencidas + canceladas. */
export function classificacaoDoMapa(ps: Record<string, PontoCorretor>, canceladas: ReadonlySet<string>): ClassificacaoMapa {
  let vendidos = 0, contando = 0, vencidas = 0, canc = 0, livres = 0;
  for (const [k, p] of Object.entries(ps)) {
    const s = statusDaBolinha(k, p, canceladas);
    if (s === "vendidos") vendidos++;
    else if (s === "contando") contando++;
    else if (s === "vencidas") vencidas++;
    else if (s === "canceladas") canc++;
    else livres++;
  }
  return { vendidos, contando, vencidas, canceladas: canc, livres, totalLivres: livres + vencidas + canc, total: vendidos + contando + vencidas + canc + livres };
}

/** Bolinha do mapa principal (26/12/2026): inteira na cor do corretor
 *  enquanto o PDF não confirma; confirmou, metade cor dele, metade
 *  vermelha. null = fica a cor de sempre. Só em mapa que recebe PDF. */
export const PRETO = "#111827", AMARELO_OUTROS = "#facc15";

export function bolaDoMapaPrincipal(d: CentralTela | null, dev: any, ponto: any): Bola | null {
  if (!d || !(d.comPdf || []).includes(String(dev?.id))) return null;
  const k = `${parte(ponto?.quadra)}-${parte(ponto?.lote)}`;
  const l = d.lotes.find((x) => x.emp === String(dev.id) && x.k === k);
  if (!l?.c) return null;
  const s = STATUS(ponto?.status), ocupado = /^(vendid|indisponiv|bloquead|reservad)/.test(s);
  // Venceu e ele liberou: azul. Marcado sem dúvida, mesmo que a bolinha
  // ainda não tenha virado: já é de alguém.
  if (!ocupado && l.s !== "contando") return null;
  if (l.s === "possivel") return { cor: VERMELHO };
  // No mapa principal: preta é a sua, amarela é de outro corretor (27/12/2026).
  const cor = d.corretores.find((c) => c.id === l.c)?.cor === COR_DO_DONO ? PRETO : AMARELO_OUTROS;
  return l.pdf ? { cor, metade: VERMELHO } : { cor };
}

/** O evento (editada/apagada) mais recente que envolve este lote,
 *  e o papel dele no evento: "de" = a marcação saiu dele; "para" =
 *  passou a valer nele; "ambos" = a mensagem foi editada e o lote
 *  continuou o mesmo. */
export function eventoDoLote(
  eventos: EventoTela[] | undefined,
  emp: string,
  q: unknown,
  l: unknown
): { ev: EventoTela; papel: "de" | "para" | "ambos" } | null {
  const qq = parte(q), ll = parte(l);
  let melhor: { ev: EventoTela; papel: "de" | "para" | "ambos" } | null = null;
  for (const ev of eventos || []) {
    if (ev.emp !== emp) continue;
    const emDe = (ev.de || []).some((x) => parte(x.q) === qq && parte(x.l) === ll);
    const emPara = (ev.para || []).some((x) => parte(x.q) === qq && parte(x.l) === ll);
    if (!emDe && !emPara) continue;
    if (!melhor || +new Date(ev.em) > +new Date(melhor.ev.em)) {
      melhor = { ev, papel: emDe && emPara ? "ambos" : emPara ? "para" : "de" };
    }
  }
  return melhor;
}

/** Hora do selo da trilha: "15:02" no dia de hoje (Santarém);
 *  "28/12 15:02" nos outros dias. */
export function horaDoEvento(iso: string, agoraIso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Santarem", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value])
  );
  return diaDe(iso) === diaDe(agoraIso) ? `${p.hour}:${p.minute}` : `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

export type Ordem = "crescente" | "decrescente";
/** Ordem dos horários: contando, pela hora em que acaba; no histórico,
 *  pela hora em que marcou. */
export const ordenarHorarios = <T,>(itens: T[], hora: (x: T) => string, ordem: Ordem): T[] =>
  [...itens].sort((a, b) => (+new Date(hora(a)) - +new Date(hora(b))) * (ordem === "crescente" ? 1 : -1));
