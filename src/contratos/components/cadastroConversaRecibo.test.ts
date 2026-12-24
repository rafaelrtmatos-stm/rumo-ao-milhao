// ─────────────────────────────────────────────────────────────────────────────
// Testes da rodada 24/12/2026 (Recibo Avulso — "Preencher por
// conversa", print do Rafael das 20:22) sobre
// src/contratos/components/CadastroConversa.tsx.
// Rodar com:  npx tsx src/contratos/components/cadastroConversaRecibo.test.ts
//
// DEFEITO 1: o CPF da ficha colada NÃO chegava — interpretar
//   MensagemRecibo nunca copiava o cpf do parseFicha, a
//   conclusão não entregava clienteCpf e o aplicar do avulso
//   não preenchia o campo (que abria vazio).
// DEFEITO 3: o "Valor Recebido" abria com o PREÇO CHEIO do
//   lote (R$ 30.500 no caso do Mario) porque o valorTotal
//   vencia a entrada na leitura da ficha. No recibo vale o
//   RECEBIDO: a entrada manda; o total só entra sem entrada.
// DEFEITO 4: o segundo lote da venda (Q12 L11) não chegava
//   aos "Quadras/Lotes adicionais": o parseFicha extrai
//   lotesExtras, mas o modo recibo descartava.
// (O defeito 2, a travada, é estrutural: a interpretação
// saiu do caminho síncrono do toque e roda dentro do
// responderSistema — sem teste unitário; a leitura da ficha
// foi medida em ~0,2ms, não é ela o gargalo.)
// ─────────────────────────────────────────────────────────────────────────────

import {
  interpretarMensagemRecibo,
  referenteRecibo,
} from "./CadastroConversa";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) {
    console.log(`  ✓ ${nome}`);
  } else {
    falhas++;
    console.log(`  ✗ ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  }
}

const DEVS: any[] = [
  { id: "1798049392345", nome: "PAES DE CARVALHO 2ª ETAPA", mapaPontos: [] },
  { id: "outro-1", nome: "MARARU VILLE", mapaPontos: [] },
];

// Fixture: o cadastro exato do Mario (venda de 2 lotes,
// Q12 L10+L11, total R$ 61.000, entrada R$ 1.000).
const FICHA_MARIO = `CADASTRO DO COMPRADOR

NOME: MARIO PEREIRA LOPES NETO
RG: 6718231
CPF: 538.382.112-00
DATA DE NASCIMENTO: 18/11/1990
ESTADO CIVIL: SOLTEIRO
ENDEREÇO: TV THIAGO PERES
Nº: S/N
BAIRRO: LUANDA
CEP: 68200-000
CONTATO(3): 93 99115-2146 / 93 99155-8662
LOTE: 10
QUADRA: 12
EMPREENDIMENTO: PAES DE CARVALHO
VALOR TOTAL: R$ 61.000,00
ENTRADA: R$ 1.000,00
QUANTIDADE DE PARCELAS: 100x de R$ 600,00
DATA DE VENCIMENTO: 25
VENDEDOR: RAFAEL TAVARES`;

const FICHA_MARIO_2LOTES = FICHA_MARIO.replace("LOTE: 10", "LOTE: 10 e 11");
const FICHA_MARIO_FAIXA = FICHA_MARIO.replace("LOTE: 10", "LOTE: 10 a 11");
const FICHA_MARIO_VIRGULA = FICHA_MARIO.replace("LOTE: 10", "LOTE: 10, 11");

// Bloco de UM lote (o que ele copiou de uma venda avulsa):
// total R$ 30.500, entrada R$ 500 — o print mostrou 30.500.
const BLOCO_1LOTE = `CADASTRO DO COMPRADOR

NOME: MARIO PEREIRA LOPES NETO
CPF: 538.382.112-00
LOTE: 10
QUADRA: 12
EMPREENDIMENTO: PAES DE CARVALHO 2ª ETAPA
ENTRADA: R$ 500,00 + 100x DE R$ 300,00
VALOR TOTAL: R$ 30.500,00
DATA DE VENCIMENTO: 25/01

VENDEDOR: RAFAEL TAVARES`;

// ── DEFEITO 1: CPF ────────────────────────────────────────
{
  const r = interpretarMensagemRecibo(FICHA_MARIO, DEVS);
  teste(
    "DEFEITO 1: CPF da ficha chega na interpretação do recibo",
    String(r.cpf) === "538.382.112-00",
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemRecibo(BLOCO_1LOTE, DEVS);
  teste(
    "DEFEITO 1: CPF do bloco de 1 lote também chega",
    String(r.cpf) === "538.382.112-00",
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemRecibo(
    "Recebi de MARIO PEREIRA LOPES NETO, cpf 538.382.112-00, referente ao lote 10 da quadra 12",
    DEVS
  );
  teste(
    "DEFEITO 1: CPF solto na frase ('cpf ...') é coletado",
    String(r.cpf) === "538.382.112-00",
    JSON.stringify(r)
  );
}

// ── DEFEITO 3: valor = entrada ────────────────────────────
{
  const r = interpretarMensagemRecibo(FICHA_MARIO, DEVS);
  teste(
    "DEFEITO 3: valor do recibo é a ENTRADA (1.000), não o total (61.000)",
    Number(r.valor) === 1000,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemRecibo(BLOCO_1LOTE, DEVS);
  teste(
    "DEFEITO 3: bloco de 1 lote → valor é a entrada (500), não o preço cheio (30.500)",
    Number(r.valor) === 500,
    JSON.stringify(r)
  );
}
{
  // Sem entrada no texto, o comportamento antigo fica: o
  // total é o valor (ex.: pagamento à vista).
  const avista = FICHA_MARIO.replace("VALOR TOTAL: R$ 61.000,00", "VALOR TOTAL: R$ 20.000,00")
    .replace("ENTRADA: R$ 1.000,00\n", "")
    .replace("QUANTIDADE DE PARCELAS: 100x de R$ 600,00\n", "");
  const r = interpretarMensagemRecibo(avista, DEVS);
  teste(
    "DEFEITO 3: sem entrada no texto, o valor segue sendo o total (à vista)",
    Number(r.valor) === 20000,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemRecibo(
    "Recebi de MARIO PEREIRA LOPES NETO R$ 750 referente ao lote 10 da quadra 12 no pix",
    DEVS
  );
  teste(
    "DEFEITO 3: frase corrida com R$ explícito segue valendo",
    Number(r.valor) === 750,
    JSON.stringify(r)
  );
}

// ── DEFEITO 4: lotes adicionais ───────────────────────────
for (const [rotulo, texto] of [
  ["'10 e 11'", FICHA_MARIO_2LOTES],
  ["'10 a 11'", FICHA_MARIO_FAIXA],
  ["'10, 11'", FICHA_MARIO_VIRGULA],
] as const) {
  const r = interpretarMensagemRecibo(texto, DEVS);
  teste(
    `DEFEITO 4: LOTE ${rotulo} → principal 10 + extras [11]`,
    String(r.lote) === "10" &&
      Array.isArray(r.lotesExtras) &&
      r.lotesExtras.map(String).join(",") === "11",
    JSON.stringify(r)
  );
  teste(
    `DEFEITO 4: referente mostra os dois lotes (${rotulo})`,
    referenteRecibo(r).includes("Lote 10, 11"),
    referenteRecibo(r)
  );
}
{
  const r = interpretarMensagemRecibo(FICHA_MARIO, DEVS);
  teste(
    "DEFEITO 4: texto com UM lote não inventa extras",
    !r.lotesExtras || r.lotesExtras.length === 0,
    JSON.stringify(r)
  );
}

// ── Regressões do modo recibo ─────────────────────────────
{
  const r = interpretarMensagemRecibo(FICHA_MARIO, DEVS);
  teste(
    "regressão: nome, quadra, lote e empreendimento resolvido seguem coletados",
    String(r.nome) === "MARIO PEREIRA LOPES NETO" &&
      String(r.quadra) === "12" &&
      String(r.lote) === "10" &&
      String(r.empreendimentoId) === "1798049392345",
    JSON.stringify(r)
  );
}

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
