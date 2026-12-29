// ─────────────────────────────────────────────────────────────────────────────
// Trilha de APAGADA/EDITADA nas LISTAS do Monitoramento (28/12/2026,
// prévia aprovada pelo Rafael): no cartão "Horários das reservas",
// a mensagem apagada CONTINUA na lista (item opaco na tela, com a
// hora em que apagou) e a editada mostra a versão que vale com as
// versões anteriores logo abaixo (a cadeia, da mais recente pra
// mais antiga). O fundo NÃO muda: apagar continua desfazendo a
// marcação (a linha cancelada não segura o lote) — o que muda é a
// APRESENTAÇÃO na lista, montada dos eventos de mon_historico e
// das linhas que o banco já guarda (a cancelada por mensagem
// apagada guarda o texto original; a corrigida, o da versão
// anterior; o evento, os textos que a edição registrou).
//
// Rodar com:  npx tsx server/listaApagadaEditada.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import { montarCentral, type EntradaCentral } from "./monitoramentoCentral.js";

let falhas = 0;
const ok = (c: unknown, nome: string) => { if (c) console.log("ok", nome); else { falhas++; console.error("FALHOU", nome); } };

const p = (quadra: string, lote: string) => ({ quadra, lote, status: "disponivel", xPercent: 1, yPercent: 1 });
const linhas = [
  {
    id: "A2",
    data: {
      nome: "VILA TESTE 2ª ETAPA",
      mapaPontos: [
        p("1", "1"), p("1", "2"), p("1", "3"),
        p("2", "15"), p("2", "16"),
        p("9", "20"),
        p("16", "12"), p("16", "13"), p("16", "14"), p("16", "20"), p("16", "21"), p("16", "22"),
      ],
    },
  },
];
const marca = (extra: Record<string, unknown>) => ({
  empreendimento_id: "VILA TESTE 2ª ETAPA",
  estado: "aguardando_confirmacao",
  expira_em: null,
  data: { grupoJid: "9@g.us" },
  ...extra,
  // Um jid por corretor (jid repetido funde as pessoas no
  // identificador de corretores — cada um com o seu, como no banco).
  corretor_jid: `${String((extra as any).corretor_nome || "x")}@lid`,
}) as any;

const base: EntradaCentral = {
  linhas, vendas: [], corretores: [], decisoes: {},
  agora: new Date("2026-01-10T12:00:00Z"), prazoHoras: 24,
  nomeMapa: (l) => l.data.nome,
  marcacoes: [
    // EDITADA 1 — o texto anterior vem do EVENTO (textoAntes).
    marca({ id: "e1", quadra: "16", lote: "12", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T14:47:00Z", mensagem_id: "9@g.us:msgE1", texto_original: "Lote 12 Quadra 16 Vendido" }),
    // EDITADA 2 — sem textoAntes no evento: o texto anterior vem da
    // linha CORRIGIDA da marcação.
    marca({ id: "e2", quadra: "2", lote: "16", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T09:00:00Z", mensagem_id: "9@g.us:msgE2", texto_original: "Lote 16 Quadra 2 Reservado" }),
    marca({ id: "e2old", quadra: "2", lote: "15", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T09:00:00Z", mensagem_id: "9@g.us:msgE2", texto_original: "Lote 15 Quadra 2 Reservado", estado: "corrigida" }),
    // EDITADA 3 — sem texto em lugar nenhum: a versão anterior
    // entra sem citação (nada é inventado).
    marca({ id: "e3", quadra: "16", lote: "13", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T08:00:00Z", mensagem_id: "9@g.us:msgE3", texto_original: "Lote 13 Quadra 16 Reservado" }),
    // EDITADA 4 — cadeia de DUAS edições: 16-20 → 16-21 → 16-22.
    marca({ id: "e4", quadra: "16", lote: "22", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T07:00:00Z", mensagem_id: "9@g.us:msgE4", texto_original: "Lote 22 Quadra 16 Reservado" }),
    // EDITADA 5 — o evento existe, mas o destino da edição NÃO é o
    // lote desta linha: nada de selo nela.
    marca({ id: "e5", quadra: "1", lote: "1", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T06:00:00Z", mensagem_id: "9@g.us:msgE5", texto_original: "Lote 1 Quadra 1 Reservado" }),
    // APAGADA — a linha cancelada (origem mensagem_apagada) guarda
    // o texto original.
    marca({ id: "a1", quadra: "9", lote: "20", corretor_nome: "Rafael Sousa", ocorrida_em: "2026-01-09T15:37:00Z", mensagem_id: "9@g.us:msgA1", texto_original: "Lote 20 Quadra 9 Reservado", estado: "cancelada", data: { grupoJid: "9@g.us", origem: "mensagem_apagada" } }),
    // NORMAL — sem evento nenhum: a linha fica como sempre foi.
    marca({ id: "n1", quadra: "1", lote: "2", corretor_nome: "Daniel", ocorrida_em: "2026-01-09T05:00:00Z", mensagem_id: "9@g.us:msgN1", texto_original: "Lote 2 Quadra 1 Reservado" }),
  ],
  eventos: [
    { acao: "editada", em: "2026-01-09T15:02:00Z", detalhe: { mensagemId: "msgE1", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["2-16"], paraChaves: ["16-12"], marcadaEm: "2026-01-09T14:47:00Z", corretorNome: "Daniel", tipoMarcacao: "venda", textoAntes: "Lote 16 Quadra 2 Vendido", textoDepois: "Lote 12 Quadra 16 Vendido" } },
    { acao: "editada", em: "2026-01-09T09:30:00Z", detalhe: { mensagemId: "msgE2", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["2-15"], paraChaves: ["2-16"], marcadaEm: "2026-01-09T09:00:00Z", corretorNome: "Daniel", tipoMarcacao: "marcacao" } },
    { acao: "editada", em: "2026-01-09T08:20:00Z", detalhe: { mensagemId: "msgE3", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["16-14"], paraChaves: ["16-13"], marcadaEm: "2026-01-09T08:00:00Z", corretorNome: "Daniel", tipoMarcacao: "marcacao" } },
    { acao: "editada", em: "2026-01-09T07:10:00Z", detalhe: { mensagemId: "msgE4", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["16-20"], paraChaves: ["16-21"], marcadaEm: "2026-01-09T07:00:00Z", corretorNome: "Daniel", tipoMarcacao: "marcacao", textoAntes: "texto V0" } },
    { acao: "editada", em: "2026-01-09T07:20:00Z", detalhe: { mensagemId: "msgE4", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["16-21"], paraChaves: ["16-22"], marcadaEm: "2026-01-09T07:00:00Z", corretorNome: "Daniel", tipoMarcacao: "marcacao", textoAntes: "texto V1" } },
    { acao: "editada", em: "2026-01-09T06:15:00Z", detalhe: { mensagemId: "msgE5", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["1-3"], paraChaves: ["1-2"], marcadaEm: "2026-01-09T06:00:00Z", corretorNome: "Daniel", tipoMarcacao: "marcacao", textoAntes: "Lote 3 Quadra 1 Reservado" } },
    { acao: "apagada", em: "2026-01-09T16:40:00Z", detalhe: { mensagemId: "msgA1", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["9-20"], paraChaves: [], marcadaEm: "2026-01-09T15:37:00Z", corretorNome: "Rafael Sousa", tipoMarcacao: "marcacao" } },
    // APAGADA sem linha cancelada correspondente: o texto vem do
    // próprio evento e o item entra mesmo assim.
    { acao: "apagada", em: "2026-01-09T17:05:00Z", detalhe: { mensagemId: "msgA2", grupoJid: "9@g.us", empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["1-3"], paraChaves: [], marcadaEm: "2026-01-09T16:55:00Z", corretorNome: "Daniel", tipoMarcacao: "venda", texto: "Lote 3 Quadra 1 Vendido" } },
  ],
};

const c = montarCentral(base);
const item = (id: string) => c.horarios.find((h) => h.id === id);
const sousa = c.corretores.find((x) => x.nome === "Rafael Sousa")!.id;

// ── EDITADA ──────────────────────────────────────────────────────
const e1 = item("e1")!;
ok(e1.editadaEm === "2026-01-09T15:02:00Z", "editada: o item que vale carrega a hora da edição");
ok(e1.anteriores?.length === 1 && e1.anteriores[0].lotes[0].q === "2" && e1.anteriores[0].lotes[0].l === "16", "editada: a versão anterior é o lote que valia (Q2 L16)");
ok(e1.anteriores?.[0].texto === "Lote 16 Quadra 2 Vendido", "editada: o texto anterior vem do evento (textoAntes)");

const e2 = item("e2")!;
ok(e2.editadaEm === "2026-01-09T09:30:00Z" && e2.anteriores?.[0].texto === "Lote 15 Quadra 2 Reservado", "editada: sem textoAntes no evento, o texto anterior vem da linha corrigida");
ok(e2.anteriores?.[0].lotes[0].l === "15", "editada: a versão anterior é Q2 L15");

const e3 = item("e3")!;
ok(e3.editadaEm === "2026-01-09T08:20:00Z" && e3.anteriores?.length === 1 && e3.anteriores[0].texto === "" && e3.anteriores[0].lotes[0].l === "14", "editada: sem texto guardado, a versão anterior entra sem citação");

const e4 = item("e4")!;
ok(e4.editadaEm === "2026-01-09T07:20:00Z", "cadeia: a hora é a da ÚLTIMA edição");
ok(e4.anteriores?.length === 2 && e4.anteriores[0].lotes[0].l === "21" && e4.anteriores[0].texto === "texto V1" && e4.anteriores[1].lotes[0].l === "20" && e4.anteriores[1].texto === "texto V0", "cadeia: anteriores da mais recente pra mais antiga (V1, depois V0)");

const e5 = item("e5")!;
ok(!e5.editadaEm && !e5.anteriores, "editada de outro lote NÃO põe selo nesta linha");

// ── APAGADA ──────────────────────────────────────────────────────
const ap = c.horarios.filter((h) => h.msg === "msgA1");
ok(ap.length === 1, "apagada: UM item na lista (não some, não duplica)");
ok(ap[0].apagadaEm === "2026-01-09T16:40:00Z", "apagada: o item carrega a hora em que apagou");
ok(ap[0].texto === "Lote 20 Quadra 9 Reservado", "apagada: o texto original vem da linha cancelada");
ok(ap[0].q === "9" && ap[0].l === "20" && ap[0].c === sousa && ap[0].em === "2026-01-09T15:37:00Z", "apagada: quem marcou, o lote e quando marcou");
ok(ap[0].s !== "contando" && !ap[0].semDestino, "apagada: fora do Contando e das Vencidas — vive no Histórico");
ok(ap[0].grupo === "9@g.us" && ap[0].tipoMarcacao === "marcacao", "apagada: grupo pra abrir a conversa e o tipo da marcação");
ok(!c.lotes.some((x) => x.k === "9-20"), "apagada: o fundo NÃO muda — a marcação desfeita não segura o lote");

const ap2 = c.horarios.filter((h) => h.msg === "msgA2");
ok(ap2.length === 1 && ap2[0].apagadaEm === "2026-01-09T17:05:00Z" && ap2[0].texto === "Lote 3 Quadra 1 Vendido" && ap2[0].tipoMarcacao === "venda", "apagada sem linha cancelada: o item entra com o texto do evento");

// ── NORMAL ───────────────────────────────────────────────────────
const n1 = item("n1")!;
ok(!n1.editadaEm && !n1.apagadaEm && !n1.anteriores, "normal: item sem evento fica exatamente como sempre foi");

// Sem eventos brutos, nada de trilha aparece (nada é retroinventado).
const sem = montarCentral({ ...base, eventos: [] });
ok(sem.horarios.every((h) => !h.apagadaEm && !h.editadaEm), "sem eventos, nenhum item ganha trilha");
ok(!sem.horarios.some((h) => h.msg === "msgA1"), "sem o evento, a apagada não é inventada na lista");

console.log(falhas ? `\n${falhas} FALHAS` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
