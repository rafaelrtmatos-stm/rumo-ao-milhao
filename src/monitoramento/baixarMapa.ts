// Folha do mapa por corretor (modelo "Paes de Carvalho - mapa e lista",
// aprovado pelo Rafael em 25/12/2026): PDF ou imagem.
import { bolaDoPonto, porQuadra, type CorretorTela, type HorarioTela, type PontoCorretor, type TipoPonto } from "./centralTela";
import type { Bola } from "./MapaToque";
import { pontosDoMapa } from "./MapaToque";
import { diametroDaBolinha } from "../lib/bolinhaMapa";
import { quandoCurto } from "./marcarTexto";

export type FormaMapa = "lista" | "mapa" | "cliente";
export interface PedidoMapa {
  dev: any;
  titulo: string;
  pontos: Record<string, PontoCorretor>;
  corretores: CorretorTela[];
  horarios: HorarioTela[];
  forma: FormaMapa;
  vencidas: boolean; duvida?: boolean;
  /** Só na folha do cliente (pedido dele, 02/01/2027): os lotes
   *  reservados (contando) saem como VENDIDOS — bolinha vermelha e
   *  a contagem da legenda soma nos vendidos, sem grupo "Reservado".
   *  O cliente não precisa saber que a reserva ainda pode cair. */
  reservadoComoVendido?: boolean;
  so: string;
  /** "23/12 a 25/12". Vazio = tudo. */
  periodo?: string;
}

const F = "Inter,system-ui,sans-serif", MARGEM = 27;
/** Celular não abre desenho maior que uns 16 milhões de pontos. */
const MAX_PONTOS = 16_000_000;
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

interface Folha {
  largura: number;
  /** Altura de cada página. */
  altura: number;
  paginas: number;
  /** Pontos por unidade da folha que aproveitam toda a imagem do mapa. */
  escala: number;
  /** Desenha a faixa que começa em `topo` (em pontos do arquivo). */
  desenhar: (escala: number, pagina: number, topo: number, alturaPx: number) => HTMLCanvasElement;
}

/** Mapa mais largo que alto = paisagem; quadrado ou mais alto = retrato. */
export const ehPaisagem = (largura: number, altura: number) => largura > altura;

/** `solta` = uma folha só, do tamanho do conteúdo (imagem). */
export async function folhaDoMapa(p: PedidoMapa, solta = false): Promise<Folha> {
  const cliente = p.forma === "cliente", so = cliente ? "" : p.so;
  const cor = (id: string) => p.corretores.find((c) => c.id === id)?.cor || "#64748b";
  const nome = (id: string) => p.corretores.find((c) => c.id === id)?.nome || "Sem nome";
  const img = await imagemDoMapa(String(p.dev?.mapaImagemUrl || p.dev?.mapaImagemBase64 || ""));
  const alturaImg = (1000 * img.naturalHeight) / img.naturalWidth;
  const pts = pontosDoMapa(p.dev).map((q) => ({ ...q, X: q.x * 10, Y: (q.y * alturaImg) / 100 }));
  if (!pts.length) throw new Error("Esse mapa ainda não tem bolinhas.");
  const grupoCliente = (t?: TipoPonto) => (t === "livre" || t === "vencida" ? "livre" : t === "contando" || t === "reservado" ? (p.reservadoComoVendido ? "vendido" : "reservado") : "vendido");
  const X0 = Math.max(0, Math.min(...pts.map((q) => q.X)) - 24), X1 = Math.min(1000, Math.max(...pts.map((q) => q.X)) + 24);
  const Y0 = Math.max(0, Math.min(...pts.map((q) => q.Y)) - 24), Y1 = Math.min(alturaImg, Math.max(...pts.map((q) => q.Y)) + 24);
  // O mesmo tamanho da tela e da aba Empreendimentos (31/12/2026).
  const R0 = diametroDaBolinha(p.dev, p.dev?.mapaPontos, alturaImg / 1000) * 500;
  const paisagem = ehPaisagem(img.naturalWidth, img.naturalHeight);
  const W = paisagem ? 1273 : 900, H = solta ? Infinity : paisagem ? 900 : 1273;
  const CW = W - 2 * MARGEM, COLUNAS = paisagem ? 3 : 2;
  // Folha do cliente (desenho aprovado pelo Rafael em 30/12/2026): margem
  // mínima pra impressão — o mapa ocupa ~97% da largura da folha.
  const MC = cliente ? Math.max(10, Math.round(W * 0.015)) : MARGEM;
  const LARG = W - 2 * MC;
  const agora = quandoCurto(new Date().toISOString());
  const ano = new Date().getFullYear();

  // Desenha a sequência inteira; só pinta o que é da página pedida.
  let x!: CanvasRenderingContext2D, y = 0, pg = 0, alvo = 0, k = 1;
  // Fim da página e espaço guardado embaixo do mapa para uma lista curta.
  let FIM = Infinity, guardar = 0, depoisDoMapa = 0;
  const virar = () => { pg++; y = 48; };
  const bola = (X: number, Y: number, R: number, b: Bola, alfa = 1) => {
    if (pg !== alvo) return;
    x.globalAlpha = alfa;
    const disco = (r: number, c: string) => { x.beginPath(); x.arc(X, Y, r, 0, 7); x.fillStyle = c; x.fill(); };
    // Prazo correndo: aro preto dentro do mesmo tamanho das outras.
    const contando = b.marca === "contando";
    disco(R, contando ? "#0f172a" : "#fff");
    if (contando) disco(R * 0.86, "#fff");
    const r = R * (contando ? 0.68 : 0.84);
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
  const t = (z: string, X: number, Y: number, w: number, s: number, c = "#141a22") => { x.font = `${w} ${s}px ${F}`; x.fillStyle = c; if (pg === alvo) x.fillText(z, X, Y); return X + x.measureText(z).width; };
  const centro = (z: string, Y: number, w: number, s: number, c = "#141a22") => { x.font = `${w} ${s}px ${F}`; x.fillStyle = c; if (pg === alvo) { x.textAlign = "center"; x.fillText(z, W / 2, Y); x.textAlign = "left"; } };
  const caixa = (X: number, Y: number, w: number, h: number, r: number, c: string) => { if (pg !== alvo) return; x.beginPath(); x.roundRect(X, Y, w, h, r); x.fillStyle = c; x.fill(); };
  const linha = (X: number, Y: number, w: number, c = "#dee2e8") => { if (pg !== alvo) return; x.fillStyle = c; x.fillRect(X, Y, w, 0.9); };
  const corrido = (ps: [string, boolean][], X: number, Y: number, w: number, h: number) => {
    let a = X;
    for (const [z, neg] of ps) {
      x.font = `${neg ? 700 : 400} 12px ${F}`;
      const l = x.measureText(z).width;
      if (a > X && a + l > X + w) { a = X; Y += h; if (Y > FIM) { virar(); Y = y; } }
      t(z, a, Y, neg ? 700 : 400, 12); a += l;
    }
    return Y;
  };
  const bolaDe = (q: PontoCorretor): Bola => (cliente ? { cor: CORES_CLIENTE[grupoCliente(q.tipo)] } : bolaDoPonto(q, cor, p.duvida));

  const pintar = () => {
    pg = 0; y = 48;
    // Folha do cliente: cabeçalho no centro da página (desenho de 30/12/2026)
    // e título seco, só nome e etapa — sem o sufixo de disponibilidade
    // (correção do Rafael, 30/12/2026 20:41).
    if (cliente) centro(p.titulo, y, 800, 25);
    else t(so ? `${p.titulo}: ${nome(so)}` : `${p.titulo}: reservas e vendas`, 27, y, 800, 25);
    y += 21;
    const atualizado = `Atualizado em ${agora.slice(0, 5)}/${ano}${agora.slice(5)}. ${cliente ? "Consulte a disponibilidade antes de fechar." : `${p.periodo ? `Período: ${p.periodo}. ` : ""}${p.vencidas ? "Com" : "Sem"} reservas vencidas.`}`;
    if (cliente) centro(atualizado, y, 400, 12.5, "#56616f");
    else t(atualizado, 27, y, 400, 12.5, "#56616f");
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
        rotulo: cliente ? { livre: "Livre", reservado: "Reservado", vendido: "Vendido" }[g as "livre"] : ROTULO[g as TipoPonto] ? `${nome(q.c)} ${ROTULO[g as TipoPonto]}` : g === "livre" ? "Livre" : g === "reservado" ? "Reservado" : "Vendido, sem corretor",
        o: cliente ? ["livre", "reservado", "vendido"].indexOf(g) : (q.c ? p.corretores.findIndex((c) => c.id === q.c) * 10 : 9999) + ORD.indexOf(g as TipoPonto),
      };
      o.n++; n.set(chave, o);
    }
    const itens = [...n.values()].sort((a, b) => a.o - b.o).map((l) => {
      x.font = `700 11px ${F}`;
      return { l, w: Math.max(x.measureText(l.rotulo).width, 60) + 40 };
    });
    if (cliente) {
      // Folha do cliente: a legenda do topo também fica no centro da
      // página, junto do cabeçalho (correção do Rafael, 30/12/2026
      // 20:41) — monta as linhas e centra cada uma.
      const linhasLeg: (typeof itens)[] = [];
      let atual: typeof itens = [], soma = 0;
      for (const it of itens) {
        if (atual.length && soma + it.w > LARG) { linhasLeg.push(atual); atual = []; soma = 0; }
        atual.push(it); soma += it.w;
      }
      if (atual.length) linhasLeg.push(atual);
      for (const linhaLeg of linhasLeg) {
        const total = linhaLeg.reduce((s, it) => s + it.w, 0);
        let X = (W - total) / 2;
        for (const it of linhaLeg) {
          bola(X + 9, y + 3, 8, it.l.b);
          t(it.l.rotulo, X + 23, y, 700, 11); t(`${it.l.n} ${it.l.n > 1 ? "lotes" : "lote"}`, X + 23, y + 13, 400, 11);
          X += it.w;
        }
        y += 33;
      }
      y -= 33;
    } else {
      let X = 27;
      for (const it of itens) {
        if (X + it.w > W - 16) { X = 27; y += 33; }
        bola(X + 9, y + 3, 8, it.l.b);
        t(it.l.rotulo, X + 23, y, 700, 11); t(`${it.l.n} ${it.l.n > 1 ? "lotes" : "lote"}`, X + 23, y + 13, 400, 11);
        X += it.w;
      }
    }
    y += 26;
    const reais = (v: unknown) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    const precos = ((p.dev?.precosRegras || []) as any[]).filter((r) => /^#[0-9a-f]{6}$/i.test(r?.cor || "") && Number(r?.entrada) > 0 && Number(r?.parcela) > 0 && Number(r?.parcelas) > 0).slice(0, 4);
    // O mapa ocupa a largura toda, ou o que couber na página.
    const cabe = FIM - guardar - y - (precos.length ? 43 : 0);
    k = Math.min(LARG / (X1 - X0), cabe / (Y1 - Y0));
    const MW = (X1 - X0) * k, MH = (Y1 - Y0) * k, MX = (W - MW) / 2;
    if (p.forma === "mapa" && !solta) y += (cabe - MH) / 2;
    if (pg === alvo) {
      x.save(); x.beginPath(); x.roundRect(MX, y, MW, MH, 7); x.clip();
      const e = img.naturalWidth / 1000;
      x.drawImage(img, X0 * e, Y0 * e, (X1 - X0) * e, (Y1 - Y0) * e, MX, y, MW, MH);
      for (const q of pts) {
        const s = p.pontos[q.k];
        if (s) bola(MX + (q.X - X0) * k, y + (q.Y - Y0) * k, R0 * k, bolaDe(s), so && s.c !== so ? 0.12 : 1);
        else if (p.periodo) bola(MX + (q.X - X0) * k, y + (q.Y - Y0) * k, R0 * k, { cor: "#cbd5e1" }, 0.8);
      }
      x.restore();
    }
    y += MH + 7;
    depoisDoMapa = y;
    if (precos.length) {
      // Folha do cliente: as barras têm a largura exata do mapa e começam
      // e terminam nas bordas dele (desenho de 30/12/2026).
      const base = cliente ? MX : 27, total = cliente ? MW : CW;
      const w = (total - 7.5 * (precos.length - 1)) / precos.length;
      precos.forEach((r, i) => {
        const q = base + i * (w + 7.5), tam = precos.length > 3 ? 11 : 13.5;
        caixa(q, y, w, 28, 5, r.cor);
        t(` + ${r.parcelas}x de R$ ${reais(r.parcela)}`, t(`Entrada R$ ${reais(r.entrada)}`, q + 10, y + 19, 700, tam), y + 19, 400, tam);
      });
      y += 36;
    }
    if (p.forma === "mapa") { y += 12; return; }
    // Folha do cliente termina nas barras de preço: a lista corrida de
    // "Lotes livres" saiu (os livres já se veem nas bolinhas do mapa) e a
    // contagem fica só na legenda do topo (desenho de 30/12/2026).
    if (cliente) return;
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
    const blocos = p.corretores.map((c) => ({ c, l: [...linhas.values()].filter((l) => l.c === c.id).sort((a, b) => ORDEM[a.s] - ORDEM[b.s] || +new Date(b.em) - +new Date(a.em)) })).filter((b) => b.l.length);
    const VAO = 22, CL = (CW - VAO * (COLUNAS - 1)) / COLUNAS, CX = paisagem ? [22, 108, 194, 280] : [22, 120, 214, 302];
    const tamanho = blocos.reduce((s, b) => s + 48 + b.l.length * 24.5, 0);
    // Não cabe embaixo do mapa: a lista começa na página seguinte.
    if (blocos.length && y + 18 + tamanho / COLUNAS + 60 > FIM) virar();
    else y += 18;
    let topo = y, coluna = 0, Y = y, fundo = y, meta = topo + tamanho / COLUNAS + 40;
    const proxima = () => {
      if (++coluna < COLUNAS) { Y = topo; return; }
      virar(); coluna = 0; topo = Y = fundo = y; meta = FIM;
    };
    for (const b of blocos) {
      const cabeca = (cont: boolean) => {
        const q = MARGEM + coluna * (CL + VAO);
        t(`${b.c.nome}${cont ? " (continua)" : ""}`, q, Y, 750, 17); Y += 19;
        ["Lotes", "Marcou", "Vence", "Situação"].forEach((z, j) => t(z, q + CX[j], Y, 650, 10, "#56616f"));
        Y += 7;
      };
      const limite = () => (coluna < COLUNAS - 1 ? Math.min(meta, FIM) : FIM);
      if (Y > topo && Y + 26 + Math.min(b.l.length, 3) * 24.5 > limite()) proxima();
      cabeca(false);
      for (const z of b.l) {
        if (Y + 24.5 > limite()) { proxima(); cabeca(true); }
        const q = MARGEM + coluna * (CL + VAO), B = Y + 16.5;
        linha(q, Y, CL);
        bola(q + 9, Y + 12.5, 7, bolaDoPonto({ tipo: z.s as TipoPonto, c: b.c.id }, cor, p.duvida));
        t(` ${porQuadra(z.l.map((l) => ({ q: z.q, l })))[0][1]}`, t(`Q${z.q}`, q + CX[0], B, 700, 12), B, 400, 12);
        t(quandoCurto(z.em), q + CX[1], B, 400, 12); t(quandoCurto(z.fim), q + CX[2], B, 400, 12);
        const G = ETIQUETA[z.s];
        x.font = `700 10.5px ${F}`;
        caixa(q + CX[3], Y + 4.5, x.measureText(G[0]).width + 12, 17, 4, G[1]);
        t(G[0], q + CX[3] + 6, B, 700, 10.5, G[2]);
        Y += 24.5; fundo = Math.max(fundo, Y);
      }
      Y += 22;
    }
    y = fundo + (blocos.length ? 22 : 0);
    const resto = p.corretores.filter((c) => !so || c.id === so).flatMap((c) =>
      (["vendido", "possivel", "vencida", "contando"] as TipoPonto[]).map((s) => ({ c, s, l: pts.filter((q) => p.pontos[q.k]?.c === c.id && p.pontos[q.k].tipo === s && !usados.has(q.k)) }))).filter((r) => r.l.length);
    if (resto.length) {
      if (y + 50 > FIM) virar();
      else { linha(27, y - 8, CW, "#141a22"); y += 12; }
      t(linhas.size ? "Vendas cadastradas no sistema" : "Por corretor", 27, y, 700, 13); y += 20;
      for (const r of resto) y = corrido([[`${r.c.nome} ${ROTULO[r.s]}, ${r.l.length} ${r.l.length > 1 ? "lotes" : "lote"}:  `, true], ...porQuadra(r.l.map((q) => ({ q: q.quadra, l: q.lote }))).flatMap(([q, l]) => [[`${q} `, true], [`${l}    `, false]] as [string, boolean][])], 27, y, CW, 20) + 21;
    }
    y += 4;
  };

  // Primeira passada só mede: páginas e altura.
  x = document.createElement("canvas").getContext("2d")!;
  alvo = -1;
  pintar();
  // Lista curta fica embaixo do mapa; comprida vai para a outra página.
  // A folha do cliente não tem lista embaixo do mapa (desenho de 30/12/2026).
  const lista = p.forma === "mapa" || cliente ? 0 : y - depoisDoMapa + 70;
  FIM = H - MARGEM;
  if (!solta && lista > 82 && lista <= H * 0.3) guardar = lista;
  pintar();
  const paginas = pg + 1, altura = solta ? y + 14 : H;
  // Nunca abaixo de 6 (letra e bolinha nítidas) nem além do que a imagem tem.
  const escala = Math.min(9, Math.max(6, img.naturalWidth / 1000 / k));
  return {
    largura: W, altura, paginas, escala,
    desenhar: (z, pagina, topo, alturaPx) => {
      const cv = document.createElement("canvas");
      cv.width = Math.round(W * z); cv.height = alturaPx;
      x = cv.getContext("2d")!;
      x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height);
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
      x.setTransform(z, 0, 0, z, 0, -topo);
      alvo = pagina;
      pintar();
      return cv;
    },
  };
}

export async function baixarMapa(p: PedidoMapa, tipo: "pdf" | "png"): Promise<void> {
  await (document as any).fonts?.load?.(`700 14px Inter`).catch(() => undefined);
  const f = await folhaDoMapa(p, tipo === "png");
  const nomeC = p.corretores.find((c) => c.id === p.so)?.nome;
  const arquivo = `Mapa ${p.titulo}${p.forma === "cliente" ? " - lotes livres" : `${nomeC ? ` - ${nomeC}` : ""}${p.periodo ? ` - ${p.periodo.replace(/\//g, "-")}` : ""}`}`.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ");
  if (tipo === "pdf") {
    const { jsPDF } = await import("jspdf");
    // Em faixas: cada uma cabe na memória do celular e o arquivo sai na
    // resolução cheia do mapa.
    const deitado = f.largura > f.altura, larg = deitado ? 297 : 210;
    const larguraPx = Math.round(f.largura * f.escala), total = Math.ceil(f.altura * f.escala), mm = larg / larguraPx;
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: deitado ? "landscape" : "portrait", compress: true });
    const passo = Math.floor(14_000_000 / larguraPx);
    for (let pagina = 0; pagina < f.paginas; pagina++) {
      if (pagina) doc.addPage();
      for (let topo = 0; topo < total; topo += passo) {
        // Sobra de 24 pontos por baixo da faixa seguinte: sem risco na emenda.
        const h = Math.min(passo + 24, total - topo);
        const cv = f.desenhar(f.escala, pagina, topo, h);
        doc.addImage(cv.toDataURL("image/jpeg", 0.92), "JPEG", 0, topo * mm, larg, h * mm);
        cv.width = cv.height = 0;
        await new Promise((ok) => setTimeout(ok));
      }
    }
    doc.save(`${arquivo}.pdf`);
    return;
  }
  const z = Math.min(f.escala, Math.sqrt(MAX_PONTOS / (f.largura * f.altura)));
  const cv = f.desenhar(z, 0, 0, Math.floor(f.altura * z));
  const b = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", 0.95));
  if (!b) throw new Error("Não consegui montar a imagem.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = `${arquivo}.jpg`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
