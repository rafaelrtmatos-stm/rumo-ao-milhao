// ============================================================
// PAINEL DE CONSUMO DA VERCEL (Configurações → Integrações,
// SOMENTE admin) — leitura REAL do uso da conta da Vercel onde
// o Rumo está hospedado, obedecendo ao CICLO DO RAFAEL (início
// num dia do mês, fechamento na véspera do ciclo seguinte;
// padrão: começa dia 21, fecha dia 20 — editável no cartão).
//
// Rotas (montadas nos dois hosts, igual ao Contratos):
//   GET  /api/vercel/consumo        → leitura atual do ciclo
//   POST /api/vercel/consumo/ciclo  → salva o dia de início do ciclo
//
// REGRAS DE HONESTIDADE (pedido expresso do Rafael):
// - Sem VERCEL_API_TOKEN no servidor, responde "não configurado"
//   e NENHUM número é exibido — nada de estimativa disfarçada.
// - Os números vêm do consumo oficial (/v1/billing/charges) no período
//   do ciclo. Se a Vercel recusar, o cartão diz o motivo dela; havendo
//   leitura gravada, mostra a última (com a data) — selo PARCIAL.
// - Cada leitura boa grava um snapshot diário na config
//   compartilhada: o histórico do ciclo se constrói desde a
//   instalação, sem inventar o passado.
//
// Limites do plano Hobby/Free exibidos nas barrinhas:
//   Fast Data Transfer 100 GB · Fast Origin Transfer 10 GB ·
//   CDN Requests 1.000.000 · Function Invocations 1.000.000 ·
//   Build Time 100 h · Deployment Storage 10 GB (a API de uso
//   não expõe storage — a métrica entra como indisponível).
// ============================================================

import { Router } from "express";
import {
  gravarChaveConfigCompartilhada,
  lerConfigCompartilhada,
} from "./configCompartilhada.js";

export interface UsuarioResolvidoVercel {
  id: string;
  email?: string;
  isAdmin: boolean;
}
export type ResolvedorUsuarioVercel = (req: any) => UsuarioResolvidoVercel | null;

const CHAVE_DIA_CICLO = "vercelConsumoDiaCiclo";
const CHAVE_SNAPSHOTS = "vercelConsumoSnapshots";
const DIA_CICLO_PADRAO = 21;
const TIMEOUT_MS = 12000;

// ── Ciclo do Rafael (America/Santarem, UTC-3 sem horário de verão) ──
function hojeSantarem(): { ano: number; mes: number; dia: number } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santarem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [ano, mes, dia] = partes.split("-").map(Number);
  return { ano, mes, dia };
}

function fmtISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function fmtDDMM(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

export function janelaDoCiclo(diaInicio: number) {
  const { ano, mes, dia } = hojeSantarem();
  let inicioAno = ano;
  let inicioMes = mes;
  if (dia < diaInicio) {
    inicioMes = mes - 1;
    if (inicioMes < 1) {
      inicioMes = 12;
      inicioAno = ano - 1;
    }
  }
  const inicio = new Date(Date.UTC(inicioAno, inicioMes - 1, diaInicio));
  const proximoInicio = new Date(Date.UTC(inicioAno, inicioMes, diaInicio));
  const fim = new Date(proximoInicio.getTime() - 24 * 3600 * 1000);
  const inicioISO = fmtISODate(inicio);
  const fimISO = fmtISODate(fim);
  return {
    diaInicio,
    inicioISO,
    fimISO,
    rotulo: `${fmtDDMM(inicioISO)} a ${fmtDDMM(fimISO)}`,
  };
}

// ── Métricas e limites ──────────────────────────────────────
interface MetricaConsumo {
  chave: string;
  rotulo: string;
  valor: number | null;
  unidade: "bytes" | "numero" | "horas";
  limite: number | null;
  indisponivel?: boolean;
  nota?: string;
}

const GB = 1_000_000_000;
const METRICAS_BASE: MetricaConsumo[] = [
  { chave: "fast_data_transfer", rotulo: "Fast Data Transfer", valor: null, unidade: "bytes", limite: 100 * GB },
  { chave: "fast_origin_transfer", rotulo: "Fast Origin Transfer", valor: null, unidade: "bytes", limite: 10 * GB },
  { chave: "cdn_requests", rotulo: "CDN Requests", valor: null, unidade: "numero", limite: 1_000_000 },
  { chave: "function_invocations", rotulo: "Function Invocations", valor: null, unidade: "numero", limite: 1_000_000 },
  { chave: "build_time", rotulo: "Build Time", valor: null, unidade: "horas", limite: 100 },
  {
    chave: "deployment_storage",
    rotulo: "Deployment Storage",
    valor: null,
    unidade: "bytes",
    limite: 10 * GB,
    indisponivel: true,
    nota: "A API de uso da Vercel não expõe o armazenamento de deployments.",
  },
];

// Sinônimos dos tipos de evento da API de uso (nomes variam por
// versão/plano) → chave canônica. Normalização: minúsculas, sem
// separadores.
const SINONIMOS: Record<string, string> = {
  bandwidth: "fast_data_transfer",
  fastdatatransfer: "fast_data_transfer",
  datatransfer: "fast_data_transfer",
  originbandwidth: "fast_origin_transfer",
  fastorigintransfer: "fast_origin_transfer",
  origintransfer: "fast_origin_transfer",
  cdnrequests: "cdn_requests",
  edgerequest: "cdn_requests",
  edgerequests: "cdn_requests",
  requests: "cdn_requests",
  functioninvocation: "function_invocations",
  functioninvocations: "function_invocations",
  invocations: "function_invocations",
  builds: "build_time",
  buildtime: "build_time",
  buildduration: "build_time",
};

function normalizarTipo(t: string): string {
  return t.toLowerCase().replace(/[^a-z]/g, "");
}

/** Soma as cobranças oficiais (/v1/billing/charges, uma por linha) nas
 *  métricas do painel. Com projeto definido, só as linhas dele. */
export function agregarCobrancasVercel(jsonl: string, projectId = ""): { valores: Record<string, number>; extras: { rotulo: string; valor: number }[] } | null {
  const valores: Record<string, number> = {};
  const extras = new Map<string, number>();
  let linhas = 0;
  for (const linha of jsonl.split("\n")) {
    if (!linha.trim()) continue;
    let c: any;
    try { c = JSON.parse(linha); } catch { continue; }
    if (projectId && c?.Tags?.ProjectId && c.Tags.ProjectId !== projectId) continue;
    const q = Number(c?.ConsumedQuantity);
    const nome = String(c?.ServiceName || "");
    if (c?.ConsumedQuantity == null || !nome || !Number.isFinite(q)) continue;
    linhas++;
    const canonica = SINONIMOS[normalizarTipo(nome)] || (/^build/i.test(nome) ? "build_time" : "");
    const un = String(c.ConsumedUnit || "").toLowerCase();
    if (!canonica) { extras.set(nome, (extras.get(nome) ?? 0) + q); continue; }
    let v = q;
    if (canonica.endsWith("transfer")) v = q * (/tb|terabyte/.test(un) ? 1000 * GB : /gb|gigabyte/.test(un) ? GB : /mb|megabyte/.test(un) ? 1e6 : 1);
    else if (canonica === "build_time") v = /hour|^h/.test(un) ? q : /sec|^s/.test(un) ? q / 3600 : q / 60;
    valores[canonica] = (valores[canonica] ?? 0) + v;
  }
  return linhas ? { valores, extras: [...extras].map(([rotulo, valor]) => ({ rotulo, valor })) } : null;
}

/** O que dizer quando a Vercel recusa, pelo motivo de verdade. */
export function explicarRecusaVercel(status: number, detalhe = ""): string {
  const fim = detalhe ? ` (resposta da Vercel: ${detalhe.slice(0, 160)})` : "";
  if (status === 401) return `O token da Vercel venceu ou está errado. Crie outro na Vercel e troque o VERCEL_API_TOKEN.${fim}`;
  if (status === 429 || status >= 500) return `A Vercel está fora do ar ou ocupada agora. Tente de novo em alguns minutos.${fim}`;
  if (status === 0) return `A Vercel não respondeu a tempo. Tente de novo.${fim}`;
  return `A Vercel não liberou o consumo desta conta (HTTP ${status}). O consumo por aqui é só para conta com time em plano pago; no plano grátis, veja em vercel.com, na aba Usage.${fim}`;
}

async function lerCobrancasVercel(
  token: string,
  params: Record<string, string>
): Promise<{ ok: boolean; status: number; texto: string; detalhe: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`https://api.vercel.com/v1/billing/charges?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    const texto = await r.text();
    let detalhe = "";
    if (!r.ok) {
      try { detalhe = String(JSON.parse(texto)?.error?.message || ""); } catch { /* sem detalhe */ }
    }
    return { ok: r.ok, status: r.status, texto, detalhe };
  } finally {
    clearTimeout(timer);
  }
}

// ── Snapshots diários (config compartilhada) ────────────────
interface SnapshotConsumo {
  data: string; // AAAA-MM-DD (Santarém)
  cicloInicio: string;
  fonte: string;
  valores: Record<string, number>;
  extras: { rotulo: string; valor: number }[];
  lidoEm: string;
}

async function lerSnapshots(): Promise<SnapshotConsumo[]> {
  const cfg = await lerConfigCompartilhada();
  const bruto = cfg?.[CHAVE_SNAPSHOTS];
  return Array.isArray(bruto) ? (bruto as SnapshotConsumo[]) : [];
}

async function gravarSnapshot(s: SnapshotConsumo): Promise<boolean> {
  const atuais = await lerSnapshots();
  const semHoje = atuais.filter((x) => !(x.data === s.data && x.cicloInicio === s.cicloInicio));
  const lista = [...semHoje, s].slice(-45);
  return gravarChaveConfigCompartilhada(CHAVE_SNAPSHOTS, lista);
}

async function lerDiaCiclo(): Promise<number> {
  const cfg = await lerConfigCompartilhada();
  const bruto = Number(cfg?.[CHAVE_DIA_CICLO]);
  return Number.isFinite(bruto) && bruto >= 1 && bruto <= 28 ? bruto : DIA_CICLO_PADRAO;
}

function montarMetricas(
  valores: Record<string, number> | null
): MetricaConsumo[] {
  return METRICAS_BASE.map((m) => ({
    ...m,
    valor:
      valores && typeof valores[m.chave] === "number" ? valores[m.chave] : m.indisponivel ? null : null,
  }));
}

// ── Router ──────────────────────────────────────────────────
export function createVercelConsumoRouter(getUser?: ResolvedorUsuarioVercel) {
  const router = Router();

  function exigirAdmin(req: any, res: any): UsuarioResolvidoVercel | null {
    if (!getUser) {
      res.status(503).json({ error: "Autenticação não ligada neste servidor." });
      return null;
    }
    const u = getUser(req);
    if (!u) {
      res.status(401).json({ error: "Não autenticado." });
      return null;
    }
    if (!u.isAdmin) {
      res.status(403).json({ error: "Somente o administrador acessa o consumo da Vercel." });
      return null;
    }
    return u;
  }

  router.get("/vercel/consumo", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const diaInicio = await lerDiaCiclo();
    const ciclo = janelaDoCiclo(diaInicio);
    const token = process.env.VERCEL_API_TOKEN || "";
    const teamId = process.env.VERCEL_TEAM_ID || "";
    const projectId = process.env.VERCEL_PROJECT_ID || "";

    if (!token) {
      return res.json({
        ok: true,
        configurado: false,
        mensagem:
          "Consumo da Vercel ainda não configurado: falta o token da API (VERCEL_API_TOKEN) nas variáveis do servidor. Nenhum número é exibido enquanto isso.",
        ciclo,
        fonte: null,
        parcial: false,
        metricas: montarMetricas(null),
        extras: [],
        lidoEm: new Date().toISOString(),
      });
    }

    const fonte = "api_periodo";
    let agregado: ReturnType<typeof agregarCobrancasVercel> = null;
    let problema = "";
    // Endereço oficial de consumo (26/12/2026): o antigo /v1/usage passou
    // a recusar a consulta com HTTP 400.
    try {
      const r = await lerCobrancasVercel(token, {
        ...(teamId ? { teamId } : {}),
        from: `${ciclo.inicioISO}T00:00:00.000Z`,
        to: new Date().toISOString(),
      });
      if (r.ok) {
        agregado = agregarCobrancasVercel(r.texto, projectId);
        if (!agregado) problema = "A Vercel respondeu, mas ainda não há consumo registrado neste ciclo.";
      } else problema = explicarRecusaVercel(r.status, r.detalhe);
    } catch {
      problema = explicarRecusaVercel(0);
    }

    if (agregado) {
      const hoje = hojeSantarem();
      const snapshot: SnapshotConsumo = {
        data: `${hoje.ano}-${String(hoje.mes).padStart(2, "0")}-${String(hoje.dia).padStart(2, "0")}`,
        cicloInicio: ciclo.inicioISO,
        fonte,
        valores: agregado.valores,
        extras: agregado.extras,
        lidoEm: new Date().toISOString(),
      };
      const persistido = await gravarSnapshot(snapshot).catch(() => false);
      return res.json({
        ok: true,
        configurado: true,
        acessivel: true,
        ciclo,
        fonte,
        parcial: false,
        metricas: montarMetricas(agregado.valores),
        extras: agregado.extras,
        snapshotPersistido: persistido,
        lidoEm: snapshot.lidoEm,
      });
    }

    // API não respondeu: vale o último snapshot DESTE ciclo.
    const snapshots = await lerSnapshots().catch(() => [] as SnapshotConsumo[]);
    const doCiclo = snapshots
      .filter((s) => s.cicloInicio === ciclo.inicioISO)
      .sort((a, b) => (a.lidoEm < b.lidoEm ? 1 : -1))[0];
    if (doCiclo) {
      return res.json({
        ok: true,
        configurado: true,
        acessivel: false,
        ciclo,
        fonte: "snapshot",
        parcial: true,
        aviso: `${problema} Exibindo a última leitura gravada, de ${doCiclo.data}.`,
        metricas: montarMetricas(doCiclo.valores),
        extras: doCiclo.extras || [],
        lidoEm: doCiclo.lidoEm,
      });
    }

    return res.json({
      ok: true,
      configurado: true,
      acessivel: false,
      ciclo,
      fonte: null,
      parcial: false,
      erro: problema,
      metricas: montarMetricas(null),
      extras: [],
      lidoEm: new Date().toISOString(),
    });
  });

  router.post("/vercel/consumo/ciclo", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const dia = Number(req.body?.diaInicio);
    if (!Number.isFinite(dia) || dia < 1 || dia > 28) {
      return res.status(400).json({ error: "diaInicio deve ser um número de 1 a 28." });
    }
    const persistido = await gravarChaveConfigCompartilhada(CHAVE_DIA_CICLO, dia);
    return res.json({
      ok: true,
      persistido,
      diaInicio: dia,
      ciclo: janelaDoCiclo(dia),
      mensagem: persistido
        ? "Dia de início do ciclo salvo."
        : "Dia aplicado neste servidor, mas NÃO foi salvo no banco (persistência indisponível).",
    });
  });

  return router;
}
