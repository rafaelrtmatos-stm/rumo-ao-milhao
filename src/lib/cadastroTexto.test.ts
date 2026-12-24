// ─────────────────────────────────────────────────────────────────────────────
// Testes da rodada 24/12/2026 (Cadastro Colado — texto-padrão do
// Rafael) sobre src/lib/cadastroTexto.ts e o bloco do cadastro em
// src/contratos/components/CadastroConversa.tsx.
// Rodar com:  npx tsx src/lib/cadastroTexto.test.ts
//
// O que a rodada pede:
//  1. O parser entende TODOS os campos do texto-padrão que ele
//     colou hoje (fixture real do MARIO PEREIRA LOPES NETO),
//     incl. DATA DE NASCIMENTO, CONTATO(3) com 2 telefones,
//     "100x de R$ 600,00" e vencimento só com o dia ("25").
//  2. LOTE com 2+ lotes ("10 e 11", "10, 11", "10,11,12" e a
//     faixa "10 a 12") vira lote + lotesExtras — a venda nasce
//     com todos. Um lote só no texto preenche um só.
//  3. mesclarEnderecoViaCep: a consulta do CEP preenche cidade,
//     UF, bairro e logradouro SÓ onde falta — nunca sobrescreve.
//  4. O bloco do cadastro (resumo no padrão dele) mostra TODOS
//     os lotes na linha LOTE.
// ─────────────────────────────────────────────────────────────────────────────

import {
  parseFicha,
  expandirLotesDoTexto,
  mesclarEnderecoViaCep,
} from "./cadastroTexto";
import { montarBlocoCadastro } from "../contratos/components/CadastroConversa";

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
const eq = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);

// ── FIXTURE OBRIGATÓRIA: o texto real colado pelo Rafael ─────
const FIXTURE_MARIO = `CADASTRO DO COMPRADOR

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

{
  const p = parseFicha(FIXTURE_MARIO);
  teste("fixture: nome", p.nome === "MARIO PEREIRA LOPES NETO", JSON.stringify(p.nome));
  teste("fixture: RG só número", p.rg === "6718231", JSON.stringify(p.rg));
  teste("fixture: CPF", p.cpf === "538.382.112-00", JSON.stringify(p.cpf));
  teste(
    "fixture: DATA DE NASCIMENTO vira nascimento ISO",
    p.nascimento === "1990-11-18",
    JSON.stringify(p.nascimento)
  );
  teste("fixture: estado civil", p.estadoCivil === "SOLTEIRO", JSON.stringify(p.estadoCivil));
  teste("fixture: endereço", p.endereco === "TV THIAGO PERES", JSON.stringify(p.endereco));
  teste("fixture: nº S/N", p.numero === "S/N", JSON.stringify(p.numero));
  teste("fixture: bairro", p.bairro === "LUANDA", JSON.stringify(p.bairro));
  teste("fixture: CEP", p.cep === "68200-000", JSON.stringify(p.cep));
  teste(
    "fixture: CONTATO(3) com 2 telefones separados por /",
    p.telefone1 === "93 99115-2146" && p.telefone2 === "93 99155-8662",
    JSON.stringify([p.telefone1, p.telefone2])
  );
  teste(
    "fixture: LOTE nomeia um só → um só, sem inventar extras",
    p.lote === "10" && !p.lotesExtras,
    JSON.stringify([p.lote, p.lotesExtras])
  );
  teste("fixture: quadra", p.quadra === "12", JSON.stringify(p.quadra));
  teste("fixture: empreendimento", p.empreendimento === "PAES DE CARVALHO", JSON.stringify(p.empreendimento));
  teste("fixture: valor total", p.valorTotal === 61000, JSON.stringify(p.valorTotal));
  teste("fixture: entrada", p.entrada === 1000, JSON.stringify(p.entrada));
  teste(
    "fixture: '100x de R$ 600,00' → 100 parcelas de 600",
    p.numeroParcelas === 100 && p.valorParcela === 600,
    JSON.stringify([p.numeroParcelas, p.valorParcela])
  );
  teste(
    "fixture: vencimento só o dia → diaVencimento 25 (sem data cheia)",
    String(p.diaVencimento) === "25" && !p.dataVencimento,
    JSON.stringify([p.diaVencimento, p.dataVencimento])
  );
  teste("fixture: vendedor", p.vendedor === "RAFAEL TAVARES", JSON.stringify(p.vendedor));
}

// ── Variante multi-lote da fixture: "LOTE: 10 e 11" ──────────
{
  const p = parseFicha(FIXTURE_MARIO.replace("LOTE: 10", "LOTE: 10 e 11"));
  teste(
    "variante 'LOTE: 10 e 11' → lote 10 + extras [11]",
    p.lote === "10" && eq(p.lotesExtras, ["11"]),
    JSON.stringify([p.lote, p.lotesExtras])
  );
}

// ── DATA DE ANIVERSÁRIO (o outro nome do campo) ──────────────
{
  const p = parseFicha(
    FIXTURE_MARIO.replace("DATA DE NASCIMENTO:", "DATA DE ANIVERSÁRIO:")
  );
  teste(
    "DATA DE ANIVERSÁRIO também vira nascimento ISO",
    p.nascimento === "1990-11-18",
    JSON.stringify(p.nascimento)
  );
}

// ── Formatos do campo LOTE ───────────────────────────────────
{
  const casos: [string, string[]][] = [
    ["10", ["10"]],
    ["10 e 11", ["10", "11"]],
    ["10, 11", ["10", "11"]],
    ["10,11,12", ["10", "11", "12"]],
    ["10 a 12", ["10", "11", "12"]],
    ["10 e 11 e 12", ["10", "11", "12"]],
    ["5/8/12", ["5", "8", "12"]],
    ["10A e 11", ["10A", "11"]],
    ["12 a 10", ["12", "10"]], // faixa invertida: não expande, entram as pontas
    ["", []],
  ];
  for (const [texto, esperado] of casos) {
    teste(
      `expandirLotesDoTexto(${JSON.stringify(texto)})`,
      eq(expandirLotesDoTexto(texto), esperado),
      JSON.stringify(expandirLotesDoTexto(texto))
    );
  }
  const p3 = parseFicha("LOTE: 10,11,12\nQUADRA: 12");
  teste(
    "parseFicha '10,11,12' → lote 10 + extras [11, 12]",
    p3.lote === "10" && eq(p3.lotesExtras, ["11", "12"]),
    JSON.stringify([p3.lote, p3.lotesExtras])
  );
  const pFaixa = parseFicha("LOTE: 10 a 12\nQUADRA: 12");
  teste(
    "parseFicha faixa '10 a 12' → lote 10 + extras [11, 12]",
    pFaixa.lote === "10" && eq(pFaixa.lotesExtras, ["11", "12"]),
    JSON.stringify([pFaixa.lote, pFaixa.lotesExtras])
  );
}

// ── CEP: mesclarEnderecoViaCep ───────────────────────────────
{
  // Caso da fixture: o texto traz bairro e endereço; o CEP
  // 68200-000 (Santarém) só completa cidade/UF.
  const dados = { bairro: "LUANDA", endereco: "TV THIAGO PERES", cep: "68200-000" };
  const m = mesclarEnderecoViaCep(dados, {
    localidade: "Santarém",
    uf: "PA",
    bairro: "",
    logradouro: "",
  });
  teste(
    "CEP preenche cidade/UF que faltam",
    m.cidade === "Santarém" && m.estado === "PA",
    JSON.stringify(m)
  );
  teste(
    "CEP NUNCA sobrescreve bairro/endereço do cadastro",
    m.bairro === "LUANDA" && m.endereco === "TV THIAGO PERES",
    JSON.stringify(m)
  );

  const vazio = mesclarEnderecoViaCep({}, {
    localidade: "Santarém",
    uf: "PA",
    bairro: "Centro",
    logradouro: "Rua das Flores",
  });
  teste(
    "CEP preenche bairro e logradouro quando o cadastro não traz",
    vazio.bairro === "Centro" && vazio.endereco === "Rua das Flores",
    JSON.stringify(vazio)
  );

  const semAddr = mesclarEnderecoViaCep({ nome: "X" }, null);
  teste("CEP sem retorno (offline/erro) → dados intactos", eq(semAddr, { nome: "X" }));

  const cidadeDigitada = mesclarEnderecoViaCep(
    { cidade: "Belém" },
    { localidade: "Santarém", uf: "PA" }
  );
  teste(
    "cidade já informada não é trocada pela do CEP",
    cidadeDigitada.cidade === "Belém" && cidadeDigitada.estado === "PA",
    JSON.stringify(cidadeDigitada)
  );
}

// ── Bloco do cadastro: todos os lotes na linha LOTE ──────────
{
  const bloco = montarBlocoCadastro(
    {
      nome: "MARIO PEREIRA LOPES NETO",
      rg: "6718231",
      cpf: "538.382.112-00",
      estadoCivil: "SOLTEIRO",
      nascimento: "1990-11-18",
      endereco: "TV THIAGO PERES",
      numero: "S/N",
      bairro: "LUANDA",
      cep: "68200-000",
      telefone1: "93 99115-2146",
      telefone2: "93 99155-8662",
      lote: "10",
      lotesExtras: ["11"],
      quadra: "12",
      valorTotal: 61000,
      entrada: 1000,
      numeroParcelas: 100,
      diaVencimento: "25",
    },
    "PAES DE CARVALHO",
    "Rafael Tavares"
  );
  teste(
    "bloco: linha LOTE traz os dois lotes",
    bloco.includes("LOTE: 10, 11"),
    bloco.split("\n").find((l) => l.startsWith("LOTE"))
  );
  const blocoUm = montarBlocoCadastro(
    { nome: "X", lote: "10", quadra: "12" },
    "PAES DE CARVALHO",
    "Rafael Tavares"
  );
  teste(
    "bloco: um lote só sai como antes",
    blocoUm.includes("LOTE: 10\n"),
    blocoUm.split("\n").find((l) => l.startsWith("LOTE"))
  );
  // Ida e volta: o bloco gerado é lido de volta pelo parser com
  // os dois lotes (o formato do bloco é o formato da ficha).
  const volta = parseFicha(bloco);
  teste(
    "bloco → parseFicha: os dois lotes voltam",
    volta.lote === "10" && eq(volta.lotesExtras, ["11"]),
    JSON.stringify([volta.lote, volta.lotesExtras])
  );
}

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
