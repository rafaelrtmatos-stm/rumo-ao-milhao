// ─────────────────────────────────────────────────────────────────────────────
// Teste do CORTE 3 do egress (23/12/2026): a diferença de impressões
// que decide o que baixar na sincronização delta (src/lib/syncDelta).
// Rodar com:  npx tsx syncDelta.test.ts
// Só funções puras + um localStorage falso em memória.
// ─────────────────────────────────────────────────────────────────────────────

// localStorage falso ANTES de importar o módulo testado
const memoria = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memoria.has(k) ? memoria.get(k)! : null),
  setItem: (k: string, v: string) => void memoria.set(k, String(v)),
  removeItem: (k: string) => void memoria.delete(k),
};

const {
  diferencaColecao,
  colecaoMudou,
  lerImpressoes,
  gravarImpressoes,
  limparImpressoes,
  impressoesVazias,
} = await import("./src/lib/syncDelta");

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

// ── diferença ────────────────────────────────────────────────────────────────
{
  const local = { a: "h1", b: "h2", c: "h3" };
  const remoto = { a: "h1", b: "hX", d: "h4" };
  const d = diferencaColecao(local, remoto);
  teste("diferença: alterado e novo entram em baixar", d.baixar.includes("b") && d.baixar.includes("d") && d.baixar.length === 2);
  teste("diferença: sumido entra em remover", d.remover.length === 1 && d.remover[0] === "c");
  teste("diferença: idêntico não baixa nem remove", diferencaColecao(local, local).baixar.length === 0 && diferencaColecao(local, local).remover.length === 0);
  teste("diferença: local vazio baixa tudo", diferencaColecao({}, remoto).baixar.length === 3);
  teste("colecaoMudou detecta mudança", colecaoMudou(local, remoto) === true);
  teste("colecaoMudou ignora igualdade", colecaoMudou(local, local) === false);
}

// ── armazenamento das impressões ─────────────────────────────────────────────
{
  limparImpressoes();
  const v = lerImpressoes();
  teste("sem nada guardado, impressões vazias", v.em === 0 && Object.keys(v.empreendimentos).length === 0 && v.configHash === null);
  const fp = { ...impressoesVazias(), empreendimentos: { e1: "h1" }, clientes: { c1: "h9" }, configHash: "cfg1", em: 12345 };
  gravarImpressoes(fp);
  const lido = lerImpressoes();
  teste("ida e volta das impressões", lido.empreendimentos.e1 === "h1" && lido.clientes.c1 === "h9" && lido.configHash === "cfg1" && lido.em === 12345);
  limparImpressoes();
  teste("limpar apaga as impressões", lerImpressoes().em === 0);
  memoria.set("rumo_sync_fp_v1", "{json quebrado");
  teste("json quebrado cai pra vazio sem explodir", lerImpressoes().em === 0);
  limparImpressoes();
}

console.log(`\n${total - falhas}/${total} testes passaram`);
if (falhas > 0) process.exit(1);
