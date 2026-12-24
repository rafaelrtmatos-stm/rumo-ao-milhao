// ============================================================
// Lotes do cadastro pra ETIQUETA NOVA da aba WhatsApp (rodada
// Monitoramento completo, 23/12/2026): o seletor visual precisa
// saber, por empreendimento, quais quadras existem, quais lotes
// tem em cada quadra e o status de cada um (vendido aparece como
// vendido e NÃO seleciona).
//
// A fonte é a MESMA do resto do app: GET /api/empreendimentos
// (mapaPontos + lotesInfo). O status segue a regra da aba
// Empreendimentos/Monitoramento: o status do ponto em mapaPontos
// manda quando existe (mapaPontos é a única autoridade de situação
// do lote — decisão do Rafael, 23/12/2026); o status de
// lotesInfo["quadra-lote"] só entra quando o ponto não tem status;
// senão "disponivel". Só quando NÃO há mapaPontos nenhum é que a
// grade é montada a partir do lotesInfo (aí não existe bolinha).
// ============================================================

import { authFetch } from "../lib/authFetch";

export type StatusLoteEtiqueta = "disponivel" | "reservado" | "vendido";

export interface LoteDoCadastro {
  lote: string;
  status: StatusLoteEtiqueta;
}

export interface MapaLotesEmpreendimento {
  nome: string;
  quadras: string[];
  porQuadra: Record<string, LoteDoCadastro[]>;
  total: number;
}

export function normalizarNomeEmpreendimento(nome: string): string {
  return String(nome || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parteComparavel(v: unknown): string {
  const t = String(v ?? "").trim().toUpperCase();
  return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t;
}

export function statusDoCadastro(bruto: unknown): StatusLoteEtiqueta {
  const s = String(bruto || "").toLowerCase();
  if (s.includes("vend")) return "vendido";
  if (s.includes("reserv")) return "reservado";
  return "disponivel";
}

function ordenarChaves(valores: string[]): string[] {
  return [...valores].sort((a, b) => {
    const na = /^\d+$/.test(a) ? parseInt(a, 10) : null;
    const nb = /^\d+$/.test(b) ? parseInt(b, 10) : null;
    if (na !== null && nb !== null) return na - nb;
    if (na !== null) return -1;
    if (nb !== null) return 1;
    return a.localeCompare(b, "pt-BR");
  });
}

/** Monta o mapa de lotes de UM registro de empreendimento (puro). */
export function montarMapaLotes(reg: any): MapaLotesEmpreendimento | null {
  if (!reg || typeof reg !== "object") return null;
  const nome = String(reg.nome || "");
  if (!nome) return null;
  // Status por lote a partir do lotesInfo (chave crua "QUADRA-LOTE").
  const statusPorChave = new Map<string, string>();
  for (const [chave, valor] of Object.entries<any>(reg.lotesInfo || {})) {
    const corte = chave.indexOf("-");
    if (corte <= 0) continue;
    const q = parteComparavel(chave.slice(0, corte));
    const l = parteComparavel(chave.slice(corte + 1));
    const st = (valor as any)?.status;
    if (st) statusPorChave.set(`${q}|${l}`, String(st));
  }
  const porQuadraBruto = new Map<string, Map<string, StatusLoteEtiqueta>>();
  for (const p of (Array.isArray(reg.mapaPontos) ? reg.mapaPontos : []) as any[]) {
    const quadra = parteComparavel(p?.quadra);
    const lote = parteComparavel(p?.lote);
    if (!quadra || !lote) continue;
    const st =
      (p as any)?.status ||
      statusPorChave.get(`${quadra}|${lote}`) ||
      "disponivel";
    if (!porQuadraBruto.has(quadra)) porQuadraBruto.set(quadra, new Map());
    porQuadraBruto.get(quadra)!.set(lote, statusDoCadastro(st));
  }
  // Empreendimento sem mapaPontos mas com lotesInfo: monta dos
  // lotesInfo mesmo assim (a grade não fica vazia à toa).
  if (porQuadraBruto.size === 0) {
    for (const [chave, valor] of Object.entries<any>(reg.lotesInfo || {})) {
      const corte = chave.indexOf("-");
      if (corte <= 0) continue;
      const quadra = parteComparavel(chave.slice(0, corte));
      const lote = parteComparavel(chave.slice(corte + 1));
      if (!quadra || !lote) continue;
      if (!porQuadraBruto.has(quadra)) porQuadraBruto.set(quadra, new Map());
      porQuadraBruto
        .get(quadra)!
        .set(lote, statusDoCadastro((valor as any)?.status || "disponivel"));
    }
  }
  const quadras = ordenarChaves([...porQuadraBruto.keys()]);
  const porQuadra: Record<string, LoteDoCadastro[]> = {};
  let total = 0;
  for (const q of quadras) {
    const lotes = ordenarChaves([...porQuadraBruto.get(q)!.keys()]).map(
      (lote) => ({ lote, status: porQuadraBruto.get(q)!.get(lote)! })
    );
    porQuadra[q] = lotes;
    total += lotes.length;
  }
  if (total === 0) return null;
  return { nome, quadras, porQuadra, total };
}

let promessaRegistros: Promise<any[]> | null = null;

async function carregarRegistros(): Promise<any[]> {
  if (!promessaRegistros) {
    promessaRegistros = (async () => {
      const r = await authFetch("/api/empreendimentos");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      return Array.isArray(j) ? j : [];
    })().catch((e) => {
      promessaRegistros = null;
      throw e;
    });
  }
  return promessaRegistros;
}

/** Nomes de todos os empreendimentos cadastrados (pro seletor). */
export async function carregarNomesEmpreendimentos(): Promise<string[]> {
  const regs = await carregarRegistros();
  return regs
    .map((r) => String(r?.nome || ""))
    .filter((n) => !!n)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}

const cacheMapas = new Map<string, Promise<MapaLotesEmpreendimento | null>>();

/** Mapa de lotes (quadras → lotes com status) de um empreendimento. */
export function carregarMapaLotes(
  nomeEmpreendimento: string
): Promise<MapaLotesEmpreendimento | null> {
  const chave = normalizarNomeEmpreendimento(nomeEmpreendimento);
  if (!cacheMapas.has(chave)) {
    cacheMapas.set(
      chave,
      (async () => {
        const regs = await carregarRegistros();
        const alvo = normalizarNomeEmpreendimento(nomeEmpreendimento);
        let reg =
          regs.find((r) => normalizarNomeEmpreendimento(r?.nome) === alvo) ||
          regs.find((r) =>
            normalizarNomeEmpreendimento(r?.nome).includes(alvo)
          ) ||
          null;
        return reg ? montarMapaLotes(reg) : null;
      })().catch(() => null)
    );
  }
  return cacheMapas.get(chave)!;
}
