// Ajustes da conversa de cadastro (prints do Rafael, 25/12/2026 23:28).
// Rodar com: npx tsx src/lib/complementosConversa.test.ts
import assert from "node:assert/strict";
import { interpretarMensagemLivre } from "../contratos/components/CadastroConversa";
import {
  avisoLoteInexistente, contaNaoFecha, empreendimentoNaLinha, linhasNaoEntendidas, prepararTexto, resolverEtapa, totalPelaConta,
} from "./complementosConversa";

const TUDO = ["nome", "rg", "cpf", "estadoCivil", "nascimento", "endereco", "numero", "bairro", "cep", "contato", "quadra", "lote", "empreendimento", "valorTotal", "entrada", "plano", "vencimento"];
const ler = (t: string, f = TUDO) => interpretarMensagemLivre(t, f);

{ // as mensagens dos prints, inteiras
  const a = ler("Casado\n500\n100x300\nJoana darc, 536, Maracanã");
  assert.deepEqual([a.estadoCivil, a.entrada, a.numeroParcelas, a.valorParcela, a.endereco, a.numero, a.bairro], ["Casado", 500, 100, 300, "Joana darc", "536", "Maracanã"]);
  assert.deepEqual(linhasNaoEntendidas("Casado\n500\n100x300\nJoana darc, 536, Maracanã", a), []);
  const b = ler("93999990000, 93999991111\n500\n100x300");
  assert.deepEqual([b.telefone1, b.telefone2, b.entrada], ["93999990000", "93999991111", 500]);
  const c = ler("500,00 100x300,00\nDia 25");
  assert.deepEqual([c.entrada, c.numeroParcelas, c.valorParcela, c.diaVencimento], [500, 100, 300, "25"]);
  const d = ler("30 mil 400,00");
  assert.equal(d.__opcoes.length, 2);
  assert.deepEqual(d.__opcoes[0].dados, { valorTotal: 30000, entrada: 400 });
}
{ // número da casa não vira entrada
  const a = ler("68038300\n287\n100x300");
  assert.equal(a.entrada, undefined);
  assert.equal(a.numero, "287");
}
{ // "mil"
  assert.equal(prepararTexto("30 mil"), "30.000,00");
  assert.equal(prepararTexto("30 mil e 500"), "30.500,00");
  assert.equal(prepararTexto("25,5 mil"), "25.500,00");
  assert.equal(ler("30 mil", ["valorTotal"]).valorTotal, 30000);
  assert.equal(ler("valor total 30 mil").valorTotal, 30000);
}
{ // conta
  assert.equal(totalPelaConta({ entrada: 500, numeroParcelas: 100, valorParcela: 300 }), 30500);
  const c = contaNaoFecha({ entrada: 500, numeroParcelas: 100, valorParcela: 300, valorTotal: 14000 })!;
  assert.deepEqual(c.opcoes.map((o) => o.dados), [{ valorTotal: 30500 }, { valorParcela: 135 }]);
  assert.equal(contaNaoFecha({ entrada: 9500, numeroParcelas: 18, valorParcela: 305.6, valorTotal: 15000 }), null);
  assert.equal(contaNaoFecha({ entrada: 600, numeroParcelas: 180, valorParcela: 255.56, valorTotal: 46600 }), null);
}
{ // etapa e lote que não existe
  const pontos = (qs: number[]) => qs.flatMap((q) => [1, 2, 3, 4, 5].map((l) => ({ quadra: String(q), lote: String(l) })));
  const e1 = { id: "1", nome: "PAES DE CARVALHO", mapaPontos: pontos([13, 14]) };
  const e2 = { id: "2", nome: "PAES DE CARVALHO 2ª ETAPA", mapaPontos: pontos([7, 8, 13, 14]) };
  const devs = [e1, e2, { id: "3", nome: "MARARU VILLE" }, { id: "4", nome: "MARARU VILLE 2" }] as any[];
  assert.deepEqual(resolverEtapa(e1, devs, "Paes de Carvalho", "7", "1"), { dev: e2 });
  assert.equal((resolverEtapa(e1, devs, "Paes de Carvalho", "13", "1") as any).perguntar.length, 2);
  assert.equal(resolverEtapa(e2, devs, "Paes de Carvalho 2ª etapa", "13", "1"), null);
  assert.equal(resolverEtapa(devs[2], devs, "Mararu Ville", "1", "1"), null);
  assert.match(avisoLoteInexistente(e2, { quadra: "1", lote: "2" })!, /quadra 1\*\* não existe/);
  assert.match(avisoLoteInexistente(e2, { quadra: "7", lote: "99" })!, /lote 99/);
  assert.equal(avisoLoteInexistente(e2, { quadra: "07", lote: "1" }), null);
  assert.equal(empreendimentoNaLinha("Quadra 1 lote 2\nPaes de CARVALHO", devs), "Paes de CARVALHO");
}
{ // o que sobrou é dito; saudação não
  assert.deepEqual(linhasNaoEntendidas("Boa noite\nQuadra 7 lote 2\nxpto qualquer", { quadra: "7", lote: "2" }), ["xpto qualquer"]);
}
console.log("TUDO VERDE");
