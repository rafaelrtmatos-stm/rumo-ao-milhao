// Rodar: npx tsx server/vendaComLote.test.ts — dados sintéticos.
import { registrarVendaComLote, excluirVendaComLote } from "./vendaComLote.js";
import { situacaoDoLote } from "./edicaoVenda.js";
let falhas = 0;
const t = (nome: string, cond: boolean) => { console.log((cond ? "ok   " : "FALHA ") + nome); if (!cond) falhas++; };
const agora = "2026-12-25T22:00:00.000Z";
const dev = (st: Record<string, string>) => ({
  id: "D", nome: "Teste", totalLotes: Object.keys(st).length, lotesDisponiveis: 2, lotesVendidos: 0, lotesReservados: 0,
  quadras: "1", lotesPorQuadra: { "1": "1,2,3" }, lotesInfo: {} as any,
  mapaPontos: Object.entries(st).map(([k, status]) => ({ quadra: k.split("-")[0], lote: k.split("-")[1], status, xPercent: 1 })),
});
const v = (id: string, lote: string, extra: any = {}) => ({ id, empreendimentoId: "D", quadra: "1", numeroLote: lote, clienteNome: id, status: "pendente", ...extra });

let r: any = registrarVendaComLote({ venda: v("A", "1"), dev: dev({ "1-1": "disponivel", "1-2": "disponivel" }), vendas: [], situacaoVista: "disponivel", agora });
t("lote livre: venda entra e o lote sai da oferta", r.ok && situacaoDoLote(r.dev, "1", "1") === "indisponivel" && situacaoDoLote(r.dev, "1", "2") === "disponivel" && r.dev.lotesDisponiveis === 1);
r = registrarVendaComLote({ venda: v("B", "01"), dev: dev({ "1-1": "indisponivel" }), vendas: [v("A", "1")], situacaoVista: "disponivel", agora });
t("vendido em outro aparelho: recusa, mesmo digitando 01", !r.ok && r.codigo === "vendido" && /A/.test(r.erro));
r = registrarVendaComLote({ venda: v("B", "1"), dev: dev({ "1-1": "indisponivel" }), vendas: [v("A", "1")], conhecidas: ["A"], situacaoVista: "vendido", agora });
t("revenda que ele já viu e confirmou: grava", r.ok);
r = registrarVendaComLote({ venda: v("B", "1"), dev: dev({ "1-1": "reservado" }), vendas: [], situacaoVista: "disponivel", agora });
t("reservado enquanto a tela mostrava livre: recusa", !r.ok && r.codigo === "mudou");
r = registrarVendaComLote({ venda: v("B", "1"), dev: dev({ "1-1": "reservado" }), vendas: [], situacaoVista: "reservado", agora });
t("reservado e a tela mostrava reservado: grava", r.ok && situacaoDoLote(r.dev, "1", "1") === "indisponivel");
r = registrarVendaComLote({ venda: v("B", "1"), dev: dev({ "1-1": "indisponivel" }), vendas: [], situacaoVista: "indisponivel", agora });
t("fora da oferta e confirmado na tela: grava", r.ok);
r = registrarVendaComLote({ venda: v("B", "9"), dev: dev({ "1-1": "disponivel" }), vendas: [], situacaoVista: "disponivel", agora });
t("lote novo entra na quadra sem apagar os outros", r.ok && r.dev.lotesPorQuadra["1"] === "1,2,3,9" && r.dev.lotesInfo["1-9"].status === "vendido");
r = registrarVendaComLote({ venda: v("B", "1", { status: "rascunho" }), dev: dev({ "1-1": "disponivel" }), vendas: [], agora });
t("rascunho não mexe no lote", r.ok && r.dev === null);
const d9 = dev({ "40-9": "reservado" }); d9.lotesInfo = { "40-9": { status: "reservado" } };
r = registrarVendaComLote({ venda: { ...v("B", "09"), quadra: "40" }, dev: d9, vendas: [], situacaoVista: "reservado", agora });
t("09 não cria registro repetido", r.ok && Object.keys(r.dev.lotesInfo).join() === "40-9");

const vendido = registrarVendaComLote({ venda: v("A", "1"), dev: dev({ "1-1": "disponivel" }), vendas: [], agora }) as any;
r = excluirVendaComLote({ venda: v("A", "1"), dev: vendido.dev, vendas: [v("A", "1")], liberarLote: true, agora });
t("excluir libera o lote e guarda quem desistiu", r.liberou && situacaoDoLote(r.dev, "1", "1") === "disponivel" && r.dev.lotesInfo["1-1"].desistente.vendaId === "A" && r.dev.mapaPontos[0].historico.length === 1);
r = excluirVendaComLote({ venda: v("A", "1"), dev: vendido.dev, vendas: [v("A", "1"), v("B", "1")], liberarLote: true, agora });
t("outra venda ativa segura o lote", !r.liberou && r.dev === null);
r = excluirVendaComLote({ venda: v("A", "1"), dev: vendido.dev, vendas: [v("A", "1")], liberarLote: false, agora });
t("excluir só a venda mantém o lote", !r.liberou);
if (falhas) process.exit(1);
