// Testes do ÚLTIMO MAPA DO MAPA POR CORRETOR (pedido do Rafael,
// 31/12/2026): o seletor abria sempre no primeiro mapa da lista
// (o de mais lotes na Central); ele quer que abra no ÚLTIMO
// empreendimento que ele olhou, inclusive fechando e reabrindo
// o app.
//
// 1) A memória (ultimoMapa.ts): gravar ao trocar, ler ao abrir —
//    o ciclo inteiro abrir → trocar → fechar/reabrir → abrir no
//    último, simulado com o localStorage em memória e a MESMA
//    regra de resolução do componente (find(...) || devs[0]).
// 2) A fiação (estrutural, no padrão dos testes vizinhos): o
//    estado do MapaCorretor nasce da memória, o seletor grava ao
//    trocar, o fallback pro primeiro continua o de sempre e a
//    lista/ordem do seletor e os demais controles não mudaram.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/ultimoMapa.test.ts
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { apagarUltimoMapa, gravarUltimoMapa, pegarUltimoMapa } from "./ultimoMapa.js";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  console.log((cond ? "✓ " : "✗ FALHOU: ") + nome);
  if (!cond) falhas++;
}

// ── A memória, com o localStorage em memória ───────────────────
const m = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, v),
  removeItem: (k: string) => void m.delete(k),
};

// A lista do seletor, na ordem que o componente monta (devs) —
// e a resolução do mapa atual, copiada da linha do componente:
//   const atual = devs.find((x) => x.id === id) || devs[0];
const devs = [{ id: "mararu2" }, { id: "paes2" }, { id: "paes3" }];
const atualDe = (estado: string, lista = devs) => lista.find((x) => x.id === estado) || lista[0];
// "Abrir a Central" = montar o MapaCorretor = o estado nasce da memória.
const abrir = (usuario: string, lista = devs) => atualDe(pegarUltimoMapa(usuario), lista);

// ── 1) O ciclo completo ────────────────────────────────────────
ok(pegarUltimoMapa("u1") === "", "1. sem memória, a leitura é vazia");
ok(abrir("u1").id === "mararu2", "1. primeira abertura: o primeiro da lista (comportamento de hoje)");
gravarUltimoMapa("u1", "paes3"); // ele trocou no seletor
ok(abrir("u1").id === "paes3", "1. fechou e reabriu: abre no ÚLTIMO olhado (paes3)");
gravarUltimoMapa("u1", "paes2"); // trocou de novo
ok(abrir("u1").id === "paes2", "1. trocou de novo: a memória acompanha a última troca");
ok(abrir("u1", devs.filter((x) => x.id !== "paes2")).id === "mararu2", "1. o lembrado sumiu da lista: cai no primeiro, sem quebrar");

// ── 2) Por usuário e robustez ──────────────────────────────────
ok(pegarUltimoMapa("u2") === "" && abrir("u2").id === "mararu2", "2. outro usuário no mesmo aparelho não herda a escolha");
gravarUltimoMapa("", "paes3"); ok(pegarUltimoMapa("u1") === "paes2", "2. sem usuário não grava (não suja a memória de ninguém)");
gravarUltimoMapa("u1", ""); ok(pegarUltimoMapa("u1") === "paes2", "2. id vazio não grava");
m.set("monitoramento-ultimo-mapa-v1", "{quebrado"); ok(pegarUltimoMapa("u1") === "", "2. guardado ilegível: leitura vazia, abre no primeiro");
m.set("monitoramento-ultimo-mapa-v1", JSON.stringify({ u: "u1", id: 42 })); ok(pegarUltimoMapa("u1") === "", "2. guardado com tipo errado: leitura vazia");
gravarUltimoMapa("u1", "paes3"); apagarUltimoMapa(); ok(pegarUltimoMapa("u1") === "" && m.size === 0, "2. sair da conta apaga a escolha");

// ── 3) A fiação no componente (estrutural) ─────────────────────
const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const main = readFileSync(join(aqui, "../main.tsx"), "utf8");
const entre = (s: string, a: string, b: string) => { const i = s.indexOf(a); if (i < 0) return ""; const j = s.indexOf(b, i + a.length); return j < 0 ? s.slice(i) : s.slice(i, j); };
const mc = entre(tela, "function MapaCorretor(", "\n}\n/** Diz quem vendeu");

ok(mc.includes("const [id, setId] = useState(() => pegarUltimoMapa(usuario));"), "3. o estado do mapa nasce com o último olhado deste usuário");
ok(mc.includes("gravarUltimoMapa(usuario, e.target.value); setId(e.target.value);"), "3. trocar no seletor grava a escolha ANTES de trocar o estado");
ok(mc.includes("const atual = devs.find((x) => x.id === id) || devs[0];"), "3. o fallback pro primeiro da lista continua o de sempre");
ok(mc.includes("{porNome(devs).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}"), "3. a lista do seletor é SEMPRE alfabética (regra dele, 02/01/2027): o PDF mais recente não muda a ordem");
ok(mc.includes("escolheuRef") && mc.includes("pegarUltimoMapa(usuario)"), "3. se a memória chega depois da montagem, o último mapa visto é aplicado sem atropelar a escolha dele");
ok(mc.includes("<CampoPeriodo per={per}") && mc.includes('nome="Mostrar reservas vencidas"') && mc.includes("setListaC((v) => !v)"), "3. os demais controles da linha (período, Filtros, vencidas) não mudaram");
ok(tela.includes("usuario={usuario}") && mc.includes("usuario: string"), "3. o usuário do token chega ao MapaCorretor");
ok(main.includes("apagarUltimoMapa();"), "3. sair da conta (clearAuthToken) apaga a escolha junto da cópia da tela");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO CERTO");
process.exit(falhas ? 1 : 0);
