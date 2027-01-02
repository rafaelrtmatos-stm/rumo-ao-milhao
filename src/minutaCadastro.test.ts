// Testes de FIAÇÃO do campo MINUTA no cadastro do empreendimento
// (pedido do Rafael, 01/01/2027). Sem infra de DOM neste projeto,
// estes testes travam a organização das telas lendo a estrutura dos
// arquivos (mesmo padrão de funcoesManuaisUi.test.ts):
//   · o tipo Empreendimento tem o campo `minuta` (referência, nunca
//     o arquivo em base64);
//   · o formulário do cadastro tem a seção da minuta (enviar, abrir/
//     baixar, trocar, remover) e o formData carrega a referência na
//     abertura da edição e no formulário novo (emptyForm);
//   · o envio vai pela lib minutaStorage → rota do servidor;
//   · a tela do empreendimento (Ver Mapa) mostra o atalho "Minuta"
//     quando o cadastro tem uma anexada.
// Rodar: ./node_modules/.bin/tsx src/minutaCadastro.test.ts
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "App.tsx"), "utf8");
const tipos = readFileSync(join(aqui, "types.ts"), "utf8");
const lib = readFileSync(join(aqui, "lib/minutaStorage.ts"), "utf8");
const api = readFileSync(join(aqui, "../api/index.ts"), "utf8");
const servidor = readFileSync(join(aqui, "../server/mapaImagemServidor.ts"), "utf8");

let falhas = 0,
  total = 0;
const ok = (c: unknown, nome: string) => {
  total++;
  if (c) console.log("PASS ", nome);
  else {
    falhas++;
    console.log("FAIL ", nome);
  }
};

// ── Tipo e referência ────────────────────────────────────────────
ok(tipos.includes("minuta?:"), "tipo Empreendimento tem o campo minuta");
ok(
  tipos.includes("atualizadaEm: string") && tipos.includes("path: string"),
  "a referência guarda url, path, nome e atualizadaEm"
);

// ── Formulário do cadastro ───────────────────────────────────────
ok(app.includes("Minuta do empreendimento (PDF)"), "formulário tem a seção da minuta");
ok(app.includes("Enviar minuta (PDF)"), "seção oferece enviar a minuta");
ok(app.includes("Abrir / baixar"), "seção oferece abrir/baixar a minuta salva");
ok(app.includes("removerMinuta"), "seção oferece remover a minuta");
ok(app.includes("handleMinutaUpload"), "formulário tem o envio da minuta");
ok(
  app.includes('accept="application/pdf,.pdf"'),
  "o seletor de arquivo só aceita PDF"
);
ok(
  app.includes("minuta: (dev as any).minuta || null"),
  "abrir a edição carrega a minuta atual pro formulário"
);
ok(app.includes("minuta: null,"), "formulário novo (emptyForm) já nasce com o campo minuta");
ok(
  app.includes("Salve o empreendimento primeiro"),
  "empreendimento novo orienta salvar antes de anexar"
);

// ── Envio (lib + rota) ───────────────────────────────────────────
ok(lib.includes("/minuta`"), "a lib envia pra rota /api/empreendimentos/:id/minuta");
ok(lib.includes("authFetch"), "a lib usa a chamada autenticada do app");
ok(api.includes('"/api/empreendimentos/:id/minuta"'), "o servidor tem a rota da minuta");
ok(api.includes("ehPdf"), "a rota valida que o arquivo é PDF de verdade");
ok(servidor.includes("nomeObjetoMinuta"), "o servidor nomeia o objeto da minuta");
ok(servidor.includes("minutas/"), "o objeto mora no prefixo minutas/ do Storage");

// ── Acesso fora da edição ────────────────────────────────────────
const ocorrenciasMinuta = app.split("Minuta\n").length - 1;
ok(ocorrenciasMinuta >= 2, "a tela do empreendimento mostra o atalho Minuta (celular e desktop)");
ok(
  app.includes("(localDev as any).minuta?.url"),
  "o atalho só aparece quando o cadastro tem minuta"
);

console.log(`\n${total - falhas}/${total} testes passaram`);
if (falhas > 0) process.exit(1);
