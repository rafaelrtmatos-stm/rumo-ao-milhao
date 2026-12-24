// ─────────────────────────────────────────────────────────────────────────────
// PERÍODO DO PAINEL — JANELA VIVA (auditoria 24/12/2026)
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/periodo.test.ts
//
// O defeito: o fim do período "hoje" era o Date.now() capturado
// na montagem do Painel e nunca andava — a tela congelou num
// retrato das 11:38 por ~13h. A correção injeta o relógio:
// limitesPeriodo recebe o `agora` e o fim é sempre ele.
// ─────────────────────────────────────────────────────────────────────────────

import { limitesPeriodo } from "./periodo";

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

function meiaNoiteLocal(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// Dois instantes do MESMO dia local, a horas diferentes.
const manha = meiaNoiteLocal(Date.parse("2026-12-23T12:00:00.000Z")) + 8 * 3600000;
const noite = manha + 5 * 3600000;

// 1) "hoje": o fim ANDA com o relógio injetado; o início é a
// meia-noite local nos dois casos.
const h1 = limitesPeriodo("hoje", "", "", manha);
const h2 = limitesPeriodo("hoje", "", "", noite);
ok(h1.fim === manha, `1. hoje: fim = agora injetado (manhã)`);
ok(h2.fim === noite, `1. hoje: fim = agora injetado (noite, 5h depois)`);
ok(h1.fim !== h2.fim, "1. hoje: o fim NÃO fica congelado na abertura");
ok(
  h1.inicio === meiaNoiteLocal(manha) && h2.inicio === h1.inicio,
  "1. hoje: início é a meia-noite local do dia"
);

// 2) Virada do dia: meia-noite passou, o "hoje" é outro dia.
const virada = h1.inicio + 86400000 + 60000;
const h3 = limitesPeriodo("hoje", "", "", virada);
ok(
  h3.inicio === h1.inicio + 86400000 && h3.fim === virada,
  "2. hoje: depois da meia-noite a janela é a do dia novo"
);

// 3) "ontem": janela fechada no passado — NÃO depende do agora.
const o1 = limitesPeriodo("ontem", "", "", manha);
const o2 = limitesPeriodo("ontem", "", "", noite);
ok(
  o1.fim === o2.fim && o1.fim === o1.inicio + 86400000 - 1,
  "3. ontem: fim fixo (véspera 23:59:59), imune ao relógio"
);

// 4) "semana"/"mês": idem janela viva no fim.
const s1 = limitesPeriodo("semana", "", "", manha);
const s2 = limitesPeriodo("semana", "", "", noite);
ok(
  s1.fim === manha && s2.fim === noite && s1.inicio === s2.inicio,
  "4. semana: fim anda com o relógio, início fixo (7 dias)"
);
const m1 = limitesPeriodo("mes", "", "", noite);
ok(
  m1.fim === noite && m1.inicio === meiaNoiteLocal(noite) - 29 * 86400000,
  "4. mês: fim = agora, início = 30 dias atrás"
);

// 5) "personalizado": com data final, manda a data; sem, o agora.
const p1 = limitesPeriodo("personalizado", "2026-12-01", "2026-12-10", noite);
ok(
  p1.inicio === new Date("2026-12-01T00:00:00").getTime() &&
    p1.fim === new Date("2026-12-10T23:59:59").getTime(),
  "5. personalizado com datas: usa as datas, não o relógio"
);
const p2 = limitesPeriodo("personalizado", "2026-12-01", "", noite);
ok(p2.fim === noite, "5. personalizado sem data final: fim = agora");

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes do período passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
