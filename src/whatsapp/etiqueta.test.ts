// ─────────────────────────────────────────────────────────────────────────────
// Testes da ETIQUETA NOVA da aba WhatsApp (rodada Monitoramento
// completo, 23/12/2026 — Frente 3):
//   - gramática da digitação (vírgula = lista, tracinho =
//     sequência, misturado), quadra também aceita lista;
//   - produto cruzado quadras × lotes;
//   - mescla sem duplicar;
//   - PRÉVIA ("Você está marcando: Quadras 2 e 3 · Lotes 1 ao
//     10 = 20 lotes");
//   - seletor visual: mapa de lotes do cadastro (vendido vem
//     marcado e NÃO seleciona — a trava visual é o status).
// Rodar com:  npx tsx src/whatsapp/etiqueta.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  expandirLista,
  expandirSelecao,
  mesclarItens,
  rotuloPrevia,
} from "./etiqueta";
import { montarMapaLotes } from "./lotesCadastro";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}
const eq = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

// ── Gramática ────────────────────────────────────────────────
teste(
  "lista simples por vírgula",
  eq(expandirLista("5, 6, 7"), ["5", "6", "7"])
);
teste(
  "sequência por tracinho",
  eq(expandirLista("1-5"), ["1", "2", "3", "4", "5"])
);
teste(
  "misturado: 1-5, 8, 12",
  eq(expandirLista("1-5, 8, 12"), ["1", "2", "3", "4", "5", "8", "12"])
);
teste(
  "espaços e ponto-e-vírgula tolerados",
  eq(expandirLista(" 2 ; 4 - 6 "), ["2", "4", "5", "6"])
);
teste(
  "duplicado na mesma digitação sai uma vez",
  eq(expandirLista("3, 3, 1-3"), ["3", "1", "2"])
);
teste("vazio não expande nada", eq(expandirLista(""), []));
teste("lixo não expande nada", eq(expandirLista("abc, -"), []));
teste(
  "sequência absurda é recusada (proteção)",
  eq(expandirLista("1-900"), [])
);
teste(
  "rótulo com letra (quadra A)",
  eq(expandirLista("A, B"), ["A", "B"])
);

// ── Produto cruzado ──────────────────────────────────────────
teste(
  "quadras 2,3 × lotes 1,2 = 4 itens",
  eq(expandirSelecao(["2", "3"], ["1", "2"]), [
    { quadra: "2", lote: "1" },
    { quadra: "2", lote: "2" },
    { quadra: "3", lote: "1" },
    { quadra: "3", lote: "2" },
  ])
);
teste(
  "mesclar não duplica o que já estava marcado",
  eq(
    mesclarItens(
      [{ quadra: "2", lote: "1" }],
      [
        { quadra: "2", lote: "1" },
        { quadra: "2", lote: "2" },
      ]
    ),
    [
      { quadra: "2", lote: "1" },
      { quadra: "2", lote: "2" },
    ]
  )
);

// ── Prévia ───────────────────────────────────────────────────
const vinte = expandirSelecao(["2", "3"], expandirLista("1-10"));
teste(
  "prévia: Quadras 2 e 3 · Lotes 1 ao 10 = 20 lotes",
  rotuloPrevia(vinte) === "Você está marcando: Quadras 2 e 3 · Lotes 1 ao 10 = 20 lotes",
  rotuloPrevia(vinte)
);
teste(
  "prévia de 1 lote no singular",
  rotuloPrevia([{ quadra: "5", lote: "9" }]) ===
    "Você está marcando: Quadra 5 · Lote 9 = 1 lote",
  rotuloPrevia([{ quadra: "5", lote: "9" }])
);
teste(
  "prévia com lotes picados lista um a um",
  rotuloPrevia(expandirSelecao(["2"], ["1", "3", "7"])) ===
    "Você está marcando: Quadra 2 · Lotes 1, 3, 7 = 3 lotes",
  rotuloPrevia(expandirSelecao(["2"], ["1", "3", "7"]))
);

// ── Seletor visual (mapa do cadastro) ────────────────────────
const dadosEmp = {
  nome: "Empreendimento Teste",
  mapaPontos: [
    { quadra: "10", lote: "2" },
    { quadra: "2", lote: "10" },
    { quadra: "2", lote: "9" },
    { quadra: "2", lote: "1", status: "disponivel" },
  ],
  lotesInfo: {
    // A chave crua do cadastro é "QUADRA-LOTE" (tracinho).
    "2-9": { status: "vendido", clienteNome: "Alguém" },
    "2-10": { status: "reservado" },
  },
};
const mapa = montarMapaLotes(dadosEmp);
teste("mapa monta com as quadras ordenadas", !!mapa && eq(mapa.quadras, ["2", "10"]), JSON.stringify(mapa?.quadras));
teste(
  "lotes da quadra ordenados numericamente",
  !!mapa && eq(mapa.porQuadra["2"].map((l) => l.lote), ["1", "9", "10"])
);
teste(
  "vendido vem do lotesInfo (trava do seletor)",
  !!mapa && mapa.porQuadra["2"].find((l) => l.lote === "9")?.status === "vendido"
);
teste(
  "reservado vem do lotesInfo",
  !!mapa && mapa.porQuadra["2"].find((l) => l.lote === "10")?.status === "reservado"
);
teste(
  "sem status no cadastro = disponível",
  !!mapa && mapa.porQuadra["2"].find((l) => l.lote === "1")?.status === "disponivel"
);
teste(
  "empreendimento sem mapaPontos → null (cai pra digitação)",
  montarMapaLotes({ nome: "X", lotesInfo: {} }) === null
);

console.log(`\n${total - falhas}/${total} testes passaram`);
if (falhas > 0) process.exit(1);
