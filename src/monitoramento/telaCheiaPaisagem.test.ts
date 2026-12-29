// Testes da TELA CHEIA GIRADA PRA PAISAGEM no mapa do Monitoramento
// (pedido do Rafael, 29/12/2026: "quando eu clicar no mapa abrir
// tela cheia ele deve rotacionar e ficar em paisagem" — prévia
// aprovada por ele). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/telaCheiaPaisagem.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a ORGANIZAÇÃO
// da tela lendo a estrutura dos componentes (a matemática da
// conversão em si é testada em src/lib/rotacaoMapa.test.ts, e o
// comportamento dos gestos sob rotação é provado no navegador):
//   · com o aparelho em RETRATO e a tela cheia ligada, a camada
//     gira 90° por CSS (rotate(90deg)) com o tamanho trocado
//     (largura = altura da tela, altura = largura da tela);
//   · virando o aparelho pra paisagem, o giro some (a vista
//     acompanha, sem dupla rotação);
//   · o MapaToque sabe do giro (prop girado) e TODOS os caminhos de
//     coordenada dele passam pela conversão de lib/rotacaoMapa —
//     nenhum clientX/clientY cru nem retângulo girado nas contas.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const mapa = readFileSync(join(aqui, "MapaToque.tsx"), "utf8");
const lib = readFileSync(join(aqui, "../lib/rotacaoMapa.ts"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

// ── 1) O giro na camada (CentralMonitoramento) ──────────────────
ok(tela.includes("const [retrato, setRetrato] = useState"), "1. a tela acompanha se o aparelho está em retrato");
ok(tela.includes('window.addEventListener("resize", conferir)') && tela.includes('window.addEventListener("orientationchange", conferir)'), "1. resize e orientationchange atualizam o retrato (virar o aparelho desfaz o giro)");
ok(tela.includes("const girar = telaCheia && retrato;"), "1. gira só com tela cheia ligada E aparelho em retrato");
const camada = entre(tela, '<div className={telaCheia ? "fixed inset-0', "<details");
ok(camada.includes('rotate(90deg)'), "1. a camada gira 90° por CSS");
ok(camada.includes('width: "100dvh"') && camada.includes('height: "100dvw"'), "1. girada, a camada troca largura por altura da tela (deitada de ponta a ponta)");
ok(camada.includes('transform: "translate(-50%, -50%) rotate(90deg)"'), "1. o giro é em volta do centro da tela");
ok(camada.includes('"fixed inset-0 z-[99999] bg-slate-100 flex flex-col'), "1. sem giro, a camada é a mesma de antes (PR #22 intacto)");
ok(tela.includes("girado={girar}"), "1. o mapa é avisado do giro (prop girado)");

// ── 2) O mapa sob o giro (MapaToque) ────────────────────────────
ok(mapa.includes("girado?: boolean;"), "2. o MapaToque aceita a prop girado");
ok(mapa.includes('import { pontoDaVisao, tamanhoDaVisao, type CaixaTela } from "../lib/rotacaoMapa";'), "2. a conversão vem de lib/rotacaoMapa");
ok(mapa.includes("giradoRef.current = !!girado;"), "2. o giro mora num ref pros gestos (sem religar os ouvintes)");
ok(mapa.includes("const pl = pontoLocal(e.clientX, e.clientY);"), "2. descer o dedo converte o ponto pro espaço local");
ok(mapa.includes("P.set(e.pointerId, [pl.x, pl.y]);"), "2. o ponto guardado do gesto é o LOCAL (arrasto e pinça nascem certos)");
ok(mapa.includes("const mx = (o[0] + w[0]) / 2, my = (o[1] + w[1]) / 2;"), "2. o meio da pinça sai dos pontos locais (sem subtrair a caixa girada)");
ok(!mapa.includes("const c = B.getBoundingClientRect(), n:"), "2. nenhum caminho de gesto usa o retângulo cru da caixa girada");
ok(mapa.includes("const x = s.x + pl.x / s.e, y = s.y + pl.y / s.e;"), "2. o toque de escolha usa o ponto local convertido");
ok(lib.includes("export function pontoDaVisao") && lib.includes("export function tamanhoDaVisao"), "2. a lib exporta a conversão de ponto e de tamanho");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
