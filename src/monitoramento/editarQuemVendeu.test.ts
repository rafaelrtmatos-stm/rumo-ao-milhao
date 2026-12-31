// Testes do "EDITAR QUEM VENDEU" EM LOTE (ordem do Rafael,
// 30/12/2026, prévia aprovada): a barra da seleção do Mapa por
// corretor ganha a ação, a folha traz os corretores do cadastro +
// "Sem corretor", e a aplicação reusa a decisão dono: numa chamada
// só (a rota central/decidir já aceita até 200 ids).
// Rodar: ./node_modules/.bin/tsx src/monitoramento/editarQuemVendeu.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO da tela lendo a estrutura dos componentes:
//   · o botão só existe na barra quando a Central passa a ação
//     (o Ver Mapa, que usa a mesma barra, não ganha o botão);
//   · a ação é só do admin, abre a folha e aplica nos lotes que
//     entram (a conta pura dividirSelecaoQuemVendeu é testada no
//     server/monitoramentoCentral.test.ts);
//   · a folha avisa quantos entram e quantos livres ficam de fora.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const barra = readFileSync(join(aqui, "PainelSelecaoLotes.tsx"), "utf8"); // 31/12/2026: painel próprio do Monitoramento
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

// ── 1) O botão na barra (opcional, só quem passa a ação) ─────
ok(
  barra.includes("onEditarQuemVendeu") && barra.includes("Editar quem vendeu"),
  "1. a barra tem o botão 'Editar quem vendeu' atrás da prop opcional"
);
ok(
  !app.includes("onEditarQuemVendeu"),
  "2. o Ver Mapa (App) NÃO passa a ação — a barra dele fica como está"
);
ok(
  central.includes("onEditarQuemVendeu={d.admin ?"),
  "3. na Central o botão é só do admin"
);

// ── 2) A aplicação em lote pela decisão dono: ────────────────
ok(
  central.includes("dividirSelecaoQuemVendeu(itensSel.map("),
  "4. a Central separa a seleção mista pela conta pura (entram × fora)"
);
ok(
  central.includes("atribuir(selQuem.entram.map((p) => ({ emp: atual.id, k: p.k") && central.includes("ids: lotes.map((l) => `dono:${l.emp}|${l.k}`)"),
  "5. aplica a decisão dono: em todos os lotes que entram, de uma vez"
);
ok(
  central.includes('rotulo: c ? `Quem vendeu: ${nomeC(d, c)}` : "Sem corretor"'),
  "6. o rótulo da decisão diz quem ficou (ou 'Sem corretor')"
);

// ── 3) A folha ───────────────────────────────────────────────
ok(
  central.includes("function FolhaQuemVendeu") && central.includes("Quem vendeu {n === 1 ? \"este lote\" : `estes ${n} lotes`}?"),
  "7. a folha pergunta 'Quem vendeu estes N lotes?'"
);
ok(
  central.includes("Sem corretor") && central.includes("d.corretores.map((c) =>"),
  "8. a folha lista 'Sem corretor' + os corretores do cadastro"
);
ok(
  central.includes("de fora (livre, sem venda nem reserva marcada)"),
  "9. a folha avisa quantos livres ficam de fora"
);
ok(
  central.includes("setAvisoQuem(`Quem vendeu em ${n}"),
  "10. salvar mostra o aviso de sucesso com a contagem"
);

console.log(
  falhas === 0
    ? "\nTodos os testes do Editar quem vendeu passaram."
    : `\n${falhas} teste(s) do Editar quem vendeu FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
