// Testes de FIAÇÃO das duas funções manuais (pedido do Rafael,
// 01/01/2027). Sem infra de DOM neste projeto, estes testes
// travam a organização das telas lendo a estrutura dos
// componentes (mesmo padrão de telaCheiaMonitoramento.test.ts):
//   · Função A — a folha "Quem reservou?" (FormReservar, a MESMA
//     folha compartilhada pela Central e pelo Ver Mapa) tem o
//     campo "Horário da reserva" e a confirmação entrega o
//     horário escolhido em `quando`; os dois chamadores passam
//     `em: ....quando` pra reserva do servidor;
//   · Função B — o cartãozinho do "Último PDF" do Mapa por
//     corretor (o cartão que SEMPRE existiu no canto superior
//     esquerdo do mapa, SEM selo nem ícone novo — correção dele,
//     01/01) mostra a última importação AUTOMÁTICA (mapasAuto do
//     servidor, que pula as linhas manuais) e, ao tocar (só
//     admin), abre a folha de importar; a folha manda o arquivo
//     + o horário pra rota /monitoramento/importar-mapa.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/funcoesManuaisUi.test.ts
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const painel = readFileSync(join(aqui, "PainelSelecaoLotes.tsx"), "utf8");
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const app = readFileSync(join(aqui, "../App.tsx"), "utf8");
const servidor = readFileSync(join(aqui, "../../server/monitoramentoWebhook.ts"), "utf8");

let falhas = 0, total = 0;
const ok = (c: unknown, nome: string) => {
  total++;
  if (c) console.log("PASS ", nome);
  else { falhas++; console.log("FAIL ", nome); }
};

// ── Função A ─────────────────────────────────────────────────
ok(painel.includes("Horário da reserva"), "A. a folha de reservar tem o campo de horário");
ok(painel.includes('type="datetime-local"'), "A. o campo é data e hora");
ok(painel.includes("useState(agoraInputLocal)"), "A. o campo nasce com o agora");
ok(painel.includes("quando: inputLocalParaISO(quando)"), "A. a confirmação entrega o horário escolhido");
ok(central.includes("em: escolha.quando"), "A. a Central passa o horário pra reserva do servidor");
ok(app.includes("em: e.quando"), "A. o Ver Mapa passa o horário pra reserva do servidor");

// ── Função A, escopo (correção dele, 01/01 11:54) ───────────
// Horário é SÓ da reserva: a folha "Quem vendeu?" (venda) NÃO
// ganha campo de data/hora nenhum — fica como sempre foi.
{
  const iFolha = central.indexOf("function FolhaQuemVendeu");
  const folhaVenda = iFolha >= 0 ? central.slice(iFolha, iFolha + 6000) : "";
  ok(iFolha >= 0 && !folhaVenda.includes("datetime-local") && !folhaVenda.includes("Horário"), "A-escopo. a folha 'Quem vendeu?' NÃO tem campo de horário nenhum");
  const camposPainel = painel.split('type="datetime-local"').length - 1;
  const camposCentral = central.split('type="datetime-local"').length - 1;
  ok(camposPainel === 1, "A-escopo. no painel só existe UM campo de data/hora: o da reserva");
  ok(camposCentral === 1, "A-escopo. na Central só existe UM campo de data/hora: o da importação de mapa (Função B)");
}

// ── Função B ─────────────────────────────────────────────────
ok(central.includes("setImportarAberto(true)"), "B. tocar no cartãozinho do Último PDF abre a folha de importar");
ok(!central.includes("<Upload size={12}"), "B. NENHUM selo/ícone novo no canto do mapa (o Upload do cartão saiu)");
ok(central.includes("Último PDF: "), "B. o cartão de sempre segue no canto, com o mesmo texto");
ok(central.includes("pdfAuto") && central.includes("d.mapasAuto"), "B. o cartão mostra a última importação AUTOMÁTICA (mapasAuto)");
ok(servidor.includes("mapasAuto") && servidor.includes("d.grupo_jid === GRUPO_IMPORTACAO_MANUAL"), "B. o servidor monta mapasAuto pulando as importações manuais");
ok(central.includes("function FolhaImportarMapa"), "B. a folha de importar existe");
ok(central.includes("Horário em que o mapa foi salvo"), "B. a folha tem o horário do mapa (nasce com o agora)");
ok(central.includes('"/api/monitoramento/importar-mapa"'), "B. a folha envia pra rota de importar mapa");
ok(central.includes("arquivoImportadoParaPdf"), "B. imagem é convertida em PDF no aparelho antes de enviar");
ok(central.includes("mapa_mais_novo"), "B. a folha mostra o desfecho 'mapa mais novo já existe'");
ok(central.includes("leitura_falhou"), "B. a folha mostra o desfecho 'a leitura falhou'");
ok(central.includes("onRecarregar={() => void carregar()}"), "B. importar recarrega a Central (Mapas recebidos e o mapa se atualizam; o cartão segue marcando só o automático)");

console.log(`\n${total - falhas}/${total}`);
if (falhas) process.exit(1);
