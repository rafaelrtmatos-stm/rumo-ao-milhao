// ─────────────────────────────────────────────────────────────
// MAPA DE RESERVAS (pedido do Rafael, 25/12/2026)
// Segundo mapa do empreendimento, só para o site: azul = lote que ele
// reservou para vender; o resto, vermelho. O mapa OFICIAL (mapaPontos /
// lotesInfo do empreendimento) não é tocado por nada daqui.
//
// Fica em tabela PRÓPRIA e só recebe as mudanças (ligar/desligar, pôr ou
// tirar lote): uma tela antiga aberta não tem como gravar um mapa velho
// por cima, nem do oficial, nem deste.
// ─────────────────────────────────────────────────────────────

/** livre = azul; reservado = cliente reservou pelo link (amarelo). */
export type SituacaoReserva = "livre" | "reservado";

/** Opções do mapa automático (pacote do Rafael, 27/12/2026). TODAS nascem
 *  DESLIGADAS: publicar não liga nada sozinho, e com as três desligadas o
 *  comportamento é exatamente o de hoje. Moram na coluna `config` da
 *  tabela mapas_reserva (nunca em empreendimentos.data). */
export interface ConfigMapaReservas {
  /** Automático: lotes que ninguém reservou ficam azuis no mapa do
   *  cliente e ele reserva sozinho, sem o Rafael escolher lote a lote. */
  automatico: boolean;
  /** Vender meus reservados: as reservas ATIVAS do Rafael aparecem azuis
   *  (vendendo) em vez de pretas (protegidas) no mapa do cliente. */
  venderMeusReservados: boolean;
  /** Reservar automático: cliente reservou lote livre pelo site → o
   *  sistema posta a marcação no(s) grupo(s) do empreendimento e manda o
   *  cartão Pix da entrada pro cliente. Reserva ativa dele NUNCA vai
   *  pro grupo. */
  reservarAutomatico: boolean;
}
export const CONFIG_MAPA_PADRAO: ConfigMapaReservas = {
  automatico: false,
  venderMeusReservados: false,
  reservarAutomatico: false,
};
export function normalizarConfigMapa(v: any): ConfigMapaReservas {
  const c = v && typeof v === "object" ? v : {};
  return {
    automatico: c.automatico === true,
    venderMeusReservados: c.venderMeusReservados === true,
    reservarAutomatico: c.reservarAutomatico === true,
  };
}

export interface MapaReservas {
  empreendimentoId: string;
  ligado: boolean;
  lotes: Record<string, SituacaoReserva>;
  config: ConfigMapaReservas;
}
export interface MudancaMapaReservas {
  ligado?: boolean;
  adicionar?: string[];
  remover?: string[];
  config?: Partial<ConfigMapaReservas>;
}

const parte = (v: any) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
export const chaveReserva = (quadra: any, lote: any) => `${parte(quadra)}-${parte(lote)}`;

/** Vendido no oficial = vermelho também no de reservas. */
export const vendidoNoOficial = (status: any) => status === "vendido" || status === "indisponivel";

export function statusOficial(dev: any): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of dev?.mapaPontos || []) m.set(chaveReserva(p?.quadra, p?.lote), p?.status || "disponivel");
  return m;
}

export function aplicarMudanca(
  atual: Pick<MapaReservas, "ligado" | "lotes"> & { config?: any },
  mud: MudancaMapaReservas,
  dev: any,
): { ligado: boolean; lotes: Record<string, SituacaoReserva>; config: ConfigMapaReservas; recusados: string[] } {
  const oficial = statusOficial(dev);
  const lotes = { ...(atual.lotes || {}) };
  const recusados: string[] = [];
  for (const k of (mud.remover || []).slice(0, 2000)) delete lotes[String(k)];
  for (const k of (mud.adicionar || []).slice(0, 2000)) {
    const st = oficial.get(String(k));
    if (st === undefined || vendidoNoOficial(st)) recusados.push(String(k));
    else lotes[String(k)] = "livre";
  }
  const config = normalizarConfigMapa({ ...normalizarConfigMapa(atual.config), ...(mud.config || {}) });
  return { ligado: typeof mud.ligado === "boolean" ? mud.ligado : !!atual.ligado, lotes, config, recusados };
}

// ─────────────────────────────────────────────────────────────
// CLASSIFICAÇÃO DO LOTE PRO CLIENTE (Automático, 27/12/2026)
// A MESMA conta roda no servidor (aqui), na página do mapa do
// cliente (assets/mapa-reservas.js do site, espelho em JS puro) e
// na ponte da reserva — os três lados decidem igual:
//   livre   → azul, o cliente pode reservar;
//   dele    → reserva do Rafael para vender: azul, ou preta com
//             "Vender meus reservados" desligado;
//   cliente → reserva do Rafael que já tem cliente: vermelha;
//   outro   → reserva ativa de outro corretor (ou sem autor
//             conhecido): vermelha, não clica;
//   vendido → vermelha.
// Reserva VENCIDA (prazo do Monitoramento estourado) volta a ser
// livre sozinha, de qualquer corretor, sem depender de opção.
// ─────────────────────────────────────────────────────────────

const normNome = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");

/** O dono é o Rafael: "Rafael Tavares", "Rafael Tavares Corretor",
 *  "Rafael Tavares Matos" (formas que a descida grava no histórico) e o
 *  login dele, que as reservas antigas guardavam no lugar do nome. */
export const ehDoRafael = (nome: unknown) => /^(rafael tavares|rafaelrtmatos@)/.test(normNome(nome));

export interface UltimaReserva {
  usuario: string | null;
  data: string | null;
  origem: string | null;
}

/** Última vez que a bolinha virou "reservado" de verdade — ignora o
 *  carimbo que o vencimento grava ao expirar a reserva (ele também é
 *  um "para reservado", mas com o motivo prazo_vencido) e o post no
 *  grupo de uma reserva que já era do painel (fundidaComCadastro). */
export function ultimaReservaDoPonto(ponto: any): UltimaReserva | null {
  const hist = Array.isArray(ponto?.historico) ? ponto.historico : [];
  let fundida: UltimaReserva | null = null;
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (!h || h.motivo === "prazo_vencido") continue;
    const para = String(h.para ?? h.novoStatus ?? "").trim().toLowerCase();
    if (para === "reservado") {
      const r = { usuario: h.usuario || h.corretor || null, data: h.data || null, origem: h.origem || null };
      if (!h.fundidaComCadastro) return r;
      fundida = fundida || r;
    } else if (para && fundida) return fundida;
  }
  return fundida;
}

// ─────────────────────────────────────────────────────────────
// DOIS TIPOS DE RESERVA (regras fechadas com o Rafael, 31/12/2026)
//   cliente → já tem cliente, falta cadastrar a venda: VERMELHA no link;
//   vender  → ele segurou para oferecer: AZUL no link quando "Vender meus
//             reservados" está ligado.
// A escolha mora na bolinha (`ponto.reserva`) com o NOME de quem ficou com
// a reserva — antes o link só sabia quem tinha apertado o botão. As dele
// não vencem; as dos outros valem 24 horas e aí o lote volta a azul.
// ─────────────────────────────────────────────────────────────
export type TipoReserva = "cliente" | "vender";
export interface ReservaPainel {
  para: TipoReserva;
  dono: string;
  em: string;
  por?: string | null;
  /** "site" = um cliente reservou pelo link. */
  origem?: string | null;
}
const PRAZO_HORAS = 24;
const ms = (v: unknown) => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? t : NaN; };

/** A escolha do painel, se ainda for a da reserva atual (uma reserva mais
 *  nova, do grupo ou de tela antiga, passa por cima dela). */
export function reservaDoPainel(ponto: any): ReservaPainel | null {
  const r = ponto?.reserva;
  if (!r || (r.para !== "cliente" && r.para !== "vender") || !Number.isFinite(ms(r.em))) return null;
  if (String(ponto?.status || "").trim().toLowerCase() !== "reservado") return null;
  const ult = ms(ultimaReservaDoPonto(ponto)?.data);
  return Number.isFinite(ult) && ult > ms(r.em) + 2000 ? null : r;
}
const ehDele = (r: ReservaPainel) => r.origem === "site" || ehDoRafael(r.dono);

/** Reserva vencida: (a) o painel reservou no nome de outro corretor e o
 *  prazo acabou; (b) o Monitoramento já carimbou `reservaVencida`
 *  na bolinha e ninguém reservou de novo depois; ou (c) a reserva
 *  nasceu de marcação no grupo (origem monitoramento) e já passou
 *  do maior prazo que o sistema usa (24h — as opções são 4/8/24h,
 *  então 24h nunca libera um lote antes da hora). As do Rafael não
 *  vencem sozinhas (31/12/2026). */
export function reservaVencidaDoPonto(ponto: any, agoraMs: number, prazoMaxHoras = PRAZO_HORAS): boolean {
  const painel = reservaDoPainel(ponto);
  if (painel) return !ehDele(painel) && agoraMs - ms(painel.em) > prazoMaxHoras * 3600_000;
  const rv = ponto?.reservaVencida;
  const ult = ultimaReservaDoPonto(ponto);
  if (rv && (!ult?.data || !rv.marcadaEm || ms(ult.data) <= ms(rv.marcadaEm))) return true;
  if (ult?.data && ult.origem === "monitoramento" && !ehDoRafael(ult.usuario)) {
    const t = Date.parse(ult.data);
    if (Number.isFinite(t) && agoraMs - t > prazoMaxHoras * 3600_000) return true;
  }
  return false;
}

/** livre → azul · dele → à venda (ou preta, com a chave desligada) ·
 *  cliente → dele, protegida: vermelha · outro → vermelha · vendido. */
export type ClasseLoteCliente = "livre" | "dele" | "cliente" | "outro" | "vendido";

export function classificarPontoCliente(ponto: any, agoraMs: number = Date.now()): ClasseLoteCliente {
  const st = String(ponto?.status || "disponivel").trim().toLowerCase();
  if (vendidoNoOficial(st) || st === "bloqueado") return "vendido";
  if (st !== "reservado") return "livre";
  if (reservaVencidaDoPonto(ponto, agoraMs)) return "livre";
  const painel = reservaDoPainel(ponto);
  if (painel) return ehDele(painel) ? (painel.para === "vender" ? "dele" : "cliente") : "outro";
  const ult = ultimaReservaDoPonto(ponto);
  const dono = ult?.usuario || ponto?.reservaVencida?.corretor || null;
  if (!ehDoRafael(dono)) return "outro";
  // Anunciou no grupo como vendido: já tem cliente.
  return ult?.origem === "monitoramento" ? "cliente" : "dele";
}

/** O que o painel mostra do lote, nas duas telas. */
export interface SituacaoLote {
  classe: ClasseLoteCliente;
  dono: string | null;
  em: string | null;
  /** Quando volta a ficar livre (só reserva de outro corretor). */
  venceEm: string | null;
  /** Livre porque a reserva de alguém venceu. */
  venceu: { corretor: string | null; em: string | null } | null;
  doSite: boolean;
}
export function situacaoDoLote(ponto: any, agoraMs: number = Date.now(), prazoHoras = PRAZO_HORAS): SituacaoLote {
  const classe = classificarPontoCliente(ponto, agoraMs), painel = reservaDoPainel(ponto), ult = ultimaReservaDoPonto(ponto);
  const base = { classe, dono: null, em: null, venceEm: null, venceu: null, doSite: false };
  if (classe === "vendido") return base;
  const fim = (em: string | null, h: number) => (Number.isFinite(ms(em)) ? new Date(ms(em) + h * 3600_000).toISOString() : null);
  if (classe === "livre") {
    if (painel) return { ...base, venceu: { corretor: painel.dono, em: fim(painel.em, PRAZO_HORAS) } };
    const rv = ponto?.reservaVencida;
    if (rv && (!ult?.data || !rv.marcadaEm || ms(ult.data) <= ms(rv.marcadaEm))) return { ...base, venceu: { corretor: rv.corretor || null, em: rv.venceuEm || null } };
    return String(ponto?.status || "").toLowerCase() === "reservado" ? { ...base, venceu: { corretor: ult?.usuario || null, em: fim(ult?.data || null, PRAZO_HORAS) } } : base;
  }
  const dono = painel ? painel.dono : ult?.usuario || null, em = painel ? painel.em : ult?.data || null;
  const vence = classe === "outro" && (painel || ult?.origem === "monitoramento") ? fim(em, painel ? PRAZO_HORAS : prazoHoras) : null;
  return { ...base, dono, em, venceEm: vence, doSite: painel?.origem === "site" };
}
/** Como o cliente vê o lote no link, com o mapa no Automático. */
export const corNoLink = (classe: ClasseLoteCliente, cfg: ConfigMapaReservas): "azul" | "preto" | "vermelho" =>
  classe === "livre" ? "azul" : classe === "dele" ? (cfg.venderMeusReservados ? "azul" : "preto") : "vermelho";

/** Reserva vencida solta o lote: azul em todo lugar, com o histórico. */
export function soltarVencida(data: any, ponto: any, agoraISO: string): string | null {
  const s = situacaoDoLote(ponto, Date.parse(agoraISO));
  if (String(ponto?.status || "").toLowerCase() !== "reservado" || !s.venceu || ponto.vendaId || ponto.contratoReservaId) return null;
  const chave = chaveReserva(ponto.quadra, ponto.lote);
  ponto.reservaVencida = { ...(ponto.reservaVencida || {}), corretor: s.venceu.corretor, venceuEm: s.venceu.em, ...(ponto.reserva ? { marcadaEm: ponto.reserva.em } : {}) };
  delete ponto.reserva;
  ponto.status = "disponivel";
  ponto.atualizadoEm = agoraISO;
  if (!Array.isArray(ponto.historico)) ponto.historico = [];
  ponto.historico.push({ tipo: "alteracao_status", de: "reservado", para: "disponivel", usuario: "Monitoramento (prazo de 24h)", data: agoraISO, origem: "monitoramento", motivo: "prazo_vencido", corretor: s.venceu.corretor, chave });
  acompanharFicha(data, ponto, "disponivel");
  return chave;
}
/** Reserva feita no painel: quem ficou com ela e para quê. O carimbo
 *  aguardandoGrupo é o que junta a mensagem do grupo com esta reserva.
 *  HORÁRIO INFORMADO (01/01/2027, pedido do Rafael): a folha de
 *  reservar ganhou o campo de data/hora — `r.em` é o horário em que
 *  o corretor reservou DE VERDADE (a folha nasce com o agora e ele
 *  troca se quiser). É ESSE horário que vira `reserva.em` (o relógio
 *  do contando/vencida conta dele) e o `data` da entrada do
 *  histórico (é o horário que aparece como o da reserva). O instante
 *  real do lançamento fica em `registradoEm` na entrada — é ele que
 *  ancora a fusão com o post do grupo e o carimbo de idempotência
 *  da postagem, que são sobre ESTE lançamento, não sobre o horário
 *  informado. Horário no futuro não existe: vale o agora. */
export function pontoReservado(p: any, r: { para: TipoReserva; dono: string; por: string; em?: string }, agoraISO: string): any {
  const s = situacaoDoLote(p, Date.parse(agoraISO));
  const era = s.venceu?.corretor || null;
  const informado = ms(r.em);
  const emReserva = Number.isFinite(informado) && informado <= ms(agoraISO) ? new Date(informado).toISOString() : agoraISO;
  const novo = { ...p, status: "reservado", atualizadoEm: agoraISO, reserva: { para: r.para, dono: r.dono, em: emReserva, por: r.por } };
  delete novo.reservaVencida;
  novo.historico = [...(Array.isArray(p?.historico) ? p.historico : []), {
    tipo: "alteracao_status", de: String(p?.status || "disponivel").toLowerCase(), para: "reservado", usuario: r.por, data: emReserva, registradoEm: agoraISO, aguardandoGrupo: true,
    reservaDe: r.dono, tipoReserva: r.para, ...(era ? { eraReservaVencidaDe: era } : {}),
  }];
  return novo;
}
/** Troca "Já tem cliente" por "Para vender" (e o contrário) sem cancelar. */
export function pontoComTipo(p: any, para: TipoReserva, por: string, agoraISO: string): any {
  const s = situacaoDoLote(p, Date.parse(agoraISO));
  if (s.classe !== "dele" && s.classe !== "cliente") return p;
  return {
    ...p, atualizadoEm: agoraISO,
    reserva: { para, dono: ehDoRafael(s.dono) ? s.dono! : "Rafael Tavares", em: s.em || agoraISO, por },
    historico: [...(Array.isArray(p.historico) ? p.historico : []), { tipo: "tipo_reserva", tipoReserva: para, usuario: por, data: agoraISO }],
  };
}
export function pontoCancelado(p: any, por: string, agoraISO: string): any {
  const s = situacaoDoLote(p, Date.parse(agoraISO));
  const novo = {
    ...p, status: "disponivel", atualizadoEm: agoraISO,
    historico: [...(Array.isArray(p?.historico) ? p.historico : []), { tipo: "alteracao_status", de: "reservado", para: "disponivel", usuario: por, data: agoraISO, motivo: "reserva_cancelada", reservaDe: s.dono }],
  };
  delete novo.reserva; delete novo.reservaVencida;
  return novo;
}
/** "Editar quem vendeu" num lote reservado: o link passa a saber de quem é.
 *  Devolve false quando não há nada para mudar. */
export function trocarDono(p: any, dono: string, por: string, agoraISO: string): boolean {
  const s = situacaoDoLote(p, Date.parse(agoraISO)), painel = reservaDoPainel(p);
  if (!["dele", "cliente", "outro"].includes(s.classe) || s.doSite) return false;
  if ((s.dono || "") === dono || (ehDoRafael(dono) && s.classe !== "outro")) return false;
  p.reserva = { para: painel?.para || (s.classe === "dele" ? "vender" : "cliente"), dono, em: agoraISO, por };
  p.atualizadoEm = agoraISO;
  p.historico = [...(Array.isArray(p.historico) ? p.historico : []), { tipo: "dono_reserva", reservaDe: dono, de: s.dono, usuario: por, data: agoraISO }];
  return true;
}

/** A ficha do lote (lotesInfo) segue a bolinha. */
export function acompanharFicha(data: any, ponto: any, status: string) {
  const fichas = data?.lotesInfo || {}, alvo = chaveReserva(ponto?.quadra, ponto?.lote);
  for (const k of Object.keys(fichas)) {
    const i = k.indexOf("-");
    if (chaveReserva(k.slice(0, i), k.slice(i + 1)) === alvo) fichas[k] = { ...fichas[k], status };
  }
}

export const SQL_TABELA_MAPAS_RESERVA = `
  CREATE TABLE IF NOT EXISTS "mapas_reserva" (
    "empreendimento_id" text PRIMARY KEY,
    "ligado" boolean NOT NULL DEFAULT false,
    "lotes" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "config" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "versao" integer NOT NULL DEFAULT 1,
    "atualizado_em" timestamptz NOT NULL DEFAULT now(),
    "atualizado_por" text
  );
  ALTER TABLE "mapas_reserva" ADD COLUMN IF NOT EXISTS "config" jsonb NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE "mapas_reserva" ENABLE ROW LEVEL SECURITY;
  -- O site lê direto daqui: só leitura, e só número de lote e situação.
  DROP POLICY IF EXISTS "mapas_reserva_leitura" ON "mapas_reserva";
  CREATE POLICY "mapas_reserva_leitura" ON "mapas_reserva" FOR SELECT USING (true);
`;
