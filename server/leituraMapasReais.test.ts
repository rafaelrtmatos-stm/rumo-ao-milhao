// ─────────────────────────────────────────────────────────────────────────────
// REGRESSÃO OBRIGATÓRIA — os mapas que FALHARAM em 28/12/2026
// (Mararu Ville, Mararu Ville 2 e Bela Vista do Mararu, postados
// pela Francinei M. no grupo Base geo às 20:25–20:26) viraram
// teste permanente do leitor: mudança futura no leitor só pode
// publicar passando aqui.
//
// Os fixtures (server/fixtures/) são as bolinhas DETECTADAS nos
// PDFs reais (documento.paraGabarito, guardado pelo próprio
// sistema) e os pontos do cadastro naquela data — dados reais,
// não sintéticos:
//   <nome>.bolinhas.txt → "x:y:c" (x,y = fração×1e5 da foto;
//                          c: v=vendido d=disponivel r=reservado)
//   <nome>.pontos.txt   → "quadra:lote:x%:y%:status" do cadastro
//
// O que cada caso prova:
//   Mararu Ville (1ª): a referência do cadastro está GIRADA 90°
//     em relação ao PDF em paisagem — o encaixe sozinho NÃO lê
//     (13%); o GABARITO (montado do próprio PDF) lê 376/376 com
//     as cores 100% conferindo com o cadastro.
//   Mararu Ville 2: gabarito lê 421/421; as únicas 5 divergências
//     de cor são vendas reais da Q17 entre 21/12 e 28/12. Sem
//     gabarito, o encaixe lê PARCIAL: 412 certos + os 9 incertos
//     do diagnóstico original.
//   Bela Vista: o gabarito cobre 626 dos 636 lotes — 10 pontos
//     do CADASTRO estão fora do lugar (Q1 L17/L26, Q2 L8/L17,
//     Q4 L6/L16, Q28 L6, Q29 L3, Q30 L5, Q31 L6) e ficam
//     incertos em qualquer leitura até o cadastro ser corrigido;
//     o encaixe confirma os mesmos 10. As 47 divergências de cor
//     do gabarito são vendas reais (PDF vendido × sistema
//     disponível) concentradas nas quadras 1, 2, 4 e 7.
//
// Rodar: ./node_modules/.bin/tsx server/leituraMapasReais.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lerPeloEncaixe, lerPeloGabarito, type Bolinha } from "./mapaBolinhas.js";
import { gabaritosDoMapa } from "./gabaritosMapa.js";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string, extra?: unknown) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ""}`);
  }
}

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const COR: Record<string, Bolinha["cor"]> = { v: "vendido", d: "disponivel", r: "reservado" };
const norm = (s: string) => (s === "indisponivel" ? "vendido" : s);

function carregar(nome: string) {
  const bolinhas: Bolinha[] = fs
    .readFileSync(path.join(DIR, `${nome}.bolinhas.txt`), "utf8")
    .trim()
    .split(" ")
    .map((s) => {
      const [x, y, c] = s.split(":");
      return { x: Number(x) / 1e5, y: Number(y) / 1e5, cor: COR[c] };
    });
  const pontos = fs
    .readFileSync(path.join(DIR, `${nome}.pontos.txt`), "utf8")
    .trim()
    .split(" ")
    .map((s) => {
      const [q, l, x, y, st] = s.split(":");
      return { quadra: q, lote: l, x: Number(x) / 100, y: Number(y) / 100, status: st };
    });
  return { bolinhas, pontos };
}
const chave = (q: string, l: string) => `${q}-${l}`;
const conjunto = (xs: string[]) => [...xs].sort().join(",");

// ══ Mararu Ville (1ª) — referência girada; gabarito resolve ══
{
  const { bolinhas, pontos } = carregar("mararu-ville");
  const status = new Map(pontos.map((p) => [chave(p.quadra, p.lote), norm(p.status)]));
  const [gab] = gabaritosDoMapa("1780067816277");
  ok(!!gab && gab.length === 376, "MV1. gabarito do Mararu Ville existe com os 376 lotes");
  const g = lerPeloGabarito(bolinhas, gab, 2897 / 4096);
  ok(
    g.ok && g.lotes.length === 376 && g.incertos.length === 0,
    `MV1. gabarito lê o PDF inteiro (376/376, 0 incertos)`,
    { ok: g.ok, lotes: g.lotes.length, incertos: g.incertos.length, motivo: g.motivo }
  );
  const difs = g.lotes.filter((l) => status.get(chave(l.quadra, l.lote)) !== l.cor);
  ok(difs.length === 0, "MV1. cores do PDF conferem 100% com o cadastro (nenhuma venda nova)", difs.length);
  const e = lerPeloEncaixe(bolinhas, pontos, 2897 / 4096);
  ok(!e.ok && /só 47 de 376/.test(e.motivo || ""), "MV1. sem gabarito, o encaixe NÃO lê (referência girada) e o motivo diz o número real", e.motivo);
}

// ══ Mararu Ville 2 — gabarito completo; encaixe parcial nos 9 ══
{
  const { bolinhas, pontos } = carregar("mararu-ville-2");
  const status = new Map(pontos.map((p) => [chave(p.quadra, p.lote), norm(p.status)]));
  const [gab] = gabaritosDoMapa("1789054959355");
  ok(!!gab && gab.length === 421, "MV2. gabarito do Mararu Ville 2 existe com os 421 lotes");
  const g = lerPeloGabarito(bolinhas, gab, 2893 / 4096);
  ok(
    g.ok && g.lotes.length === 421 && g.incertos.length === 0,
    "MV2. gabarito lê o PDF inteiro (421/421, 0 incertos)",
    { ok: g.ok, lotes: g.lotes.length, incertos: g.incertos.length, motivo: g.motivo }
  );
  const difs = g.lotes
    .filter((l) => status.get(chave(l.quadra, l.lote)) !== l.cor)
    .map((l) => chave(l.quadra, l.lote));
  ok(
    conjunto(difs) === conjunto(["17-33", "17-46", "17-53", "17-54", "17-55"]),
    "MV2. divergências de cor = só as 5 vendas reais da Q17",
    difs
  );
  const e = lerPeloEncaixe(bolinhas, pontos, 2893 / 4096);
  ok(
    e.ok && e.lotes.length === 412 &&
      conjunto(e.incertos.map((i) => chave(i.quadra, i.lote))) ===
        conjunto(["13-1", "13-3", "13-7", "13-8", "13-9", "13-12", "15-20", "15-21", "21-26"]),
    "MV2. sem gabarito, o encaixe lê PARCIAL: 412 certos + os 9 incertos do diagnóstico",
    { ok: e.ok, lotes: e.lotes.length, incertos: e.incertos.map((i) => chave(i.quadra, i.lote)) }
  );
}

// ══ Bela Vista — 626 no gabarito; os 10 do cadastro fora do lugar ══
{
  const { bolinhas, pontos } = carregar("bela-vista");
  const status = new Map(pontos.map((p) => [chave(p.quadra, p.lote), norm(p.status)]));
  const [gab] = gabaritosDoMapa("dev-1788722022617");
  ok(!!gab && gab.length === 626, "BV. gabarito da Bela Vista cobre 626 lotes (os 10 fora do lugar ficam de fora)");
  const g = lerPeloGabarito(bolinhas, gab, 2898 / 4096);
  ok(
    g.ok && g.lotes.length === 626 && g.incertos.length === 0,
    "BV. gabarito lê os 626 lotes que cobre, sem incertos",
    { ok: g.ok, lotes: g.lotes.length, incertos: g.incertos.length, motivo: g.motivo }
  );
  const difs = g.lotes.filter((l) => status.get(chave(l.quadra, l.lote)) !== l.cor);
  ok(
    difs.length === 47 && difs.every((l) => l.cor === "vendido"),
    "BV. 47 divergências de cor, todas PDF vendido × sistema (vendas reais ainda não lançadas)",
    difs.length
  );
  const e = lerPeloEncaixe(bolinhas, pontos, 2898 / 4096);
  ok(
    e.ok && e.lotes.length === 626 &&
      conjunto(e.incertos.map((i) => chave(i.quadra, i.lote))) ===
        conjunto(["1-17", "1-26", "2-8", "2-17", "4-6", "4-16", "28-6", "29-3", "30-5", "31-6"]),
    "BV. o encaixe confirma os MESMOS 10 lotes incertos (pontos do cadastro fora do lugar)",
    { ok: e.ok, lotes: e.lotes.length, incertos: e.incertos.map((i) => chave(i.quadra, i.lote)) }
  );
}

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes de regressão dos mapas reais passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
