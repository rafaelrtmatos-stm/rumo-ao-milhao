// Folha do mapa por corretor (modelo "Paes de Carvalho - mapa e lista",
// aprovado pelo Rafael em 25/12/2026): PDF ou imagem.
import { bolaDoPonto, porQuadra, type CorretorTela, type HorarioTela, type PontoCorretor, type TipoPonto } from "./centralTela";
import type { Bola } from "./MapaToque";
import { pontosDoMapa } from "./MapaToque";
import { quandoCurto } from "./marcarTexto";

export type FormaMapa = "lista" | "mapa" | "cliente";
export interface PedidoMapa {
  dev: any;
  titulo: string;
  pontos: Record<string, PontoCorretor>;
  corretores: CorretorTela[];
  horarios: HorarioTela[];
  forma: FormaMapa;
  vencidas: boolean;
  so: string;
}

const F = "Inter,system-ui,sans-serif", W = 900, Z = 2.7;
const ROTULO: Partial<Record<TipoPonto, string>> = { vendido: "vendeu", possivel: "possível venda", contando: "reservando", vencida: "reserva vencida" };
const ETIQUETA: Record<string, [string, string, string]> = {
  vendido: ["Vendido", "#fde2e2", "#b01217"], vencida: ["Reserva vencida", "#fff0bf", "#7a4b00"],
  possivel: ["Possível venda", "#ede9fe", "#5b21b6"], contando: ["Contando", "#dcf5e3", "#14602c"],
};
const CORES_CLIENTE: Record<string, string> = { livre: "#1f5ee9", vendido: "#e02020", reservado: "#ffc400" };

async function imagemDoMapa(url: string): Promise<HTMLImageElement> {
  const abrir = (src: string, cors: boolean) => new Promise<HTMLImageElement>((ok, erro) => {
    const i = new Image();
    if (cors) i.crossOrigin = "anonymous";
    i.onload = () => ok(i);
    i.onerror = () => erro(new Error("Não consegui abrir a imagem do mapa."));
    i.src = src;
  });
  if (/^data:/.test(url)) return abrir(url, false);
  try {
    const b = await (await fetch(url)).blob();
    return await abrir(URL.createObjectURL(b), false);
  } catch {
    return abrir(url, true);
  }
}

export async function folhaDoMapa(p: PedidoMapa): Promise<HTMLCanvasElement> {
  const cliente = p.forma === "cliente", so = cliente ? "" : p.so;
  const cor = (id: string) => p.corretores.find((c) => c.id === id)?.cor || "#64748b";
  const nome = (id: string) => p.corretores.find((c) => c.id === id)?.nome || "Sem nome";
  const img = await imagemDoMapa(String(p.dev?.mapaImagemUrl || p.dev?.mapaImagemBase64 || ""));
  const alturaImg = (1000 * img.naturalHeight) / img.naturalWidth;
  const pts = pontosDoMapa(p.dev).map((q) => ({ ...q, X: q.x * 10, Y: (q.y * alturaImg) / 100 }));
  if (!pts.length) throw new Error("Esse mapa ainda não tem bolinhas.");
  const grupoCliente = (t?: TipoPonto) => (t === "livre" || t === "vencida" ? "livre" : t === "contando" || t === "reservado" ? "reservado" : "vendido");
  const X0 = Math.max(0, Math.min(...pts.map((q) => q.X)) - 24), X1 = Math.min(1000, Math.max(...pts.map((q) => q.X)) + 24);
  const Y0 = Math.max(0, Math.min(...pts.map((q) => q.Y)) - 24), Y1 = Math.min(alturaImg, Math.max(...pts.map((q) => q.Y)) + 24);
  const k = 846 / (X1 - X0), MH = (Y1 - Y0) * k;
  const ds = pts.map((a) => Math.min(...pts.filter((b) => b !== a).map((b) => Math.hypot(a.X - b.X, a.Y - b.Y)))).filter((d) => Number.isFinite(d) && d > 0).sort((a, b) => a - b);
  const R0 = Math.max(1.2, Math.min(9, (ds[Math.floor(ds.length / 3)] || 8) * 0.42)) * k;
  const agora = quandoCurto(new Date().toISOString());
  const ano = new Date().getFullYear();

  let x!: CanvasRenderingContext2D, y = 0;
  const bola = (X: number, Y: number, R: number, b: Bola, alfa = 1) => {
    x.globalAlpha = alfa;
    const disco = (r: number, c: string) => { x.beginPath(); x.arc(X, Y, r, 0, 7); x.fillStyle = c; x.fill(); };
    if (b.marca === "contando") { disco(R * 1.42, "#0f172a"); disco(R * 1.2, "#fff"); } else disco(R, "#fff");
    const r = R * 0.84;
    disco(r, b.cor);
    if (b.metade) { x.beginPath(); x.arc(X, Y, r, -Math.PI / 2, Math.PI / 2); x.closePath(); x.fillStyle = b.metade; x.fill(); }
    if (b.marca === "vencida") for (const [c, l] of [["#0f172a", R * 0.52], ["#fff", R * 0.26]] as [string, number][]) {
      x.beginPath(); x.moveTo(X - r * 0.75, Y + r * 0.75); x.lineTo(X + r * 0.75, Y - r * 0.75); x.strokeStyle = c; x.lineWidth = l; x.stroke();
    }
    if (b.marca === "duvida") {
      x.font = `800 ${R * 1.6}px ${F}`; x.textAlign = "center"; x.lineJoin = "round"; x.lineWidth = R * 0.34; x.strokeStyle = "#0f172a";
      if (b.metade) x.strokeText("?", X, Y + R * 0.56);
      x.fillStyle = "#fff"; x.fillText("?", X, Y + R * 0.56); x.textAlign = "left";
    }
    x.globalAlpha = 1;
  };
  const t = (z: string, X: number, Y: number, w: number, s: number, c = "#141a22") => { x.font = `${w} ${s}px ${F}`; x.fillStyle = c; x.fillText(z, X, Y); return X + x.measureText(z).width; };
  const caixa = (X: number, Y: number, w: number, h: number, r: number, c: string) => { x.beginPath(); x.roundRect(X, Y, w, h, r); x.fillStyle = c; x.fill(); };
  const linha = (X: number, Y: number, w: number, c = "#dee2e8") => { x.fillStyle = c; x.fillRect(X, Y, w, 0.9); };
  const corrido = (ps: [string, boolean][], X: number, Y: number, w: number, h: number) => {
    let a = X;
    for (const [z, neg] of ps) {
      x.font = `${neg ? 700 : 400} 12px ${F}`;
      const l = x.measureText(z).width;
      if (a > X && a + l > X + w) { a = X; Y += h; }
      t(z, a, Y, neg ? 700 : 400, 12); a += l;
    }
    return Y;
  };
  const bolaDe = (q: PontoCorretor): Bola => (cliente ? { cor: CORES_CLIENTE[grupoCliente(q.tipo)] } : bolaDoPonto(q, cor));

  const pintar = () => {
    y = 48;
    t(cliente ? `${p.titulo}: lotes disponíveis` : so ? `${p.titulo}: ${nome(so)}` : `${p.titulo}: reservas e vendas`, 27, y, 800, 25);
    y += 21;
    t(`Atualizado em ${agora.slice(0, 5)}/${ano}${agora.slice(5)}. ${cliente ? "Consulte a disponibilidade antes de fechar." : `${p.vencidas ? "Com" : "Sem"} reservas vencidas.`}`, 27, y, 400, 12.5, "#56616f");
    y += 26;
    // Legenda com a conta de cada um.
    const n = new Map<string, { b: Bola; rotulo: string; n: number; o: number }>();
    const ORD: TipoPonto[] = ["vendido", "possivel", "contando", "vencida", "semCorretor", "livre", "reservado"];
    for (const q of Object.values(p.pontos)) {
      if (so && q.c !== so) continue;
      const g = cliente ? grupoCliente(q.tipo) : q.tipo === "vendido" && !q.c ? "semCorretor" : q.tipo;
      const chave = cliente ? g : `${q.c}|${g}`;
      const o = n.get(chave) || {
        b: bolaDe(q), n: 0,
        rotulo: cliente ? { livre: "Livre", reservado: "Reservado", vendido: "Vendido" }[g as "livre"] : ROTULO[g as TipoPonto] ? `${nome(q.c)} ${ROTULO[g as TipoPonto]}` : g === "livre" ? "Livre" : g === "reservado" ? "Reservado por você" : "Vendido, sem corretor",
        o: cliente ? ["livre", "reservado", "vendido"].indexOf(g) : (q.c ? p.corretores.findIndex((c) => c.id === q.c) * 10 : 9999) + ORD.indexOf(g as TipoPonto),
      };
      o.n++; n.set(chave, o);
    }
    let X = 27;
    for (const l of [...n.values()].sort((a, b) => a.o - b.o)) {
      x.font = `700 11px ${F}`;
      const w = Math.max(x.measureText(l.rotulo).width, 60) + 40;
      if (X + w > 884) { X = 27; y += 33; }
      bola(X + 9, y + 3, 8, l.b);
      t(l.rotulo, X + 23, y, 700, 11); t(`${l.n} ${l.n > 1 ? "lotes" : "lote"}`, X + 23, y + 13, 400, 11);
      X += w;
    }
    y += 26;
    x.save(); x.beginPath(); x.roundRect(27, y, 846, MH, 7); x.clip();
    const e = img.naturalWidth / 1000;
    x.drawImage(img, X0 * e, Y0 * e, (X1 - X0) * e, (Y1 - Y0) * e, 27, y, 846, MH);
    for (const q of pts) {
      const s = p.pontos[q.k];
      if (s) bola(27 + (q.X - X0) * k, y + (q.Y - Y0) * k, R0, bolaDe(s), so && s.c !== so ? 0.12 : 1);
    }
    x.restore(); y += MH + 7;
    const reais = (v: unknown) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    const precos = ((p.dev?.precosRegras || []) as any[]).filter((r) => /^#[0-9a-f]{6}$/i.test(r?.cor || "") && Number(r?.entrada) > 0 && Number(r?.parcela) > 0 && Number(r?.parcelas) > 0).slice(0, 4);
    if (precos.length) {
      const w = (846 - 7.5 * (precos.length - 1)) / precos.length;
      precos.forEach((r, i) => {
        const q = 27 + i * (w + 7.5), tam = precos.length > 3 ? 11 : 13.5;
        caixa(q, y, w, 28, 5, r.cor);
        t(` + ${r.parcelas}x de R$ ${reais(r.parcela)}`, t(`Entrada R$ ${reais(r.entrada)}`, q + 10, y + 19, 700, tam), y + 19, 400, tam);
      });
      y += 36;
    }
    if (p.forma === "mapa") { y += 12; return; }
    if (cliente) {
      y += 22; t("Lotes livres", 27, y, 750, 17); y += 22;
      y = corrido(porQuadra(pts.filter((q) => grupoCliente(p.pontos[q.k]?.tipo) === "livre").map((q) => ({ q: q.quadra, l: q.lote }))).flatMap(([q, l]) => [[`${q} `, true], [`${l}     `, false]] as [string, boolean][]), 27, y, 846, 21) + 14;
      return;
    }
    // Tabelas por corretor: uma linha por mensagem e quadra.
    const ORDEM: Record<string, number> = { contando: 0, vencida: 1, possivel: 2, vendido: 3 };
    const usados = new Set<string>();
    const linhas = new Map<string, { c: string; s: string; q: string; l: string[]; em: string; fim: string }>();
    for (const h of p.horarios) {
      const kk = `${h.q}-${h.l}`, q = p.pontos[kk];
      if (h.emp !== p.dev?.id || !q || q.c !== h.c || !ORDEM.hasOwnProperty(q.tipo) || (so && h.c !== so) || usados.has(kk)) continue;
      usados.add(kk);
      const ch = `${h.c}|${h.q}|${h.em}|${q.tipo}`;
      const o = linhas.get(ch) || { c: h.c, s: q.tipo, q: h.q, l: [], em: h.em, fim: h.fim };
      o.l.push(h.l); linhas.set(ch, o);
    }
    const col = [y + 18, y + 18];
    for (const c of p.corretores.filter((c) => [...linhas.values()].some((l) => l.c === c.id))) {
      const i = col[0] <= col[1] ? 0 : 1, q = i ? 461 : 27;
      let Y = col[i];
      t(c.nome, q, Y, 750, 17); Y += 19;
      ["Lotes", "Marcou", "Vence", "Situação"].forEach((z, j) => t(z, q + [22, 120, 214, 302][j], Y, 650, 10, "#56616f"));
      Y += 7;
      for (const z of [...linhas.values()].filter((l) => l.c === c.id).sort((a, b) => ORDEM[a.s] - ORDEM[b.s] || +new Date(b.em) - +new Date(a.em))) {
        linha(q, Y, 412);
        const B = Y + 16.5;
        bola(q + 9, Y + 12.5, z.s === "contando" ? 5.4 : 7, bolaDoPonto({ tipo: z.s as TipoPonto, c: c.id }, cor));
        t(` ${porQuadra(z.l.map((l) => ({ q: z.q, l })))[0][1]}`, t(`Q${z.q}`, q + 22, B, 700, 12), B, 400, 12);
        t(quandoCurto(z.em), q + 120, B, 400, 12); t(quandoCurto(z.fim), q + 214, B, 400, 12);
        const G = ETIQUETA[z.s];
        x.font = `700 10.5px ${F}`;
        caixa(q + 302, Y + 4.5, x.measureText(G[0]).width + 12, 17, 4, G[1]);
        t(G[0], q + 308, B, 700, 10.5, G[2]);
        Y += 24.5;
      }
      col[i] = Y + 22;
    }
    y = Math.max(...col);
    const resto = p.corretores.filter((c) => !so || c.id === so).flatMap((c) =>
      (["vendido", "possivel", "vencida", "contando"] as TipoPonto[]).map((s) => ({ c, s, l: pts.filter((q) => p.pontos[q.k]?.c === c.id && p.pontos[q.k].tipo === s && !usados.has(q.k)) }))).filter((r) => r.l.length);
    if (resto.length) {
      linha(27, y - 8, 846, "#141a22"); y += 12;
      t(linhas.size ? "Vendas cadastradas no sistema" : "Por corretor", 27, y, 700, 13); y += 20;
      for (const r of resto) y = corrido([[`${r.c.nome} ${ROTULO[r.s]}, ${r.l.length} ${r.l.length > 1 ? "lotes" : "lote"}:  `, true], ...porQuadra(r.l.map((q) => ({ q: q.quadra, l: q.lote }))).flatMap(([q, l]) => [[`${q} `, true], [`${l}    `, false]] as [string, boolean][])], 27, y, 846, 20) + 21;
    }
    y += 4;
  };

  // Primeira passada só mede a altura.
  x = document.createElement("canvas").getContext("2d")!;
  pintar();
  const altura = p.forma === "mapa" ? y : Math.max(y + 14, W * 1.4142);
  const cv = document.createElement("canvas");
  const z = Math.min(Z, 14000 / altura);
  cv.width = Math.round(W * z); cv.height = Math.ceil(altura * z);
  x = cv.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.scale(z, z);
  pintar();
  return cv;
}

export async function baixarMapa(p: PedidoMapa, tipo: "pdf" | "png"): Promise<void> {
  await (document as any).fonts?.load?.(`700 14px Inter`).catch(() => undefined);
  const cv = await folhaDoMapa(p);
  const nomeC = p.corretores.find((c) => c.id === p.so)?.nome;
  const arquivo = `Mapa ${p.titulo}${p.forma === "cliente" ? " - lotes livres" : nomeC ? ` - ${nomeC}` : ""}`.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ");
  if (tipo === "pdf") {
    const { jsPDF } = await import("jspdf");
    const largura = 210, alt = (210 * cv.height) / cv.width;
    const doc = new jsPDF({ unit: "mm", format: [largura, alt], orientation: alt >= largura ? "portrait" : "landscape", compress: true });
    doc.addImage(cv.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, largura, alt);
    doc.save(`${arquivo}.pdf`);
    return;
  }
  const b = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/png"));
  if (!b) throw new Error("Não consegui montar a imagem.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = `${arquivo}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
