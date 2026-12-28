// ─────────────────────────────────────────────────────────────────────────────
// Teste da SELEÇÃO MÚLTIPLA DE BOLINHAS nos dois mapas internos
// (rodada 27/12/2026, prévias aprovadas sobre o mapa real): tocar nas
// bolinhas vai escolhendo várias — no Monitoramento (Mapa por
// corretor) e no Ver Mapa (Empreendimentos) — e a barra embaixo,
// igual à do cliente, traz os lotes em chips, "Iniciar venda" de um
// lado e "Opções" (Marcar como disponível / reservado / vendido) do
// outro. A gravação de status é a da ficha do lote (as duas listas),
// sem caminho novo.
//
// Rodar: ./node_modules/.bin/tsx src/lib/selecaoLotes.test.ts
//
// Sem DOM neste projeto: as contas puras são testadas de verdade e o
// resto lê a estrutura das fontes, no estilo dos demais testes.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { agruparPorQuadra, alternarSelecao, grupoPrincipal, resumoSituacaoSelecao } from "./selecaoLotes";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const barra = readFileSync(join(raiz, "components", "BarraSelecaoLotes.tsx"), "utf8");
const viewer = readFileSync(join(raiz, "components", "MapaLeafletViewer.tsx"), "utf8");
const app = readFileSync(join(raiz, "App.tsx"), "utf8");
const central = readFileSync(join(raiz, "monitoramento", "CentralMonitoramento.tsx"), "utf8");
const monApp = readFileSync(join(raiz, "monitoramento", "MonitoramentoApp.tsx"), "utf8");
const mapaToque = readFileSync(join(raiz, "monitoramento", "MapaToque.tsx"), "utf8");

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
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── 1) Alternar a seleção: tocar marca, tocar de novo desmarca ──
ok(eq(alternarSelecao<string>([], "36-8"), ["36-8"]), "1. tocar numa bolinha livre seleciona");
ok(eq(alternarSelecao(["36-8"], "36-8"), []), "1. tocar de novo na escolhida desmarca");
ok(eq(alternarSelecao(["36-8"], "36-9"), ["36-8", "36-9"]), "1. dá pra escolher várias, na ordem dos toques");
ok(eq(alternarSelecao(["36-8", "36-9"], "36-8"), ["36-9"]), "1. desmarcar uma mantém as outras");

// ── 2) Agrupar por quadra e o grupo que abre a venda ────────────
const grupos = agruparPorQuadra([
  { quadra: "37", lote: "9" }, { quadra: "36", lote: "8" }, { quadra: "37", lote: "10" },
]);
ok(eq(grupos.map((g) => [g.quadra, g.lotes.map((l) => l.lote)]), [["37", ["9", "10"]], ["36", ["8"]]]),
  "2. agrupa por quadra, na ordem em que as quadras apareceram");
ok(grupoPrincipal(grupos)?.quadra === "37", "2. a venda abre na quadra com mais lotes escolhidos");
ok(grupoPrincipal(agruparPorQuadra([{ quadra: "36", lote: "8" }, { quadra: "37", lote: "9" }]))?.quadra === "36",
  "2. empatou, vale a primeira quadra da seleção");
ok(grupoPrincipal([]) === null, "2. seleção vazia não abre venda");

// ── 3) Resumo de situações do cabeçalho da barra ─────────────────
ok(resumoSituacaoSelecao(["disponivel", "disponivel", "reservado"]) === "2 disponíveis + 1 reservado",
  "3. resumo igual ao da prévia: '2 disponíveis + 1 reservado'");
ok(resumoSituacaoSelecao(["vendido"]) === "1 vendido", "3. singular e plural certos");
ok(resumoSituacaoSelecao([]) === "", "3. sem lotes, sem resumo");

// ── 4) A barra compartilhada tem o desenho aprovado ─────────────
ok(barra.includes("Iniciar venda"), "4. barra: botão Iniciar venda");
ok(barra.includes("Opções") && barra.includes("Marcar os {n} lotes como:"), "4. barra: Opções abre 'Marcar os N lotes como:'");
ok(barra.includes("Marcar como disponível") && barra.includes("Marcar como reservado") && barra.includes("Marcar como vendido"),
  "4. barra: as três marcações (disponível / reservado / vendido)");
ok(barra.includes("Limpar") && barra.includes("lotes selecionados"), "4. barra: título da seleção e Limpar pra sair do modo");
ok(barra.includes("onTirar") && barra.includes('aria-label={`Tirar ${i.rotulo}`}'), "4. barra: chip tira um lote no ×");

// ── 5) Monitoramento: tocar marca várias, barra e primeira pessoa ─
const mapaCorretor = entre(central, "function MapaCorretor", "// ── Mapas recebidos");
ok(mapaCorretor.includes("escolhidos={sel}") && mapaCorretor.includes("alternarSelecao(s, p.k)"),
  "5. Monitoramento: o toque alterna a seleção (várias bolinhas)");
ok(mapaCorretor.includes("<BarraSelecaoLotes") && mapaCorretor.includes("Q${p.quadra} L${p.lote}"),
  "5. Monitoramento: a barra aparece com os chips dos lotes");
ok(mapaCorretor.includes("onCadastrarVenda?.(atual.id, principal.quadra"),
  "5. Monitoramento: Iniciar venda leva os lotes da quadra principal pra Nova Venda");
ok(mapaCorretor.includes("onMarcar={d.admin && onMarcarStatusLotes ? marcarSel : undefined}"),
  "5. Monitoramento: Opções (status) só pra quem já tem a permissão (admin)");
ok(mapaCorretor.includes("corDeExibicaoDoCorretor"),
  "5. Monitoramento: primeira pessoa — a cor de exibição de quem marcou (a dele, preta)");
ok(mapaToque.includes("escolhida &&") && mapaToque.includes('fill="#16a34a"'),
  "5. Monitoramento: bolinha escolhida ganha o halo verde e o selo ✓ (MapaToque)");

// ── 6) A gravação do Monitoramento é a do App, nas duas listas ──
const funcMon = entre(app, "marcarStatusDosLotesDoMonitoramento", "const handleEditVenda");
ok(funcMon.includes("updateLoteStatusInEmpreendimento") && funcMon.includes("salvarPontosEmpreendimento") && funcMon.includes("saveDev("),
  "6. Opções do Monitoramento gravam pelo maquinário da ficha (duas listas + pontos com trava de versão)");
ok(funcMon.includes('origem: "monitoramento"'), "6. a troca fica registrada como vinda do Monitoramento");
ok(app.includes("onMarcarStatusLotes={marcarStatusDosLotesDoMonitoramento}") && monApp.includes("onMarcarStatusLotes={onMarcarStatusLotes}")
  && central.includes("onMarcarStatusLotes ? async (devId, lotes, status)"),
  "6. a função desce App → MonitoramentoApp → Central, sem caminho novo de gravação");

// ── 7) Ver Mapa: tocar seleciona, a barra trabalha sobre a seleção ─
const branchLeaflet = entre(app, "const barraSelecaoMapa", "const ballSize");
ok(entre(app, "const renderMapa", "const ballSize").includes("selecionado: selMapaIds.includes(String(ponto.id))"),
  "7. Ver Mapa: a bolinha escolhida vai marcada pro desenho (halo + ✓)");
ok(branchLeaflet.includes("alternarSelecao(s, p.id)"),
  "7. Ver Mapa: tocar na bolinha marca/desmarca (seleção múltipla)");
ok(branchLeaflet.includes("<BarraSelecaoLotes") && branchLeaflet.includes("resumoSituacaoSelecao"),
  "7. Ver Mapa: a barra aparece embaixo do mapa, com o resumo de situações");
ok(branchLeaflet.includes("fsChildren={barraSelecaoMapa"),
  "7. Ver Mapa: em tela cheia a barra vai junto, dentro do mapa");

// ── 8) Iniciar venda e as marcações em lote no Ver Mapa ──────────
const vendaSel = entre(app, "iniciarVendaDosSelecionados", "// Sincronizar dados da bolinha selecionada");
ok(vendaSel.includes("grupoPrincipal(grupos)") && vendaSel.includes('numeroLote: principal.lotes.map((l) => l.lote).join(", ")'),
  "8. Ver Mapa: Iniciar venda abre a Nova Venda com os lotes da quadra principal");
ok(vendaSel.includes("lotesAdicionais"), "8. Ver Mapa: as outras quadras vão como lotes adicionais");
const loteStatus = entre(app, "alterarStatusDosSelecionados", "iniciarVendaDosSelecionados");
ok(loteStatus.includes("pontoComNovoStatus") && loteStatus.includes("salvarPontosEmpreendimento") && loteStatus.includes("updateLoteStatusInEmpreendimento"),
  "8. Ver Mapa: as marcações em lote usam a mesma gravação da ficha (duas listas)");
ok(loteStatus.includes('novoStatus === "reservado" && (p.vendaId') || loteStatus.includes("novoStatus === \"reservado\" && (p.vendaId"),
  "8. Ver Mapa: lote com venda não vira reservado em lote (libera antes)");
ok(app.includes("const pontoComNovoStatus") && entre(app, "const montarPontosComStatus", "const marcarPonto").includes("pontoComNovoStatus(p, status, venda)"),
  "8. a ficha de um lote e o lote usam a MESMA transformação de ponto");

// ── 9) O desenho da escolhida no Leaflet ─────────────────────────
ok(viewer.includes("selecionado?: boolean") && viewer.includes('fillColor: "#16a34a"') && viewer.includes('"✓"'),
  "9. Leaflet: ponto selecionado desenha o halo verde e o selo ✓");
ok(viewer.includes("${p.selecionado ? 1 : 0}"), "9. Leaflet: trocar a seleção redesenha as bolinhas (assinatura)");

console.log(`\n${total - falhas}/${total} PASS`);
if (falhas) process.exit(1);
