// Testes da ORDEM DOS BLOCOS do Painel do Monitoramento
// (pedido do Rafael, 29/12/2026): ele organiza a própria aba —
// o que vem primeiro, subir e descer — pela engrenagem, que abre
// as Configurações DESTA aba; a ordem é dele, salva no servidor
// por usuário. Rodar:
//   ./node_modules/.bin/tsx src/monitoramento/ordemBlocos.test.ts
//
// Cobre: (1) as contas puras (ordenarBlocos/moverBloco/mesmaOrdem);
// (2) a estrutura das telas (a Central renderiza na ordem salva,
// a Configuração tem o cartão da ordem, o App liga a engrenagem
// do Monitoramento ao evento da aba); (3) o ajuste do OK
// (29/12/2026 18:04): as setas mexem só no rascunho local e nada
// grava sem o OK — simulado com as contas puras no contrato do
// componente, e o OK grava a ordem inteira de uma vez.

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { BLOCOS_MONITORAMENTO, ORDEM_PADRAO_BLOCOS, mesmaOrdem, moverBloco, ordenarBlocos } from "./ordemBlocos";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── 1) As contas puras ────────────────────────────────────────
ok(igual(ORDEM_PADRAO_BLOCOS, ["vencendo", "ranking", "horarios", "precisa", "mapa", "mapas", "grupos"]),
  "1. ordem padrão = a ordem em que a tela sempre abriu");
ok(igual(BLOCOS_MONITORAMENTO.map((b) => b.id), ORDEM_PADRAO_BLOCOS),
  "2. todo bloco da lista tem id na ordem padrão");
ok(igual(ordenarBlocos(null), ORDEM_PADRAO_BLOCOS) && igual(ordenarBlocos(undefined), ORDEM_PADRAO_BLOCOS) && igual(ordenarBlocos([]), ORDEM_PADRAO_BLOCOS),
  "3. sem ordem salva, vale a padrão inteira");
ok(igual(ordenarBlocos(["mapa", "ranking"]),
  ["mapa", "ranking", "vencendo", "horarios", "precisa", "mapas", "grupos"]),
  "4. ordem salva manda; quem falta entra no fim, na ordem padrão");
ok(igual(ordenarBlocos(["grupos", "mapa", "horarios", "precisa", "ranking", "vencendo", "mapas"]),
  ["grupos", "mapa", "horarios", "precisa", "ranking", "vencendo", "mapas"]),
  "5. ordem salva completa é respeitada ao pé da letra");
ok(igual(ordenarBlocos(["mapa", "mapa", "xyz", "ranking", 7 as any, ""]),
  ["mapa", "ranking", "vencendo", "horarios", "precisa", "mapas", "grupos"]),
  "6. repetido, desconhecido e lixo são descartados");
ok(igual(moverBloco(ORDEM_PADRAO_BLOCOS, "mapa", -1),
  ["vencendo", "ranking", "horarios", "mapa", "precisa", "mapas", "grupos"]),
  "7. subir troca com o de cima");
ok(igual(moverBloco(ORDEM_PADRAO_BLOCOS, "mapa", 1),
  ["vencendo", "ranking", "horarios", "precisa", "mapas", "mapa", "grupos"]),
  "8. descer troca com o de baixo");
ok(igual(moverBloco(ORDEM_PADRAO_BLOCOS, "vencendo", -1), ORDEM_PADRAO_BLOCOS)
  && igual(moverBloco(ORDEM_PADRAO_BLOCOS, "grupos", 1), ORDEM_PADRAO_BLOCOS)
  && igual(moverBloco(ORDEM_PADRAO_BLOCOS, "nada", 1), ORDEM_PADRAO_BLOCOS),
  "9. nas pontas (e com id fora da lista) a ordem não muda");
{ // Sobe o Mapa por corretor até o topo, um toque por vez.
  let o = ordenarBlocos(null);
  o = moverBloco(o, "mapa", -1); o = moverBloco(o, "mapa", -1); o = moverBloco(o, "mapa", -1); o = moverBloco(o, "mapa", -1);
  ok(o[0] === "mapa" && o.length === ORDEM_PADRAO_BLOCOS.length && igual([...o].sort(), [...ORDEM_PADRAO_BLOCOS].sort()),
    "10. subir várias vezes leva ao topo sem perder nem repetir bloco");
}

// ── 2) A estrutura das telas ──────────────────────────────────
const aqui = dirname(fileURLToPath(import.meta.url));
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const config = readFileSync(join(aqui, "ConfigMonitoramento.tsx"), "utf8");
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

ok(central.includes("ordenarBlocos(d.ordemBlocos).map("),
  "11. a Central renderiza os blocos na ordem salva do payload");
for (const id of ORDEM_PADRAO_BLOCOS) {
  ok(new RegExp(`\\b${id}: .*<(Vencendo|Ranking|Horarios|Precisa|MapaCorretor|Mapas|Grupos)\\b`).test(central),
    `12. o bloco "${id}" está no mapa de blocos da Central`);
}
ok(central.includes('window.addEventListener("monitoramento-config"') && central.includes('setConfigAberta(true)'),
  "13. a Central ouve o evento da engrenagem e abre a Configuração da seção (sem abas desde 30/12/2026)");
ok(app.includes('section === "monitoramento" && isAdmin ? () => window.dispatchEvent(new Event("monitoramento-config"))'),
  "14. no Monitoramento (admin), a engrenagem do topo dispara o evento da aba");
ok(app.includes('setSection("config")'),
  "15. fora do Monitoramento, a engrenagem segue pras Configurações gerais");
ok(config.includes('titulo="Ordem dos blocos do Painel"') && config.includes("OrdemDosBlocos"),
  "16. a Configuração do Monitoramento tem o cartão da ordem dos blocos");
ok(config.includes("setRascunho(moverBloco(ordem, id, dir))") && config.includes("mover(id, -1)") && config.includes("mover(id, 1)") && !config.includes("onSalvar(moverBloco") && !config.includes("onSalvarOrdem(moverBloco"),
  "17. as setas sobem/descem só o rascunho local — nenhum toque chama a gravação");
ok(config.includes("Subir ${b.rotulo}") || config.includes("`Subir ${b.rotulo}`"),
  "18. cada seta tem nome acessível com o nome do bloco");
ok(config.includes("OK — salvar a ordem") && config.includes("onSalvarOrdem(ordem)") && config.includes('mandar("central/config", { ordemBlocos })'),
  "19. o OK do cartão grava a ordem inteira pela mesma rota de sempre (central/config)");
ok((config.match(/central\/config", \{ ordemBlocos \}/g) || []).length === 1,
  "20. a ordem dos blocos tem UMA gravação só no arquivo inteiro: a do OK");
ok(mesmaOrdem(["a", "b"], ["a", "b"]) && mesmaOrdem([], []) && !mesmaOrdem(["a", "b"], ["b", "a"]) && !mesmaOrdem(["a"], ["a", "b"]),
  "21. mesmaOrdem compara id a id, na posição (é ela que acende o OK)");

// ── 3) O ajuste do OK, simulado no contrato do componente ────
// O cartão guarda a ordem salva (a que o servidor devolve) e um
// rascunho local; seta mexe no rascunho; OK copia o rascunho pra
// gravação; sair sem OK joga o rascunho fora (o componente
// desmonta). A simulação usa as contas puras de verdade.
{ // Caso A — mexeu em vários blocos e saiu SEM dar OK.
  let gravada: string[] = ["mapa", "horarios"];
  let rascunho: string[] | null = null;
  const vigente = () => ordenarBlocos(gravada);
  const exibida = () => rascunho ?? vigente();
  const mover = (id: string, dir: -1 | 1) => { rascunho = moverBloco(exibida(), id, dir); };
  mover("mapa", 1); mover("mapa", 1); mover("grupos", -1); mover("ranking", 1);
  ok(!mesmaOrdem(exibida(), vigente()),
    "22. sem OK: a lista na tela muda na hora, a cada toque");
  ok(igual(gravada, ["mapa", "horarios"]),
    "23. sem OK: nada foi gravado — a ordem salva continua a mesma");
  rascunho = null; // sair do painel: o componente desmonta e o rascunho some
  ok(igual(exibida(), vigente()),
    "24. sem OK: ao reabrir, vale a ordem salva (o rascunho foi descartado)");
}
{ // Caso B — montou a ordem e deu OK.
  let gravada: string[] = ["mapa", "horarios"];
  let gravacoes = 0;
  let rascunho: string[] | null = null;
  const vigente = () => ordenarBlocos(gravada);
  const exibida = () => rascunho ?? vigente();
  const mover = (id: string, dir: -1 | 1) => { rascunho = moverBloco(exibida(), id, dir); };
  for (let i = 0; i < 6; i++) mover("grupos", -1);
  const darOk = () => { gravada = [...exibida()]; gravacoes++; rascunho = null; };
  darOk();
  ok(gravacoes === 1 && gravada[0] === "grupos" && igual(ordenarBlocos(gravada), gravada),
    "25. com OK: a ordem inteira grava numa escrita só e é ela que vale ao reabrir");
}

console.log(`\n${total - falhas}/${total} passaram`);
if (falhas) process.exit(1);
