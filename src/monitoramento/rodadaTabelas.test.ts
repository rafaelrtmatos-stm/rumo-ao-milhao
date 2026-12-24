// Testes ESTRUTURAIS da rodada das tabelas do Monitoramento
// (23/12/2026): a classificação escreve nas mon_* e o Painel lê
// os alertas gravados; a configuração de grupos tem UM editor.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/rodadaTabelas.test.ts
//
// Sem DOM: lê a estrutura dos fontes, como painelDuasAbas.test.ts.

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const painel = readFileSync(join(aqui, "PainelMonitoramento.tsx"), "utf8");
const webhook = readFileSync(
  join(aqui, "..", "..", "server", "monitoramentoWebhook.ts"),
  "utf8"
);
const conexao = readFileSync(join(aqui, "ConexaoWhatsapp.tsx"), "utf8");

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

// ── 1) O webhook escreve nas tabelas ao classificar ───────────
ok(webhook.includes("persistirDerivacaoDaMensagem"), "1. webhook deriva+grava na classificação");
ok(webhook.includes("derivarRegistrosMonitoramento"), "1. webhook usa a ponte única de persistência");
ok(
  (webhook.match(/sincronizarMensagemMon\(/g) || []).length >= 4,
  "1. sincronização ligada nos fluxos de reescrita (editada, apagada, pdf, mapa mais novo)"
);
ok(webhook.includes('from("mon_alertas")'), "1. GET /painel lê os alertas gravados de mon_alertas");
ok(webhook.includes("alertas: alertasBanco"), "1. GET /painel devolve os alertas na resposta");

// ── 2) O Painel mostra o que a rodada pediu ───────────────────
ok(painel.includes("Vendidos marcados no grupo"), "2. lista de vendidos por empreendimento");
ok(painel.includes("Reservados correndo"), "2. lista de reservados por empreendimento");
ok(painel.includes("montarListasPorEmpreendimento"), "2. listas montadas pela função pura testada");
ok(painel.includes("Revisão — aguardando classificação"), "2. seção de Revisão a partir dos alertas gravados");
ok(painel.includes("revisaoBanco"), "2. revisão vem de mon_alertas (alertas do GET /painel)");
ok(
  painel.includes("dupsPendentes.length + revisaoBanco.length"),
  "2. cartão Alertas abertos soma duplicidades + revisão"
);

// ── 3) Configuração de grupos em UM lugar só (nesta página) ───
ok(
  (painel.match(/<GruposWhatsappLive/g) || []).length === 1,
  "3. UM editor de grupos na página (aba Configuração)"
);
ok(!painel.includes("lerGruposIntencao"), "3. intenções locais fora do Painel (caminho morto removido)");
ok(!conexao.includes("intencoes?:"), "3. GruposWhatsappLive sem a prop morta das intenções");
ok(
  painel.includes("CONFIGURAÇÃO DE GRUPOS EM UM LUGAR SÓ"),
  "3. o lugar único está documentado no código da página"
);

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes estruturais da rodada das tabelas passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
