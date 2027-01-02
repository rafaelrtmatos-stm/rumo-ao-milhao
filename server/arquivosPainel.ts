// ============================================================
// Gerenciador de arquivos do Supabase (01/01/2027), só administrador.
// Lista o que está guardado, marca o que está em uso e apaga o que ele
// escolher. O que está em uso nunca sai: a conferência é refeita no
// servidor na hora de apagar.
// ============================================================
import { Router } from "express";
import { clienteServicoSupabase } from "./configCompartilhada.js";
import { nomeDeArquivoNaoEMapa } from "./mapaBolinhas.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";

/** Arquivos que o site Rafael Tavares Corretor e a aba Monitoramento
 *  (src/monitoramento/dados.ts) usam direto no código. */
const NO_CODIGO = [
  "mapas/1779175029651_1789359524272.webp",
  "mapas/1779283012010_1794603567944.webp",
  "mapas/1779638263112_1789413871365.webp",
  "mapas/1779922680380_1794322001150.webp",
  "mapas/1780067816277_1780404465934.webp",
  "mapas/1780936340931_1789742782268.webp",
  "mapas/1780939976772_1789571014642.webp",
  "mapas/1789054959355_1792002174347.webp",
  "mapas/1793837883234_1793919855320.webp",
  "mapas/dev-1779113340330_1789654781880.webp",
  "mapas/dev-1782242291544_1789425050514.webp",
  "mapas/dev-1788722022617_1789418361050.webp",
  "fotos-site/mararu/principal-1780429240306.png",
  "fotos-site/regioes/regiao-0-1780364307268.jpeg",
  "fotos-site/regioes/regiao-1-1780364341875.jpeg",
  "fotos-site/regioes/regiao-2-1780364588826.png",
  "fotos-site/regioes/regiao-3-1780365626321.jpeg",
  "fotos-site/regioes/regiao-4-1780364714914.jpeg",
  "fotos-site/regioes/regiao-5-1780365599905.png",
  "mapas/1797970011360_cumaru-colorido.jpg",
];
/** Contratos e documentos de cliente se apagam pela tela deles. */
const SEMPRE_EM_USO = new Set(["contract-templates", "contract-documents", "documentos"]);
const CATEGORIA: Record<string, string> = { "monitoramento-pdfs": "grupos", "whatsapp-midia": "whatsapp", mapas: "mapas" };
export const MAX_POR_VEZ = 300;

export interface ArquivoPainel {
  chave: string; nome: string; detalhe: string; bytes: number; em: string;
  tipo: "pdf" | "video" | "imagem" | "audio" | "outro";
  cat: string; emUso: boolean; repetido: boolean; mapaAntigo: boolean;
}

const limpo = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const nomeDoMapa = (a: any) => String(a.emp || "") || String(a.nome || a.n).replace(/^.*\//, "").replace(/(_mapa_lotes.*)?\.pdf$/i, "");

/** Puro: a lista da tela a partir do que o banco devolveu. */
export function montarArquivos(r: any): ArquivoPainel[] {
  const refs = new Set<string>([...NO_CODIGO, ...((r?.refs || []) as string[])].map(limpo));
  const brutos = (r?.arquivos || []) as any[];
  // Fica um PDF por empreendimento: o mapa mais novo.
  const ultimo = new Map<string, any>();
  const mapaDeGrupo = (a: any) => a.b === "monitoramento-pdfs" && !String(a.n).startsWith("importacoes/") && /\.pdf$/i.test(a.n) && !nomeDeArquivoNaoEMapa(a.nome || a.n);
  const quando = (a: any) => Date.parse(a.em || a.d) || 0;
  for (const a of brutos) {
    if (!mapaDeGrupo(a) || !a.id) continue;
    const k = normalizarTexto(nomeDoMapa(a)), u = ultimo.get(k);
    if (!u || quando(a) > quando(u)) ultimo.set(k, a);
  }
  const ultimos = new Set(ultimo.values());
  const lista = brutos.map((a) => {
    const t = String(a.t || "");
    const pdf = t === "application/pdf" || /\.pdf$/i.test(a.n);
    const tipo: ArquivoPainel["tipo"] = pdf ? "pdf" : t.startsWith("video") ? "video" : t.startsWith("image") ? "imagem" : t.startsWith("audio") ? "audio" : "outro";
    const rotulo = { pdf: "Documento PDF", video: "Vídeo", imagem: "Imagem", audio: "Áudio", outro: "Arquivo" }[tipo];
    const emUso = SEMPRE_EM_USO.has(a.b) || (a.b === "mapas" && String(a.n).startsWith("gabarito/")) || refs.has(`${a.b}/${a.n}`) || ultimos.has(a) || !!a.oficial;
    return {
      h: a.h || `${a.b}/${a.n}`,
      x: {
        chave: `${a.b}/${a.n}`,
        nome: a.nome || (a.b === "whatsapp-midia" && !String(a.n).startsWith("envios/") ? rotulo : String(a.n).replace(/^.*\//, "")),
        detalhe: String(a.emp || a.quem || ""),
        bytes: Number(a.s) || 0, em: String(a.em || a.d || ""), tipo,
        cat: CATEGORIA[a.b] || "site", emUso, repetido: false, mapaAntigo: mapaDeGrupo(a) && !emUso && ultimo.has(normalizarTexto(nomeDoMapa(a))),
      } as ArquivoPainel,
    };
  });
  // Cópia repetida: mesmo conteúdo. Uma sempre fica sem a marca.
  const iguais = new Map<string, ArquivoPainel[]>();
  for (const { h, x } of lista) iguais.set(h, [...(iguais.get(h) || []), x]);
  for (const g of iguais.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => Number(b.emUso) - Number(a.emUso) || b.em.localeCompare(a.em));
    g.forEach((x, i) => { x.repetido = i > 0 && !x.emUso; });
  }
  return lista.map((l) => l.x).sort((a, b) => b.bytes - a.bytes);
}

export async function apagarArquivos(supabase: any, chaves: string[]): Promise<{ apagados: string[]; emUso: number; falhas: number }> {
  const { data, error } = await supabase.rpc("painel_arquivos");
  if (error) throw new Error(String(error.message || error));
  const porChave = new Map(montarArquivos(data).map((a) => [a.chave, a]));
  const linhas = new Map(((data?.arquivos || []) as any[]).filter((a) => a.id).map((a) => [`${a.b}/${a.n}`, a.id as string]));
  const porBucket = new Map<string, string[]>();
  let emUso = 0;
  for (const c of new Set(chaves)) {
    const a = porChave.get(c);
    if (!a) continue;
    if (a.emUso) { emUso++; continue; }
    const i = c.indexOf("/");
    porBucket.set(c.slice(0, i), [...(porBucket.get(c.slice(0, i)) || []), c.slice(i + 1)]);
  }
  const apagados: string[] = [];
  let falhas = 0;
  for (const [bucket, nomes] of porBucket) {
    for (let i = 0; i < nomes.length; i += 100) {
      const parte = nomes.slice(i, i + 100);
      const { error: e } = await supabase.storage.from(bucket).remove(parte);
      if (e) falhas += parte.length;
      else apagados.push(...parte.map((n) => `${bucket}/${n}`));
    }
  }
  // A mensagem do grupo continua; só deixa de apontar para o arquivo.
  for (const c of apagados) {
    const id = linhas.get(c);
    if (!id) continue;
    const { data: l } = await supabase.from("mon_mensagens").select("documento").eq("id", id).maybeSingle();
    if (!l?.documento) continue;
    const { storagePath: _caminho, ...resto } = l.documento;
    await supabase.from("mon_mensagens").update({ documento: { ...resto, arquivoSalvo: false, arquivoApagadoEm: new Date().toISOString() } }).eq("id", id);
  }
  return { apagados, emUso, falhas };
}

export function createArquivosPainelRouter(getUser: (req: any) => { id: string; isAdmin: boolean } | null) {
  const router = Router();
  const preparar = (req: any, res: any) => {
    const u = getUser(req);
    if (!u?.isAdmin) { res.status(u ? 403 : 401).json({ error: "Só o administrador mexe nos arquivos." }); return null; }
    const s = clienteServicoSupabase();
    if (!s) res.status(503).json({ error: "O banco não está ligado neste servidor." });
    return s;
  };
  router.get("/arquivos", async (req: any, res: any) => {
    const s = preparar(req, res);
    if (!s) return;
    const { data, error } = await s.rpc("painel_arquivos");
    if (error) return res.status(502).json({ error: "Não consegui ler os arquivos agora. Tente de novo." });
    return res.json({ ok: true, limite: 1024 * 1024 * 1024, arquivos: montarArquivos(data) });
  });
  router.post("/arquivos/apagar", async (req: any, res: any) => {
    const s = preparar(req, res);
    if (!s) return;
    const chaves = Array.isArray(req.body?.chaves) ? req.body.chaves.filter((c: any) => typeof c === "string") : [];
    if (!chaves.length || chaves.length > MAX_POR_VEZ) return res.status(400).json({ error: `Escolha de 1 a ${MAX_POR_VEZ} arquivos.` });
    try { return res.json({ ok: true, ...(await apagarArquivos(s, chaves)) }); }
    catch { return res.status(502).json({ error: "Não consegui apagar agora. Tente de novo." }); }
  });
  return router;
}
