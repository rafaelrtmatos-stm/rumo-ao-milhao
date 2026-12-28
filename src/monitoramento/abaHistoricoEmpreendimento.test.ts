// Teste estrutural da ABA HISTÓRICO do empreendimento (28/12/2026,
// desenho aprovado pelo Rafael): a aba existe ao lado de MAPA e
// PREÇOS no modo lite, a lista usa o módulo puro
// historicoEmpreendimento.ts (duas fontes com fusão), tem as três
// ordenações por tempo e o cartão de total do período, e a leitura
// da central liga quando a aba abre (sem ligar as cores de corretor
// no mapa principal). A conta em si é testada em
// historicoEmpreendimento.test.ts.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

let falhas = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
  if (!cond) falhas++;
};

ok(
  app.includes('from "./monitoramento/historicoEmpreendimento"') &&
    app.includes("montarHistoricoEmpreendimento({"),
  "1. a tela monta o histórico pelo módulo puro (sistema + marcações, com fusão)"
);
ok(
  app.includes('onClick={() => { setMode("historico"); setSelectedPoint(null); }}') &&
    app.includes("<span>Histórico</span>"),
  "2. aba HISTÓRICO existe ao lado de MAPA e PREÇOS no modo lite"
);
ok(
  app.includes('grid grid-cols-3 gap-1.5') && app.includes('mode === "historico" ? "hidden"'),
  "3. as três abas dividem a faixa e o mapa some quando o histórico abre"
);
ok(
  app.includes("Mais recentes") && app.includes("Mais antigas") &&
    app.includes("Personalizado") && app.includes("Aplicar período"),
  "4. ordenação por tempo: mais recentes, mais antigas e período personalizado (De/Até + Aplicar)"
);
ok(
  app.includes('useDonosDosLotes(coresPorCorretor || mode === "historico")'),
  "5. a central (marcações) é lida quando a aba Histórico abre, sem ligar cor de corretor"
);
ok(
  app.includes("totaisHistorico(ordenadas)") && app.includes("agruparHistoricoPorDia(ordenadas)") &&
    app.includes("filtrarPeriodoHistorico(resultado.linhas"),
  "6. total do período, filtro de datas e agrupamento por dia vêm do módulo testado"
);
ok(
  app.includes("Nenhuma venda neste empreendimento ainda"),
  "7. empreendimento sem vendas tem estado vazio limpo"
);

console.log(falhas === 0 ? "\nABA HISTÓRICO: TODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
