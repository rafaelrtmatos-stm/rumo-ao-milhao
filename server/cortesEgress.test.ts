// ─────────────────────────────────────────────────────────────────────────────
// Testes dos CORTES DE EGRESS 1 e 2 + versões do Corte 3 (23/12/2026).
// Rodar com:  npx tsx server/cortesEgress.test.ts
// Só funções puras e clientes de Storage falsos — nada de rede/banco.
// ─────────────────────────────────────────────────────────────────────────────

import {
  dataUrlParaBytes,
  nomeObjetoMapa,
  subirMapaParaStorage,
  converterCamposImagemParaStorage,
  type StorageUploader,
} from "./mapaImagemServidor.js";
import {
  parseRefStorage,
  ehRefStorage,
  mesclarFotosCliente,
  assinarFotosCliente,
  temFotoStorage,
  type StorageSigner,
} from "./fotosCliente.js";
import { montarMapaVersoes } from "./syncVersoes.js";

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

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG_DATA_URL = `data:image/png;base64,${PNG_BYTES.toString("base64")}`;
const PDF_DATA_URL = `data:application/pdf;base64,${Buffer.from("%PDF-1.4 fake").toString("base64")}`;

// ── Corte 1: dataUrlParaBytes ────────────────────────────────────────────────
{
  const b = dataUrlParaBytes(PNG_DATA_URL);
  teste("dataUrl png decodifica", !!b && b.mime === "image/png" && b.ext === "png" && b.buffer.equals(PNG_BYTES));
  teste("url http não é dataUrl", dataUrlParaBytes("https://x/y.webp") === null);
  teste("string vazia não é dataUrl", dataUrlParaBytes("") === null);
  teste("null não é dataUrl", dataUrlParaBytes(null) === null);
  teste("dataUrl sem base64 não decodifica", dataUrlParaBytes("data:text/plain,ola") === null);
}

// ── Corte 1: nome determinístico ─────────────────────────────────────────────
{
  const b = dataUrlParaBytes(PNG_DATA_URL)!;
  const n1 = nomeObjetoMapa("emp1", b);
  const n2 = nomeObjetoMapa("emp1", b);
  const n3 = nomeObjetoMapa("emp1", dataUrlParaBytes(PDF_DATA_URL)!);
  teste("nome do objeto é determinístico", n1 === n2);
  teste("conteúdo diferente muda o nome", n1 !== n3);
  teste("nome carrega id e extensão", n1.startsWith("emp1_storage_") && n1.endsWith(".png"));
}

// ── Corte 1: upload com storage falso ────────────────────────────────────────
function storageFalso(falhar = false): StorageUploader & { uploads: string[] } {
  const uploads: string[] = [];
  return {
    uploads,
    async upload(path: string) {
      uploads.push(path);
      return { error: falhar ? { message: "rls" } : null };
    },
    getPublicUrl(path: string) {
      return { data: { publicUrl: `https://proj.supabase.co/storage/v1/object/public/mapas/${path}` } };
    },
  };
}

async function testesConversao() {
  const b = dataUrlParaBytes(PNG_DATA_URL)!;
  const st = storageFalso();
  const url = await subirMapaParaStorage(st, "emp1", b);
  teste("upload ok devolve URL pública", !!url && url.includes("/object/public/mapas/emp1_storage_"));
  teste("upload com erro devolve null", (await subirMapaParaStorage(storageFalso(true), "emp1", b)) === null);
  teste("sem storage devolve null", (await subirMapaParaStorage(null, "emp1", b)) === null);

  // Conversão completa: base64 vira URL e o campo é anulado
  const st2 = storageFalso();
  const conv = await converterCamposImagemParaStorage(st2, "emp9", {
    mapaImagemBase64: PNG_DATA_URL,
    mapaPdfOriginalBase64: PDF_DATA_URL,
    outro: 123,
  });
  teste("conversão anula mapaImagemBase64", conv.campos.mapaImagemBase64 === null);
  teste("conversão preenche mapaImagemUrl", typeof conv.campos.mapaImagemUrl === "string" && conv.campos.mapaImagemUrl.includes(".png"));
  teste("conversão anula mapaPdfOriginalBase64", conv.campos.mapaPdfOriginalBase64 === null);
  teste("conversão preenche mapaPdfUrl", typeof conv.campos.mapaPdfUrl === "string" && conv.campos.mapaPdfUrl.includes(".pdf"));
  teste("conversão lista os convertidos", conv.convertidos.length === 2);
  teste("conversão não toca outros campos", conv.campos.outro === 123);

  // URL http explícita do cliente manda na URL — mas o base64 sai igual
  const conv2 = await converterCamposImagemParaStorage(storageFalso(), "emp9", {
    mapaImagemBase64: PNG_DATA_URL,
    mapaImagemUrl: "https://proj.supabase.co/storage/v1/object/public/mapas/manual.webp",
  });
  teste("URL do cliente é respeitada", conv2.campos.mapaImagemUrl.endsWith("manual.webp"));
  teste("base64 sai mesmo com URL do cliente", conv2.campos.mapaImagemBase64 === null);

  // Storage falhando: NADA muda (não perder o mapa do usuário)
  const conv3 = await converterCamposImagemParaStorage(null, "emp9", { mapaImagemBase64: PNG_DATA_URL });
  teste("sem storage, base64 fica como veio", conv3.campos.mapaImagemBase64 === PNG_DATA_URL && conv3.convertidos.length === 0);

  // Campo que já é URL não entra na conversão
  const conv4 = await converterCamposImagemParaStorage(storageFalso(), "emp9", {
    mapaImagemBase64: "https://x/y.webp",
  });
  teste("base64 que já é URL passa intacto", conv4.campos.mapaImagemBase64 === "https://x/y.webp" && conv4.convertidos.length === 0);
}

// ── Corte 2: referências de Storage ──────────────────────────────────────────
{
  const ref = parseRefStorage("storage:documentos/clientes/MAR-1/rg-frente.png");
  teste("parse de referência válida", !!ref && ref.bucket === "documentos" && ref.path === "clientes/MAR-1/rg-frente.png");
  teste("url pública não é referência", parseRefStorage("https://x.supabase.co/storage/v1/object/public/mapas/a.webp") === null);
  teste("data url não é referência", !ehRefStorage(PNG_DATA_URL));
  teste("referência sem path é inválida", parseRefStorage("storage:documentos") === null);
  teste("temFotoStorage detecta", temFotoStorage({ frente: "storage:documentos/a.png", verso: null }));
  teste("temFotoStorage ignora data url", !temFotoStorage({ frente: PNG_DATA_URL }));
}

// ── Corte 2: mescla anti-regressão ───────────────────────────────────────────
{
  const atual = { frente: "storage:documentos/clientes/MAR-1/rg-frente.png", verso: "storage:documentos/clientes/MAR-1/rg-verso.png", comprovante: null };
  // aparelho com cache velho manda o base64 de novo → a referência vence
  const m1 = mesclarFotosCliente({ frente: PNG_DATA_URL, verso: PNG_DATA_URL }, atual);
  teste("mescla: referência vence base64 velho", m1?.frente === atual.frente && m1?.verso === atual.verso);
  // salvamento sem fotos → mantém as atuais
  const m2 = mesclarFotosCliente(undefined, atual);
  teste("mescla: sem fotos novas mantém as atuais", m2?.frente === atual.frente);
  // chave nova legítima entra; chave ausente no novo é preservada
  const m3 = mesclarFotosCliente({ comprovante: "storage:documentos/clientes/MAR-1/comp.pdf" }, atual);
  teste("mescla: chave nova entra e ausentes ficam", m3?.comprovante === "storage:documentos/clientes/MAR-1/comp.pdf" && m3?.frente === atual.frente);
  // sem nada dos dois lados → undefined
  teste("mescla: nada dos dois lados é undefined", mesclarFotosCliente(undefined, undefined) === undefined);
  // registro antigo (base64) sem referência: o novo vale
  const m4 = mesclarFotosCliente({ frente: "storage:documentos/x.png" }, { frente: PNG_DATA_URL });
  teste("mescla: referência nova substitui base64 antigo", m4?.frente === "storage:documentos/x.png");
}

// ── Corte 2: assinatura ──────────────────────────────────────────────────────
async function testesAssinatura() {
  const signerOk: StorageSigner = {
    async createSignedUrl(path: string) {
      return { data: { signedUrl: `https://proj.supabase.co/storage/v1/object/sign/documentos/${path}?token=segredo` }, error: null };
    },
  };
  const signerErro: StorageSigner = {
    async createSignedUrl() {
      return { data: null, error: { message: "sem permissão" } };
    },
  };
  const fotos = { frente: "storage:documentos/clientes/MAR-1/rg-frente.png", verso: PNG_DATA_URL, comprovante: null };
  const a1 = await assinarFotosCliente(fotos, () => signerOk);
  teste("assinatura troca referência por URL assinada", typeof a1?.frente === "string" && a1.frente.includes("/object/sign/"));
  teste("assinatura não toca data url nem null", a1?.verso === PNG_DATA_URL && a1?.comprovante === null);
  const a2 = await assinarFotosCliente(fotos, () => signerErro);
  teste("assinatura falhando mantém a referência (nunca pública)", a2?.frente === fotos.frente);
  const a3 = await assinarFotosCliente(fotos, () => null);
  teste("sem signer mantém a referência", a3?.frente === fotos.frente);
  teste("assinar fotos vazias é undefined", (await assinarFotosCliente(undefined, () => signerOk)) === undefined);
}

// ── Corte 3 (servidor): montarMapaVersoes ────────────────────────────────────
{
  const m1 = montarMapaVersoes([{ id: "b", hash: "h2" }, { id: "a", hash: "h1" }]);
  const m2 = montarMapaVersoes([{ id: "a", hash: "h1" }, { id: "b", hash: "h2" }]);
  const m3 = montarMapaVersoes([{ id: "a", hash: "h1" }, { id: "b", hash: "hX" }]);
  teste("versões: total e itens", m1.total === 2 && m1.itens.a === "h1" && m1.itens.b === "h2");
  teste("versões: hashTotal independe da ordem", m1.hashTotal === m2.hashTotal);
  teste("versões: hashTotal muda quando um registro muda", m1.hashTotal !== m3.hashTotal);
  teste("versões: lista vazia", montarMapaVersoes([]).total === 0);
}

(async () => {
  await testesConversao();
  await testesAssinatura();
  console.log(`\n${total - falhas}/${total} testes passaram`);
  if (falhas > 0) process.exit(1);
})();
