// ─────────────────────────────────────────────────────────────────────────────
// Testes dos ajudantes da MINUTA do empreendimento (01/01/2027):
// validação de PDF, nome determinístico do objeto e subida pro
// Storage com dublê em memória. Nenhum dado real.
// Rodar: ./node_modules/.bin/tsx server/minutaServidor.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  dataUrlParaBytes,
  ehPdf,
  nomeObjetoMinuta,
  subirMinutaParaStorage,
  type StorageUploader,
} from "./mapaImagemServidor.js";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

const pdfBytes = Buffer.concat([
  Buffer.from("%PDF-1.4\n", "latin1"),
  Buffer.from("conteudo-sintetico-da-minuta", "utf8"),
]);
const pdfDataUrl = `data:application/pdf;base64,${pdfBytes.toString("base64")}`;
const bytes = dataUrlParaBytes(pdfDataUrl)!;

ok(!!bytes && bytes.mime === "application/pdf", "dataUrl de PDF decodifica");
ok(ehPdf(bytes), "ehPdf aceita PDF de verdade");
ok(
  !ehPdf({ buffer: Buffer.from("PNG..."), mime: "application/pdf", ext: "pdf" }),
  "ehPdf recusa conteúdo que não começa com %PDF-"
);
ok(
  !ehPdf({ buffer: pdfBytes, mime: "image/png", ext: "png" }),
  "ehPdf recusa mime que não é PDF"
);
ok(!ehPdf({ buffer: Buffer.alloc(0), mime: "application/pdf", ext: "pdf" }), "ehPdf recusa vazio");

const nome1 = nomeObjetoMinuta("1789054959355", bytes);
const nome2 = nomeObjetoMinuta("1789054959355", bytes);
ok(nome1 === nome2, "nome do objeto é determinístico (mesmo conteúdo, mesmo nome)");
ok(nome1.startsWith("minutas/") && nome1.endsWith(".pdf"), "nome mora no prefixo minutas/ e termina em .pdf");
ok(nome1.includes("1789054959355"), "nome carrega o id do empreendimento");
ok(
  /^minutas\/id_com_espa_os_+minuta_[0-9a-f]{12}\.pdf$/.test(nomeObjetoMinuta("id com espaços/ç", bytes)),
  "id com caracteres estranhos é saneado"
);
const outrosBytes = dataUrlParaBytes(
  `data:application/pdf;base64,${Buffer.from("%PDF-1.7 outro conteudo").toString("base64")}`
)!;
ok(nomeObjetoMinuta("1789054959355", outrosBytes) !== nome1, "conteúdo diferente gera nome diferente");

function storageFalso(falhar = false): StorageUploader & { objetos: Map<string, Buffer> } {
  const objetos = new Map<string, Buffer>();
  return {
    objetos,
    async upload(path, buffer) {
      if (falhar) return { error: { message: "falha sintética" } };
      objetos.set(path, Buffer.from(buffer));
      return { error: null };
    },
    getPublicUrl(path) {
      return { data: { publicUrl: `https://exemplo.invalid/storage/v1/object/public/mapas/${path}` } };
    },
  };
}

async function main() {
  const st = storageFalso();
  const r = await subirMinutaParaStorage(st, "1789054959355", bytes);
  ok(!!r && r.path === nome1, "subida devolve o caminho determinístico");
  ok(!!r && r.url.endsWith(nome1), "subida devolve a URL pública do objeto");
  ok(st.objetos.get(nome1)?.equals(pdfBytes) === true, "bytes guardados são os do PDF enviado");

  const rFalha = await subirMinutaParaStorage(storageFalso(true), "1789054959355", bytes);
  ok(rFalha === null, "falha do Storage devolve null (quem chama avisa o usuário)");
  const rSem = await subirMinutaParaStorage(null, "1789054959355", bytes);
  ok(rSem === null, "sem Storage configurado devolve null");

  console.log(`\n${total - falhas}/${total} testes passaram`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
