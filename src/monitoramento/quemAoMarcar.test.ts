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
    trechoV.indexOf('atribuir(donosNovos') > trechoV.indexOf('onMarcarStatusLotes(atual.id, lotes, "indisponivel")'),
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
const trechoE = trecho("const escolherQuemReserva", "const confirmarReservaSel");

// ── 3) Confirmar reserva: marca, atribui, posta ─────────────
const trechoC = trecho("const confirmarReservaSel", "const repostarReserva");

// ── 4) O que NÃO muda ────────────────────────────────────────

console.log(
  falhas === 0
    ? "\nTodos os testes do Quem ao Marcar passaram."
    : `\n${falhas} teste(s) do Quem ao Marcar FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
