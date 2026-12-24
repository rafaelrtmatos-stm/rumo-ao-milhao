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

// ── BLOCO GERADO NO PADRÃO CANÔNICO (24/12/2026) ────────────
// O Rafael mostrou o bloco errado (detalhamento por lote +
// "ENTRADA TOTAL") e depois o CERTO (cadastro do Ezequias).
// O gerador tem que reproduzir o certo BYTE A BYTE.
const FIXTURE_EZEQUIAS = `CADASTRO DO COMPRADOR

NOME: EZEQUIAS REIS DE CASTRO
RG: 30030692
CPF: 915.661.342-34
DATA DE NASCIMENTO: 09/04/1986
ESTADO CIVIL: CASADO
ENDEREÇO: RUA ANADOR
N°: 70
BAIRRO: JORGE TEIXEIRA
CEP: 69088-446
CONTATO: (92) 99155-7783 / (92) 99207-1916
LOTE: 9
QUADRA: 36
EMPREENDIMENTO: PAES DE CARVALHO 2ª ETAPA
ENTRADA: R$ 500,00 + 100x DE R$ 300,00
VALOR TOTAL: R$ 30.500,00
DATA DE VENCIMENTO: 25/01

VENDEDOR: RAFAEL TAVARES`;

{
  const blocoEzequias = montarBlocoCadastro(
    {
      nome: "EZEQUIAS REIS DE CASTRO",
      rg: "30030692",
      cpf: "915.661.342-34",
      nascimento: "1986-04-09",
      estadoCivil: "CASADO",
      endereco: "RUA ANADOR",
      numero: "70",
      bairro: "JORGE TEIXEIRA",
      cep: "69088-446",
      telefone1: "(92) 99155-7783",
      telefone2: "(92) 99207-1916",
      lote: "9",
      quadra: "36",
      valorTotal: 30500,
      entrada: 500,
      numeroParcelas: 100,
      valorParcela: 300,
      dataVencimento: "2027-01-25",
    },
    "Paes de Carvalho 2ª Etapa",
    "Rafael Tavares"
  );
  teste(
    "bloco canônico: Ezequias byte a byte",
    blocoEzequias === FIXTURE_EZEQUIAS,
    "\n--- gerado ---\n" + blocoEzequias + "\n--- esperado ---\n" + FIXTURE_EZEQUIAS
  );
  teste(
    "bloco canônico: sem as linhas proibidas (detalhamento/ENTRADA TOTAL/QUANTIDADE)",
    !blocoEzequias.includes("ENTRADA TOTAL") &&
      !blocoEzequias.includes("QUANTIDADE DE PARCELAS") &&
      !blocoEzequias.includes("(QUADRA"),
    blocoEzequias
  );

  // Ida-e-volta: o parser relê a fixture canônica e extrai
  // entrada e parcelas da linha ÚNICA da entrada.
  const volta = parseFicha(FIXTURE_EZEQUIAS);
  teste("volta Ezequias: nome", volta.nome === "EZEQUIAS REIS DE CASTRO", JSON.stringify(volta.nome));
  teste("volta Ezequias: RG", volta.rg === "30030692", JSON.stringify(volta.rg));
  teste("volta Ezequias: CPF", volta.cpf === "915.661.342-34", JSON.stringify(volta.cpf));
  teste(
    "volta Ezequias: nascimento ISO",
    volta.nascimento === "1986-04-09",
    JSON.stringify(volta.nascimento)
  );
  teste("volta Ezequias: estado civil", volta.estadoCivil === "CASADO", JSON.stringify(volta.estadoCivil));
  teste("volta Ezequias: endereço", volta.endereco === "RUA ANADOR", JSON.stringify(volta.endereco));
  teste(
    "volta Ezequias: nº pela linha 'N°:'",
    volta.numero === "70",
    JSON.stringify(volta.numero)
  );
  teste("volta Ezequias: bairro", volta.bairro === "JORGE TEIXEIRA", JSON.stringify(volta.bairro));
  teste("volta Ezequias: CEP", volta.cep === "69088-446", JSON.stringify(volta.cep));
  teste(
    "volta Ezequias: 2 telefones",
    volta.telefone1 === "(92) 99155-7783" && volta.telefone2 === "(92) 99207-1916",
    JSON.stringify([volta.telefone1, volta.telefone2])
  );
  teste("volta Ezequias: lote/quadra", volta.lote === "9" && volta.quadra === "36", JSON.stringify([volta.lote, volta.quadra]));
  teste(
    "volta Ezequias: empreendimento",
    volta.empreendimento === "PAES DE CARVALHO 2ª ETAPA",
    JSON.stringify(volta.empreendimento)
  );
  teste(
    "volta Ezequias: linha única → entrada 500 + 100x de 300",
    volta.entrada === 500 && volta.numeroParcelas === 100 && volta.valorParcela === 300,
    JSON.stringify([volta.entrada, volta.numeroParcelas, volta.valorParcela])
  );
  teste("volta Ezequias: valor total", volta.valorTotal === 30500, JSON.stringify(volta.valorTotal));
  teste(
    "volta Ezequias: vencimento DD/MM preserva o dia 25",
    String(volta.diaVencimento) === "25",
    JSON.stringify(volta.diaVencimento)
  );
  teste("volta Ezequias: vendedor", volta.vendedor === "RAFAEL TAVARES", JSON.stringify(volta.vendedor));
}

// ── Fixture 2: Mario multi-lote no bloco gerado ──────────────
{
  const dadosMario: Record<string, any> = {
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
    valorParcela: 600,
    diaVencimento: "25",
  };
  const blocoMario = montarBlocoCadastro(dadosMario, "PAES DE CARVALHO", "Rafael Tavares");
  teste(
    "bloco Mario: LOTE com os dois lotes",
    blocoMario.includes("LOTE: 10, 11"),
    blocoMario.split("\n").find((l) => l.startsWith("LOTE"))
  );
  teste(
    "bloco Mario: ENTRADA combinada 'R$ 1.000,00 + 100x DE R$ 600,00'",
    blocoMario.includes("ENTRADA: R$ 1.000,00 + 100x DE R$ 600,00"),
    blocoMario.split("\n").find((l) => l.startsWith("ENTRADA"))
  );
  teste(
    "bloco Mario: VALOR TOTAL R$ 61.000,00",
    blocoMario.includes("VALOR TOTAL: R$ 61.000,00"),
    blocoMario.split("\n").find((l) => l.startsWith("VALOR TOTAL"))
  );
  // Sem valorParcela nos dados: deriva de (total − entrada) ÷ n.
  const semParcela = { ...dadosMario };
  delete semParcela.valorParcela;
  const blocoDerivado = montarBlocoCadastro(semParcela, "PAES DE CARVALHO", "Rafael Tavares");
  teste(
    "bloco Mario sem valorParcela: deriva 600 do total/entrada/parcelas",
    blocoDerivado.includes("ENTRADA: R$ 1.000,00 + 100x DE R$ 600,00"),
    blocoDerivado.split("\n").find((l) => l.startsWith("ENTRADA"))
  );
  // Ida-e-volta do bloco multi-lote gerado.
  const voltaMario = parseFicha(blocoMario);
  teste(
    "volta Mario: lotes 10 + [11] e plano 1000 + 100x600",
    voltaMario.lote === "10" &&
      eq(voltaMario.lotesExtras, ["11"]) &&
      voltaMario.entrada === 1000 &&
      voltaMario.numeroParcelas === 100 &&
      voltaMario.valorParcela === 600,
    JSON.stringify(voltaMario)
  );
}

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
