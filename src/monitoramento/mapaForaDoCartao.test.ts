// Testes do MAPA FORA DO CARTÃO (correção do Rafael, 29/12/2026,
// print das 21:22 — DEPOIS do PR #53 já publicado e conferido):
// o Mapa por corretor continuava com o cartãozinho "ltimo PDF",
// o botão de expandir meio fora à esquerda e o zoom + meio fora
// à direita no iPhone dele, embora a produção já servisse o CSS
// novo (margens de -45px) e a medição em navegador mostrasse o
// mapa de 0 a 390px.
//
// DIAGNÓSTICO (medição pixel a pixel dos prints das 18:44 e das
// 21:22 + réplica da página inteira com o CSS de produção):
//   · o LAYOUT no iPhone dele já era o de largura total: o botão
//     de zoom − aparece exatamente em [284,328] dos 390px — onde
//     o desenho de tela cheia (right-2.5 sobre contêiner de
//     390px) o coloca — e o zoom + começa exatamente em 336px;
//   · mas a PINTURA de tudo (mapa, cartãozinho, botões) só
//     aparece entre 29 e 361px — EXATAMENTE a caixa de
//     preenchimento (padding box) do cartão do Mapa por corretor
//     (borda 28→362, menos 1px de borda de cada lado);
//   · o cartão (borda + raio + sombra) é o único ancestral com
//     essa caixa: no WebKit do iPhone ele recorta a pintura do
//     que sangra pra fora dele, mesmo com overflow visível — em
//     Chromium e no WebKit de mesa a mesma página pinta de borda
//     a borda, por isso a conferência "no ar" anterior (só
//     layout) não pegou.
// A CORREÇÃO é de estrutura, não de conta: o mapa virou bloco
// próprio na coluna do Monitoramento, FORA do cartão (as opções
// ficam no cartão; a linha de informação, o "Quem
// vendeu?", os lotes por data e o Baixar mapa vão pra uma
// continuação com a mesma cara de cartão — e a legenda, que
// aqui ainda ficava no cartão, mudou pra continuação no dia
// seguinte, 30/12/2026: ver legendaAbaixoDoMapa.test.ts). O sangramento vira
// só main + página (28px no celular) e o mapa não atravessa
// cartão nenhum. O aberto/fechado do cartão passou a ser
// controlado pelo MapaCorretor (mesma chave de localStorage),
// pra fechar o cartão escondendo o mapa e a continuação junto.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/mapaForaDoCartao.test.ts
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const pecas = readFileSync(join(aqui, "pecasCentral.tsx"), "utf8");
const css = readFileSync(join(aqui, "../index.css"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  console.log((cond ? "✓ " : "✗ FALHOU: ") + nome);
  if (!cond) falhas++;
}
const entre = (s: string, a: string, b: string) => { const i = s.indexOf(a); if (i < 0) return ""; const j = s.indexOf(b, i + a.length); return j < 0 ? s.slice(i) : s.slice(i, j); };
// O MapaCorretor inteiro (da assinatura ao fim da função).
const mc = entre(tela, "function MapaCorretor(", "\n}\n/** Diz quem vendeu");

// ── 1) O mapa está FORA do cartão das opções ────────────────────
const fechaCartao = mc.indexOf("</Cartao>");
const abreMapa = mc.indexOf("mapa-borda-a-borda");
ok(fechaCartao > 0 && abreMapa > fechaCartao, "1. o contêiner do mapa vem DEPOIS do </Cartao> das opções (mapa fora do cartão)");
ok(!entre(mc, '<Cartao chave="mapa"', "</Cartao>").includes("mapa-borda-a-borda"), "1. dentro do cartão das opções NÃO há mapa (só controles)");
ok(mc.includes('<div className="space-y-3">'), "1. o MapaCorretor virou uma coluna (cartão / mapa / continuação)");

// ── 2) Fechar o cartão esconde tudo junto ───────────────────────
ok(mc.includes('useState(() => { try { return localStorage.getItem("monitoramento-mapa-fechado") === "1"'), "2. o aberto/fechado do cartão 'mapa' mora no MapaCorretor, com a chave de localStorage de sempre");
ok(mc.includes('fechado={fechadoMapa} onVirar={virarMapa}'), "2. o Cartao das opções obedece ao estado controlado (fechado/onVirar)");
ok(mc.includes("{!fechadoMapa && ("), "2. o bloco do mapa só existe com o cartão aberto");
ok(mc.includes("{!fechadoMapa && !telaCheia && ("), "2. a continuação (informação/Baixar) só existe com o cartão aberto e fora da tela cheia");

// ── 3) O Cartao aceita estado controlado sem mudar os outros ────
ok(pecas.includes("fechado: fechadoFora, onVirar: onVirarFora"), "3. o Cartao aceita as props opcionais fechado/onVirar");
ok(pecas.includes("const fechado = controlado ? fechadoFora : fechadoInt;"), "3. sem as props, o Cartao segue com o estado interno (os outros cartões não mudam)");
ok(pecas.includes("if (controlado) { onVirarFora?.(); return; }"), "3. no modo controlado, virar delega pra quem controla (a persistência fica com ele)");

// ── 4) A continuação tem a mesma cara e o conteúdo de sempre ────
const cont = entre(mc, "{!fechadoMapa && !telaCheia && (", "</section>");
ok(cont.includes('className="bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-2"'), "4. a continuação usa o mesmo chrome do cartão (fundo, borda, raio, sombra)");
ok(cont.includes("{conteudoInfo()}"), "4. a linha de informação do lote continua abaixo do mapa");
ok(cont.includes("Baixar mapa"), "4. o Baixar mapa continua abaixo do mapa");
ok(cont.includes("<details"), "4. os lotes por data continuam abaixo do mapa");

// ── 5) O sangramento é só main + página ─────────────────────────
ok(css.includes(".mapa-borda-a-borda{margin-left:-28px;margin-right:-28px}"), "5. no celular o sangramento é 28px (main 16 + página 12), sem respiro de cartão na conta");
ok(css.includes("@media(min-width:640px){.mapa-borda-a-borda{margin-left:-56px;margin-right:-56px}}"), "5. no sm o sangramento é 56px (main 32 + página 24)");
ok(css.includes("@media(min-width:1024px){.mapa-borda-a-borda{margin-left:-64px;margin-right:-64px}}"), "5. no lg o sangramento é 64px (main 40 + página 24) — o mapa ocupa a largura do main");
ok(!css.includes("-45px;margin-right:-45px") && !css.includes("-73px"), "5. nada das contas antigas (45/73px, da época do mapa dentro do cartão)");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO CERTO");
process.exit(falhas ? 1 : 0);
