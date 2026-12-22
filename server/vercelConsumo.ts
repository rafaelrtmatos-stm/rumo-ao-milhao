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
// - A primeira tentativa é a API de uso da Vercel COM o período
//   do ciclo (from/to). Se ela não aceitar o período no plano
//   atual, cai pra janela padrão da API e o cartão mostra o selo
//   PARCIAL com a explicação. Se a API falhar por completo, vale
//   o último snapshot gravado (com a data dele) — também PARCIAL.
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

/** Agrega a resposta da API de uso (formatos variam): soma os
 *  valores por tipo de evento e separa o que não é métrica base
 *  como "extras". Build time é tratado como SEGUNDOS → horas. */
function agregarUsoVercel(json: any): { valores: Record<string, number>; extras: { rotulo: string; valor: number }[] } | null {
  const itens: any[] = Array.isArray(json)
    ? json
    : Array.isArray(json?.usage)
      ? json.usage
      : Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.events)
          ? json.events
          : Array.isArray(json?.result)
            ? json.result
            : [];
  if (itens.length === 0) return null;
  const porTipo = new Map<string, number>();
  for (const item of itens) {
    const tipoBruto = item?.type || item?.name || item?.eventType || item?.event;
    if (typeof tipoBruto !== "string" || !tipoBruto) continue;
    const bruto = item?.value ?? item?.total ?? item?.sum ?? item?.count ?? item?.usage;
    const valor = typeof bruto === "number" ? bruto : Number(bruto);
    if (!Number.isFinite(valor)) continue;
    const chave = normalizarTipo(tipoBruto);
    porTipo.set(chave, (porTipo.get(chave) ?? 0) + valor);
  }
  if (porTipo.size === 0) return null;
  const valores: Record<string, number> = {};
  const extras: { rotulo: string; valor: number }[] = [];
  for (const [tipo, valor] of porTipo) {
    const canonica = SINONIMOS[tipo];
    if (canonica) {
      valores[canonica] = (valores[canonica] ?? 0) + (canonica === "build_time" ? valor / 3600 : valor);
    } else {
      extras.push({ rotulo: tipo, valor });
    }
  }
  return { valores, extras };
}

async function chamarUsoVercel(
  token: string,
  params: Record<string, string>
): Promise<{ ok: boolean; status: number; json: any }> {
  const qs = new URLSearchParams(params).toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`https://api.vercel.com/v1/usage?${qs}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      /* tratado por quem chama */
    }
    return { ok: r.ok, status: r.status, json };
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

    const baseParams: Record<string, string> = {};
    if (teamId) baseParams.teamId = teamId;
    if (projectId) baseParams.projectId = projectId;

    let fonte: "api_periodo" | "api_janela" | null = null;
    let agregado: ReturnType<typeof agregarUsoVercel> = null;
    let ultimoStatus = 0;
    let ultimoErro = "";

    // 1ª tentativa: período do ciclo do Rafael (from/to).
    try {
      const r = await chamarUsoVercel(token, {
        ...baseParams,
        from: `${ciclo.inicioISO}T00:00:00.000Z`,
        to: new Date().toISOString(),
      });
      ultimoStatus = r.status;
      if (r.ok) {
        agregado = agregarUsoVercel(r.json);
        if (agregado) fonte = "api_periodo";
      }
    } catch (e: any) {
      ultimoErro = e?.name === "AbortError" ? "tempo esgotado" : String(e?.message || e);
    }

    // 2ª tentativa: janela padrão da API (sem from/to).
    if (!agregado) {
      try {
        const r = await chamarUsoVercel(token, baseParams);
        ultimoStatus = r.status;
        if (r.ok) {
          agregado = agregarUsoVercel(r.json);
          if (agregado) fonte = "api_janela";
        }
      } catch (e: any) {
        ultimoErro = e?.name === "AbortError" ? "tempo esgotado" : String(e?.message || e);
      }
    }

    if (agregado && fonte) {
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
        parcial: fonte !== "api_periodo",
        ...(fonte !== "api_periodo"
          ? {
              aviso:
                "A API da Vercel não aceitou a consulta pelo período do ciclo neste plano — os valores são os da janela padrão da API, não exatamente os do ciclo.",
            }
          : {}),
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
        aviso: `A API da Vercel não respondeu agora (HTTP ${ultimoStatus || "—"}${ultimoErro ? `, ${ultimoErro}` : ""}) — exibindo a última leitura gravada, de ${doCiclo.data}.`,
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
      erro: `A API da Vercel não respondeu (HTTP ${ultimoStatus || "—"}${ultimoErro ? `, ${ultimoErro}` : ""}) e ainda não há nenhuma leitura gravada. Confira o token e tente de novo.`,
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
