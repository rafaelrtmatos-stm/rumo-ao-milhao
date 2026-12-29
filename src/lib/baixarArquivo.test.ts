// ─────────────────────────────────────────────────────────────────────────────
// Testes do BAIXAR ARQUIVO (28/12/2026): o download dos
// visualizadores de PDF precisa baixar DE VERDADE no iPhone e no
// Android — nada de navegar pro PDF cru e deixar o Rafael preso
// na tela do sistema (relato dele de 28/12, 21:20).
// Rodar com:  npx tsx src/lib/baixarArquivo.test.ts
//
// Sem DOM neste projeto: o que se prova aqui é a parte pura —
// a URL de download (blob: intacta; servidor ganha ?baixar=1 uma
// única vez) e o nome seguro do arquivo. O gesto de salvar em si
// (fetch → blob → clique) só o aparelho dele prova.
// ─────────────────────────────────────────────────────────────────────────────

import { nomeSeguroDownload, urlParaBaixar } from "./baixarArquivo";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) {
    console.log(`PASS  ${nome}`);
  } else {
    falhas++;
    console.log(`FAIL  ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  }
}

// ── URL de download ─────────────────────────────────────────────
teste(
  "URL do servidor sem query ganha ?baixar=1",
  urlParaBaixar("/api/whatsapp/midia/123") ===
    "/api/whatsapp/midia/123?baixar=1"
);
teste(
  "URL do servidor com query ganha &baixar=1",
  urlParaBaixar("/api/monitoramento/pdfs/x/arquivo?token=abc") ===
    "/api/monitoramento/pdfs/x/arquivo?token=abc&baixar=1"
);
teste(
  "baixar=1 não duplica",
  urlParaBaixar("/api/x?baixar=1") === "/api/x?baixar=1"
);
teste(
  "URL blob: fica intacta (o href já é o arquivo)",
  urlParaBaixar("blob:https://rumoaomilhao.imb.br/9f3c") ===
    "blob:https://rumoaomilhao.imb.br/9f3c"
);
teste(
  "URL data: fica intacta",
  urlParaBaixar("data:application/pdf;base64,AAAA") ===
    "data:application/pdf;base64,AAAA"
);
teste("URL vazia fica vazia", urlParaBaixar("") === "");

// ── Nome seguro ─────────────────────────────────────────────────
teste(
  "nome comum passa igual",
  nomeSeguroDownload("mapa-paes-2etapa.pdf") === "mapa-paes-2etapa.pdf"
);
teste(
  "barras e dois-pontos viram _",
  nomeSeguroDownload("a/b:c.pdf") === "a_b_c.pdf"
);
teste(
  "aspas e sinais perigosos viram _",
  nomeSeguroDownload('mapa "final" <v2>.pdf') === "mapa _final_ _v2_.pdf"
);
teste(
  "nome vazio vira 'arquivo'",
  nomeSeguroDownload("") === "arquivo" &&
    nomeSeguroDownload("   ") === "arquivo"
);
teste(
  "nome gigante é cortado em 150",
  nomeSeguroDownload("x".repeat(300) + ".pdf").length === 150
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
