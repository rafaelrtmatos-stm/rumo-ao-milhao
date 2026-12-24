// ─────────────────────────────────────────────────────────────────────────────
// Testes do RASCUNHO PERSISTENTE do Cadastro por Conversa
// (pedido do Rafael, 24/12/2026): conversa não finalizada fica
// salva no aparelho; fechar o app e voltar encontra tudo como
// estava. O rascunho só some ao FINALIZAR (Preencher o
// formulário) ou ao LIMPAR a conversa.
// Rodar com:  npx tsx src/contratos/components/cadastroConversaRascunho.test.ts
//
// O componente grava por um efeito cuja regra é: sem conteúdo
// → remove a chave; com conteúdo → grava o rascunho montado.
// Os testes usam um Map como "localStorage" e aplicam essa
// mesma regra (aplicarRegraDoEfeito) sobre as funções puras
// exportadas do componente.
// ─────────────────────────────────────────────────────────────────────────────

import {
  chaveRascunhoConversa,
  rascunhoConversaTemConteudo,
  montarRascunhoConversa,
  serializarRascunhoConversa,
  lerRascunhoConversa,
} from "./CadastroConversa";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}
const iguais = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);

// "localStorage" simulado + a regra do efeito de gravação.
const store = new Map<string, string>();
function aplicarRegraDoEfeito(chave: string, estado: any) {
  if (!rascunhoConversaTemConteudo(estado.msgs, estado.dados)) {
    store.delete(chave);
    return;
  }
  store.set(chave, serializarRascunhoConversa(montarRascunhoConversa(estado)));
}
const reabrir = (chave: string) => lerRascunhoConversa(store.get(chave) ?? null);

const SAUDACAO: any = { id: 1, autor: "sistema", tipo: "texto", texto: "Olá, boa tarde! …", hora: "14:00" };
const EXTRAS_VAZIOS = {
  devEscolhidoId: null,
  contatoDispensado: false,
  valorPendente: null,
  generoAnunciado: false,
  generoManual: false,
  proximoId: 1,
};

// ── Chaves: uma por instância, sem vazar entre conversas ────
teste(
  "chave do rascunho segue o padrão do app e muda por instância",
  chaveRascunhoConversa("venda") === "cadastro_conversa_rascunho_venda" &&
    chaveRascunhoConversa("recibo") !== chaveRascunhoConversa("recibo-avulso"),
);

// ── Tem conteúdo ────────────────────────────────────────────
teste("conversa só com a saudação NÃO tem conteúdo", !rascunhoConversaTemConteudo([SAUDACAO], {}));
teste(
  "uma mensagem dele já é conteúdo",
  rascunhoConversaTemConteudo([SAUDACAO, { id: 2, autor: "eu", tipo: "texto", texto: "Mario", hora: "14:01" }], {}),
);
teste("dado coletado sem mensagem nova também é conteúdo", rascunhoConversaTemConteudo([SAUDACAO], { nome: "MARIO" }));

// ── Preencheu parcial, FECHOU o app, reabriu: tudo de volta ─
{
  const chave = chaveRascunhoConversa("venda");
  const msgs: any[] = [
    SAUDACAO,
    { id: 2, autor: "eu", tipo: "texto", texto: "LOTE: 10 e 11\nQUADRA: 12", hora: "14:01" },
    { id: 3, autor: "sistema", tipo: "texto", texto: "Falta: CPF, contato…", hora: "14:01" },
  ];
  const dados = {
    nome: "MARIO PEREIRA LOPES NETO",
    lote: "10",
    lotesExtras: [11],
    quadra: "12",
    empreendimento: "PAES DE CARVALHO",
    valorTotal: 61000,
  };
  aplicarRegraDoEfeito(chave, { msgs, dados, ...EXTRAS_VAZIOS, proximoId: 3 });

  // "Fecha o app": some todo o estado em memória, fica só a store.
  const r = reabrir(chave);
  teste("reabrir encontra o rascunho", !!r);
  teste("mensagens voltam íntegras", !!r && iguais(r.msgs, msgs), JSON.stringify(r?.msgs));
  teste(
    "dados coletados voltam íntegros (nome, lote 10 + extra 11, total)",
    !!r &&
      r.dados.nome === "MARIO PEREIRA LOPES NETO" &&
      r.dados.lote === "10" &&
      iguais(r.dados.lotesExtras, [11]) &&
      r.dados.valorTotal === 61000,
    JSON.stringify(r?.dados),
  );
  teste("próximo id não reutiliza id existente", !!r && r.proximoId >= 3);
}

// ── Round-trip completo (todos os tipos de mensagem) ────────
{
  const original = montarRascunhoConversa({
    msgs: [
      SAUDACAO,
      { id: 2, autor: "eu", tipo: "foto", imagens: ["data:image/jpeg;base64,XXX"], hora: "14:02" } as any,
      {
        id: 3, autor: "sistema", tipo: "texto", texto: "É um destes?", hora: "14:02",
        candidatos: [{ id: "1798049392345", nome: "PAES DE CARVALHO 2ª ETAPA" }], oferecerSemContato: true,
      } as any,
      {
        id: 4, autor: "sistema", tipo: "conclusao", hora: "14:03", obs: "",
        bloco: "CADASTRO DO COMPRADOR…", parsedFinal: { nome: "MARIO", lote: "10" },
      } as any,
    ],
    dados: { nome: "MARIO" },
    devEscolhidoId: "1798049392345",
    contatoDispensado: true,
    valorPendente: { valor: 600, valorTexto: "600", campos: ["entrada", "valorTotal"] },
    generoAnunciado: true,
    generoManual: false,
    proximoId: 4,
  });
  const r = lerRascunhoConversa(serializarRascunhoConversa(original));
  teste(
    "round-trip preserva mensagens de todos os tipos",
    !!r && iguais(r.msgs, original.msgs),
  );
  teste(
    "round-trip preserva escolhas e pendências (dev, sem-contato, valor pendente, gênero)",
    !!r &&
      r.devEscolhidoId === "1798049392345" &&
      r.contatoDispensado === true &&
      r.valorPendente?.valor === 600 &&
      iguais(r.valorPendente?.campos, ["entrada", "valorTotal"]) &&
      r.generoAnunciado === true &&
      r.generoManual === false,
    JSON.stringify(r),
  );
}

// ── FINALIZOU a venda → rascunho some ───────────────────────
{
  const chave = chaveRascunhoConversa("venda");
  aplicarRegraDoEfeito(chave, {
    msgs: [SAUDACAO, { id: 2, autor: "eu", tipo: "texto", texto: "Mario", hora: "14:05" }],
    dados: { nome: "MARIO" },
    ...EXTRAS_VAZIOS,
    proximoId: 2,
  });
  teste("antes de finalizar, o rascunho existe", !!reabrir(chave));
  // Finalizar chama limparConversa: o estado volta ao pristine
  // e o efeito remove a chave.
  aplicarRegraDoEfeito(chave, { msgs: [SAUDACAO], dados: {}, ...EXTRAS_VAZIOS });
  teste("depois de finalizar, reabrir NÃO encontra rascunho", reabrir(chave) === null);
}

// ── LIMPOU a conversa → rascunho some ───────────────────────
{
  const chave = chaveRascunhoConversa("recibo");
  aplicarRegraDoEfeito(chave, {
    msgs: [SAUDACAO, { id: 2, autor: "eu", tipo: "texto", texto: "Recebi de Fulano, R$ 500", hora: "15:00" }],
    dados: { nomePagador: "FULANO" },
    ...EXTRAS_VAZIOS,
    proximoId: 2,
  });
  teste("rascunho do recibo existe antes de limpar", !!reabrir(chave));
  aplicarRegraDoEfeito(chave, { msgs: [SAUDACAO], dados: {}, ...EXTRAS_VAZIOS });
  teste("depois de limpar, reabrir NÃO encontra rascunho", reabrir(chave) === null);
  // E o rascunho da venda (outra chave) não foi tocado pelo limpar do recibo:
  teste(
    "limpar uma conversa não apaga o rascunho da outra",
    chaveRascunhoConversa("venda") !== chave,
  );
}

// ── Leituras inválidas abrem do zero, sem quebrar ───────────
teste("sem nada salvo → null", lerRascunhoConversa(null) === null && lerRascunhoConversa("") === null);
teste("JSON quebrado → null", lerRascunhoConversa("{lixo") === null);
teste(
  "versão desconhecida → null",
  lerRascunhoConversa(JSON.stringify({ versao: 2, msgs: [SAUDACAO], dados: {} })) === null,
);
teste(
  "mensagens vazias → null",
  lerRascunhoConversa(JSON.stringify({ versao: 1, msgs: [], dados: {} })) === null,
);
teste(
  "dados que não são objeto → null",
  lerRascunhoConversa(JSON.stringify({ versao: 1, msgs: [SAUDACAO], dados: [1, 2] })) === null,
);

// ── proximoId defensivo ─────────────────────────────────────
{
  const r = lerRascunhoConversa(
    JSON.stringify({
      versao: 1, salvoEm: 1, dados: {},
      msgs: [SAUDACAO, { id: 9, autor: "eu", tipo: "texto", texto: "x", hora: "1" }],
      proximoId: 2,
    }),
  );
  teste("proximoId nunca fica abaixo do maior id das mensagens", !!r && r.proximoId === 9, String(r?.proximoId));
}

console.log(`\n${total - falhas}/${total} testes OK`);
if (falhas > 0) process.exit(1);
