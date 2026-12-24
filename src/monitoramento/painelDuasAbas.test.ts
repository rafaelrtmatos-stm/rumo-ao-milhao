// Testes das DUAS ABAS do Painel do Monitoramento (rodada
// 23/12/2026). Rodar: ./node_modules/.bin/tsx src/monitoramento/painelDuasAbas.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO da tela lendo a estrutura dos componentes:
//   · a aba principal (Painel) tem, nesta ordem (reorganização
//     24/12/2026): Alertas pra decidir → barrinha de alertas →
//     Marcações de lotes → Ranking geral → Mapas — e NENHUM
//     controle de configuração (nem a linha de status do
//     Agente: micro-correção 23/12/2026, ela foi pra
//     Configuração, discreta num canto);
//   · a aba Configuração (só admin) concentra: Conexão, Grupos,
//     Status+Pacote do Agente, a linha compacta de status do
//     Agente e Alerta do corretor e prazos (incl. o campo do
//     prazo da reserva);
//   · o usuário comum nunca alcança a Configuração
//     (naConfig exige isAdmin; a barra de abas é só-admin).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const painel = readFileSync(join(aqui, "PainelMonitoramento.tsx"), "utf8");
const bloco = readFileSync(join(aqui, "BlocoAgente.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

// ── 1) As travas de papel/aba ─────────────────────────────────
ok(
  painel.includes('useState<"painel" | "configuracao">'),
  "1. estado da aba existe (painel | configuracao)"
);
ok(
  painel.includes('const naPrincipal = !isAdmin || abaPainel === "painel";'),
  "1. naPrincipal: usuário comum está sempre na principal"
);
ok(
  painel.includes('const naConfig = isAdmin && abaPainel === "configuracao";'),
  "1. naConfig exige isAdmin — comum nunca alcança a Configuração"
);
ok(
  entre(painel, 'aria-label="Seções do Monitoramento"', "").length > 0 &&
    painel.indexOf("isAdmin && (") < painel.indexOf('aria-label="Seções do Monitoramento"') &&
    painel.indexOf('aria-label="Seções do Monitoramento"') -
      painel.lastIndexOf("isAdmin && (", painel.indexOf('aria-label="Seções do Monitoramento"')) <
      400,
  "1. a barra de abas é renderizada sob isAdmin"
);

// ── 2) Aba principal: ordem das seções de informação ──────────
// REORGANIZAÇÃO 24/12/2026 (substitui a ordem antiga de seções
// abertas): Alertas pra decidir (BlocoAgente) → barrinha
// "Duplicidades e revisão" → bloco "Marcações de lotes" → bloco
// "Ranking geral" → bloco "Mapas". Nada de pastas de grupos nem
// de históricos picados na principal.
const principal = entre(painel, "{naPrincipal && (", "{naConfig && (");
ok(principal.length > 0, "2. bloco da aba principal existe");
const ordem = [
  "<BlocoAgente",
  '"Duplicidades e revisão"',
  '"Marcações de lotes"',
  '"Ranking geral"',
  '"Mapas"',
];
let pos = -1;
let ordemOk = true;
for (const m of ordem) {
  const i = principal.indexOf(m, pos + 1);
  if (i < 0) {
    ordemOk = false;
    console.log(`   (faltou ou fora de ordem: ${m})`);
    break;
  }
  pos = i;
}
ok(
  ordemOk,
  "2. ordem na principal: Alertas → Duplicidades e revisão → Marcações → Ranking → Mapas"
);
ok(
  !principal.includes("Grupos de vários empreendimentos") &&
    !principal.includes("<HistoricoAtualizacoes"),
  "2. pastas de grupos e histórico solto FORA da principal"
);

// ── 3) Aba principal: NENHUM controle de configuração ─────────
for (const proibido of [
  "ConexaoWhatsappLive",
  "GruposWhatsappLive",
  "AgenteConfiguracao",
  "<LinhaStatusAgente",
  "Pacote de ligação",
  "Prazo da reserva:",
  'id="mon-conexao"',
]) {
  ok(
    !principal.includes(proibido),
    `3. principal sem configuração: fora "${proibido}"`
  );
}

// ── 4) Aba Configuração: todos os ajustes, nada perdido ──────
const config = entre(painel, "{naConfig && (");
for (const esperado of [
  'id="mon-conexao"',
  "ConexaoWhatsappLive",
  "GruposWhatsappLive",
  "Grupos ligados ao robô",
  "<AgenteConfiguracao",
  "<LinhaStatusAgente",
  "Alerta do corretor e prazos",
  "Prazo da reserva:",
  "prazoReservaHoras",
]) {
  ok(config.includes(esperado), `4. configuração contém "${esperado}"`);
}

// ── 5) BlocoAgente.tsx: quem mora em cada aba ─────────────────
ok(
  bloco.includes("export function LinhaStatusAgente"),
  "5. LinhaStatusAgente (compacta) existe — e mora na Configuração (itens 3 e 4)"
);
ok(
  bloco.includes("export function AgenteConfiguracao"),
  "5. AgenteConfiguracao existe"
);
const soAlertas = entre(
  bloco,
  "export function BlocoAgente",
  "export function AgenteConfiguracao"
);
ok(
  soAlertas.includes("Alertas pra decidir"),
  "5. BlocoAgente (principal) é o bloco de Alertas pra decidir"
);
ok(
  !soAlertas.includes("<PacoteLigacaoAgente"),
  "5. o Pacote de ligação NÃO está mais no bloco da principal"
);
ok(
  !soAlertas.includes("STATUS DO AGENTE"),
  "5. o Status completo NÃO está mais no bloco da principal"
);
const configAgente = entre(bloco, "export function AgenteConfiguracao");
ok(
  configAgente.includes("<PacoteLigacaoAgente />"),
  "5. o Pacote de ligação vive na AgenteConfiguracao"
);
ok(
  configAgente.includes("Grupos que o agente monitora"),
  "5. os grupos monitorados vivem na AgenteConfiguracao"
);
ok(
  soAlertas.includes("onAbrirConfiguracao"),
  "5. alerta de conexão caída leva pra aba Configuração"
);

console.log(
  falhas === 0
    ? "\nTodos os testes das duas abas do Painel passaram."
    : `\n${falhas} teste(s) das duas abas FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
