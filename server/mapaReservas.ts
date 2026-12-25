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
export interface MapaReservas {
  empreendimentoId: string;
  ligado: boolean;
  lotes: Record<string, SituacaoReserva>;
}
export interface MudancaMapaReservas {
  ligado?: boolean;
  adicionar?: string[];
  remover?: string[];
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
  atual: Pick<MapaReservas, "ligado" | "lotes">,
  mud: MudancaMapaReservas,
  dev: any,
): { ligado: boolean; lotes: Record<string, SituacaoReserva>; recusados: string[] } {
  const oficial = statusOficial(dev);
  const lotes = { ...(atual.lotes || {}) };
  const recusados: string[] = [];
  for (const k of (mud.remover || []).slice(0, 2000)) delete lotes[String(k)];
  for (const k of (mud.adicionar || []).slice(0, 2000)) {
    const st = oficial.get(String(k));
    if (st === undefined || vendidoNoOficial(st)) recusados.push(String(k));
    else lotes[String(k)] = "livre";
  }
  return { ligado: typeof mud.ligado === "boolean" ? mud.ligado : !!atual.ligado, lotes, recusados };
}

export const SQL_TABELA_MAPAS_RESERVA = `
  CREATE TABLE IF NOT EXISTS "mapas_reserva" (
    "empreendimento_id" text PRIMARY KEY,
    "ligado" boolean NOT NULL DEFAULT false,
    "lotes" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "versao" integer NOT NULL DEFAULT 1,
    "atualizado_em" timestamptz NOT NULL DEFAULT now(),
    "atualizado_por" text
  );
  ALTER TABLE "mapas_reserva" ENABLE ROW LEVEL SECURITY;
  -- O site lê direto daqui: só leitura, e só número de lote e situação.
  DROP POLICY IF EXISTS "mapas_reserva_leitura" ON "mapas_reserva";
  CREATE POLICY "mapas_reserva_leitura" ON "mapas_reserva" FOR SELECT USING (true);
`;
