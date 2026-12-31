// ============================================================
// LER O MAPA LIMPO (27/12/2026): a IA acha o número de cada lote na planta
// sem bolinhas. A tela corta o mapa em pedaços e manda um por vez, junto
// com o mapa inteiro (para a IA saber de qual quadra é cada lote).
// Só com login; nada é gravado aqui.
// ============================================================
const MODELOS = () => [...new Set([process.env.GEMINI_MODEL, "gemini-3.6-flash", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest"].filter(Boolean) as string[])];
const PRAZO = 27_000;
/** Cada modelo tem a sua vez: um lento não gasta o tempo do seguinte. */
const POR_MODELO = 15_000;

const PEDIDO = `Você lê plantas de loteamento.
A PRIMEIRA imagem é a planta inteira; o retângulo vermelho grosso mostra a parte ampliada. A SEGUNDA imagem é essa parte ampliada.

Ache na SEGUNDA imagem o NÚMERO DE CADA LOTE. O número do lote é o texto grande dentro de cada terreno e pode estar inclinado, deitado ou de cabeça para baixo.
NÃO são número de lote: medidas dos lados (10,00 ou 30,07), áreas (300,00 m²), nomes de rua, letras ou números muito grandes que atravessam vários lotes (esses são o nome da QUADRA), legenda, logotipo e carimbo.

Para saber a quadra, use a planta inteira: cada quadra é um bloco de lotes cercado por ruas, com numeração própria que não repete. Lotes de fundos encostados, sem rua no meio, são da mesma quadra. O nome da quadra costuma estar escrito grande ou como marca d'água ("Q1", "QUADRA 07", "Q-A"). Devolva só o nome, sem a palavra quadra e sem zero à esquerda ("1", "7", "A").

Responda SOMENTE com uma lista JSON: [{"q":"1","l":"12","p":[y,x]}]
- p é o CENTRO do número do lote na SEGUNDA imagem, de 0 a 1000 (y de cima para baixo, x da esquerda para a direita).
- Se não tiver certeza da quadra, use q "".
- Inclua só número que você consegue ler inteiro. Não invente nem complete a sequência.
- Se não houver lote nessa parte, responda [].`;

export interface LoteLido { q: string; l: string; x: number; y: number }

const limpo = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^(QUADRA|QD|Q|LOTE|LT)[\s.:-]*(?=[A-Z0-9])/, "").trim().replace(/^0+(?=.)/, "").slice(0, 6);

/** Puro: arruma o que a IA devolveu (x e y de 0 a 1 no pedaço). */
export function arrumarResposta(texto: string): LoteLido[] | null {
  const ini = texto.indexOf("[");
  if (ini < 0) return null;
  let lista: any;
  try { lista = JSON.parse(texto.slice(ini, texto.lastIndexOf("]") + 1)); } catch {
    // Resposta cortada no fim: aproveita os itens inteiros.
    lista = [...texto.matchAll(/\{[^{}]*\}/g)].flatMap((m) => { try { return [JSON.parse(m[0])]; } catch { return []; } });
    if (!lista.length) return null;
  }
  if (!Array.isArray(lista)) return null;
  const nome = limpo;
  return lista.flatMap((i: any) => {
    const [y, x] = Array.isArray(i?.p) && i.p.length === 2 ? i.p.map(Number) : [NaN, NaN], l = nome(i?.l);
    return /^\d{1,3}[A-Z]?$/.test(l) && x >= 0 && x <= 1000 && y >= 0 && y <= 1000 ? [{ q: nome(i?.q), l, x: x / 1000, y: y / 1000 }] : [];
  });
}

const PEDIDO_NUMEROS = `A imagem é uma parte ampliada de uma planta de loteamento. Cada círculo AMARELO com uma letra marca UM lote.
Para cada letra, diga o NÚMERO DO LOTE em que o círculo está: o número grande e colorido dentro do mesmo terreno (entre as mesmas linhas pretas), ao lado, acima ou abaixo do círculo. Ele pode estar deitado ou inclinado.
NÃO são número de lote: medidas dos lados (10,03 ou 30,10), área em m² (301,02 ou 301 cortado pelo círculo), nome de rua e as letras enormes azuis da quadra.
Leia cada número de verdade, um por um. Não complete sequência nem adivinhe: se não der para ler, use null.
Responda SOMENTE com JSON: {"A":12,"B":13}`;
const PEDIDO_QUADRAS = `A PRIMEIRA imagem é a planta inteira de um loteamento. As imagens seguintes, na ordem, são quadras dessa planta; os lotes da quadra estão marcados com pontos AMARELOS.
Para cada quadra, diga o NOME dela, escrito em letras grandes ou como marca d'água por cima dos lotes marcados ("QA", "Q1", "QUADRA 07"). Devolva só o nome, sem "Q" e sem a palavra quadra ("A", "1", "7"). Nome de rua ou travessa NÃO é nome de quadra. Se não der para ler, use "".
Diga também o total de lotes, só se estiver escrito na planta ("TOTAL DE LOTES = 462"); senão null.
Responda SOMENTE com JSON: {"quadras":["A","B"],"total":462}`;

type Falha = { falha: "chave" | "limite" | "demorou" | "fora"; detalhe: string };
const imagem = (data: string) => ({ inlineData: { mimeType: "image/jpeg", data } });
/** Pergunta à IA; `ler` devolve null quando a resposta não serve. */
async function perguntar<T>(parts: unknown[], ler: (texto: string) => T | null, nivel: "minimal" | "low"): Promise<{ r: T } | Falha> {
  const chave = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.AI_INTEGRATIONS_GEMINI_API_KEY;
  if (!chave) return { falha: "chave", detalhe: "sem chave" };
  const fim = Date.now() + PRAZO, r: Falha = { falha: "fora", detalhe: "" };
  // Ler número não pede raciocínio longo: sem isto o modelo "pensa" até
  // estourar o tempo (30/12/2026, Jardim Cipoal parado em 0%).
  let pensar: Record<string, unknown> = { thinkingConfig: { thinkingLevel: nivel } };
  const fila = MODELOS();
  while (fila.length) {
    const m = fila.shift()!, resta = fim - Date.now();
    if (resta < 5000) break;
    try {
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 16000, ...pensar },
        }),
        signal: AbortSignal.timeout(Math.min(resta, POR_MODELO)),
      });
      if (resp.status === 400 && pensar.thinkingConfig) {
        const erro = await resp.text();
        r.detalhe = `${m} HTTP 400 ${erro.slice(0, 160)}`;
        // Modelo que não aceita a opção: mais uma chance sem ela.
        if (/thinking/i.test(erro)) { pensar = {}; fila.unshift(m); }
        continue;
      }
      if (!resp.ok) { r.falha = resp.status === 429 ? "limite" : "fora"; r.detalhe = `${m} HTTP ${resp.status} ${(await resp.text()).slice(0, 160)}`; continue; }
      const j: any = await resp.json();
      const certo = ler((j?.candidates?.[0]?.content?.parts || []).map((p: any) => (p?.thought ? "" : p?.text || "")).join(""));
      if (certo) return { r: certo };
      r.detalhe = `${m} não devolveu lista`;
    } catch (e: any) { r.falha = /Timeout|Abort/.test(e?.name || "") ? "demorou" : "fora"; r.detalhe = `${m} ${e?.name || e}`; }
  }
  return r;
}
export async function lerPedaco(geral: string, pedaco: string): Promise<{ lotes: LoteLido[] } | Falha> {
  const r = await perguntar([imagem(geral), imagem(pedaco), { text: PEDIDO }], arrumarResposta, "minimal");
  return "r" in r ? { lotes: r.r } : r;
}
const objeto = (t: string): any => { try { const o = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); return o && typeof o === "object" ? o : null; } catch { return null; } };
/** Puro: {"A":12} com número de lote de verdade; o resto vira null. */
export function arrumarNumeros(t: string): Record<string, number | null> | null {
  const o = objeto(t);
  if (!o) return null;
  const e = Object.entries(o).filter(([k]) => /^[A-Z]$/.test(k)).map(([k, v]) => { const n = Number(String(v ?? "").trim()); return [k, Number.isInteger(n) && n > 0 && n < 1000 ? n : null] as const; });
  return e.length ? Object.fromEntries(e) : null;
}
export function arrumarQuadras(t: string): { quadras: string[]; total: number | null } | null {
  const o = objeto(t), n = Number(o?.total);
  return Array.isArray(o?.quadras) ? { quadras: o.quadras.map((v: unknown) => limpo(v)), total: Number.isInteger(n) && n > 0 ? n : null } : null;
}

const base64 = (v: unknown) => (typeof v === "string" ? v.replace(/^data:[^,]*,/, "") : "");
export async function rotaLerMapa(req: any, res: any) {
  const b = req.body || {}, geral = base64(b.geral), pedaco = base64(b.pedaco), imagens: string[] = (Array.isArray(b.imagens) ? b.imagens : []).map(base64).filter(Boolean);
  if (geral.length + pedaco.length + imagens.reduce((t, i) => t + i.length, 0) > 4_200_000) return res.status(400).json({ error: "A imagem do mapa ficou grande demais." });
  let r: { ok: Record<string, unknown> } | Falha;
  if (b.tipo === "numeros" && imagens.length === 1) {
    const x = await perguntar([imagem(imagens[0]), { text: PEDIDO_NUMEROS }], arrumarNumeros, "low");
    r = "r" in x ? { ok: { numeros: x.r } } : x;
  } else if (b.tipo === "quadras" && geral && imagens.length && imagens.length <= 8) {
    const x = await perguntar([imagem(geral), ...imagens.map(imagem), { text: PEDIDO_QUADRAS }], (t) => { const q = arrumarQuadras(t); return q?.quadras.length === imagens.length ? q : null; }, "low");
    r = "r" in x ? { ok: { ...x.r } } : x;
  } else if (geral && pedaco) {
    const x = await lerPedaco(geral, pedaco);
    r = "lotes" in x ? { ok: { lotes: x.lotes } } : x;
  } else return res.status(400).json({ error: "Envie o mapa e o pedaço em imagem." });
  if ("ok" in r) return res.json({ ok: true, ...r.ok });
  console.error("[mapa-limpo]", r.falha, r.detalhe);
  return res.status(r.falha === "limite" ? 429 : 502).json({
    error: r.falha === "limite" ? "A leitura por IA chegou no limite de agora. Tente daqui a pouco." : r.falha === "chave" ? "A leitura por IA não está ligada neste sistema." : r.falha === "demorou" ? "A leitura por IA demorou demais nesta parte." : "A leitura por IA não respondeu. Tente de novo.",
  });
}
