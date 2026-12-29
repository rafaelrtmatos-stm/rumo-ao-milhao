// Testes da ORDEM DOS BLOCOS do Painel do Monitoramento
// (pedido do Rafael, 29/12/2026): ele organiza a própria aba —
// o que vem primeiro, subir e descer — pela engrenagem, que abre
// as Configurações DESTA aba; a ordem é dele, salva no servidor
// por usuário. Rodar:
//   ./node_modules/.bin/tsx src/monitoramento/ordemBlocos.test.ts
//
// Cobre: (1) as contas puras (ordenarBlocos/moverBloco);
// (2) a estrutura das telas (a Central renderiza na ordem salva,
// a Configuração tem o cartão com as setas salvando, o App liga a
// engrenagem do Monitoramento ao evento da aba).

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { BLOCOS_MONITORAMENTO, ORDEM_PADRAO_BLOCOS, moverBloco, ordenarBlocos } from "./ordemBlocos";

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
ok(central.includes('window.addEventListener("monitoramento-config"') && central.includes('setAba("config")'),
  "13. a Central ouve o evento da engrenagem e abre a Configuração da aba");
ok(app.includes('section === "monitoramento" && isAdmin ? () => window.dispatchEvent(new Event("monitoramento-config"))'),
  "14. no Monitoramento (admin), a engrenagem do topo dispara o evento da aba");
ok(app.includes('setSection("config")'),
  "15. fora do Monitoramento, a engrenagem segue pras Configurações gerais");
ok(config.includes('titulo="Ordem dos blocos do Painel"') && config.includes("OrdemDosBlocos"),
  "16. a Configuração do Monitoramento tem o cartão da ordem dos blocos");
ok(config.includes("salvar({ ordemBlocos })") && config.includes("moverBloco(ordem, id, -1)") && config.includes("moverBloco(ordem, id, 1)"),
  "17. as setas sobem/descem e cada toque salva a ordem na hora");
ok(config.includes("Subir ${b.rotulo}") || config.includes("`Subir ${b.rotulo}`"),
  "18. cada seta tem nome acessível com o nome do bloco");

console.log(`\n${total - falhas}/${total} passaram`);
if (falhas) process.exit(1);
