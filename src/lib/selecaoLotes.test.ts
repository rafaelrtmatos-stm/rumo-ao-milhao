// ─────────────────────────────────────────────────────────────────────────────
// Teste da SELEÇÃO MÚLTIPLA DE BOLINHAS (rodada 27/12/2026, prévias
// aprovadas sobre o mapa real): tocar nas bolinhas vai escolhendo
// várias e a barra embaixo, igual à do cliente, traz os lotes em
// chips, "Iniciar venda" de um lado e "Opções" (Marcar como
// disponível / reservado / vendido) do outro. A gravação de status é
// a da ficha do lote (as duas listas), sem caminho novo.
//
// ATUALIZAÇÃO 28/12/2026 (decisão do Rafael, com print): a seleção
// por toque SAIU do Ver Mapa ("essa opção de ficar tocando lote não
// precisa") — lá, tocar na bolinha abre o painel (ficha) do lote com
// as opções e o histórico; bolinha RESERVADA mostra só um popupzinho
// com o nome de quem reservou. A seleção múltipla segue valendo no
// Monitoramento (Mapa por corretor), que é o que as seções 5–6
// conferem; as seções 7–9 conferem o novo comportamento do Ver Mapa.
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

// ── 7) Ver Mapa: SEM seleção por toque (decisão do Rafael, 28/12/2026) ─
const branchLeaflet = entre(app, "const cacheKeyLeaflet", "const ballSize");
ok(!app.includes("selMapaIds"),
  "7. Ver Mapa: o estado de seleção por toque saiu do App");
ok(!branchLeaflet.includes("<BarraSelecaoLotes"),
  "7. Ver Mapa: a barra de seleção não aparece mais neste mapa");
ok(central.includes("<BarraSelecaoLotes"),
  "7. Monitoramento: a barra continua lá, intacta");
ok(!branchLeaflet.includes("selecionado: selMapaIds"),
  "7. Ver Mapa: a bolinha não vai mais marcada como selecionada pro desenho");
ok(branchLeaflet.includes("setSelectedPoint({ ...ponto, venda })"),
  "7. Ver Mapa: tocar numa bolinha livre/vendida abre o painel (ficha) do lote");
ok(branchLeaflet.includes("fsChildren={selectedPoint ? renderSelectedPointModal() : undefined}"),
  "7. Ver Mapa: em tela cheia o painel abre dentro do mapa (fsChildren)");

// ── 8) Ver Mapa: bolinha RESERVADA mostra só o nome de quem reservou ─
ok(branchLeaflet.includes('normalizeMapaStatus(ponto.status) === "reservado"') && branchLeaflet.includes("setAvisoReservadoMapa"),
  "8. Ver Mapa: lote reservado (sem venda) vai pro popupzinho, não pro painel");
ok(branchLeaflet.includes("quemReservou(ponto, info, nomeCorretorDoMonitoramento(ponto.quadra, ponto.lote), resolverNomeDeRotulo)"),
  "8. o nome do popupzinho sai das mesmas fontes da ficha (quemReservou) + resolvedor de e-mail");
ok(branchLeaflet.includes("avisoBolinha={avisoReservadoMapa"),
  "8. Ver Mapa: o aviso desce pro viewer como popup ancorado na bolinha");
ok(viewer.includes("avisoBolinha") && viewer.includes("L.popup(") && viewer.includes("aviso-bolinha-popup"),
  "8. Leaflet: o popupzinho é um popup do próprio mapa (acompanha pan/zoom e a tela cheia)");

// ── 9) O painel do lote: opções e histórico ─────────────────────
const modal = entre(app, "const renderSelectedPointModal", "RENDER PRINCIPAL");
ok(modal.includes("Iniciar venda deste lote"),
  "9. painel: Iniciar venda do lote");
ok(modal.includes("renderSituacaoLote(ponto, temVenda)"),
  "9. painel: a área de situação (disponível/reservado/indisponível) está no painel");
const situacao = entre(app, "const renderSituacaoLote", "const nomeCorretorDoMonitoramento");
ok(situacao.includes("Marcar como disponível") && situacao.includes("Marcar como reservado") && situacao.includes("Marcar como indisponível"),
  "9. painel: as três marcações de status");
const altPonto = entre(app, "const alterarStatusPonto", "// Sincronizar dados da bolinha selecionada");
ok(altPonto.includes("salvarPontosEmpreendimento") && altPonto.includes("updateLoteStatusInEmpreendimento"),
  "9. painel: trocar o status grava nas duas listas, com trava de versão");
ok(app.includes("const pontoComNovoStatus") && entre(app, "const montarPontosComStatus", "const marcarPonto").includes("pontoComNovoStatus(p, status, venda)"),
  "9. a ficha usa a mesma transformação de ponto do restante do sistema");
ok(modal.includes("montarHistoricoLote") && modal.includes("Histórico do lote"),
  "9. painel: o histórico do lote é montado das fontes do sistema (historicoLote)");
ok(viewer.includes('texto: "?"') && viewer.includes("p.divergencia"),
  "9. Leaflet: o selo de divergência (?) segue desenhado na bolinha");

// ── 10) Ajuste de 28/12 (prévia aprovada): sem busca + nome dele ─
ok(!app.includes("Buscar lote (ex: Q2 L14 ou 14)..."),
  "10. Ver Mapa (lite): o campo 'Buscar lote' saiu da tela");
ok(!app.includes("liteBuscaQuery") && !app.includes("pontosFiltradosBusca"),
  "10. Ver Mapa (lite): estado e filtro da busca removidos junto");
ok(app.includes("Buscar lote...") && app.includes("Buscar lote (ex: Q10:15)"),
  "10. as buscas das OUTRAS telas (pro/pc) continuam intocadas");
ok(app.includes("focarLoteLite(lotsFaixa[0])"),
  "10. o foco pelo cartão de faixa de preço (aba Preços) segue funcionando");
ok(app.includes("nomesPorEmail={nomesPorEmail}") && app.includes("nomesPorEmail?: Record<string, string>"),
  "10. o mapa de e-mail→nome do cadastro de usuários desce App → Empreendimentos → LotDashboard");
ok(app.includes("const resolverNomeDeRotulo") && app.includes("const rotuloLogado"),
  "10. LotDashboard resolve o rótulo do logado (e-mail → nome) na leitura e na escrita do histórico");

console.log(`\n${total - falhas}/${total} PASS`);
if (falhas) process.exit(1);
