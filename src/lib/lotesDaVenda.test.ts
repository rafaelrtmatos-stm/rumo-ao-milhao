// ─────────────────────────────────────────────────────────────────────────────
// Teste dos LOTES DA VENDA — campo principal + "lotes adicionais"
// (correção aprovada pelo Rafael, 29/12/2026).
//
// O buraco: o salvamento da Nova Venda lia SÓ o campo principal
// (Quadra/Lote) e ignorava os grupos de lotes adicionais — eles só
// apareciam na tela e no recibo. Caso real: venda da Lilian
// (Q11, 29/12/2026), valor de 2 lotes e registro de 1: o L16
// (principal) gravou e virou; o L17 (adicional) ficou de fora.
//
// Provas aqui:
//  1. A conta pura montarParesDaVenda junta principal + adicionais
//     (mesma quadra, outra quadra, extras do Cadastro Colado),
//     ignora grupo vazio e não repete lote.
//  2. Lote único e multi-lote SÓ do campo principal saem idênticos
//     ao comportamento de antes (parseQuadrasLotesInput puro).
//  3. A composição de ponta a ponta: um registro por par, cada um
//     passando pelo registrarVendaComLote do servidor — TODAS as
//     bolinhas viram (principal e adicionais).
//  4. Estrutura das fontes: o handleSubmit usa a montagem completa;
//     o prefill carrega os grupos; o Monitoramento manda as outras
//     quadras como extras (não descarta mais).
//
// Rodar: ./node_modules/.bin/tsx src/lib/lotesDaVenda.test.ts
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { montarParesDaVenda, parseLotesInput, parseQuadrasLotesInput } from "./lotesDaVenda";
import { registrarVendaComLote } from "../../server/vendaComLote.js";
import { situacaoDoLote } from "../../server/edicaoVenda.js";

let falhas = 0;
const t = (nome: string, cond: boolean) => { console.log((cond ? "ok   " : "FALHA ") + nome); if (!cond) falhas++; };
const eq = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const aqui = dirname(fileURLToPath(import.meta.url));
const fonte = (rel: string) => readFileSync(join(aqui, rel), "utf8");

// ── 1. A conta pura ─────────────────────────────────────────────
t("parseLotesInput: vírgula, ponto-e-vírgula e 'e'",
  eq(parseLotesInput("9,8"), ["9", "8"]) && eq(parseLotesInput("9;8"), ["9", "8"]) && eq(parseLotesInput("9 e 8"), ["9", "8"]));
t("parseQuadrasLotesInput: quadra única vale pra todos os lotes",
  eq(parseQuadrasLotesInput("11", "16, 17"), [{ quadra: "11", lote: "16" }, { quadra: "11", lote: "17" }]));
t("parseQuadrasLotesInput: associação por ordem (A,B com 9,8)",
  eq(parseQuadrasLotesInput("A, B", "9, 8"), [{ quadra: "A", lote: "9" }, { quadra: "B", lote: "8" }]));

t("lote único, sem adicionais: 1 par (idêntico a antes)",
  eq(montarParesDaVenda("11", "16", []), [{ quadra: "11", lote: "16" }]));
t("multi-lote só do campo principal: idêntico a antes",
  eq(montarParesDaVenda("11", "16, 17", []), parseQuadrasLotesInput("11", "16, 17")));
t("CASO LILIAN: principal Q11 L16 + adicional Q11 L17 → os dois pares",
  eq(montarParesDaVenda("11", "16", [{ quadra: "11", lotes: "17" }]),
    [{ quadra: "11", lote: "16" }, { quadra: "11", lote: "17" }]));
t("adicional de OUTRA quadra entra inteiro (seleção multi-quadra)",
  eq(montarParesDaVenda("11", "16", [{ quadra: "12", lotes: "3, 7" }]),
    [{ quadra: "11", lote: "16" }, { quadra: "12", lote: "3" }, { quadra: "12", lote: "7" }]));
t("Cadastro Colado: extras da mesma quadra viram grupo e completam",
  eq(montarParesDaVenda("5", "10", [{ quadra: "5", lotes: "11, 12" }, { quadra: "6", lotes: "1" }]),
    [{ quadra: "5", lote: "10" }, { quadra: "5", lote: "11" }, { quadra: "5", lote: "12" }, { quadra: "6", lote: "1" }]));
t("grupo vazio (sem quadra ou sem lotes) é ignorado",
  eq(montarParesDaVenda("11", "16", [{ quadra: "", lotes: "17" }, { quadra: "12", lotes: "" }, { quadra: "", lotes: "" }]),
    [{ quadra: "11", lote: "16" }]));
t("lote repetido no principal e no adicional entra UMA vez",
  eq(montarParesDaVenda("11", "16", [{ quadra: "11", lotes: "16, 17" }]),
    [{ quadra: "11", lote: "16" }, { quadra: "11", lote: "17" }]));
t("sem principal, adicional sozinho monta os pares dele",
  eq(montarParesDaVenda("", "", [{ quadra: "12", lotes: "3" }]), [{ quadra: "12", lote: "3" }]));
t("tudo vazio: nenhum par (o formulário pede quadra e lote, como antes)",
  eq(montarParesDaVenda("", "", []), []));

// ── 2. Ponta a ponta: um registro por par, TODAS as bolinhas viram ──
// Espelha o caminho real: salvarTodosOsLotes grava uma venda por
// par e o servidor (registrarVendaComLote) vira a bolinha de cada
// registro. O dev sintético tem as quadras 11 e 12 do "Paes".
const agora = "2026-12-29T19:00:00.000Z";
const devPaes = () => ({
  id: "P", nome: "Paes", totalLotes: 5, lotesDisponiveis: 5, lotesVendidos: 0, lotesReservados: 0,
  quadras: "11,12", lotesPorQuadra: { "11": "15,16,17", "12": "3,7" }, lotesInfo: {} as any,
  mapaPontos: [
    { quadra: "11", lote: "15", status: "disponivel", xPercent: 1 },
    { quadra: "11", lote: "16", status: "disponivel", xPercent: 1 },
    { quadra: "11", lote: "17", status: "reservado", xPercent: 1 },
    { quadra: "12", lote: "3", status: "disponivel", xPercent: 1 },
    { quadra: "12", lote: "7", status: "disponivel", xPercent: 1 },
  ],
});
const salvarComoFormulario = (pares: { quadra: string; lote: string }[]) => {
  let dev: any = devPaes();
  const vendas: any[] = [];
  for (const [i, p] of pares.entries()) {
    const venda = { id: `V${i}`, empreendimentoId: "P", quadra: p.quadra, numeroLote: p.lote, clienteNome: "LILIAN", status: "pendente" };
    const r: any = registrarVendaComLote({ venda, dev, vendas, agora });
    if (!r.ok) return { ok: false, dev, vendas, erro: r.erro };
    vendas.push(venda);
    if (r.dev) dev = r.dev;
  }
  return { ok: true, dev, vendas, erro: "" };
};

{
  // O caso da Lilian corrigido: principal 16 + adicional 17.
  const pares = montarParesDaVenda("11", "16", [{ quadra: "11", lotes: "17" }]);
  const r = salvarComoFormulario(pares);
  t("Lilian: grava os DOIS registros e vira as DUAS bolinhas (16 e 17)",
    r.ok && r.vendas.length === 2 &&
    situacaoDoLote(r.dev, "11", "16") === "indisponivel" &&
    situacaoDoLote(r.dev, "11", "17") === "indisponivel" &&
    situacaoDoLote(r.dev, "11", "15") === "disponivel");
}
{
  // Seleção multi-quadra (Ver Mapa/Monitoramento): principal Q11
  // + extras Q12 — tudo grava, tudo vira.
  const pares = montarParesDaVenda("11", "16", [{ quadra: "12", lotes: "3, 7" }]);
  const r = salvarComoFormulario(pares);
  t("multi-quadra: principal + extras gravam e viram (11/16, 12/3, 12/7)",
    r.ok && r.vendas.length === 3 &&
    situacaoDoLote(r.dev, "11", "16") === "indisponivel" &&
    situacaoDoLote(r.dev, "12", "3") === "indisponivel" &&
    situacaoDoLote(r.dev, "12", "7") === "indisponivel");
}
{
  // Lote único: um registro, uma bolinha — comportamento de sempre.
  const pares = montarParesDaVenda("12", "3", []);
  const r = salvarComoFormulario(pares);
  t("lote único: um registro, uma bolinha virada, resto intacto",
    r.ok && r.vendas.length === 1 &&
    situacaoDoLote(r.dev, "12", "3") === "indisponivel" &&
    situacaoDoLote(r.dev, "11", "16") === "disponivel");
}

// ── 3. Estrutura das fontes ─────────────────────────────────────
const app = fonte("../App.tsx");
const central = fonte("../monitoramento/CentralMonitoramento.tsx");

// O handleSubmit da VENDA é o do VendasSection (o último do arquivo;
// há outro, de outro componente, antes dele).
const inicioSubmit = app.lastIndexOf("const handleSubmit = (e: React.FormEvent)");
const submit = app.slice(inicioSubmit, inicioSubmit + 9000);
t("handleSubmit monta os pares com montarParesDaVenda (principal + lotesAdicionais)",
  /montarParesDaVenda\(\s*String\(saleData\.quadra/.test(submit) && /lotesAdicionais\s*\)/.test(submit));
t("handleSubmit NÃO usa mais parseQuadrasLotesInput direto (só o campo principal)",
  !/const pares = parseQuadrasLotesInput/.test(submit));
t("App.tsx não define mais parseLotesInput/parseQuadrasLotesInput locais (moram na lib)",
  !/function parseQuadrasLotesInput/.test(app) && !/function parseLotesInput/.test(app));
t("prefill carrega initialSaleData.lotesAdicionais no estado (setLotesAdicionais)",
  /initialSaleData as any\)\.lotesAdicionais/.test(app) && /setLotesAdicionais\(/.test(app.slice(app.indexOf("initialSaleData as any).lotesAdicionais") - 400, app.indexOf("initialSaleData as any).lotesAdicionais") + 700)));
t("cadastrarVendaDoMapa repassa extras como lotesAdicionais pro formulário",
  /cadastrarVendaDoMapa = \(empreendimentoId: string, quadra: string, lotes: string\[\], extras\?/.test(app) &&
  /lotesAdicionais: extras/.test(app));
t("Monitoramento: iniciarVendaSel monta extras das quadras não-principais e passa no 4º argumento",
  /const extras = grupos/.test(central) && /extras\.length \? extras : undefined\)/.test(central));
t("Monitoramento: tipo do onCadastrarVenda aceita extras (Central e MapaCorretor)",
  (central.match(/extras\?: \{ quadra: string; lotes: string \}\[\]/g) || []).length >= 2);

if (falhas) process.exit(1);
console.log("\nTODOS OS TESTES PASSARAM");
