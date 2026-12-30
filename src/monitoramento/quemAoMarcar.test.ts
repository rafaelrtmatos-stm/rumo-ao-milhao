// Testes do "QUEM VENDEU / QUEM RESERVOU" AO MARCAR (ordem do
// Rafael, 30/12/2026 — extensão do "Editar quem vendeu" do PR
// #59): a escolha do corretor entra nas AÇÕES DE MARCAR da barra
// da seleção do Mapa por corretor, na MESMA folha de corretores:
//   · Opções → "Marcar como vendido" abre "Quem vendeu estes N
//     lotes?" ANTES de gravar; marca primeiro, atribui depois
//     (decisão dono:), e tentar de novo não remarca a venda;
//   · o botão Reservar abre "Quem reservou estes N lotes?" antes
//     do cartão de confirmação; a confirmação grava a reserva
//     (retrato da seleção) e atribui em seguida, sem duplicar
//     passos em nova tentativa;
//   · o "Editar quem vendeu" (só trocar o corretor) fica como está.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/quemAoMarcar.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO da tela lendo a estrutura dos componentes (o motor
// é testado em server/monitoramentoCentral.test.ts).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
const trecho = (de: string, ate: string) => {
  const i = central.indexOf(de);
  const j = central.indexOf(ate, i + de.length);
  return i >= 0 && j > i ? central.slice(i, j) : "";
};

// ── 1) Vendido: a folha entra ANTES da marcação ─────────────
ok(
  central.includes('if (status === "indisponivel")') && central.includes("setQuemMarcarAberto(true)"),
  "1. Opções → 'Marcar como vendido' abre a folha de corretores antes de gravar"
);
const trechoV = trecho("const aplicarMarcarVendido", "const selQuem");
ok(
  trechoV.indexOf('onMarcarStatusLotes(atual.id, lotes, "indisponivel")') >= 0 &&
    trechoV.indexOf('mandar("central/decidir"') > trechoV.indexOf('onMarcarStatusLotes(atual.id, lotes, "indisponivel")'),
  "2. marcou vendido PRIMEIRO, atribuiu quem vendeu DEPOIS (decisão dono:)"
);
ok(
  trechoV.includes("vendaMarcadaRef") && central.includes("if (!vendaMarcadaRef.current)"),
  "3. tentar de novo depois de falha na atribuição NÃO remarca a venda"
);
ok(
  central.includes("quemMarcarAberto &&") && central.includes('rotuloFolha="Quem vendeu"'),
  "4. a folha do vendido é a mesma de corretores, com o título 'Quem vendeu'"
);
ok(
  trechoV.includes('rotulo: c ? `Quem vendeu: ${nomeC(d, c)}` : "Sem corretor"'),
  "5. 'Sem corretor' na folha do vendido grava a decisão vazia (venda sem atribuição)"
);

// ── 2) Reservado: a folha entra ANTES do cartão ─────────────
const trechoP = trecho("const pedirReservaSel", "const escolherQuemReserva");
ok(
  trechoP.includes("setQuemReservaAberto(true)") && !trechoP.includes("setConfirmandoReserva(true)"),
  "6. o botão Reservar abre a folha 'Quem reservou?' — o cartão vem depois da escolha"
);
ok(
  trechoP.includes("setReservaSel({") && trechoP.includes("fluxoReservaRef.current = { marcado: false, atribuido: false }"),
  "7. o Reservar guarda o retrato da seleção e zera o fluxo a cada pedido"
);
const trechoE = trecho("const escolherQuemReserva", "const confirmarReservaSel");
ok(
  trechoE.includes("setQuemReserva(c)") && trechoE.includes("setConfirmandoReserva(true)"),
  "8. escolheu quem reservou → guarda a escolha e abre o cartão de confirmação"
);
ok(
  central.includes("Quem reservou ${reservaSel.lotes.length === 1"),
  "9. a folha pergunta 'Quem reservou estes N lotes?'"
);

// ── 3) Confirmar reserva: marca, atribui, posta ─────────────
const trechoC = trecho("const confirmarReservaSel", "const repostarReserva");
ok(
  trechoC.indexOf('"reservado", { aguardandoGrupo: true }') >= 0 &&
    trechoC.indexOf('mandar("central/decidir"') > trechoC.indexOf('"reservado", { aguardandoGrupo: true }') &&
    trechoC.indexOf("onPostarReserva(devId, entra)") > trechoC.indexOf('mandar("central/decidir"'),
  "10. confirmar: grava a reserva, atribui quem reservou e só então posta no grupo"
);
ok(
  trechoC.includes("reservaSel.lotes") && trechoC.includes("if (!fluxoReservaRef.current.marcado)") && trechoC.includes("if (!fluxoReservaRef.current.atribuido)"),
  "11. a confirmação trabalha com o retrato e não duplica reserva nem atribuição"
);
ok(
  trechoC.includes('r: quemReserva ?? ""') && trechoC.includes('rotulo: quemReserva ? `Quem reservou: ${nomeC(d, quemReserva)}` : "Reserva sem corretor"'),
  "12. a atribuição usa a escolha da folha — inclusive 'sem corretor' (r vazio)"
);
ok(
  central.includes("A reserva entra {nomeDaReserva}") && central.includes("Reserva feita ${nomeRes}"),
  "13. cartão e avisos dizem no nome de quem a reserva entrou"
);

// ── 4) O que NÃO muda ────────────────────────────────────────
ok(
  central.includes("onEditarQuemVendeu={d.admin ?") && central.includes("const aplicarQuemVendeu") && central.includes("Quem vendeu atualizado em"),
  "14. o 'Editar quem vendeu' do PR #59 segue como está"
);
ok(
  central.includes("onMarcar={d.admin && onMarcarStatusLotes ? marcarSel : undefined}") &&
    central.includes("onReservar={d.admin && onMarcarStatusLotes && onPostarReserva ? pedirReservaSel : undefined}"),
  "15. a barra segue ligada às mesmas ações (Opções e Reservar)"
);

console.log(
  falhas === 0
    ? "\nTodos os testes do Quem ao Marcar passaram."
    : `\n${falhas} teste(s) do Quem ao Marcar FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
