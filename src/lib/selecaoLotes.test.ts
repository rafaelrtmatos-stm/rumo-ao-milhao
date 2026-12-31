// ─────────────────────────────────────────────────────────────────────────────
// Teste da SELEÇÃO MÚLTIPLA DE BOLINHAS (rodada 27/12/2026, prévias
// aprovadas sobre o mapa real): tocar nas bolinhas vai escolhendo
// várias e a barra embaixo, igual à do cliente, traz os lotes em
// chips, "Iniciar venda" de um lado e "Opções" (Marcar como
// disponível / reservado / vendido) do outro. A gravação de status é
// a da ficha do lote (as duas listas), sem caminho novo.
//
// ATUALIZAÇÃO 28/12/2026 (redirecionamento do Rafael, com print do
// Monitoramento funcionando): a seleção por toque VOLTOU ao Ver Mapa
// — "essa opção que tem aqui [no Monitoramento] era pra ter no mapa
// normal de Empreendimentos: tem opção de selecionar vários e ter um
// menuzinho Opções e outro menuzinho Iniciar venda". O Ver Mapa usa o
// MESMO maquinário do Monitoramento (alternarSelecao + a barra), com
// a linha de informação do lote tocado ("Q36, LT16: livre") e o nome
// de quem reservou nela; o histórico do lote vendido abre pelo "Ver
// histórico" da linha (o painel do PR #18). O popupzinho do
// reservado saiu — o nome mora na linha de informação.
//
// REGRA DO MESMO DIA (08:19): lote reservado por OUTRO corretor NÃO
// inicia venda — igual ao vendido. Reserva dele e lote livre podem.
// A conta pura (bloqueioParaVenda/dividirSelecaoParaVenda) é a
// seção 5; os dois mapas a usam no Iniciar venda da seleção.
//
// Rodar: ./node_modules/.bin/tsx src/lib/selecaoLotes.test.ts
//
// Sem DOM neste projeto: as contas puras são testadas de verdade e o
// resto lê a estrutura das fontes, no estilo dos demais testes.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { agruparPorQuadra, alternarSelecao, bloqueioParaReserva, bloqueioParaVenda, dividirSelecaoParaReserva, dividirSelecaoParaVenda, grupoPrincipal, motivoBloqueioReserva, resumoSituacaoSelecao } from "./selecaoLotes";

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

// ── 5) A regra do Iniciar venda: vendido e reserva de outro fora ─
ok(bloqueioParaVenda({ vendido: true, reservado: false, reservaDoOperador: null }) === "vendido",
  "5. vendido não inicia venda");
ok(bloqueioParaVenda({ vendido: false, reservado: true, reservaDoOperador: false }) === "reserva_outro",
  "5. reservado por OUTRO corretor não inicia venda (regra dele, 28/12)");
ok(bloqueioParaVenda({ vendido: false, reservado: true, reservaDoOperador: null }) === "reserva_outro",
  "5. reservado sem autor registrado também fica de fora (não é comprovado dele)");
ok(bloqueioParaVenda({ vendido: false, reservado: true, reservaDoOperador: true }) === null,
  "5. reserva DELE pode iniciar venda");
ok(bloqueioParaVenda({ vendido: false, reservado: false, reservaDoOperador: null }) === null,
  "5. lote livre pode iniciar venda");
const divisao = dividirSelecaoParaVenda([
  { rotulo: "livre", bloqueio: bloqueioParaVenda({ vendido: false, reservado: false, reservaDoOperador: null }) },
  { rotulo: "dele", bloqueio: bloqueioParaVenda({ vendido: false, reservado: true, reservaDoOperador: true }) },
  { rotulo: "outro", bloqueio: bloqueioParaVenda({ vendido: false, reservado: true, reservaDoOperador: false }) },
  { rotulo: "vendido", bloqueio: bloqueioParaVenda({ vendido: true, reservado: false, reservaDoOperador: null }) },
]);
ok(eq(divisao.permitidos.map((l) => l.rotulo), ["livre", "dele"]) && eq(divisao.barrados.map((l) => l.rotulo), ["outro", "vendido"]),
  "5. a divisão separa quem entra na venda de quem fica de fora, na ordem");

// ── 6) Monitoramento: tocar marca várias, barra e primeira pessoa ─
const mapaCorretor = entre(central, "function MapaCorretor", "// ── Mapas recebidos");
ok(mapaCorretor.includes("escolhidos={sel}") && mapaCorretor.includes("alternarSelecao(s, p.k)"),
  "6. Monitoramento: o toque alterna a seleção (várias bolinhas)");
ok(mapaCorretor.includes("<PainelSelecaoLotes") && mapaCorretor.includes("itens={itensSel}"),
  "6. Monitoramento: a barra aparece com os chips dos lotes");
ok(mapaCorretor.includes("onCadastrarVenda?.(atual.id, principal.quadra"),
  "6. Monitoramento: Iniciar venda leva os lotes da quadra principal pra Nova Venda");
ok(mapaCorretor.includes("onMarcar={d.admin && onMarcarStatusLotes ? marcarSel : undefined}"),
  "6. Monitoramento: Opções (status) só pra quem já tem a permissão (admin)");
ok(mapaCorretor.includes("corDeExibicaoDoCorretor"),
  "6. Monitoramento: primeira pessoa — a cor de exibição de quem marcou (a dele, preta)");
ok(mapaToque.includes("escolhida &&") && mapaToque.includes('fill="#16a34a"'),
  "6. Monitoramento: bolinha escolhida ganha o halo verde e o selo ✓ (MapaToque)");
ok(mapaCorretor.includes("dividirSelecaoParaVenda(itensSel.map((p) => ({ p, bloqueio: bloqueioDoPonto(p.k) })))"),
  "6. Monitoramento: o Iniciar venda da seleção passa pela divisão com bloqueio");
ok(mapaCorretor.includes("bloqueioParaVenda({ vendido: false, reservado: true, reservaDoOperador: dele })") && mapaCorretor.includes("COR_DO_DONO"),
  "6. Monitoramento: reserva contando de outro corretor (não-dono) é a barrada");
ok(mapaCorretor.includes("não pode iniciar venda"),
  "6. Monitoramento: a linha de informação do lote barrado mostra o motivo");

// ── 7) A gravação do Monitoramento é a do App, nas duas listas ──
// ATUALIZAÇÃO 28/12/2026 (pacote de velocidade): a gravação segue
// sendo a do App nas duas listas, mas pelo SALVAMENTO DELTA (só os
// pontos/lotes alterados, com trava de versão e reconciliação) em
// vez de subir a lista inteira + o cadastro inteiro.
const funcMon = entre(app, "marcarStatusDosLotesDoMonitoramento", "const handleEditVenda");
ok(funcMon.includes("updateLoteStatusInEmpreendimento") && funcMon.includes("salvarPontosAlteradosEmpreendimento") && funcMon.includes("salvarLotesAlteradosEmpreendimento"),
  "7. Opções do Monitoramento gravam pelo maquinário da ficha (duas listas, salvamento delta com trava de versão)");
ok(funcMon.includes('origem: "monitoramento"'), "7. a troca fica registrada como vinda do Monitoramento");
ok(app.includes("onMarcarStatusLotes={marcarStatusDosLotesDoMonitoramento}") && monApp.includes("onMarcarStatusLotes={onMarcarStatusLotes}")
  && central.includes("onMarcarStatusLotes ? async (devId, lotes, status, opcoes)"),
  "7. a função desce App → MonitoramentoApp → Central, sem caminho novo de gravação (28/12: repassa as opções do Reservar)");

// ── 8) Ver Mapa: seleção igual à do Monitoramento (28/12/2026) ──
const branchLeaflet = entre(app, "const cacheKeyLeaflet", "const ballSize");
ok(app.includes("const [selMapaIds, setSelMapaIds]"),
  "8. Ver Mapa: o estado da seleção por toque voltou (selMapaIds)");
ok(branchLeaflet.includes("setSelMapaIds((s) => alternarSelecao(s, p.id))"),
  "8. Ver Mapa: tocar na bolinha marca/desmarca na seleção (alternarSelecao, o mesmo do Monitoramento)");
ok(branchLeaflet.includes("selecionado: selMapaIds.includes(String(ponto.id))"),
  "8. Ver Mapa: a bolinha escolhida vai marcada pro desenho (halo + ✓ do viewer)");
ok(branchLeaflet.includes("<BarraSelecaoLotes") && branchLeaflet.includes("erro={erroSelMapa}"),
  "8. Ver Mapa: a barra da seleção existe neste mapa, com o erro dos barrados");
ok(branchLeaflet.includes('className="absolute inset-x-3 z-[550]"') && branchLeaflet.includes("relative flex-1 min-h-0 flex"),
  "8. Ver Mapa: a barra flutua sobre o rodapé do mapa — o mapa NÃO encolhe quando a seleção aparece");
ok(branchLeaflet.includes("fsChildren={selectedPoint ? renderSelectedPointModal() : barraSelecaoMapa ? ("),
  "8. Ver Mapa: em tela cheia, o painel do lote tem prioridade; sem painel, a barra vai dentro do mapa");
ok(branchLeaflet.includes("onIniciarVenda={iniciarVendaDosSelecionados}") && branchLeaflet.includes("onMarcar={(s) => void alterarStatusDosSelecionados(s)}"),
  "8. Ver Mapa: a barra liga Iniciar venda e Opções (marcar status em lote)");

// ── 9) Ver Mapa: a linha de informação do lote tocado ────────────
ok(branchLeaflet.includes("setToqueMapa({ ponto, venda: bruto.venda, naTela:"),
  "9. Ver Mapa: o toque guarda o lote tocado pra linha de informação");
ok(branchLeaflet.includes('role="status"') && branchLeaflet.includes("Q{toqueMapa.ponto.quadra}, LT{toqueMapa.ponto.lote}") && branchLeaflet.includes("textoToqueMapa(toqueMapa.ponto, toqueMapa.venda)"),
  "9. Ver Mapa: a linha embaixo do mapa mostra 'Q.., LT..: situação', igual à do Monitoramento");
ok(app.includes("quemReservou(ponto, info, nomeCorretorDoMonitoramento(ponto.quadra, ponto.lote), resolverNomeDeRotulo)"),
  "9. o nome de quem reservou sai das mesmas fontes da ficha (quemReservou) + resolvedor de e-mail");
ok(app.includes("reservado por ${q.nome} — não pode iniciar venda"),
  "9. reservado por outro: a linha mostra o nome E o motivo do bloqueio");
ok(!branchLeaflet.includes("avisoBolinha"),
  "9. o popupzinho do reservado saiu do Ver Mapa — o nome mora na linha de informação");
ok(branchLeaflet.includes("Ver histórico") && branchLeaflet.includes("setSelectedPoint({ ...toqueMapa.ponto, venda: toqueMapa.venda })"),
  "9. lote vendido: o 'Ver histórico' da linha abre o painel (ficha) com opções + histórico");

// ── 10) Ver Mapa: o Iniciar venda da seleção barra os mesmos lotes ─
const iniVendaMapa = entre(app, "const iniciarVendaDosSelecionados", "// Sincronizar dados da bolinha selecionada");
ok(iniVendaMapa.includes("dividirSelecaoParaVenda(comBloqueio)") && iniVendaMapa.includes("bloqueioDoPontoMapa"),
  "10. Ver Mapa: o Iniciar venda divide a seleção pela mesma conta pura do Monitoramento");
ok(iniVendaMapa.includes("nenhum lote da seleção pode iniciar venda") && iniVendaMapa.includes("setErroSelMapa"),
  "10. Ver Mapa: nenhum lote podendo, a barra mostra o motivo de cada barrado");
ok(app.includes("reservaDoOperador") && app.includes('nome.startsWith("rafael tavares")'),
  "10. Ver Mapa: reserva dele é reconhecida pela régua do sistema (nome do dono / usuário logado / dono na central)");

// ── 11) O painel do lote: opções e histórico ────────────────────
const modal = entre(app, "const renderSelectedPointModal", "RENDER PRINCIPAL");
ok(modal.includes("Iniciar venda deste lote"),
  "11. painel: Iniciar venda do lote");
ok(modal.includes("renderSituacaoLote(ponto, temVenda)"),
  "11. painel: a área de situação (disponível/reservado/indisponível) está no painel");
const situacao = entre(app, "const renderSituacaoLote", "const nomeCorretorDoMonitoramento");
ok(situacao.includes("Marcar como disponível") && situacao.includes("Marcar como reservado") && situacao.includes("Marcar como indisponível"),
  "11. painel: as três marcações de status");
const altPonto = entre(app, "const alterarStatusPonto", "// Sincronizar dados da bolinha selecionada");
ok(altPonto.includes("aplicarDevLocal") && altPonto.includes("salvarDeltaStatus") && altPonto.includes("updateLoteStatusInEmpreendimento"),
  "11. painel: trocar o status aplica na tela na hora (otimista) e grava nas duas listas pelo delta, com trava de versão");
ok(app.includes("const pontoComNovoStatus") && entre(app, "const montarPontosComStatus", "const marcarPonto").includes("pontoComNovoStatus(p, status, venda)"),
  "11. a ficha usa a mesma transformação de ponto do restante do sistema");
ok(modal.includes("montarHistoricoLote") && modal.includes("Histórico do lote"),
  "11. painel: o histórico do lote é montado das fontes do sistema (historicoLote)");
const gavetaLite = entre(app, "Cabeçalho do Lote Selecionado", "// ── MODO PRO");
ok(gavetaLite.includes("montarHistoricoLote") && gavetaLite.includes("Histórico do lote"),
  "11. gaveta do Simples (a tela dele): a seção de histórico entrou nela também — era só do modal");
ok(viewer.includes('texto: "?"') && viewer.includes("p.divergencia"),
  "11. Leaflet: o selo de divergência (?) segue desenhado na bolinha");

// ── 12) Ajuste de 28/12 (prévia aprovada): sem busca + nome dele ─
ok(!app.includes("Buscar lote (ex: Q2 L14 ou 14)..."),
  "12. Ver Mapa (lite): o campo 'Buscar lote' saiu da tela");
ok(!app.includes("liteBuscaQuery") && !app.includes("pontosFiltradosBusca"),
  "12. Ver Mapa (lite): estado e filtro da busca removidos junto");
ok(app.includes("Buscar lote...") && app.includes("Buscar lote (ex: Q10:15)"),
  "12. as buscas das OUTRAS telas (pro/pc) continuam intocadas");
ok(app.includes("focarLoteLite(lotsFaixa[0])"),
  "12. o foco pelo cartão de faixa de preço (aba Preços) segue funcionando");
ok(app.includes("nomesPorEmail={nomesPorEmail}") && app.includes("nomesPorEmail?: Record<string, string>"),
  "12. o mapa de e-mail→nome do cadastro de usuários desce App → Empreendimentos → LotDashboard");
ok(app.includes("const resolverNomeDeRotulo") && app.includes("const rotuloLogado"),
  "12. LotDashboard resolve o rótulo do logado (e-mail → nome) na leitura e na escrita do histórico");

// ── 13) Reservar pelo Monitoramento (28/12/2026, prévia aprovada) ─
ok(bloqueioParaReserva({ vendido: true, reservado: false, reservaDoOperador: null }) === "vendido",
  "13. vendido não pode ser reservado");
ok(bloqueioParaReserva({ vendido: false, provavelVenda: true, reservado: false, reservaDoOperador: null }) === "vendido",
  "13. provável venda no mapa (vermelho no PDF) também fica de fora");
ok(bloqueioParaReserva({ vendido: false, reservado: true, reservaDoOperador: false }) === "reserva_outro",
  "13. reservado por OUTRO corretor fica de fora");
ok(bloqueioParaReserva({ vendido: false, reservado: true, reservaDoOperador: null }) === "reserva_outro",
  "13. reservado sem autor registrado fica de fora (não é comprovado dele)");
ok(bloqueioParaReserva({ vendido: false, reservado: true, reservaDoOperador: true }) === "ja_dele",
  "13. já reservado por ele não precisa de reserva nova");
ok(bloqueioParaReserva({ vendido: false, reservado: false, reservaDoOperador: null }) === null,
  "13. lote livre pode ser reservado");
const divReserva = dividirSelecaoParaReserva([
  { rotulo: "livre", bloqueio: bloqueioParaReserva({ vendido: false, reservado: false, reservaDoOperador: null }) },
  { rotulo: "dele", bloqueio: bloqueioParaReserva({ vendido: false, reservado: true, reservaDoOperador: true }) },
  { rotulo: "outro", bloqueio: bloqueioParaReserva({ vendido: false, reservado: true, reservaDoOperador: false }) },
  { rotulo: "vendido", bloqueio: bloqueioParaReserva({ vendido: true, reservado: false, reservaDoOperador: null }) },
]);
ok(eq(divReserva.permitidos.map((l) => l.rotulo), ["livre"]) && eq(divReserva.barrados.map((l) => l.rotulo), ["dele", "outro", "vendido"]),
  "13. a divisão da reserva: só o livre entra; dele/outro/vendido ficam de fora, na ordem");
ok(motivoBloqueioReserva("vendido") === "já vendido" && motivoBloqueioReserva("reserva_outro") === "reservado por outro corretor" && motivoBloqueioReserva("ja_dele") === "já reservado por você",
  "13. os motivos do bloqueio, do jeito que a tela mostra");
ok(barra.includes("onReservar") && barra.includes("Reservar"),
  "13. barra: o botão Reservar existe atrás da prop onReservar (só onde ela é passada)");
ok(central.includes("onReservar={d.admin && onMarcarStatusLotes && onPostarReserva ? pedirReservaSel : undefined}"),
  "13. Monitoramento: Reservar só pro admin, com gravação e postagem ligadas");
ok(central.includes("Reservar estes lotes?") && central.includes("Confirmar reserva") && central.includes("Ficam de fora:"),
  "13. Monitoramento: o cartão de confirmação mostra quem entra e quem fica de fora e por quê");
ok(central.includes("aguardandoGrupo: true") && central.includes("/api/monitoramento/reservar-grupo"),
  "13. Monitoramento: grava com o carimbo aguardandoGrupo e (com a caixinha) posta pela rota do servidor");
ok(central.includes("Reserva feita, mas a mensagem do grupo falhou") && central.includes("Tentar postar de novo"),
  "13. Monitoramento: falha parcial (só com a caixinha marcada) é honesta e oferece tentar o post de novo");
// Caixinha "Enviar no grupo" (28/12/2026; de volta em 29/12/2026
// 10:36 por ordem dele, refinando a ordem da madrugada que tinha
// desligado tudo: automático segue proibido, a postagem existe só
// como esta opção manual): por padrão o Reservar NÃO posta nada;
// só posta com a caixinha marcada, e aí a marcação sai como
// "Vendido".
ok(central.includes("const [enviarReservaGrupo, setEnviarReservaGrupo] = useState(false)") && central.includes("Enviar no grupo"),
  "13. caixinha: o cartão de confirmação tem a caixinha 'Enviar no grupo', desmarcada por padrão");
ok(!central.includes("Postagem no grupo é manual, feita por você."),
  "13. caixinha: o texto fixo da madrugada ('nada é postado… postagem é manual') saiu do cartão — quem manda é a caixinha");
ok(central.split("setEnviarReservaGrupo(false)").length - 1 >= 2,
  "13. caixinha: ela volta a desmarcada ao abrir a confirmação e ao confirmar (nunca herdada)");
ok(central.includes("if (!enviarGrupo)") && central.includes("nada foi postado no grupo"),
  "13. caixinha desmarcada: reserva gravada e NENHUMA postagem — o passo do post nem é chamado");
ok(central.includes("Sem a caixinha: a reserva fica só no sistema, nada vai ao grupo.") && central.includes('a marcação sai no grupo do empreendimento como "Vendido"'),
  "13. caixinha: os textos do cartão dizem o que acontece com e sem ela (post sai como 'Vendido')");
ok(central.includes('como "Vendido".`)'),
  "13. caixinha marcada: o aviso de sucesso diz que a marcação saiu como 'Vendido'");
ok(app.includes("aguardandoGrupo?: boolean") && app.includes("eraReservaVencidaDe"),
  "13. App: a gravação da reserva carimba o histórico do ponto (fusão) e aposenta a vencida");

// ── 14. Bugs de 29/12/2026 13:26 (relato dele, com print) ─────
// BUG 1: o Salvar do "Quem vendeu?" nascia desabilitado quando o
// seletor mostrava o mesmo nome já exibido (c === atual) — mas
// esse nome é só a sugestão da marcação (no caso, de uma marcação
// APAGADA, Q37 LT17/Heder), sem decisão gravada: ele não
// conseguia CONFIRMAR, o botão ficava esmaecido e morto.
ok(!central.includes("c === atual"),
  "14. bug 1: o Salvar do 'Quem vendeu?' não desabilita mais por valor igual ao exibido");
ok(central.includes("disabled={indo}") && central.includes("Salvo — a atribuição ficou gravada."),
  "14. bug 1: Salvar habilitado com corretor escolhido, grava e confirma visualmente ('Salvo')");
ok(central.includes('rotulo: c ? `Vendido por ${nomeC(d, c)}` : "Sem corretor"'),
  "14. bug 1: confirmar grava a decisão dono: no servidor (central/decidir), inclusive o nome já sugerido");
// BUG 2 (lado do cliente): a resposta da rota pode trazer
// jaPostado (o servidor reconheceu a repetição da mesma reserva)
// e os avisos de sucesso dizem a verdade nesse caso.
ok(central.includes("jaPostado?: boolean") && central.includes("não postei de novo"),
  "14. bug 2: o cliente entende o jaPostado da rota e o aviso de sucesso diz que não postou de novo");

console.log(`\n${total - falhas}/${total} PASS`);
if (falhas) process.exit(1);
