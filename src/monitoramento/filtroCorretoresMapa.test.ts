// Testes do FILTRO DE CORRETORES do "Mapa por corretor" (pedido do
// Rafael, 28/12/2026, prévia final aprovada). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/filtroCorretoresMapa.test.ts
//
// O que trava aqui:
//   · a lista suspensa (desenho C: botão verde com funil + "Filtrar
//     corretores" + selo com o nº de marcados) substitui a fileira de
//     chips que rolava pro lado — o mapa mostra só as marcações dos
//     corretores marcados; sem filtro (null), todos, como sempre foi;
//   · o cartão "Só reservas vencidas" filtra a vista pras bolinhas de
//     reserva vencida, sem mexer no botão "Reservas vencidas" de cima;
//   · a classificação do mapa fecha no total de lotes: vendidos +
//     contando + vencidas + canceladas + livres = total, e a última
//     linha soma Total livres = livres + vencidas + canceladas.
//     "Cancelada" é o sinal real do servidor: marcação encerrada com
//     estado "cancelada" (desistência no grupo ou mensagem apagada),
//     que montarCentral devolve em `canceladas` — e só vira linha da
//     classificação quando a bolinha de hoje está LIVRE (se o lote
//     vendeu ou foi reservado de novo, vale o estado de hoje).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { canceladasDoMapa, classificacaoDoMapa, pontoVisivelNoFiltro, type CentralTela, type PontoCorretor } from "./centralTela";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}

const ponto = (tipo: PontoCorretor["tipo"], c = ""): PontoCorretor => ({ tipo, c });

// ── pontoVisivelNoFiltro ─────────────────────────────────────────
ok(pontoVisivelNoFiltro(ponto("vendido", "a"), null, false), "sem filtro: vendido aceso");
ok(pontoVisivelNoFiltro(ponto("livre"), null, false), "sem filtro: livre aceso");
ok(pontoVisivelNoFiltro(ponto("vendido", "a"), new Set(["a"]), false), "marcado: o dele aceso");
ok(!pontoVisivelNoFiltro(ponto("vendido", "b"), new Set(["a"]), false), "não marcado: apaga");
ok(!pontoVisivelNoFiltro(ponto("livre"), new Set(["a"]), false), "com filtro de corretor, livre apaga (igual ao filtro antigo de um só)");
ok(!pontoVisivelNoFiltro(ponto("semCorretor"), new Set(["a"]), false), "com filtro de corretor, vendido sem corretor apaga");
ok(pontoVisivelNoFiltro(ponto("vencida", "b"), null, true), "só vencidas: a vencida acesa mesmo sem filtro de corretor");
ok(!pontoVisivelNoFiltro(ponto("contando", "b"), null, true), "só vencidas: contando apaga");
ok(!pontoVisivelNoFiltro(ponto("livre"), null, true), "só vencidas: livre apaga");
ok(pontoVisivelNoFiltro(ponto("vencida", "a"), new Set(["a"]), true) && !pontoVisivelNoFiltro(ponto("vencida", "b"), new Set(["a"]), true), "só vencidas + corretor: só a vencida do marcado");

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
ok(telaTsx.includes("Filtrar corretores") && telaTsx.includes("bg-[#5da23a]"), "tela: botão do desenho C (verde, funil, Filtrar corretores)");
ok(telaTsx.includes("marcados ? marcados.length : listaCorretores.length"), "tela: selo do botão = nº de marcados (ou o total, sem filtro)");
ok(telaTsx.includes('type="checkbox"') && telaTsx.includes("alternarCorretor"), "tela: lista suspensa com caixinha de múltipla escolha");
ok(telaTsx.includes(">Limpar</button>") && telaTsx.includes(">Pronto</button>"), "tela: rodapé da lista com Limpar e Pronto");
ok(!telaTsx.includes("mon-corretores"), "tela: a fileira de chips que rolava pro lado saiu");
ok(telaTsx.includes("Só reservas vencidas") && telaTsx.includes("setSoVencidas"), "tela: cartão 'Só reservas vencidas' presente e tocável");
ok(telaTsx.includes("Classificação do mapa") && telaTsx.includes("Reservas canceladas") && telaTsx.includes("Total livres (livres + vencidas + canceladas)"), "tela: classificação com canceladas e a linha do Total livres");
ok(telaTsx.includes("classificacaoDoMapa(todos, canceladasDoMapa(d, atual.id))"), "tela: classificação conta o mapa inteiro (fecha no total de lotes)");
ok(servidor.includes('m.estado === "cancelada"') && servidor.includes("canceladas: [...canceladas]"), "servidor: montarCentral guarda e devolve as chaves das canceladas");

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1); }
console.log("filtroCorretoresMapa: tudo certo");
