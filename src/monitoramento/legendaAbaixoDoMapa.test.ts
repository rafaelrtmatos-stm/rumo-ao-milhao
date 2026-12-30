// Testes da LEGENDA DEPOIS DO MAPA, EM UMA LINHA SÓ (ordem do
// Rafael, 30/12/2026, print anotado das 08:31): ele circulou a
// legenda no print do Mapa por corretor — ela ficava DENTRO do
// cartão das opções, quebrava em duas linhas e o "Possível
// venda" caía pra segunda. O desenho novo: a legenda sai do
// cartão e vai pra CONTINUAÇÃO, logo abaixo do mapa, junto/
// antes da linha de informação ("Toque em uma bolinha."), com
// os 4 itens numa linha só.
//
// O CABER NUMA LINHA SÓ foi provado por medição em navegador
// real (Chromium headless, CSS compilado da produção, réplica
// dos ancestrais main p-4 → página px-3 → continuação px-4):
//   · os 4 itens somam ~344px em 12px/20px (o desenho antigo)
//     — a caixa útil da continuação a 390px é ~300px, por isso
//     vazava/quebrava;
//   · no desenho novo (fonte 10px, bolinha 15px, tracking
//     apertado e a linha sangrando o respiro da continuação,
//     -mx-4 com px-1): a 390px a linha mede 332px úteis sem
//     overflow (scrollWidth = clientWidth, os 4 itens no mesmo
//     topo) e a 360px idem (302 = 302); com uma fonte de
//     reserva bem mais larga (DejaVu), a 390px segue cabendo.
// Este teste guarda a ESTRUTURA (onde a legenda mora, a ordem
// dos itens e as classes que garantem a linha única); a
// medição fica registrada acima e nos arquivos da frente.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/legendaAbaixoDoMapa.test.ts
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  console.log((cond ? "✓ " : "✗ FALHOU: ") + nome);
  if (!cond) falhas++;
}
const entre = (s: string, a: string, b: string) => { const i = s.indexOf(a); if (i < 0) return ""; const j = s.indexOf(b, i + a.length); return j < 0 ? s.slice(i) : s.slice(i, j); };
// O MapaCorretor inteiro (da assinatura ao fim da função).
const mc = entre(tela, "function MapaCorretor(", "\n}\n/** Diz quem vendeu");
const cartao = entre(mc, '<Cartao chave="mapa"', "</Cartao>");
const cont = entre(mc, "{!fechadoMapa && !telaCheia && (", "</section>");
const legenda = entre(cont, '<div className="mt-2 -mx-4 flex', "</div>");

// ── 1) A legenda SAIU do cartão das opções ─────────────────────
ok(cartao.length > 0, "1. o cartão das opções foi localizado");
ok(!cartao.includes('aria-label="Legenda das bolinhas"'), "1. NÃO há legenda dentro do cartão das opções");
ok(!cartao.includes('"Possível venda", { cor: "#ffc400", metade: "#e02020", marca: "duvida" }'), "1. o item 'Possível venda' da legenda não está mais no cartão");
ok(!mc.includes("flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs text-slate-600"), "1. a linha antiga da legenda (flex-wrap, a que quebrava) sumiu do MapaCorretor");

// ── 2) A legenda mora na continuação, antes da informação ──────
ok(cont.length > 0, "2. a continuação (abaixo do mapa) foi localizada");
ok(legenda.length > 0, "2. a legenda está dentro da continuação");
ok(cont.indexOf('aria-label="Legenda das bolinhas"') < cont.indexOf("{conteudoInfo()}"), "2. a legenda vem ANTES da linha de informação ('Toque em uma bolinha.')");
ok(cont.indexOf("mapa-borda-a-borda") < cont.indexOf('aria-label="Legenda das bolinhas"') || mc.indexOf("mapa-borda-a-borda") < mc.indexOf('aria-label="Legenda das bolinhas"'), "2. a legenda vem DEPOIS do mapa no MapaCorretor");

// ── 3) Uma linha só: as classes que garantem ────────────────────
ok(legenda.includes("flex flex-nowrap"), "3. a linha da legenda é flex-nowrap (não quebra)");
ok(legenda.includes("justify-between"), "3. o espaço é distribuído entre os itens (justify-between)");
ok(legenda.includes("-mx-4") && legenda.includes("px-1"), "3. a linha sangra o respiro da continuação (-mx-4 com px-1) pra ter a largura toda");
ok(legenda.includes("text-[10px]") && legenda.includes("tracking-tight"), "3. fonte de 10px com tracking apertado (o ajuste pra caber legível)");
ok(legenda.includes("[&_svg]:h-[15px]") && legenda.includes("[&_svg]:w-[15px]"), "3. a bolinha da legenda é 15px (menor que os 20px padrão)");
ok(legenda.includes("whitespace-nowrap"), "3. o molde de cada item tem whitespace-nowrap (nenhum rótulo quebra por dentro)");

// ── 4) Os 4 itens, na ordem de sempre ───────────────────────────
const pos = ["Vendido", "Reserva vencida", "Contando", "Possível venda"].map((t) => legenda.indexOf(`"${t}"`));
ok(pos.every((p) => p >= 0), "4. os 4 itens estão na legenda (Vendido, Reserva vencida, Contando, Possível venda)");
ok(pos[0] < pos[1] && pos[1] < pos[2] && pos[2] < pos[3], "4. a ordem dos itens é a de sempre: Vendido · Reserva vencida · Contando · Possível venda");
ok(legenda.includes('marca: "vencida"') && legenda.includes('marca: "contando"') && legenda.includes('marca: "duvida"'), "4. as marcas das bolinhas são as de sempre (vencida, contando, dúvida)");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO CERTO");
process.exit(falhas ? 1 : 0);
