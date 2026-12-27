// Reservas feitas pelo cliente no site (26/12/2026): o site grava, o Rumo
// lê para continuar a venda. Tem dado pessoal: só o administrador.
import { Router } from "express";
import { clienteServicoSupabase } from "./configCompartilhada.js";

const CODIGO = /^[a-z0-9]{24}$/;
const CHAVE = /^[A-Za-z0-9 ._]{1,12}-[A-Za-z0-9 ._]{1,12}$/;
const CAMPOS = "codigo, empreendimento_id, lotes, nome, mensagem, situacao, criada_em";
const listaDeChaves = (v: unknown) =>
  (Array.isArray(v) ? v : String(v || "").split(",")).map((x) => String(x).trim()).filter((x) => CHAVE.test(x)).slice(0, 40);

export function createReservasSiteRouter(resolverUsuario: (req: any) => any) {
  const router = Router();
  const entrar = (req: any, res: any) => {
    const u = resolverUsuario(req);
    if (!u) { res.status(401).json({ error: "Entre no sistema." }); return null; }
    if (!u.isAdmin) { res.status(403).json({ error: "Só o administrador vê as reservas." }); return null; }
    const s = clienteServicoSupabase();
    if (!s) { res.status(503).json({ error: "O banco não está ligado neste servidor." }); return null; }
    return s as any;
  };
  const falhou = (res: any, e: any) => {
    console.error("[reservas-site]", e?.message || e);
    return res.status(502).json({ error: "Não consegui ler a reserva agora." });
  };

  // Reserva aberta de um lote, ou (com ?trocadas=1) quem tinha reservado.
  router.get("/reservas-site", async (req: any, res: any) => {
    const s = entrar(req, res);
    if (!s) return;
    if (req.query.trocadas) {
      const r = await s.from("reservas_site").select("venda_id, nome").eq("situacao", "trocada").not("venda_id", "is", null).limit(1000);
      return r.error ? falhou(res, r.error) : res.json({ ok: true, trocadas: r.data || [] });
    }
    const emp = String(req.query.emp || ""), lotes = listaDeChaves(req.query.lotes);
    if (!emp || !lotes.length) return res.status(400).json({ error: "Diga o empreendimento e o lote." });
    const r = await s.from("reservas_site").select(CAMPOS).eq("empreendimento_id", emp).eq("situacao", "aberta").overlaps("lotes", lotes).order("criada_em", { ascending: false }).limit(1);
    return r.error ? falhou(res, r.error) : res.json({ ok: true, reserva: r.data?.[0] || null });
  });

  router.get("/reservas-site/:codigo", async (req: any, res: any) => {
    const s = entrar(req, res);
    if (!s) return;
    if (!CODIGO.test(req.params.codigo)) return res.status(404).json({ error: "Não achei essa reserva." });
    const r = await s.from("reservas_site").select(CAMPOS).eq("codigo", req.params.codigo).maybeSingle();
    if (r.error) return falhou(res, r.error);
    return r.data ? res.json({ ok: true, reserva: r.data }) : res.status(404).json({ error: "Não achei essa reserva." });
  });

  // A venda foi salva: fecha a reserva. Sobrou lote, ela continua aberta.
  router.post("/reservas-site/:codigo", async (req: any, res: any) => {
    const s = entrar(req, res);
    if (!s) return;
    const { situacao, vendaId } = req.body || {}, vendidos = listaDeChaves(req.body?.lotes);
    if (!CODIGO.test(req.params.codigo) || !["vendida", "trocada"].includes(situacao) || !vendidos.length) return res.status(400).json({ error: "Dados da reserva incompletos." });
    const r = await s.from("reservas_site").select("lotes, situacao").eq("codigo", req.params.codigo).maybeSingle();
    if (r.error) return falhou(res, r.error);
    if (!r.data || r.data.situacao !== "aberta") return res.json({ ok: true, mudou: false });
    const sobra = r.data.lotes.filter((l: string) => !vendidos.includes(l));
    const g = await s.from("reservas_site")
      .update(sobra.length ? { lotes: sobra } : { situacao, venda_id: String(vendaId || "").slice(0, 60) || null, resolvida_em: new Date().toISOString() })
      .eq("codigo", req.params.codigo).eq("situacao", "aberta");
    return g.error ? falhou(res, g.error) : res.json({ ok: true, mudou: true, sobraram: sobra.length });
  });
  return router;
}
