// ─────────────────────────────────────────────────────────────────────────────
// Teste do DESENHO DO SELO DE DIVERGÊNCIA na aba Empreendimentos
// (rodada 27/12/2026, desenho aprovado pelo Rafael na prévia v2):
// a bolinha do lote com venda confirmada que o mapa oficial leu
// azul desenha preenchimento AZUL, borda VERMELHA grossa e o
// selo "?" na cor de quem vendeu — mas o STATUS segue vendido
// (contagem e proteção do site leem o status, não o desenho).
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/divergenciaMapa.test.ts
//
// Sem DOM neste projeto: o teste lê a estrutura das fontes, no
// mesmo estilo dos demais testes de organização de tela.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");
const viewer = readFileSync(join(aqui, "..", "components", "MapaLeafletViewer.tsx"), "utf8");
const cores = readFileSync(join(aqui, "coresCorretor.ts"), "utf8");

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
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

// ── 1) A cor de exibição do dono é PRETA ────────────────────
ok(
  cores.includes('COR_EXIBICAO_DONO = "#111827"') && cores.includes("corDeExibicaoDoCorretor"),
  "1. coresCorretor: a exibição do dono é PRETA (#111827) e o tradutor de cor existe"
);
ok(
  cores.includes('COR_DO_DONO = "#6b7280"'),
  "1. o cinza segue só como chave de identidade do dono (não é a cor do selo)"
);

// ── 2) O ponto Leaflet da aba carrega a divergência ─────────
const pontosLeaflet = entre(app, "const pontosLeaflet: PontoMapaLeaflet[]", "if (!cacheLeaflet || cacheLeaflet.pontos !== pontosLeaflet)");
ok(pontosLeaflet.length > 0, "2. bloco dos pontos Leaflet localizado no App");
ok(
  pontosLeaflet.includes('divergencia?.tipo === "mapa_azul_venda_confirmada"') &&
    pontosLeaflet.includes("isVendido &&"),
  "2. a divergência só é lida de lote VENDIDO (marca órfã em lote livre não desenha)"
);
ok(
  /fill: divergencia\s*\?\s*coresTabela\.disponivel/.test(pontosLeaflet),
  "2. com divergência, o preenchimento passado ao desenho é o AZUL de disponível"
);
ok(
  pontosLeaflet.includes("anel: coresTabela.indisponivel"),
  "2. o anel usa o VERMELHO de vendido da tabela de cores do empreendimento"
);

// ── 3) O viewer desenha anel grosso + selo "?" ──────────────
ok(
  viewer.includes("divergencia?: { cor: string; anel: string }"),
  "3. PontoMapaLeaflet declara a divergência (cor do selo + cor do anel)"
);
ok(
  viewer.includes("p.divergencia.anel") && viewer.includes("raioUnidades * 0.95") && viewer.includes("raioUnidades * 0.45"),
  "3. o desenho é anel vermelho grosso (0,95R) com centro azul (0,45R): borda de 25% do diâmetro"
);
ok(
  viewer.includes("selo-divergencia-icone") && viewer.includes('{ texto: "?", cor: p.divergencia.cor }') && viewer.includes("background:${selo.cor}") && viewer.includes("${selo.texto}</div>"),
  "3. o selo é um marcador com \"?\" na cor de quem vendeu, por cima do canvas"
);
ok(
  viewer.includes('map.on("zoomend", refazer)'),
  "3. o selo é refeito a cada zoom (o tamanho dele é em px de tela)"
);

// ── 4) O motor legado (mapa e tela cheia) tem o mesmo desenho ──
ok(
  app.includes("divergenciaLegado") && app.includes("divergenciaFS"),
  "4. o motor legado (mapa + tela cheia) também desenha o selo"
);
ok(
  (app.match(/mapa_azul_venda_confirmada/g) || []).length >= 3,
  "4. os três caminhos de desenho leem a mesma marca (Leaflet, legado, tela cheia)"
);

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes do desenho do selo passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
