// ============================================================
// Painel de consumo (26/12/2026): Supabase e VM do WhatsApp. A Vercel
// continua em vercelConsumo.ts. Só o administrador vê.
// A VM manda os próprios números a cada 5 minutos, com uma chave que só
// serve para isso (tabela painel_vm, que só o servidor lê).
// ============================================================
import { Router } from "express";
import { randomBytes, timingSafeEqual } from "crypto";
import { clienteServicoSupabase } from "./configCompartilhada.js";

const MB = 1024 * 1024;
/** Cotas do plano grátis do Supabase (conferidas em 26/12/2026). */
const LIMITE_BANCO = 500 * MB, LIMITE_ARQUIVOS = 1024 * MB;
const NOMES: Record<string, string> = {
  "monitoramento-pdfs": "PDFs dos grupos", mapas: "Mapas", "whatsapp-midia": "Mídias do WhatsApp", "fotos-site": "Fotos do site", "corretores-media": "Mídias dos corretores",
};

export function resumirSupabase(r: any) {
  const partes = Object.entries((r?.arquivos || {}) as Record<string, number>).map(([k, v]) => ({ nome: NOMES[k] || "Outros", bytes: Number(v) || 0 }));
  const por = new Map<string, number>();
  for (const p of partes) por.set(p.nome, (por.get(p.nome) || 0) + p.bytes);
  const outros = por.get("Outros");
  por.delete("Outros");
  const lista = [...por].sort((a, b) => b[1] - a[1]);
  if (outros) lista.push(["Outros", outros]);
  return {
    banco: { usado: Number(r?.banco) || 0, limite: LIMITE_BANCO },
    arquivos: { usado: partes.reduce((s, p) => s + p.bytes, 0), limite: LIMITE_ARQUIVOS },
    partes: lista.map(([nome, bytes]) => ({ nome, bytes })),
  };
}

/** Números que a VM mandou; null se algum não fizer sentido. */
export function lerDadosVm(b: any) {
  const n = (v: unknown, max: number) => { const x = Number(v); return Number.isFinite(x) && x >= 0 && x <= max ? x : null; };
  const T = 1e15, mem = n(b?.mem, T), memTotal = n(b?.memTotal, T), disco = n(b?.disco, T), discoTotal = n(b?.discoTotal, T), cpu = n(b?.cpu, 100);
  if (mem === null || !memTotal || disco === null || !discoTotal || cpu === null) return null;
  return { mem, memTotal, disco, discoTotal, cpu, tipo: String(b?.tipo || "").replace(/[^\w-]/g, "").slice(0, 40) };
}

/** O que ele cola uma vez no terminal da VM. Só lê memória, disco e
 *  processador; não mexe no WhatsApp. */
export function comandoDaVm(host: string, token: string): string {
  return `sudo tee /usr/local/bin/rumo-consumo >/dev/null <<'FIM'
#!/bin/sh
export LC_ALL=C
c() { awk '/^cpu /{print $5+$6, $2+$3+$4+$5+$6+$7+$8+$9}' /proc/stat; }
A=$(c); sleep 2; B=$(c)
CPU=$(echo "$A $B" | awk '{t=$4-$2; print (t>0) ? int(100*(1-($3-$1)/t)+0.5) : 0}')
MEM=$(awk '/^MemTotal/{t=$2} /^MemAvailable/{a=$2} END{printf "%.0f %.0f", (t-a)*1024, t*1024}' /proc/meminfo)
DISCO=$(df -kP / | awk 'NR==2{printf "%.0f %.0f", $3*1024, $2*1024}')
TIPO=$(curl -s -m 3 -H 'Metadata-Flavor: Google' http://metadata.google.internal/computeMetadata/v1/instance/machine-type | sed 's#.*/##')
curl -s -m 20 -X POST 'https://${host}/api/consumo/vm' -H 'content-type: application/json' -H 'x-painel-vm: ${token}' -d "{\\"cpu\\":$CPU,\\"mem\\":\${MEM% *},\\"memTotal\\":\${MEM#* },\\"disco\\":\${DISCO% *},\\"discoTotal\\":\${DISCO#* },\\"tipo\\":\\"$TIPO\\"}"
FIM
sudo chmod 700 /usr/local/bin/rumo-consumo
printf '[Service]\\nType=oneshot\\nExecStart=/usr/local/bin/rumo-consumo\\n' | sudo tee /etc/systemd/system/rumo-consumo.service >/dev/null
printf '[Timer]\\nOnBootSec=1min\\nOnUnitActiveSec=5min\\n[Install]\\nWantedBy=timers.target\\n' | sudo tee /etc/systemd/system/rumo-consumo.timer >/dev/null
sudo systemctl daemon-reload && sudo systemctl enable --now rumo-consumo.timer && sudo /usr/local/bin/rumo-consumo`;
}

export function createConsumoPainelRouter(getUser: (req: any) => { id: string; isAdmin: boolean } | null) {
  const router = Router();
  const admin = (req: any, res: any) => {
    const u = getUser(req);
    if (!u?.isAdmin) res.status(u ? 403 : 401).json({ error: "Só o administrador vê o consumo." });
    return !!u?.isAdmin;
  };

  router.get("/consumo/painel", async (req: any, res: any) => {
    if (!admin(req, res)) return;
    const s = clienteServicoSupabase();
    if (!s) return res.status(503).json({ error: "O banco não está ligado neste servidor." });
    const [c, v] = await Promise.all([s.rpc("painel_consumo"), s.from("painel_vm").select("dados, em").eq("id", "vm").maybeSingle()]);
    const vm = (v.data || null) as any;
    return res.json({
      ok: true,
      supabase: c.error ? null : resumirSupabase(c.data),
      vm: vm?.dados ? { ...vm.dados, em: vm.em, parada: Date.now() - Date.parse(vm.em) > 20 * 60_000 } : null,
      lidoEm: new Date().toISOString(),
    });
  });

  router.post("/consumo/vm/ligar", async (req: any, res: any) => {
    if (!admin(req, res)) return;
    const s = clienteServicoSupabase();
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    if (!s || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return res.status(503).json({ error: "Não consegui preparar o comando agora." });
    await s.from("painel_vm").upsert({ id: "vm", token: randomBytes(24).toString("hex") }, { onConflict: "id", ignoreDuplicates: true });
    const { data } = await s.from("painel_vm").select("token").eq("id", "vm").maybeSingle();
    if (!(data as any)?.token) return res.status(502).json({ error: "Não consegui preparar o comando agora. Tente de novo." });
    return res.json({ ok: true, comando: comandoDaVm(host, (data as any).token) });
  });

  // Quem chama é a VM: vale a chave dela, não o login.
  router.post("/consumo/vm", async (req: any, res: any) => {
    const s = clienteServicoSupabase();
    if (!s) return res.status(503).json({ error: "indisponivel" });
    const veio = Buffer.from(String(req.headers["x-painel-vm"] || ""));
    if (veio.length !== 48) return res.status(401).json({ error: "chave" });
    const { data } = await s.from("painel_vm").select("token").eq("id", "vm").maybeSingle();
    const certo = Buffer.from(String((data as any)?.token || ""));
    if (certo.length !== veio.length || !timingSafeEqual(certo, veio)) return res.status(401).json({ error: "chave" });
    const dados = lerDadosVm(req.body);
    if (!dados) return res.status(400).json({ error: "dados" });
    const { error } = await s.from("painel_vm").update({ dados, em: new Date().toISOString() }).eq("id", "vm");
    return error ? res.status(502).json({ error: "gravar" }) : res.json({ ok: true });
  });
  return router;
}
