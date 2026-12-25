// ─────────────────────────────────────────────────────────────────────────────
// Testes da rodada 24/12/2026 — camada de REGRAS do plugin
// de cadastro do Rafael incorporada ao sistema (lacunas
// 1, 2, 3, 4, 6 e 7 da análise comparativa):
//   1. Regra Mararu Ville / Bela Vista (600/lote, total em
//      branco, planos 36/120/180 com pergunta obrigatória)
//   2. Instruções do Gemini com as regras de negócio
//      (asserções estruturais sobre server/server.ts)
//   3. Lotes em quadras diferentes (pares lote↔quadra)
//   4. Validador de CPF ligado (conversa + formulário)
//   6. Logs com dado pessoal fora (geminiService + App)
//   7. Abreviação "500 e 100x300" determinística
// Rodar com:  npx tsx src/contratos/components/cadastroPluginRegras.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  extrairParesLoteQuadra,
  normalizarDadosChat,
  parseFicha,
} from "../../lib/cadastroTexto";
import { validateCPF } from "../../lib/masks";
import {
  aplicarRegraEspecial,
  contarLotesDoCadastro,
  ehEmpreendimentoEspecial,
} from "../utils/especiaisCadastro";
import {
  calcularFaltantes,
  interpretarMensagemLivre,
  mesclarDados,
  notaCpfInvalido,
} from "./CadastroConversa";

const aqui = dirname(fileURLToPath(import.meta.url));
const servidor = readFileSync(join(aqui, "..", "..", "..", "server", "server.ts"), "utf8");
const gemini = readFileSync(join(aqui, "..", "..", "geminiService.ts"), "utf8");
const app = readFileSync(join(aqui, "..", "..", "App.tsx"), "utf8");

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

const FALTAM_TUDO = [
  "nome", "rg", "cpf", "estadoCivil", "nascimento", "endereco", "numero",
  "bairro", "cep", "contato", "lote", "quadra", "empreendimento",
  "valorTotal", "entrada", "plano", "vencimento",
];

// ═══════════ ITEM 3 — LOTES EM QUADRAS DIFERENTES ═══════════
{
  const g = extrairParesLoteQuadra("Q12 L10 e Q13 L5");
  teste("pares: 'Q12 L10 e Q13 L5' → 2 grupos amarrados",
    g.length === 2 && g[0].quadra === "12" && g[0].lotes.join() === "10" &&
    g[1].quadra === "13" && g[1].lotes.join() === "5", JSON.stringify(g));
}
{
  const g = extrairParesLoteQuadra("quadra 12 lotes 10 e 11 e quadra 13 lote 5");
  teste("pares: lista por quadra preservada",
    g.length === 2 && g[0].lotes.join() === "10,11" && g[1].lotes.join() === "5",
    JSON.stringify(g));
}
{
  const g = extrairParesLoteQuadra("lote 5 da quadra 13");
  teste("pares: 'lote 5 da quadra 13' (invertido)",
    g.length === 1 && g[0].quadra === "13" && g[0].lotes.join() === "5", JSON.stringify(g));
}
{
  const g = extrairParesLoteQuadra("quadra 07 lote 12");
  teste("pares: quadra única continua 1 grupo",
    g.length === 1 && g[0].quadra === "07" && g[0].lotes.join() === "12", JSON.stringify(g));
}
{
  const g = extrairParesLoteQuadra("bom dia, tudo bem?");
  teste("pares: conversa comum não gera grupo", g.length === 0, JSON.stringify(g));
}
{
  const f = parseFicha(
    "CADASTRO DO COMPRADOR\nNOME: TESTE\nQUADRA: 12\nLOTE: 10\ne quadra 13 lote 5"
  );
  teste("parseFicha: 2ª quadra vai pra gruposQuadras",
    String(f.quadra) === "12" && String(f.lote) === "10" &&
    Array.isArray(f.gruposQuadras) && f.gruposQuadras.length === 1 &&
    f.gruposQuadras[0].quadra === "13" && f.gruposQuadras[0].lotes.join() === "5",
    JSON.stringify(f));
}
{
  const f = parseFicha(
    "CADASTRO DO COMPRADOR\nNOME: TESTE\nLOTE: 10, 11\nQUADRA: 12\nEMPREENDIMENTO: PAES"
  );
  teste("parseFicha: quadra única NÃO cria gruposQuadras (sem regressão)",
    f.gruposQuadras === undefined && String(f.lote) === "10" &&
    JSON.stringify(f.lotesExtras) === JSON.stringify(["11"]), JSON.stringify(f));
}
{
  const r = interpretarMensagemLivre("quadra 12 lote 10 e quadra 13 lote 5", FALTAM_TUDO);
  teste("conversa: pares multi-quadra entram com o vínculo",
    String(r.quadra) === "12" && String(r.lote) === "10" &&
    Array.isArray(r.gruposQuadras) && r.gruposQuadras[0].quadra === "13",
    JSON.stringify(r));
}
{
  const r = interpretarMensagemLivre("Q41 L7", FALTAM_TUDO);
  teste("conversa: compacto 'Q41 L7' é lido",
    String(r.quadra) === "41" && String(r.lote) === "7", JSON.stringify(r));
}
{
  const m = mesclarDados(
    { gruposQuadras: [{ quadra: "13", lotes: ["5"] }] },
    { gruposQuadras: [{ quadra: "14", lotes: ["2"] }, { quadra: "13", lotes: ["6"] }] }
  );
  teste("mesclarDados: grupos acumulam por quadra, sem duplicar",
    m.gruposQuadras.length === 2 &&
    m.gruposQuadras[0].lotes.join() === "5,6" &&
    m.gruposQuadras[1].quadra === "14", JSON.stringify(m.gruposQuadras));
}
{
  const n = normalizarDadosChat({
    lote: "10", quadra: "12",
    lotesExtras: ["11"],
    gruposQuadras: [{ quadra: "13", lotes: ["5"] }],
    avista: true,
  });
  teste("normalizarDadosChat: carrega extras, grupos e à vista da IA",
    JSON.stringify(n.lotesExtras) === JSON.stringify(["11"]) &&
    Array.isArray(n.gruposQuadras) && n.gruposQuadras[0].quadra === "13" &&
    n.avista === true, JSON.stringify(n));
}

// ═══════════ ITEM 5a — ABREVIAÇÃO "500 e 100x300" ═══════════
{
  const r = interpretarMensagemLivre("500 e 100x300", FALTAM_TUDO);
  teste("'500 e 100x300' → entrada 500 + 100 parcelas de 300",
    Number(r.entrada) === 500 && Number(r.numeroParcelas) === 100 &&
    Number(r.valorParcela) === 300, JSON.stringify(r));
}
{
  const r = interpretarMensagemLivre("500 e 100x", FALTAM_TUDO);
  teste("'500 e 100x' → entrada + nº de parcelas (parcela é perguntada)",
    Number(r.entrada) === 500 && Number(r.numeroParcelas) === 100 &&
    !r.valorParcela, JSON.stringify(r));
}

// ═══════════ ITEM 2 — CPF CONFERIDO ═══════════
teste("validateCPF aceita CPF válido (com e sem máscara)",
  validateCPF("529.982.247-25") && validateCPF("52998224725"));
teste("validateCPF reprova dígito errado e repetido",
  !validateCPF("529.982.247-24") && !validateCPF("111.111.111-11") && !validateCPF(""));
teste("notaCpfInvalido sinaliza o inválido",
  (notaCpfInvalido("529.982.247-24") || "").includes("não passou"));
teste("notaCpfInvalido fica quieta com CPF válido ou ausente",
  notaCpfInvalido("529.982.247-25") === null && notaCpfInvalido("") === null &&
  notaCpfInvalido(undefined) === null);
teste("formulário usa a implementação ÚNICA (validarCPF delega pro masks)",
  app.includes("return validateCPF(cpf") && !app.includes("parseInt(c[9])"));

// ═══════════ ITEM 1/3 — REGRA MARARU / BELA VISTA ═══════════
teste("ehEmpreendimentoEspecial reconhece os três",
  ehEmpreendimentoEspecial("Mararu Ville") &&
  ehEmpreendimentoEspecial("MARARU VILLE 2") &&
  ehEmpreendimentoEspecial("Bela Vista do Mararu"));
teste("ehEmpreendimentoEspecial não pega os outros",
  !ehEmpreendimentoEspecial("Paes de Carvalho 2ª Etapa") &&
  !ehEmpreendimentoEspecial("Chácara Cumaru") &&
  !ehEmpreendimentoEspecial("") && !ehEmpreendimentoEspecial(undefined));
{
  const r = aplicarRegraEspecial(
    { lote: "10", entrada: 500, valorTotal: 30500, numeroParcelas: 120 },
    "Mararu Ville"
  );
  teste("especial 1 lote: entrada vira 600 e o total some",
    Number(r.dados.entrada) === 600 && !(Number(r.dados.valorTotal) > 0) &&
    Number(r.dados.numeroParcelas) === 120 && !!r.nota, JSON.stringify(r.dados));
}
{
  const r = aplicarRegraEspecial({ lote: "10", lotesExtras: ["11"] }, "Bela Vista do Mararu");
  teste("especial 2 lotes: entrada 600 × 2 = 1200",
    Number(r.dados.entrada) === 1200, JSON.stringify(r.dados));
}
{
  const r = aplicarRegraEspecial(
    { lote: "10", gruposQuadras: [{ quadra: "13", lotes: ["5"] }] },
    "Mararu Ville 2"
  );
  teste("especial: lote de outra quadra conta na entrada",
    contarLotesDoCadastro(r.dados) === 2 && Number(r.dados.entrada) === 1200,
    JSON.stringify(r.dados));
}
{
  const r = aplicarRegraEspecial({ lote: "10", numeroParcelas: 100 }, "Mararu Ville");
  teste("especial: plano 100 é recusado e a pergunta volta (36/120/180)",
    !r.dados.numeroParcelas && (r.nota || "").includes("36, 120 ou 180"),
    JSON.stringify(r));
}
{
  const antes = { lote: "10", entrada: 500, valorTotal: 30500, numeroParcelas: 100 };
  const r = aplicarRegraEspecial(antes, "Paes de Carvalho");
  teste("não-especial: regra não toca em nada",
    r.nota === null && JSON.stringify(r.dados) === JSON.stringify(antes));
}
{
  const antes = { lote: "10", avista: true, valorTotal: 20000 };
  const r = aplicarRegraEspecial(antes, "Mararu Ville");
  teste("especial à vista: fora da regra (decisão dele na hora)",
    r.nota === null && Number(r.dados.valorTotal) === 20000);
}
{
  const uma = aplicarRegraEspecial(
    { lote: "10", entrada: 500, valorTotal: 30500, numeroParcelas: 120 },
    "Mararu Ville"
  );
  const duas = aplicarRegraEspecial(uma.dados, "Mararu Ville");
  teste("especial é idempotente (nota não se repete)",
    duas.nota === null && Number(duas.dados.entrada) === 600);
}
{
  const base = {
    nome: "FULANO", rg: "1234567", cpf: "529.982.247-25",
    estadoCivil: "Solteiro", nascimento: "1990-01-01",
    endereco: "Rua A", numero: "10", bairro: "Centro", cep: "68000000",
    telefone1: "93999999999", lote: "10", quadra: "5",
    empreendimento: "Mararu Ville", dataVencimento: "2027-01-25",
    numeroParcelas: 120,
  };
  const faltamEsp = calcularFaltantes(base, "resolvido", false, true).map((f) => f.chave);
  teste("especial: total e entrada NÃO são exigidos; 1 telefone basta",
    !faltamEsp.includes("valorTotal") && !faltamEsp.includes("entrada") &&
    !faltamEsp.includes("contato") && !faltamEsp.includes("plano"),
    faltamEsp.join(","));
  const faltamNormal = calcularFaltantes(base, "resolvido", false, false).map((f) => f.chave);
  teste("sem a regra: os mesmos dados cobrariam total e entrada",
    faltamNormal.includes("valorTotal") && faltamNormal.includes("entrada"),
    faltamNormal.join(","));
  const faltamPlano = calcularFaltantes(
    { ...base, numeroParcelas: 100 }, "resolvido", false, true
  ).map((f) => f.chave);
  teste("especial: plano fora de 36/120/180 continua faltando",
    faltamPlano.includes("plano"), faltamPlano.join(","));
  const faltamCpf = calcularFaltantes({ ...base, cpf: "" }, "resolvido", false, true)
    .map((f) => f.chave);
  teste("aceitação do plugin: sem CPF, o CPF é pedido (nunca presumido)",
    faltamCpf.includes("cpf"), faltamCpf.join(","));
}

// ═══════════ ITEM 1 — PROMPTS DO GEMINI (estrutural) ═══════════
{
  const i = servidor.indexOf("/api/gemini/extract-sale");
  const seg = servidor.slice(i, i + 6000);
  teste("prompt extract-sale: campos completos + regras",
    seg.includes('"empreendimento"') && seg.includes('"lotesExtras"') &&
    seg.includes('"gruposQuadras"') && seg.includes('"avista"') &&
    seg.includes("NUNCA invente") && seg.includes("valorEntrada + quantidadeParcelas") &&
    seg.includes("600 por lote"), seg.slice(0, 200));
}
{
  const i = servidor.indexOf("/api/gemini/smart-paste");
  const seg = servidor.slice(i, i + 9000);
  teste("prompt smart-paste: campos completos + regras",
    seg.includes('"lotesExtras"') && seg.includes('"gruposQuadras"') &&
    seg.includes('"vendedor"') && seg.includes('"orgaoEmissor"') &&
    seg.includes("FÓRMULA DO TOTAL") && seg.includes("600 por lote"), seg.slice(0, 200));
}
{
  const i = servidor.indexOf("/api/gemini/extract-files");
  const seg = servidor.slice(i, i + 6000);
  teste("prompt extract-files: OCR só do legível + campos completos",
    seg.includes('"empreendimento"') && seg.includes('"gruposQuadras"') &&
    seg.includes("LEGÍVEL") && seg.includes("NUNCA estime"), seg.slice(0, 200));
}

// ═══════════ ITEM 5b — LOGS COM DADO PESSOAL FORA ═══════════
teste("geminiService: nenhum console.log da resposta da IA",
  !/console\.log\(['"]Gemini/.test(gemini));
teste("App: fora o console.log da resposta do smart-paste",
  !app.includes('console.log("Gemini retornou:"'));

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
