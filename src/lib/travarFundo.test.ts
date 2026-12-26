import { podeRolar } from "./travarFundo";
const l = (scrollTop: number, scrollHeight = 500) => ({ scrollTop, clientHeight: 200, scrollHeight });
const casos: [string, boolean][] = [
  ["no meio rola para os dois lados", podeRolar(l(100), 5) && podeRolar(l(100), -5)],
  ["no começo não puxa a tela de trás", !podeRolar(l(0), 5) && podeRolar(l(0), -5)],
  ["no fim não empurra a tela de trás", !podeRolar(l(300), -5) && podeRolar(l(300), 5)],
  ["lista que cabe inteira não rola", !podeRolar(l(0, 200), -5)],
];
for (const [n, ok] of casos) console.log(ok ? "PASS" : "FAIL", n);
process.exit(casos.every(([, ok]) => ok) ? 0 : 1);
