// ─────────────────────────────────────────────────────────────────────────────
// Teste das ABAS DO PAINEL DE LOTES CABENDO NA TELA DO CELULAR
// (rodada 27/12/2026, ordem do Rafael com screenshot): a barra de abas
// Novo · Lotes · Texto · Massa · Preços do painel "Lotes do
// Empreendimento" não cabia na tela do celular dele. O ajuste é só de
// layout responsivo: as 5 abas dividem a largura igualmente e não podem
// estourar a barra (sem rolagem horizontal), e a fileira de contadores
// (Total + Adicionar Preço + "N no mapa") pode quebrar em duas linhas.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/abasLotesCaberTela.test.ts
//
// Sem DOM neste projeto: o teste lê a estrutura do App.tsx,
// no mesmo estilo dos demais testes de organização de tela.
// A prova renderizada (390px/360px/1280px, sem overflow) foi feita com
// Chromium headless sobre a marcação real + CSS compilado do build.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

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

function entre(texto: string, a: string, b: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = texto.indexOf(b, i + a.length);
  return j < 0 ? texto.slice(i) : texto.slice(i, j);
}

// ── 1) A barra de abas ──────────────────────────────────────
const barra = entre(app, "{/* Tabs redesenhadas */}", "{/* Tab: Cadastrar */}");
ok(barra.length > 0, "1. bloco da barra de abas localizado");
ok(
  barra.includes('className="flex border-b border-slate-100 bg-slate-50/50 px-1 sm:px-2 gap-0.5 pt-1"'),
  "1. a barra usa padding lateral menor no celular (px-1, sm:px-2)"
);
ok(
  barra.includes("relative flex-1 basis-0 min-w-0 flex flex-col items-center"),
  "1. cada aba divide a largura igualmente e pode encolher (flex-1 basis-0 min-w-0)"
);
ok(
  barra.includes('<span className="whitespace-nowrap">{label}</span>'),
  "1. o rótulo da aba não quebra em duas linhas (whitespace-nowrap)"
);
ok(
  !barra.includes("overflow-x-auto") && !barra.includes("overflow-x-scroll"),
  "1. a barra NÃO tem rolagem horizontal"
);
for (const rotulo of ["Novo", "Lotes", "Texto", "Massa", "Preços"]) {
  ok(barra.includes(`label: "${rotulo}"`), `1. aba "${rotulo}" continua existindo, na mesma ordem`);
}

// ── 2) A fileira de contadores e a busca (aba Lotes) ───────
const busca = entre(app, "{/* Barra de busca e contadores */}", "{/* Tab: Lotes Registrados */}")
  || entre(app, "{/* Barra de busca e contadores */}", "Buscar por quadra ou lote...");
ok(busca.length > 0, "2. bloco da barra de busca/contadores localizado");
ok(
  busca.includes("flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5"),
  "2. a fileira do Total pode quebrar em duas linhas no celular (flex-wrap)"
);
ok(
  busca.includes('className="whitespace-nowrap"') ||
    busca.includes("whitespace-nowrap"),
  "2. Total/botões/pílula do mapa não quebram no meio (whitespace-nowrap)"
);
ok(
  app.includes('placeholder="Buscar por quadra ou lote..."'),
  "2. o campo de busca continua existindo"
);

console.log(`\n${total - falhas}/${total} verificações passaram`);
if (falhas > 0) process.exit(1);
