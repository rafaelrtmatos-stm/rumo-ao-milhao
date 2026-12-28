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
//   dele    → reserva ATIVA do Rafael: preta (protegida) ou azul
//             (vendendo), conforme "Vender meus reservados";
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
 *  "Rafael Tavares Matos" (formas que a descida grava no histórico). */
export const ehDoRafael = (nome: unknown) => normNome(nome).startsWith("rafael tavares");

export interface UltimaReserva {
  usuario: string | null;
  data: string | null;
  origem: string | null;
}

/** Última vez que a bolinha virou "reservado" de verdade — ignora o
 *  carimbo que o vencimento grava ao expirar a reserva (ele também é
 *  um "para reservado", mas com o motivo prazo_vencido). */
export function ultimaReservaDoPonto(ponto: any): UltimaReserva | null {
  const hist = Array.isArray(ponto?.historico) ? ponto.historico : [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (!h || h.motivo === "prazo_vencido") continue;
    const para = h.para ?? h.novoStatus;
    if (String(para || "").trim().toLowerCase() === "reservado") {
      return { usuario: h.usuario || h.corretor || null, data: h.data || null, origem: h.origem || null };
    }
  }
  return null;
}

/** Reserva vencida: (a) o Monitoramento já carimbou `reservaVencida`
 *  na bolinha e ninguém reservou de novo depois; ou (b) a reserva
 *  nasceu de marcação no grupo (origem monitoramento) e já passou
 *  do maior prazo que o sistema usa (24h — as opções são 4/8/24h,
 *  então 24h nunca libera um lote antes da hora). */
export function reservaVencidaDoPonto(ponto: any, agoraMs: number, prazoMaxHoras = 24): boolean {
  const rv = ponto?.reservaVencida;
  const ult = ultimaReservaDoPonto(ponto);
  if (rv && (!ult?.data || !rv.marcadaEm || ult.data <= rv.marcadaEm)) return true;
  if (ult?.data && ult.origem === "monitoramento") {
    const t = Date.parse(ult.data);
    if (Number.isFinite(t) && agoraMs - t > prazoMaxHoras * 3600_000) return true;
  }
  return false;
}

export type ClasseLoteCliente = "livre" | "dele" | "outro" | "vendido";

export function classificarPontoCliente(ponto: any, agoraMs: number = Date.now()): ClasseLoteCliente {
  const st = String(ponto?.status || "disponivel").trim().toLowerCase();
  if (vendidoNoOficial(st) || st === "bloqueado") return "vendido";
  if (st !== "reservado") return "livre";
  if (reservaVencidaDoPonto(ponto, agoraMs)) return "livre";
  const dono = ultimaReservaDoPonto(ponto)?.usuario || ponto?.reservaVencida?.corretor || null;
  return ehDoRafael(dono) ? "dele" : "outro";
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
