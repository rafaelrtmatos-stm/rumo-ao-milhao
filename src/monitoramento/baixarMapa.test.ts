import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { ehPaisagem } from "./baixarMapa.js";
const casos: [number, number, boolean][] = [[6621, 1650, true], [1000, 1000, false], [2339, 3307, false], [1001, 1000, true]];
for (const [l, a, esperado] of casos) {
  if (ehPaisagem(l, a) !== esperado) { console.error("FALHOU", l, a); process.exit(1); }
  console.log("ok", l, a, esperado ? "paisagem" : "retrato");
}

// Desenho novo da FOLHA DO CLIENTE (forma "cliente"), aprovado pelo
// Rafael em 30/12/2026 sobre a prévia de
// ~/workspace/proactivity/previa-precos-e-mapa-imprimir-30dez/:
//   1. cabeçalho (título + "Atualizado em…") no CENTRO da página;
//   2. mapa o maior possível: margem mínima (~1,5% de cada lado),
//      ocupando ~97% da largura da folha;
//   3. barras de preço na largura exata do mapa, das bordas dele;
//   4. SEM a lista corrida de "Lotes livres" embaixo — a folha
//      termina nas barras e a contagem fica só na legenda do topo.
// Correção dele de 30/12/2026 20:41, no mesmo desenho:
//   5. título seco, só nome e etapa — sem o ": lotes disponíveis";
//   6. a legenda do topo (bolinhas + contagens) também no CENTRO
//      da página, junto do cabeçalho.
// Este teste guarda a ESTRUTURA; a prova visual é a folha gerada
// com os dados reais do Paes 3ª Etapa na frente desta mudança.
const fonte = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "baixarMapa.ts"), "utf8");
const guardas: [string, boolean][] = [
  ["cabeçalho do cliente centralizado (título)", fonte.includes("if (cliente) centro(p.titulo, y, 800, 25);")],
  ["título do cliente sem ': lotes disponíveis'", !fonte.includes(": lotes disponíveis")],
  ["cabeçalho do cliente centralizado (atualizado)", fonte.includes("if (cliente) centro(atualizado, y, 400, 12.5, \"#56616f\");")],
  ["legenda do cliente centralizada", fonte.includes("let X = (W - total) / 2;")],
  ["margem mínima do cliente (~1,5%)", fonte.includes("const MC = cliente ? Math.max(10, Math.round(W * 0.015)) : MARGEM;")],
  ["mapa dimensionado pela largura útil do cliente", fonte.includes("k = Math.min(LARG / (X1 - X0), cabe / (Y1 - Y0));")],
  ["barras na largura exata do mapa (cliente)", fonte.includes("const base = cliente ? MX : 27, total = cliente ? MW : CW;")],
  ["sem lista corrida de Lotes livres", !fonte.includes('t("Lotes livres"')],
  ["folha do cliente termina nas barras", fonte.includes("if (cliente) return;")],
  ["sem espaço guardado pra lista no cliente", fonte.includes('const lista = p.forma === "mapa" || cliente ? 0 : y - depoisDoMapa + 70;')],
  // Reservados como vendidos na folha do cliente (pedido dele, 02/01/2027).
  ["pedido aceita reservadoComoVendido", fonte.includes("reservadoComoVendido?: boolean")],
  ["grupo do cliente funde reservado em vendido com a opção", fonte.includes('p.reservadoComoVendido ? "vendido" : "reservado"')],
];
const tela = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "CentralMonitoramento.tsx"), "utf8");
guardas.push(
  ["a folha do cliente tem a opção Como vendidos/Como reservados", tela.includes("Reservados no mapa do cliente") && tela.includes("Como vendidos") && tela.includes("Como reservados")],
  ["a opção nasce ligada e chega ao baixarMapa", tela.includes("useState(true)") && tela.includes("reservadoComoVendido: resVend")],
);
for (const [nome, ok] of guardas) {
  if (!ok) { console.error("FALHOU", nome); process.exit(1); }
  console.log("ok", nome);
}
