// Testes do FUNIL ÚNICO de filtros do "Mapa por corretor" (pedido do
// Rafael, 28/12/2026; desenho C aprovado de manhã e TELA
// SIMPLIFICADA aprovada à noite). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/filtroCorretoresMapa.test.ts
//
// O que trava aqui:
//   · um funil só acima do mapa: botão DISCRETO "Filtros" (na cor do
//     fundo do cartão, funilzinho verde de detalhe, selo clarinho) —
//     nada de botão verde cheio, nada de cartão "Só reservas
//     vencidas" nem de bloco "Classificação do mapa" empilhados;
//   · dentro do funil, DUAS seções com caixinha de múltipla escolha:
//     STATUS DAS BOLINHAS (vendidos, contando, vencidas, canceladas,
//     livres — cada um com o número da classificação ao lado) e
//     CORRETORES (bolinha de cor + contagens de cada um). Seção sem
//     nada marcado (null) não restringe; com os dois marcados, o
//     mapa mostra a interseção;
//   · a classificação do mapa fecha no total de lotes: vendidos +
//     contando + vencidas + canceladas + livres = total, e Total
//     livres = livres + vencidas + canceladas. Os números moram no
//     funil, ao lado de cada status — a conta é a MESMA
//     (statusDaBolinha é a fonte única do bucket). "Cancelada" é o
//     sinal real do servidor: marcação encerrada com estado
//     "cancelada" (desistência no grupo ou mensagem apagada), que
//     montarCentral devolve em `canceladas` — e só vira linha quando
//     a bolinha de hoje está LIVRE (se o lote vendeu ou foi
//     reservado de novo, vale o estado de hoje);
//   · o mapa ocupa a LARGURA TODA da tela nesta tela: de borda a
//     borda da JANELA (classe mapa-borda-a-borda, 29/12/2026 — o
//     sangramento antigo, -mx-7, compensava 28px mas a soma real
//     das margens é 44px no celular e o mapa ficava encaixotado);
//   · cada seção do funil tem a sua opção "Selecionar todos /
//     Desmarcar todos" no cabeçalho, ao lado do contador
//     (30/12/2026): o rótulo olha as MARCAS da seção — limpa ou
//     parcial → Selecionar todos (marca a lista cheia); toda
//     marcada → Desmarcar todos (limpa pro null, o nada marcado
//     que mostra tudo). Uma seção não mexe na outra.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { alternarItemDaSecao, alternarTodosDaSecao, canceladasDoMapa, classificacaoDoMapa, pontoVisivelNoFiltro, secaoTodaMarcada, statusDaBolinha, type CentralTela, type PontoCorretor, type StatusBolinha } from "./centralTela";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}

const ponto = (tipo: PontoCorretor["tipo"], c = ""): PontoCorretor => ({ tipo, c });
const SEM_CANC = new Set<string>();

// ── statusDaBolinha (a mesma conta da classificação) ────────────
ok(statusDaBolinha("1-1", ponto("vendido", "a"), SEM_CANC) === "vendidos", "status: vendido → vendidos");
ok(statusDaBolinha("1-2", ponto("semCorretor"), SEM_CANC) === "vendidos", "status: vendido sem corretor → vendidos");
ok(statusDaBolinha("1-3", ponto("possivel", "b"), SEM_CANC) === "vendidos", "status: possível venda → vendidos");
ok(statusDaBolinha("1-4", ponto("contando", "a"), SEM_CANC) === "contando", "status: contando → contando");
ok(statusDaBolinha("1-5", ponto("reservado"), SEM_CANC) === "contando", "status: reservado do sistema → contando");
ok(statusDaBolinha("1-6", ponto("vencida", "b"), SEM_CANC) === "vencidas", "status: vencida → vencidas");
ok(statusDaBolinha("1-7", ponto("livre"), new Set(["1-7"])) === "canceladas", "status: livre com passado de cancelada → canceladas");
ok(statusDaBolinha("1-8", ponto("livre"), SEM_CANC) === "livres", "status: livre → livres");
ok(statusDaBolinha("1-9", ponto("vendido", "a"), new Set(["1-9"])) === "vendidos", "status: cancelada que vendeu depois vale o estado de hoje");

// ── pontoVisivelNoFiltro ─────────────────────────────────────────
const vis = (k: string, p: PontoCorretor, m: ReadonlySet<string> | null, s: ReadonlySet<StatusBolinha> | null, canc: ReadonlySet<string> = SEM_CANC) =>
  pontoVisivelNoFiltro(p, m, s, statusDaBolinha(k, p, canc));
// Sem filtro nenhum: tudo aceso, como sempre foi.
ok(vis("1-1", ponto("vendido", "a"), null, null), "sem filtro: vendido aceso");
ok(vis("1-8", ponto("livre"), null, null), "sem filtro: livre aceso");
// Só corretor (o comportamento do desenho C).
ok(vis("1-1", ponto("vendido", "a"), new Set(["a"]), null), "só corretor: o dele aceso");
ok(!vis("1-1", ponto("vendido", "b"), new Set(["a"]), null), "só corretor: o de outro apaga");
ok(!vis("1-8", ponto("livre"), new Set(["a"]), null), "só corretor: livre apaga (igual ao filtro antigo de um só)");
ok(!vis("1-2", ponto("semCorretor"), new Set(["a"]), null), "só corretor: vendido sem corretor apaga");
// Só status.
ok(vis("1-1", ponto("vendido", "a"), null, new Set(["vendidos"])), "só status: vendido aceso em vendidos");
ok(!vis("1-4", ponto("contando", "a"), null, new Set(["vendidos"])), "só status: contando apaga em vendidos");
ok(!vis("1-8", ponto("livre"), null, new Set(["vendidos"])), "só status: livre apaga em vendidos");
ok(vis("1-6", ponto("vencida", "b"), null, new Set(["vencidas"])), "só status: vencida de qualquer corretor acesa em vencidas (o antigo atalho, agora no funil)");
ok(!vis("1-4", ponto("contando", "b"), null, new Set(["vencidas"])), "só status: contando apaga em vencidas");
ok(vis("1-7", ponto("livre"), null, new Set(["canceladas"]), new Set(["1-7"])), "só status: livre com passado de cancelada acesa em canceladas");
ok(!vis("1-7", ponto("livre"), null, new Set(["livres"]), new Set(["1-7"])), "só status: a mesma bolinha apaga em livres (cancelada não é livre na classificação)");
ok(vis("1-8", ponto("livre"), null, new Set(["livres"])), "só status: livre aceso em livres");
// Combinado = interseção das duas seções.
ok(vis("1-6", ponto("vencida", "a"), new Set(["a"]), new Set(["vencidas"])), "combinado: vencida do corretor marcado acesa");
ok(!vis("1-6", ponto("vencida", "b"), new Set(["a"]), new Set(["vencidas"])), "combinado: vencida de outro corretor apaga");
ok(!vis("1-1", ponto("vendido", "a"), new Set(["a"]), new Set(["vencidas"])), "combinado: vendido do marcado apaga (status não marcado)");
ok(vis("1-1", ponto("vendido", "a"), new Set(["a"]), new Set(["vendidos", "vencidas"])), "combinado: dois status marcados valem os dois");

// ── Selecionar/Desmarcar todos por seção (30/12/2026) ────────────
// Pedido do Rafael: faltava a opção nas DUAS seções do funil. O
// rótulo olha as MARCAS da seção (as que o contador "N marcados"
// conta): algum item fora das marcas (seção limpa ou parcial) →
// "Selecionar todos"; todos os itens nas marcas → "Desmarcar
// todos". A ação é independente por seção.
const IDS5: StatusBolinha[] = ["vendidos", "contando", "vencidas", "canceladas", "livres"];
ok(!secaoTodaMarcada(null, IDS5), "marcar todos: seção limpa (null) tem item fora das marcas → Selecionar todos");
ok(!secaoTodaMarcada(["contando", "vencidas", "canceladas", "livres"], IDS5), "marcar todos: parcial 4 de 5 (o caso do print dele) → Selecionar todos");
ok(!secaoTodaMarcada(["vendidos"], IDS5), "marcar todos: parcial 1 de 5 → Selecionar todos");
ok(secaoTodaMarcada(IDS5, IDS5), "marcar todos: os 5 nas marcas → Desmarcar todos");
ok(secaoTodaMarcada([...IDS5].reverse(), IDS5), "marcar todos: a ordem das marcas não importa");
ok(JSON.stringify(alternarTodosDaSecao(null, IDS5)) === JSON.stringify(IDS5), "selecionar todos: da seção limpa marca a lista cheia");
ok(JSON.stringify(alternarTodosDaSecao(["contando", "vencidas", "canceladas", "livres"], IDS5)) === JSON.stringify(IDS5), "selecionar todos: do parcial marca todos que faltavam");
ok(alternarTodosDaSecao(IDS5, IDS5) === null, "desmarcar todos: de toda marcada limpa a seção (null = nada marcado)");
const parcialStatus: StatusBolinha[] = ["contando"];
const cheia = alternarTodosDaSecao(parcialStatus, IDS5)!;
ok(vis("1-1", ponto("vendido", "a"), null, new Set(cheia)) && vis("1-8", ponto("livre"), null, new Set(cheia)) && vis("1-6", ponto("vencida", "b"), null, new Set(cheia)), "selecionar todos (status): vendido, livre e vencida acendem com a lista cheia no filtro");
ok(alternarTodosDaSecao(IDS5, IDS5) === null && vis("1-1", ponto("vendido", "a"), null, null), "desmarcar todos (status): limpa pra null e o mapa volta a mostrar tudo");
// Independência entre as seções: a conta e a ação de uma não leem
// nem escrevem o estado da outra.
const CORR = ["a", "b", "c"];
ok(JSON.stringify(alternarTodosDaSecao(["a"], CORR)) === JSON.stringify(CORR) && !secaoTodaMarcada(["contando"], IDS5) && secaoTodaMarcada(IDS5, IDS5), "independência: a conta dos corretores não muda a dos status (e vice-versa)");
ok(alternarTodosDaSecao(["a", "b"], CORR)?.length === 3 && alternarTodosDaSecao(CORR, CORR) === null, "independência: corretores parcial → cheia; cheia → limpa, sem tocar nos status");
// Seção sem itens: nunca nasce lista vazia de marcas (apagaria o mapa).
ok(alternarTodosDaSecao(null, [] as string[]) === null && !secaoTodaMarcada([], [] as string[]), "seção vazia: alternar todos devolve null, nunca a lista vazia");

// ── Caixinha a caixinha (30/12/2026) ─────────────────────────────
ok(JSON.stringify(alternarItemDaSecao(null, "a")) === '["a"]', "caixinha: da seção vazia marca só aquele");
ok(JSON.stringify(alternarItemDaSecao(["a"], "b")) === '["a","b"]', "caixinha: soma o segundo");
ok(alternarItemDaSecao(["a"], "a") === null, "caixinha: tirou o último, volta a mostrar tudo");
ok(alternarItemDaSecao(["a", "b"], "c")?.length === 3, "caixinha: marcar o último item mantém todas marcadas");
// ── canceladasDoMapa ─────────────────────────────────────────────
const tela = { canceladas: ["A|1-1", "A|1-2", "B|1-1", "A|10-3"] } as unknown as CentralTela;
const cancA = canceladasDoMapa(tela, "A");
ok(cancA.size === 3 && cancA.has("1-1") && cancA.has("1-2") && cancA.has("10-3"), "canceladas do mapa: só as chaves do empreendimento");
ok(canceladasDoMapa(tela, "B").size === 1 && canceladasDoMapa({} as CentralTela, "A").size === 0, "canceladas do mapa: outro mapa e payload antigo sem o campo");

// ── classificacaoDoMapa ──────────────────────────────────────────
const ps: Record<string, PontoCorretor> = {
  "1-1": ponto("vendido", "a"),
  "1-2": ponto("semCorretor"),
  "1-3": ponto("possivel", "b"),
  "1-4": ponto("contando", "a"),
  "1-5": ponto("reservado"),
  "1-6": ponto("vencida", "b"),
  "1-7": ponto("livre"), // teve reserva cancelada
  "1-8": ponto("livre"),
  "1-9": ponto("vendido", "a"), // teve cancelada, mas vendeu depois
};
const cl = classificacaoDoMapa(ps, new Set(["1-7", "1-9", "1-6"]));
ok(cl.vendidos === 4, "classificação: vendidos = vendido + sem corretor + possível venda");
ok(cl.contando === 2, "classificação: contando = contando + reservado do sistema");
ok(cl.vencidas === 1, "classificação: vencidas (a chave cancelada da vencida não muda a linha)");
ok(cl.canceladas === 1, "classificação: cancelada só no lote livre com marcação cancelada");
ok(cl.livres === 1, "classificação: livres sem passado de cancelada");
ok(cl.total === 9 && cl.vendidos + cl.contando + cl.vencidas + cl.canceladas + cl.livres === cl.total, "classificação: as linhas fecham no total de lotes");
ok(cl.totalLivres === 3 && cl.totalLivres === cl.livres + cl.vencidas + cl.canceladas, "classificação: Total livres = livres + vencidas + canceladas");

// ── Estrutura da tela ────────────────────────────────────────────
const aqui = dirname(fileURLToPath(import.meta.url));
const telaTsx = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const servidor = readFileSync(join(aqui, "../../server/monitoramentoCentral.ts"), "utf8");
ok(telaTsx.includes(">Filtros</span>") && !telaTsx.includes("Filtrar corretores"), "tela: botão chama só 'Filtros'");
ok(!telaTsx.includes("bg-[#5da23a]") && telaTsx.includes("border border-slate-300 bg-white") && telaTsx.includes('className="shrink-0 text-[#4d7c2a]"'), "tela: botão discreto na cor do fundo (sem o verde cheio; funil verde só de detalhe)");
ok(telaTsx.includes("marcasAtivas > 0 ? marcasAtivas : listaCorretores.length"), "tela: selo do botão = marcas ativas das duas seções (ou o total de corretores, sem filtro)");
ok(telaTsx.includes("Sem nada marcado, o mapa mostra tudo") && telaTsx.includes("Status das bolinhas") && telaTsx.includes("alternarStatus"), "tela: funil aberto com a regra escrita e a seção de status");
ok(telaTsx.includes("classificacaoDoMapa(todos, cancSet)") && telaTsx.includes("linhasStatus"), "tela: os números ao lado dos status vêm da classificação do mapa inteiro");
ok(telaTsx.includes('type="checkbox"') && telaTsx.includes("alternarCorretor"), "tela: seção de corretores com caixinha de múltipla escolha");
ok(telaTsx.includes("Selecionar todos") && telaTsx.includes("Desmarcar todos") && telaTsx.includes("secaoTodaMarcada(statusMarcados, idsStatus)") && telaTsx.includes("secaoTodaMarcada(marcados, idsCorretores)"), "tela: cada seção do funil tem a sua opção Selecionar/Desmarcar todos, com o rótulo pelas marcas dela");
ok(telaTsx.includes("onClick={marcarTodosStatus}") && telaTsx.includes("onClick={marcarTodosCorretores}") && telaTsx.includes("alternarTodosDaSecao(s, idsStatus)") && telaTsx.includes("alternarTodosDaSecao(m, idsCorretores)"), "tela: o toque de cada opção mexe SÓ no estado da própria seção");
ok(telaTsx.includes(">Limpar</button>") && telaTsx.includes(">Pronto</button>") && telaTsx.includes("setMarcados(null); setStatusMarcados(null);"), "tela: rodapé com Limpar (as duas seções) e Pronto");
ok(!telaTsx.includes("Só reservas vencidas"), "tela: o cartão 'Só reservas vencidas' saiu (virou a caixinha de status no funil)");
ok(!telaTsx.includes("Classificação do mapa"), "tela: o bloco 'Classificação do mapa' saiu (os números moram no funil)");
ok(!telaTsx.includes("mon-corretores"), "tela: a fileira de chips que rolava pro lado segue fora");
ok(telaTsx.includes("mapa-borda-a-borda"), "tela: o mapa vai de borda a borda da janela (classe mapa-borda-a-borda)");
ok(servidor.includes('m.estado === "cancelada"') && servidor.includes("canceladas: [...canceladas]"), "servidor: montarCentral guarda e devolve as chaves das canceladas");

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1); }
console.log("filtroCorretoresMapa: tudo certo");
