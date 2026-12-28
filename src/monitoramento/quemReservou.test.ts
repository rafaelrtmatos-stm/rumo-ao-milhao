// ─────────────────────────────────────────────────────────────────────────────
// Teste do POP-UP DA BOLINHA RESERVADA COM O NOME DE QUEM RESERVOU
// (ordem do Rafael, 27/12/2026): ao tocar numa bolinha reservada no
// mapa da aba Empreendimentos, primeiro abre o pop-up com o nome de
// quem reservou; depois, no mesmo pop-up, a opção de mudar o status.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/quemReservou.test.ts
//
// Parte 1: a regra pura (quemReservou) com os formatos reais de
// histórico que o sistema grava. Parte 2: a estrutura do App.tsx —
// o bloco "Reservado por" existe nas duas fichas do LotDashboard e
// vem ANTES da área "Situação do lote" (mudar status).
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { quemReservou } from "./quemReservou";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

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

// ── 1) Reserva do Monitoramento: nome do corretor + cliente ────
{
  const ponto = {
    status: "reservado",
    historico: [
      {
        tipo: "alteracao_status",
        de: "disponivel",
        para: "reservado",
        usuario: "Marlon Vinhote",
        data: "2026-12-27T11:43:33.000Z",
        origem: "monitoramento",
        clienteNome: "Fulano de Tal",
      },
    ],
  };
  const q = quemReservou(ponto);
  ok(
    q?.nome === "Marlon Vinhote" &&
      q?.clienteNome === "Fulano de Tal" &&
      q?.origem === "monitoramento",
    "1. reserva do Monitoramento: nome do corretor e do cliente"
  );
}

// ── 2) Reserva manual: nome vem do historicoStatus da ficha ────
{
  const ponto = { status: "reservado", historico: [] };
  const info = {
    status: "reservado",
    historicoStatus: [
      {
        statusAnterior: "disponivel",
        novoStatus: "reservado",
        data: "2026-12-20T10:00:00.000Z",
        origem: "mapa",
        usuario: "Rafael Tavares",
        clienteNome: null,
      },
    ],
  };
  const q = quemReservou(ponto, info);
  ok(
    q?.nome === "Rafael Tavares" && q?.data === "2026-12-20T10:00:00.000Z",
    "2. sem histórico na bolinha: nome vem do historicoStatus da ficha"
  );
}

// ── 3) Vale a reserva MAIS RECENTE ──────────────────────────────
{
  const ponto = {
    status: "reservado",
    historico: [
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Corretor A", data: "2026-12-01T10:00:00.000Z" },
      { tipo: "alteracao_status", de: "reservado", para: "disponivel", usuario: "Corretor A", data: "2026-12-02T10:00:00.000Z" },
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Corretor B", data: "2026-12-03T10:00:00.000Z", origem: "monitoramento" },
    ],
  };
  const q = quemReservou(ponto);
  ok(q?.nome === "Corretor B", "3. liberou e reservou de novo: vale quem reservou por último");
}

// ── 4) Reserva sem autor: devolve data/origem, nome null ───────
{
  const ponto = {
    status: "reservado",
    historico: [
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: null, data: "2026-12-10T10:00:00.000Z", origem: "manual" },
    ],
  };
  const q = quemReservou(ponto);
  ok(
    q !== null && q.nome === null && q.data === "2026-12-10T10:00:00.000Z" && q.origem === "manual",
    "4. reserva antiga sem autor: mostra o que houver (data/origem), sem inventar nome"
  );
}

// ── 5) Lote NÃO reservado: null (nenhuma regressão) ────────────
{
  ok(quemReservou({ status: "disponivel", historico: [] }) === null, "5a. disponível: null");
  ok(
    quemReservou({
      status: "indisponivel",
      historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "X", data: "2026-12-01T10:00:00.000Z" }],
    }) === null,
    "5b. vendido/indisponível: null (o nome é só da reserva atual)"
  );
}

// ── 6) Reservado sem nenhum registro: null ─────────────────────
{
  ok(
    quemReservou({ status: "reservado", historico: [] }, { status: "reservado", historicoStatus: [] }) === null,
    "6. reservado sem registro nenhum: null (tela usa a mensagem genérica)"
  );
}

// ── 7) Fallback da camada do Monitoramento ─────────────────────
{
  const q = quemReservou({ status: "reservado", historico: [] }, undefined, "Daniel Andrade");
  ok(q?.nome === "Daniel Andrade" && q?.origem === "monitoramento", "7. sem histórico: usa o nome da camada do Monitoramento quando a tela tem");
}

// ── 8) Estrutura no App.tsx ────────────────────────────────────
ok(app.includes('from "./monitoramento/quemReservou"'), "8a. App importa quemReservou");
ok(app.includes("renderQuemReservou"), "8b. LotDashboard tem o bloco de quem reservou");
ok(app.includes("Reservado por:"), "8c. o bloco mostra 'Reservado por:'");

{
  // No modal da bolinha, o bloco de quem reservou vem ANTES da
  // área "Situação do lote" (a opção de mudar o status).
  const ini = app.indexOf("const renderSelectedPointModal");
  const fim = app.indexOf("const renderMapaFullscreenEdit");
  const modal = app.slice(ini, fim > ini ? fim : undefined);
  const iQuem = modal.indexOf("renderQuemReservou(ponto)");
  const iSituacao = modal.indexOf("renderSituacaoLote(ponto, temVenda)");
  ok(iQuem > -1 && iSituacao > -1 && iQuem < iSituacao, "8d. modal: nome de quem reservou ANTES da troca de status");
}
{
  // Na gaveta do modo Simples, idem: o bloco entra antes do
  // renderSituacaoLote daquela ficha.
  const ini = app.indexOf("GAVETA INFERIOR MINIMALISTA DE VENDAS LITE");
  const trecho = app.slice(ini, ini + 12000);
  const iQuem = trecho.indexOf("renderQuemReservou(selectedPoint)");
  const iSituacao = trecho.indexOf("renderSituacaoLote(selectedPoint");
  ok(iQuem > -1 && iSituacao > -1 && iQuem < iSituacao, "8e. gaveta do modo Simples: nome ANTES da troca de status");
}

// ── 9) Reposta sem autor NÃO apaga o nome (caso real, Paes 2 Q9) ──
// A reserva do próprio Rafael foi reposta no histórico por uma
// entrada com usuario null; o nome está na entrada logo abaixo.
{
  const ponto = {
    status: "reservado",
    historico: [
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares Corretor", data: "2026-12-26T22:40:58.000Z", origem: "monitoramento", mensagemId: "ABC" },
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: null, data: "2026-12-27T11:43:11.416Z", texto: "reserva do corretor Rafael Tavares Corretor reposta conforme Monitoramento" },
    ],
  };
  const q = quemReservou(ponto);
  ok(q?.nome === "Rafael Tavares Corretor", "9. reposta sem autor: o nome vem da entrada original da mesma reserva");
}

// ── 10) A reposta não rouba o nome do ciclo anterior ────────────
{
  const ponto = {
    status: "reservado",
    historico: [
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Corretor A", data: "2026-12-01T10:00:00.000Z" },
      { tipo: "alteracao_status", de: "reservado", para: "disponivel", usuario: "Corretor A", data: "2026-12-02T10:00:00.000Z" },
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: null, data: "2026-12-03T10:00:00.000Z" },
    ],
  };
  const q = quemReservou(ponto);
  ok(q !== null && q.nome === null, "10. reserva nova sem autor: NÃO herda o nome da reserva anterior");
}

// ── 11) Reserva manual dele: `usuario` é o e-mail do logado ────
// Com o resolvedor (cadastro de usuários), sai o nome; sem ele,
// e-mail nunca é exibido como nome.
{
  const ponto = {
    status: "reservado",
    historico: [
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "rafaelrtmatos@gmail.com", data: "2026-12-20T10:00:00.000Z", origem: "mapa" },
    ],
  };
  const resolver = (r: string) => (r.toLowerCase() === "rafaelrtmatos@gmail.com" ? "Rafael Tavares Matos" : null);
  ok(quemReservou(ponto, undefined, null, resolver)?.nome === "Rafael Tavares Matos", "11a. e-mail do logado resolvido pro nome do cadastro de usuários");
  ok(quemReservou(ponto)?.nome === null, "11b. sem resolvedor: e-mail não vira nome");
}

// ── 12) Histórico sem nome: a camada do Monitoramento decide ────
{
  const ponto = {
    status: "reservado",
    historico: [
      { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: null, data: "2026-12-10T10:00:00.000Z", origem: "monitoramento" },
    ],
  };
  const q = quemReservou(ponto, undefined, "Max Igor");
  ok(q?.nome === "Max Igor" && q?.origem === "monitoramento", "12. histórico sem nome: usa o nome da camada do Monitoramento");
}

// ── 13) Reposta sem autor no historicoStatus da ficha ───────────
{
  const ponto = { status: "reservado", historico: [] };
  const info = {
    status: "reservado",
    historicoStatus: [
      { statusAnterior: "disponivel", novoStatus: "reservado", usuario: "Daniel Andrade", data: "2026-12-21T09:00:00.000Z", origem: "monitoramento" },
      { statusAnterior: "disponivel", novoStatus: "reservado", usuario: null, data: "2026-12-27T11:43:11.416Z", origem: "monitoramento" },
    ],
  };
  ok(quemReservou(ponto, info)?.nome === "Daniel Andrade", "13. ficha: reposta sem autor não apaga o nome");
}

console.log(`\n${total - falhas}/${total} passaram`);
if (falhas) process.exit(1);
