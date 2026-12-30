// Testes da ABA MONITORAMENTO LIMPA (ordem do Rafael, 30/12/2026):
// saem as abas "Painel / Configuração" e o botão "+ Marcar lote".
// Rodar: ./node_modules/.bin/tsx src/monitoramento/monitoramentoLimpo.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO da tela lendo a estrutura dos componentes:
//   · a Central NÃO renderiza mais o alternador Painel/Configuração
//     nem o botão "+ Marcar lote" (a marcação é pelo mapa);
//   · a seção abre direto no Painel: os blocos na ordem salva
//     (ordenarBlocos) são o ramo padrão da renderização;
//   · a Configuração do Monitoramento continua alcançável — e só
//     pelo admin — pela engrenagem (evento "monitoramento-config",
//     PR #50), e tem volta pro Painel ("Voltar ao painel");
//   · no App, a engrenagem fora do Monitoramento segue pras
//     Configurações gerais (nada mudou lá).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

// ── 1) O que SAIU ─────────────────────────────────────────────
ok(
  !central.includes('{ v: "painel", t: "Painel" }') && !central.includes('{ v: "config", t: "Configuração" }'),
  "1. a Central não renderiza mais as abas Painel/Configuração"
);
ok(
  !central.includes("+ Marcar lote") && !central.includes("<MarcarLote") && !central.includes("setMarcando"),
  "2. a Central não tem mais o botão '+ Marcar lote' nem abre a folha dele"
);
ok(
  !central.includes('useState("painel")') && !central.includes("setAba("),
  "3. o estado do alternador de abas (aba/setAba) não existe mais"
);

// ── 2) A seção abre direto no Painel ──────────────────────────
ok(
  central.includes('useState(false)') && central.includes("configAberta"),
  "4. a vista começa fechada pra Configuração: abre no Painel"
);
ok(
  central.includes("ordenarBlocos(d.ordemBlocos).map("),
  "5. os blocos seguem renderizados na ordem salva por ele (PRs #50/#51)"
);

// ── 3) A Configuração continua alcançável, só do admin ───────
ok(
  central.includes('window.addEventListener("monitoramento-config"') && central.includes("setConfigAberta(true)"),
  "6. a engrenagem (evento do App) segue abrindo a Configuração do Monitoramento"
);
ok(
  central.includes("configAberta && d.admin"),
  "7. a Configuração só aparece pro admin — usuário comum nunca alcança"
);
ok(
  central.includes("Voltar ao painel") && central.includes("setConfigAberta(false)"),
  "8. a Configuração tem volta pro Painel (sem as abas, ninguém fica preso nela)"
);
ok(
  central.includes("<ConfigMonitoramento"),
  "9. a vista da Configuração é a mesma de sempre (ConfigMonitoramento)"
);

// ── 4) O App não mudou ────────────────────────────────────────
ok(
  app.includes('section === "monitoramento" && isAdmin ? () => window.dispatchEvent(new Event("monitoramento-config"))'),
  "10. no Monitoramento (admin), a engrenagem do topo dispara o evento da seção"
);
ok(
  app.includes('setSection("config")'),
  "11. fora do Monitoramento, a engrenagem segue pras Configurações gerais"
);

console.log(
  falhas === 0
    ? "\nTodos os testes do Monitoramento limpo passaram."
    : `\n${falhas} teste(s) do Monitoramento limpo FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
