// ─────────────────────────────────────────────────────────────────────────────
// Teste da ABA EMPREENDIMENTOS SEM A PINTURA POR CORRETOR
// (rodada 27/12/2026, ordem do Rafael): no mapa da aba
// Empreendimentos a bolinha é SÓ cor de situação (azul =
// disponível, amarelo = reservado, vermelho = vendido). A
// camada que pintava cada bolinha com a cor do corretor que
// marcou (DonosDosLotes/central) foi DESLIGADA nesse ponto de
// chamada — ela continua existindo no código pras telas do
// Monitoramento.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/abaEmpreendimentosSemCorretor.test.ts
//
// Sem DOM neste projeto: o teste lê a estrutura do App.tsx,
// no mesmo estilo dos demais testes de organização de tela.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, existsSync } from "fs";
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
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

// ── 1) O ponto de chamada da aba não liga mais a camada ─────
ok(
  !app.includes("coresPorCorretor={isAdmin}"),
  "1. nenhum ponto do App liga a pintura por corretor com isAdmin"
);
const painelDoMapa = entre(app, "{selectedDevForMap && (", "</AnimatePresence>");
ok(painelDoMapa.length > 0, "1. bloco do mapa do empreendimento selecionado localizado");
ok(
  painelDoMapa.includes("<LotDashboard") && !painelDoMapa.includes("coresPorCorretor"),
  "1. o LotDashboard da aba Empreendimentos é chamado SEM coresPorCorretor (vale o padrão desligado)"
);

// ── 2) O padrão do componente é desligado ───────────────────
ok(
  /coresPorCorretor = false/.test(app),
  "2. LotDashboard nasce com coresPorCorretor = false (só cor de situação)"
);

// ── 3) A função continua existindo pras telas do Monitoramento ──
ok(
  existsSync(join(aqui, "centralTela.ts")) &&
    existsSync(join(aqui, "coresCorretor.ts")),
  "3. centralTela.ts e coresCorretor.ts continuam no Monitoramento (nada foi apagado)"
);
ok(
  app.includes("useDonosDosLotes"),
  "3. o gancho DonosDosLotes continua no código (desligado nesta aba, vivo pras demais telas)"
);

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da aba sem corretor passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
