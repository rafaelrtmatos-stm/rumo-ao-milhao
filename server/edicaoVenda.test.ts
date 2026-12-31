// Rodar: npx tsx server/edicaoVenda.test.ts
import { diaDaVenda, gravarDia, hojeDaVenda } from "./dataDaVenda";
import { aplicarEdicaoVenda, chaveLote, situacaoDoLote } from "./edicaoVenda";
import { limparConversaRecebida } from "./conversasCadastro";
import { avisoLoteOcupado, diaDaConversa, filtrarConversas, montarConversaSalva, textoParaReaproveitar } from "../src/contratos/utils/historicoConversas";
import { lerValorBR } from "../src/components/EditarVendaModal";

let falhas = 0, total = 0;
const t = (nome: string, ok: boolean, d: any = "") => {
  total++;
  if (!ok) falhas++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${nome} ${ok ? "" : JSON.stringify(d)}`);
};
const agora = "2026-12-25T20:00:00.000Z";
const dev = () => ({
  id: "d", lotesDisponiveis: 2, lotesReservados: 1, lotesVendidos: 2, lotesIndisponiveis: 2, precosRegras: [1],
  lotesInfo: { "36-9": { status: "disponivel" }, "37-2": { status: "vendido", vendaId: "v1", clienteNome: "A" }, "8-1": { status: "reservado" }, "9-9": { status: "indisponivel" } } as any,
  mapaPontos: [
    { quadra: "36", lote: "9", status: "disponivel", xPercent: 1 }, { quadra: "36", lote: "10", status: "disponivel" },
    { quadra: "37", lote: "2", status: "indisponivel", vendaId: "v1", clienteNome: "A" }, { quadra: "8", lote: "1", status: "reservado" }, { quadra: "9", lote: "9", status: "indisponivel" },
  ] as any[],
});
const venda = { id: "v1", empreendimentoId: "d", clienteId: "c1", clienteNome: "A", quadra: "37", numeroLote: "2", valorLote: 41000, valorEntrada: 1000, quantidadeParcelas: 100, valorParcela: 400, dataVencimento: "2027-01-24", status: "pendente", contratoGerado: true, numeroRecibo: "7" };
const base = { venda, dev: dev(), vendas: [venda], agora };

let r: any = aplicarEdicaoVenda({ ...base, patch: { quadra: "36", numeroLote: "9" }, antes: { quadra: "37", numeroLote: "2" } });
t("troca de lote", r.ok && r.trocou && r.liberou && r.venda.numeroLote === "9");
t("novo vendido, antigo livre no mapa", situacaoDoLote(r.dev, 36, 9) === "indisponivel" && situacaoDoLote(r.dev, 37, 2) === "disponivel");
t("lotesInfo acompanha", r.dev.lotesInfo["36-9"].status === "vendido" && r.dev.lotesInfo["36-9"].vendaId === "v1" && !r.dev.lotesInfo["37-2"].vendaId);
t("nome sai do lote liberado", !r.dev.mapaPontos[2].clienteNome && r.dev.mapaPontos[0].xPercent === 1);
t("contagem", r.dev.lotesDisponiveis === 2 && r.dev.lotesVendidos === 2);
t("outros lotes intactos", JSON.stringify(r.dev.mapaPontos.slice(3)) === JSON.stringify(dev().mapaPontos.slice(3)));
t("contrato marcado e histórico", r.venda.contratoDesatualizado && r.venda.historicoEdicoes[0].antes.numeroLote === "2");
t("não altera a entrada", venda.quadra === "37" && base.dev.mapaPontos[0].status === "disponivel");

const v2 = { ...venda, id: "v2", clienteNome: "B" };
r = aplicarEdicaoVenda({ ...base, vendas: [venda, v2], patch: { quadra: "36", numeroLote: "9" } });
t("outra venda segura o antigo", r.ok && !r.liberou && situacaoDoLote(r.dev, 37, 2) === "indisponivel" && r.dev.lotesDisponiveis === 1 && r.dev.lotesVendidos === 3);
r = aplicarEdicaoVenda({ ...base, vendas: [venda, { ...v2, quadra: "36", numeroLote: "09" }], patch: { quadra: "36", numeroLote: "9" }, confirmarOcupado: true });
t("vendido para outro trava (09 = 9)", !r.ok && r.codigo === "vendido", r);
r = aplicarEdicaoVenda({ ...base, vendas: [venda, { ...v2, quadra: "36", numeroLote: "9", status: "cancelado" }], patch: { quadra: "36", numeroLote: "9" } });
t("venda cancelada não trava", r.ok);
r = aplicarEdicaoVenda({ ...base, patch: { quadra: "8", numeroLote: "1" } });
t("reservado pede confirmação", !r.ok && r.codigo === "ocupado");
r = aplicarEdicaoVenda({ ...base, patch: { quadra: "8", numeroLote: "1" }, confirmarOcupado: true });
t("reservado confirmado", r.ok && r.dev.lotesReservados === 0 && r.dev.lotesDisponiveis === 3);
t("fora da oferta pede confirmação", (aplicarEdicaoVenda({ ...base, patch: { quadra: "9", numeroLote: "9" } }) as any).codigo === "ocupado");
t("lote que não existe", (aplicarEdicaoVenda({ ...base, patch: { numeroLote: "99" } }) as any).codigo === "inexistente");
t("mudou em outro aparelho", (aplicarEdicaoVenda({ ...base, antes: { quadra: "1", numeroLote: "1" }, patch: { valorLote: 1 } }) as any).codigo === "mudou");
t("nada mudou", (aplicarEdicaoVenda({ ...base, patch: { numeroLote: "02", valorLote: 41000 } }) as any).codigo === "nada");
t("número inválido", (aplicarEdicaoVenda({ ...base, patch: { valorLote: "x" } }) as any).codigo === "valor");
r = aplicarEdicaoVenda({ ...base, patch: { valorEntrada: 2000, status: "cancelado", id: "zzz" } });
t("só valor: mapa não é tocado e campo estranho é ignorado", r.ok && r.dev === null && r.venda.status === "pendente" && r.venda.id === "v1");
t("cancelada não edita", (aplicarEdicaoVenda({ ...base, venda: { ...venda, status: "cancelado" }, patch: { valorLote: 1 } }) as any).codigo === "inativa");
{
  const outro = { id: "d2", nome: "OUTRO LUGAR", lotesDisponiveis: 1, lotesVendidos: 0, lotesInfo: {}, mapaPontos: [{ quadra: "1", lote: "5", status: "disponivel" }, { quadra: "1", lote: "6", status: "reservado" }] };
  const pe = { empreendimentoId: "d2", quadra: "1", numeroLote: "5" }, e2 = { ...base, venda: { ...venda, rua: "Rua A" }, devNovo: outro };
  let x: any = aplicarEdicaoVenda({ ...e2, patch: pe });
  t("troca o empreendimento", x.ok && x.venda.empreendimentoId === "d2" && x.venda.empreendimentoNome === "OUTRO LUGAR" && x.venda.rua === "" && x.liberou, x);
  t("lote sai de um e entra no outro", situacaoDoLote(x.dev, 37, 2) === "disponivel" && situacaoDoLote(x.devNovo, 1, 5) === "indisponivel" && x.devNovo.lotesVendidos === 1);
  t("guarda o que era antes", x.venda.historicoEdicoes[0].antes.empreendimentoId === venda.empreendimentoId);
  t("lote que não existe no outro", (aplicarEdicaoVenda({ ...e2, patch: { empreendimentoId: "d2" } }) as any).codigo === "inexistente");
  t("reservado no outro pede confirmação", (aplicarEdicaoVenda({ ...e2, patch: { ...pe, numeroLote: "6" } }) as any).codigo === "ocupado");
  t("vendido no outro trava", (aplicarEdicaoVenda({ ...e2, vendas: [venda, { ...v2, empreendimentoId: "d2", quadra: "1", numeroLote: "05" }], patch: pe }) as any).codigo === "vendido");
  x = aplicarEdicaoVenda({ ...e2, vendas: [venda, v2], patch: pe });
  t("outra venda segura o lote antigo", x.ok && !x.liberou && x.dev === null && x.devNovo);
  const semMapa = { id: "d2", nome: "SEM MAPA", totalLotes: 0 };
  t("sem mapa: pede confirmação", (aplicarEdicaoVenda({ ...e2, devNovo: semMapa, patch: pe }) as any).codigo === "ocupado");
  x = aplicarEdicaoVenda({ ...e2, devNovo: semMapa, patch: pe, confirmarOcupado: true });
  t("sem mapa: inclui o lote", x.ok && x.devNovo.quadras === "1" && x.devNovo.totalLotes === 1 && situacaoDoLote(x.devNovo, 1, 5) === "vendido" && !("quadras" in semMapa), x);
  t("empreendimento que não existe", (aplicarEdicaoVenda({ ...e2, devNovo: null, patch: pe }) as any).codigo === "sem_empreendimento");
  t("empreendimento mudou em outro aparelho", (aplicarEdicaoVenda({ ...e2, antes: { quadra: "37", numeroLote: "2", empreendimentoId: "zz" }, patch: pe }) as any).codigo === "mudou");
}
{
  const ag = "2026-12-31T01:30:00.000Z"; // 30/12, 22h30 em Santarém
  const d = dev() as any;
  d.mapaPontos[2] = { ...d.mapaPontos[2], dataVenda: "2026-12-24T18:16:00.000Z" };
  const b = { ...base, agora: ag, dev: d, venda: { ...venda, dataVenda: "2026-12-25T00:24:00.000Z" } };
  const ed = (dataVenda: any) => aplicarEdicaoVenda({ ...b, patch: { dataVenda } }) as any;
  t("dia de Santarém, não o de UTC", diaDaVenda("2026-12-25T00:24:00.000Z") === "2026-12-24" && hojeDaVenda(new Date(ag)) === "2026-12-30");
  t("mesmo dia não muda nada", ed("2026-12-24").codigo === "nada");
  const y = ed("2026-12-20");
  t("muda a data, guarda o antes e não troca de lote", y.ok && !y.trocou && diaDaVenda(y.venda.dataVenda) === "2026-12-20" && y.venda.historicoEdicoes[0].antes.dataVenda === "2026-12-25T00:24:00.000Z", y);
  t("a data do lote acompanha, o resto do mapa não", y.dev.mapaPontos[2].dataVenda === y.venda.dataVenda && y.dev.lotesInfo["37-2"].dataVenda === y.venda.dataVenda && y.dev.mapaPontos[2].status === "indisponivel" && [0, 1, 3, 4].every((i) => y.dev.mapaPontos[i] === d.mapaPontos[i]) && y.dev.lotesVendidos === 2);
  t("lote de outra venda não é tocado", (aplicarEdicaoVenda({ ...b, venda: { ...b.venda, id: "v9" }, patch: { dataVenda: "2026-12-20" } }) as any).dev === null);
  t("amanhã não passa, nem data torta", ed("2026-12-31").codigo === "data" && ed("2026-02-31").codigo === "data" && ed("").codigo === "data");
  t("hoje guarda a hora; outro dia, meio-dia", gravarDia("2026-12-30", new Date(ag)) === ag && gravarDia("2026-12-23", new Date(ag)) === "2026-12-23T15:00:00.000Z");
}
t("chave", chaveLote("07", "19a") === "7-19A");

t("valores BR", lerValorBR("30.500,00") === 30500 && lerValorBR("30.500") === 30500 && lerValorBR("R$ 138,89") === 138.89 && lerValorBR("400") === 400);
const msgs = [{ autor: "sistema", tipo: "texto", texto: "Olá", hora: "1" }, { autor: "eu", tipo: "texto", texto: "NOME: Ana", hora: "2" }, { autor: "eu", tipo: "foto", imagens: ["data:image/png;base64,AAA"], hora: "3" }, { autor: "sistema", tipo: "conclusao", bloco: "FICHA", hora: "4" }];
const c = montarConversaSalva({ id: "conv-123", tipo: "venda", msgs, dados: { nome: "Ana", quadra: "36", lote: "9", lotesExtras: ["10"] }, concluida: true, salvaEm: agora })!;
t("foto não é guardada", !JSON.stringify(c).includes("base64"));
t("reaproveitar com foto usa a ficha", textoParaReaproveitar(c) === "FICHA");
t("reaproveitar só texto", textoParaReaproveitar(montarConversaSalva({ id: "conv-123", tipo: "venda", msgs: msgs.filter((m) => m.tipo !== "foto"), dados: {}, concluida: false, salvaEm: agora })!) === "NOME: Ana");
t("sem mensagem dele não guarda", montarConversaSalva({ id: "x", tipo: "venda", msgs: msgs.slice(0, 1), dados: {}, concluida: false, salvaEm: agora }) === null);
t("servidor recusa tipo estranho e tira extras", limparConversaRecebida("conv-123", { ...c, tipo: "x" }, agora) === null && !("imagens" in (limparConversaRecebida("conv-123", { ...c, imagens: ["a"] }, agora) as any)));
t("busca", filtrarConversas([c], "ana q36").length === 1 && filtrarConversas([c], "lote 99").length === 0);
t("dia", diaDaConversa(new Date().toISOString()) === "Hoje");
t("aviso de lote ocupado", avisoLoteOcupado(dev() as any, { quadra: "37", lote: "02" }).includes("não está livre") && avisoLoteOcupado(dev() as any, { quadra: "36", lote: "9" }) === "");

console.log(`\n${total - falhas}/${total}`);
if (falhas) process.exit(1);
