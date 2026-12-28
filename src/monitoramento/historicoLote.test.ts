// ─────────────────────────────────────────────────────────────────────────────
// Teste do HISTÓRICO DO LOTE no painel do Ver Mapa (decisão do Rafael,
// 28/12/2026): clicou na bolinha, o painel mostra as opções do lote e —
// se alguém vendeu ou reservou — o histórico: quem, quando, o cliente
// e a origem. A linha do tempo sai só das fontes que o sistema já
// guarda (venda, marcações do Monitoramento, histórico da bolinha e da
// ficha, divergência), sem fonte nova e sem duplicar o mesmo fato.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/historicoLote.test.ts
// ─────────────────────────────────────────────────────────────────────────────
import {
  formatarQuandoHistorico,
  montarHistoricoLote,
  ordenarHistoricoLote,
} from "./historicoLote";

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

const EMP = "1798049392345";
const centralBase: any = {
  corretores: [
    { id: "c-rafael", nome: "Rafael Tavares Matos" },
    { id: "c-daniel", nome: "Daniel Andrade" },
  ],
  horarios: [],
  lotes: [],
};

// ── 1) Formatação de data ────────────────────────────────────────
ok(formatarQuandoHistorico("2026-12-27") === "27/12/2026", "1. data pura vira dd/mm/aaaa");
ok(formatarQuandoHistorico("2026-12-27T15:03:00.000Z") === "27/12/2026 às 12:03", "1. ISO com hora vira data + hora de Santarém");
ok(formatarQuandoHistorico("") === "" && formatarQuandoHistorico(null) === "", "1. sem data, sem texto");

// ── 2) Lote livre e sem passado: histórico vazio ─────────────────
ok(
  montarHistoricoLote({ ponto: { quadra: "36", lote: "20", status: "disponivel", historico: [] }, empId: EMP }).length === 0,
  "2. livre sem passado não tem histórico (o painel mostra só status e opções)"
);

// ── 3) Vendido: a venda registrada entra com corretor e cliente ──
{
  const es = montarHistoricoLote({
    ponto: { quadra: "36", lote: "11", status: "indisponivel", vendaId: "v1", historico: [] },
    venda: { clienteNome: "Maria Silva", vendedor: "Rafael Tavares", dataVenda: "2026-12-26", status: "ativo" },
    empId: EMP,
  });
  ok(es.length === 1 && es[0].tipo === "venda" && es[0].titulo === "Vendido", "3. venda registrada vira a entrada do histórico");
  ok(es[0].detalhe.includes("Rafael Tavares") && es[0].detalhe.includes("Maria Silva"), "3. quem vendeu e o cliente aparecem");
  ok(es[0].quando === "2026-12-26", "3. a data da venda aparece");
}

// ── 4) Reservado pelo Monitoramento: a marcação conta quem/prazo ─
{
  const central = {
    ...centralBase,
    horarios: [
      { id: "m1", emp: EMP, q: "36", l: "12", c: "c-daniel", em: "2026-12-27T15:03:00.000Z", fim: "2026-12-28T15:03:00.000Z", s: "contando", grupo: "g", msg: "x", texto: "Q36 L12" },
      { id: "m2", emp: EMP, q: "36", l: "13", c: "c-daniel", em: "2026-12-27T15:03:00.000Z", fim: "2026-12-28T15:03:00.000Z", s: "contando", grupo: "g", msg: "x", texto: "outro lote" },
    ],
  };
  const es = montarHistoricoLote({
    ponto: {
      quadra: "36", lote: "12", status: "reservado",
      historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Daniel Andrade", data: "2026-12-27T15:03:00.000Z", origem: "monitoramento" }],
    },
    central, empId: EMP,
  });
  const marcacoes = es.filter((e) => e.tipo === "marcacao");
  ok(marcacoes.length === 1 && marcacoes[0].detalhe.includes("Daniel Andrade"), "4. a marcação do lote entra com o nome do corretor (e só a deste lote)");
  ok(marcacoes[0].titulo.includes("contando") && marcacoes[0].detalhe.includes("prazo até"), "4. reserva contando mostra o prazo");
  ok(es.filter((e) => e.tipo === "reserva" || e.tipo === "status").length === 0, "4. a descida no histórico da bolinha NÃO duplica a marcação");
}

// ── 5) Sem a central: a descida no histórico é o registro que vale ─
{
  const es = montarHistoricoLote({
    ponto: {
      quadra: "36", lote: "12", status: "reservado",
      historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Daniel Andrade", clienteNome: "João", data: "2026-12-27T15:03:00.000Z", origem: "monitoramento" }],
    },
    empId: EMP,
  });
  ok(es.length === 1 && es[0].titulo === "Situação: Disponível → Reservado" && es[0].detalhe.includes("Daniel Andrade") && es[0].detalhe.includes("João"),
    "5. sem Monitoramento na tela, o histórico da bolinha conta a reserva (quem + cliente)");
}

// ── 6) O caso rico da Q36 L8: venda dele × marcação do Daniel × mapa azul ─
{
  const central = {
    ...centralBase,
    horarios: [
      { id: "m9", emp: EMP, q: "36", l: "8", c: "c-daniel", em: "2026-12-27T15:03:00.000Z", fim: "2026-12-28T15:03:00.000Z", s: "possivel", grupo: "g", msg: "x", texto: "Q36 L8" },
    ],
  };
  const es = montarHistoricoLote({
    ponto: {
      quadra: "36", lote: "8", status: "indisponivel", vendaId: "v8",
      divergencia: { tipo: "mapa_azul_venda_confirmada", corretor: "Rafael Tavares Matos", cor: "#111827", fonte: "venda", vendaId: "v8", mapaChegouEm: "2026-12-27T12:07:00.000Z", mapaMensagemId: "g:MSG1" },
      historico: [
        { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Daniel Andrade", data: "2026-12-27T15:03:00.000Z", origem: "monitoramento" },
        { tipo: "divergencia_mapa_azul", usuario: "Monitoramento (mapa do grupo)", data: "2026-12-27T12:07:00.000Z", corretor: "Rafael Tavares Matos", fonte: "venda", mapaMensagemId: "g:MSG1" },
      ],
    },
    venda: { clienteNome: "Dayanne Castro", vendedor: "Rafael Tavares", dataVenda: "2026-12-26", status: "ativo" },
    central, empId: EMP,
  });
  const divs = es.filter((e) => e.tipo === "divergencia");
  ok(divs.length === 1 && divs[0].detalhe.includes("Rafael Tavares Matos"), "6. a divergência atual aparece UMA vez, com a venda dele valendo");
  ok(es.some((e) => e.tipo === "venda" && e.detalhe.includes("Dayanne Castro")), "6. a venda dele está no histórico, com a cliente");
  ok(es.some((e) => e.tipo === "marcacao" && e.detalhe.includes("Daniel Andrade")), "6. a marcação do Daniel está no histórico");
  ok(es.filter((e) => e.tipo === "status" || e.tipo === "reserva").length === 0, "6. nada duplicado da descida da marcação");
}

// ── 7) historicoStatus da ficha entra e não duplica o da bolinha ─
{
  const es = montarHistoricoLote({
    ponto: {
      quadra: "9", lote: "3", status: "reservado",
      historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data: "2026-12-20T10:00:00.000Z", origem: "mapa" }],
    },
    info: {
      historicoStatus: [
        { novoStatus: "reservado", usuario: "Rafael Tavares", data: "2026-12-20T10:00:00.000Z", origem: "mapa" },
        { novoStatus: "disponivel", usuario: "Rafael Tavares", data: "2026-12-18T10:00:00.000Z", origem: "mapa" },
      ],
    },
    empId: EMP,
  });
  ok(es.length === 2, "7. ficha e bolinha contam o mesmo fato uma vez só, e o fato só da ficha entra");
}

// ── 8) Contrato gerado e vínculo anterior liberado ───────────────
{
  const es = montarHistoricoLote({
    ponto: {
      quadra: "9", lote: "4", status: "disponivel",
      historico: [
        { tipo: "contrato_gerado", numeroContrato: "CT-123", clienteNome: "Ana", usuario: "Rafael Tavares", data: "2026-12-21T10:00:00.000Z" },
        { clienteAnterior: "Pedro", dataVenda: "2026-12-10", dataLiberacao: "2026-12-15" },
      ],
    },
    empId: EMP,
  });
  ok(es.some((e) => e.tipo === "contrato" && e.detalhe.includes("CT-123")), "8. contrato gerado entra no histórico");
  ok(es.some((e) => e.tipo === "liberacao" && e.detalhe.includes("Pedro")), "8. vínculo anterior liberado entra no histórico");
  ok(es[0].tipo === "contrato", "8. a linha do tempo vem do mais novo pro mais antigo");
}

// ── 9) Reserva vencida: pela marcação e pela guarda na bolinha ───
{
  const central = {
    ...centralBase,
    horarios: [{ id: "m7", emp: EMP, q: "9", l: "5", c: "c-rafael", em: "2026-12-25T10:00:00.000Z", fim: "2026-12-26T10:00:00.000Z", s: "vencida", grupo: "g", msg: "x", texto: "" }],
  };
  const a = montarHistoricoLote({ ponto: { quadra: "9", lote: "5", status: "disponivel", historico: [] }, central, empId: EMP });
  ok(a.length === 1 && a[0].titulo.includes("vencida"), "9. marcação vencida aparece como reserva vencida");
  const b = montarHistoricoLote({ ponto: { quadra: "9", lote: "5", status: "disponivel", historico: [], reservaVencida: { corretor: "Daniel Andrade", data: "2026-12-26T10:00:00.000Z" } }, empId: EMP });
  ok(b.length === 1 && b[0].detalhe.includes("Daniel Andrade"), "9. sem a central, a reserva vencida guardada na bolinha aparece");
}

// ── 10) Ordenação da linha do tempo ──────────────────────────────
{
  const es = ordenarHistoricoLote([
    { tipo: "status", titulo: "antiga", detalhe: "", quando: "2026-12-20T10:00:00.000Z" },
    { tipo: "venda", titulo: "nova", detalhe: "", quando: "2026-12-27T10:00:00.000Z" },
    { tipo: "status", titulo: "sem data", detalhe: "", quando: null },
  ]);
  ok(es[0].titulo === "nova" && es[2].titulo === "sem data", "10. mais novo primeiro, sem data por último");
}

console.log(`\n${total - falhas}/${total} PASS`);
if (falhas) process.exit(1);
