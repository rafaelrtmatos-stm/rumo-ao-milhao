// npx tsx server/mapaCompletoEtapa.test.ts — MAPA COMPLETO ×
// CADASTRO DE UMA ETAPA (01/01/2027, fato do negócio dito pelo
// Rafael): o PDF do grupo traz o empreendimento INTEIRO (todas
// as etapas), mas o cadastro de cada etapa só tem as bolinhas
// dela. A leitura tem que casar o subconjunto da etapa e aplicar,
// ignorando as bolinhas das outras etapas — recusa só quando
// quase nada DO CADASTRO casa (mapa de outro lugar).
import { lerMapaDoGrupo } from "./lerMapaDoGrupo.js";
import { lerPeloEncaixe, type Bolinha } from "./mapaBolinhas.js";

const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };

// ── Desenho sintético: duas "etapas" lado a lado numa foto
// 4096×1883. A etapa A (a do cadastro) tem 6 quadras × 20 lotes
// em grade regular; a etapa B tem outras 6 quadras. O PDF traz
// as duas, com um afim leve (escala + translação) sobre tudo.
const PROP = 1883 / 4096;
type P = { quadra: string; lote: string; x: number; y: number; status: string };
const grade = (qIni: number, x0: number): P[] => {
  const pts: P[] = [];
  for (let q = 0; q < 6; q++) {
    for (let l = 0; l < 20; l++) {
      const col = l % 10, lin = Math.floor(l / 10);
      pts.push({
        quadra: String(qIni + q),
        lote: String(l + 1),
        x: x0 + q * 0.055 + col * 0.0042,
        y: 0.18 + lin * 0.055 + q * 0.004,
        status: (q * 20 + l) % 3 === 0 ? "indisponivel" : (q * 20 + l) % 5 === 0 ? "reservado" : "disponivel",
      });
    }
  }
  return pts;
};
const etapaA = grade(1, 0.06);   // x até ~0.40
const etapaB = grade(11, 0.55);  // x de ~0.55 em diante
const afim = (p: { x: number; y: number }) => ({ x: p.x * 1.03 + 0.012, y: p.y * 0.98 + 0.02 });
const corDe = (status: string): Bolinha["cor"] => status === "indisponivel" ? "vendido" : status === "reservado" ? "reservado" : "disponivel";
const bolinhasPdf: Bolinha[] = [...etapaA, ...etapaB].map((p) => ({ ...afim(p), cor: corDe(p.status) }));

const dev = {
  mapaPontos: etapaA.map((p) => ({ quadra: p.quadra, lote: p.lote, status: p.status, xPercent: p.x * 100, yPercent: p.y * 100 })),
  mapaImagemNaturalWidth: 4096,
  mapaImagemNaturalHeight: 1883,
};

// 1) PDF completo × cadastro da etapa A: lê o subconjunto dela.
{
  const { lido } = lerMapaDoGrupo("teste-etapa-a", dev, bolinhasPdf, PROP);
  ok(lido.ok, "mapa completo: a leitura da etapa NÃO é recusada", lido.motivo);
  ok(lido.lotes.length >= 110, `mapa completo: quase toda a etapa lida (${lido.lotes.length}/120)`, lido.lotes.length);
  const fora = lido.bolinhas - lido.lotes.length - lido.incertos.length;
  ok(fora === etapaB.length, `bolinhas de fora = as da outra etapa (${fora} = ${etapaB.length})`, fora);
  const erradas = lido.lotes.filter((l) => corDe(etapaA.find((p) => p.quadra === l.quadra && p.lote === l.lote)!.status) !== l.cor);
  ok(erradas.length === 0, "mapa completo: nenhuma cor trocada nos lidos", erradas.slice(0, 3));
}

// 2) Mapa totalmente estranho (bolinhas embaralhadas): recusa.
{
  const embaralhadas = bolinhasPdf.map((b, i) => ({ ...b, x: ((i * 7919) % 997) / 997, y: ((i * 104729) % 991) / 991 }));
  const { lido } = lerMapaDoGrupo("teste-etapa-a", dev, embaralhadas, PROP);
  ok(!lido.ok && /só \d+ de 120 bolinhas do cadastro/.test(lido.motivo || ""), "mapa estranho: recusado, com o motivo em cobertura do cadastro", lido.motivo);
}

// 3) Sem as opções (chamada crua de sempre), o comportamento
// antigo fica: o encaixe pela caixa NÃO lê o mapa completo.
{
  const pontos = etapaA.map((p) => ({ quadra: p.quadra, lote: p.lote, x: p.x, y: p.y }));
  const cru = lerPeloEncaixe(bolinhasPdf, pontos, PROP);
  ok(!cru.ok, "sem opções, o encaixe de sempre segue recusando o mapa completo (nada muda fora do caminho do grupo)");
}

// 4) Fileira deslocada (rua principal mais larga no desenho
// novo): a fileira dos lotes 1–10 de cada quadra anda ~0,8
// passo pra baixo no PDF — a leitura cobre a etapa mesmo assim.
{
  const deslocadas: Bolinha[] = [...etapaA, ...etapaB].map((p) => {
    const base = afim(p);
    const daFileira = etapaA.includes(p) && Number(p.lote) <= 10;
    return { ...base, y: base.y + (daFileira ? 0.0068 * PROP : 0), cor: corDe(p.status) };
  });
  const { lido } = lerMapaDoGrupo("teste-etapa-a", dev, deslocadas, PROP);
  ok(lido.ok && lido.lotes.length >= 100, `fileira deslocada: a etapa lê quase inteira (${lido.lotes.length}/120)`, { ok: lido.ok, lidos: lido.lotes.length, motivo: lido.motivo });
}

console.log("mapaCompletoEtapa.test.ts: tudo certo");
