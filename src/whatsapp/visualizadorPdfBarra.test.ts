// ─────────────────────────────────────────────────────────────────────────────
// Testes da BARRINHA DOS VISUALIZADORES DE PDF (relato do Rafael,
// 28/12/2026 21:20: "abro um PDF no grupo e não consigo fechar,
// não tem barrinha de fechar nem de baixar" — ele ficava preso
// na tela do PDF). Rodar:
//   npx tsx src/whatsapp/visualizadorPdfBarra.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO das telas lendo a estrutura dos componentes:
//   · os DOIS visualizadores de PDF do app (o da aba WhatsApp e
//     o da Fila de PDFs do Monitoramento) têm a barrinha fixa no
//     topo com Fechar (×) e Baixar, renderizada por portal no
//     <body> — nenhum contêiner pai recorta a barrinha;
//   · NENHUM dos dois usa <iframe> (no iPhone o iframe vira a
//     tela nativa do PDF, sem barrinha e sem volta) — o PDF é o
//     LeitorPdf do sistema (pdfjs, com pinça);
//   · o Baixar é baixarArquivo (bytes → blob → salva): nada de
//     <a href download>, que no iPhone navega pro PDF cru.
// O gesto no aparelho (tocar no × e voltar; baixar e achar o
// arquivo) só o teste ao vivo no iPhone dele prova.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const whatsapp = readFileSync(join(aqui, "WhatsappApp.tsx"), "utf8");
const leitor = readFileSync(join(aqui, "LeitorPdf.tsx"), "utf8");
const fila = readFileSync(
  join(aqui, "../monitoramento/FilaPdfs.tsx"),
  "utf8"
);
const baixar = readFileSync(
  join(aqui, "../lib/baixarArquivo.ts"),
  "utf8"
);

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return j < 0 ? texto.slice(i) : texto.slice(i, j);
}

// ── Leitor único do sistema ─────────────────────────────────────
teste(
  "LeitorPdf mora no arquivo próprio e é exportado",
  leitor.includes("export function LeitorPdf")
);
teste(
  "LeitorPdf usa pdfjs (nada de visualizador nativo)",
  leitor.includes("pdfjs-dist") && leitor.includes("getDocument")
);
teste(
  "LeitorPdf mantém a pinça (pointer events próprios)",
  leitor.includes("onPointerDown") &&
    leitor.includes("onPointerMove") &&
    leitor.includes("touchAction: \"none\"")
);
teste(
  "WhatsappApp importa o LeitorPdf em vez de defini-lo de novo",
  whatsapp.includes('import { LeitorPdf } from "./LeitorPdf"') &&
    !whatsapp.includes("function LeitorPdf(")
);

// ── Visualizador da aba WhatsApp ────────────────────────────────
const visualizador = entre(
  whatsapp,
  "function VisualizadorMidia(",
  "\nfunction "
);
teste("VisualizadorMidia existe", visualizador.length > 0);
teste(
  "barrinha do visualizador tem Baixar e Fechar",
  visualizador.includes('aria-label="Baixar o arquivo"') &&
    visualizador.includes('aria-label="Fechar"') &&
    visualizador.includes("onFechar")
);
teste(
  "baixar do visualizador é por bytes (baixarArquivo), sem <a download>",
  visualizador.includes("baixarArquivo(dados.url, dados.nome)") &&
    !visualizador.includes("download={dados.nome}")
);
teste(
  "barrinha respeita a área segura do iPhone (safe-area no topo)",
  visualizador.includes("env(safe-area-inset-top)")
);
teste(
  "o PDF do visualizador abre no LeitorPdf",
  visualizador.includes("<LeitorPdf url={dados.url} />")
);
teste(
  "visualizador abre por portal no <body> (barrinha fora de qualquer recorte)",
  whatsapp.includes("createPortal(") &&
    entre(whatsapp, "{midiaAberta &&", "document.body").includes(
      "VisualizadorMidia"
    )
);

// ── Prévia da Fila de PDFs (Monitoramento) ──────────────────────
teste(
  "Fila de PDFs NÃO usa mais iframe pra PDF",
  !fila.includes("<iframe")
);
teste(
  "prévia da fila usa o LeitorPdf do sistema",
  fila.includes('import { LeitorPdf } from "../whatsapp/LeitorPdf"') &&
    fila.includes("<LeitorPdf url={url} />")
);
teste(
  "prévia da fila abre por portal no <body>",
  entre(fila, "{previa &&", "document.body").includes("createPortal(")
);
const previaFila = entre(fila, "{previa &&", "document.body");
teste(
  "barrinha da fila tem Baixar (por bytes) e Fechar que volta pra fila",
  previaFila.includes('aria-label="Baixar o arquivo"') &&
    previaFila.includes("baixarArquivo(previa.url, previa.item.nomeArquivo)") &&
    previaFila.includes('aria-label="Fechar e voltar pra fila"') &&
    previaFila.includes("setPrevia(null)")
);
teste(
  "barrinha da fila respeita a área segura do iPhone",
  previaFila.includes("env(safe-area-inset-top)")
);

// ── O ajudante de download ──────────────────────────────────────
teste(
  "baixarArquivo busca os bytes e salva blob com nome",
  baixar.includes("export async function baixarArquivo") &&
    baixar.includes("fetch(") &&
    baixar.includes("URL.createObjectURL") &&
    baixar.includes("a.download = nome")
);
teste(
  "baixarArquivo pede o anexo ao servidor com baixar=1",
  baixar.includes("urlParaBaixar") && baixar.includes("baixar=1")
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
