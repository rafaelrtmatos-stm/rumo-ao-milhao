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
const folha = readFileSync(join(aqui, "FolhaImportar.tsx"), "utf8");
const jobsCliente = readFileSync(join(aqui, "importacaoJobsCliente.ts"), "utf8");
const indicador = readFileSync(join(aqui, "IndicadorImportacao.tsx"), "utf8");
const config = readFileSync(join(aqui, "ConfigMonitoramento.tsx"), "utf8");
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
  const camposFolha = folha.split('type="datetime-local"').length - 1;
  ok(camposPainel === 1, "A-escopo. no painel só existe UM campo de data/hora: o da reserva");
  ok(camposCentral === 0, "A-escopo. a Central não tem campo de data/hora (a folha de importar mora em FolhaImportar.tsx)");
  ok(camposFolha === 1, "A-escopo. na folha de importar só existe UM campo de data/hora: o do mapa (Função B) — a conversa usa o horário do arquivo");
}

// ── Função B ─────────────────────────────────────────────────
ok(central.includes("setImportarAberto(true)"), "B. tocar no cartãozinho do Último PDF abre a folha de importar");
ok(!central.includes("<Upload size={12}"), "B. NENHUM selo/ícone novo no canto do mapa (o Upload do cartão saiu)");
ok(central.includes("Último PDF: "), "B. o cartão de sempre segue no canto, com o mesmo texto");
ok(central.includes("pdfAuto") && central.includes("d.mapasAuto"), "B. o cartão mostra a última importação AUTOMÁTICA (mapasAuto)");
ok(servidor.includes("mapasAuto") && servidor.includes("d.grupo_jid === GRUPO_IMPORTACAO_MANUAL"), "B. o servidor monta mapasAuto pulando as importações manuais");
ok(folha.includes("function FolhaImportarMapa"), "B. a folha de importar mapa existe (FolhaImportar.tsx)");
ok(folha.includes("Horário em que o mapa foi salvo"), "B. a folha tem o horário do mapa (nasce com o agora)");
ok(jobsCliente.includes('"/api/monitoramento/importacoes/iniciar"'), "B. a folha abre o JOB de importação (segundo plano)");
ok(servidor.includes('"/monitoramento/importacoes/iniciar"'), "B. a rota de iniciar o job existe no servidor");
ok(jobsCliente.includes("createSignedUploadUrl") || jobsCliente.includes("signedUrl"), "B. o arquivo sobe DIRETO pro Storage (URL assinada, fora do corpo da API)");
ok(folha.includes("arquivoImportadoParaPdf"), "B. imagem é convertida em PDF no aparelho antes de enviar");
ok(jobsCliente.includes("mapa_mais_novo"), "B. o resumo mostra o desfecho 'mapa mais novo já existe'");
ok(jobsCliente.includes("linhasResumoMapa") && jobsCliente.includes("linhasResumoConversa"), "B/C. os resumos completos moram no cliente dos jobs (folha e barrinha usam os mesmos)");
ok(central.includes("<FolhaImportar"), "B. o cartãozinho abre a FOLHA DE IMPORTAR (duas escolhas), com o empreendimento em vista fixo");
ok(central.includes("onRecarregar={() => void carregar()}"), "B. importar recarrega a Central (Mapas recebidos e o mapa se atualizam; o cartão segue marcando só o automático)");

// ── Função C: importar conversa (01/01/2027) ─────────────────
// A MESMA folha ganha a segunda escolha: ele confirma o grupo e
// manda o export do WhatsApp; a rota processa só o que o
// sistema ainda não tem, com o horário original de cada
// mensagem (a lógica mora em server/importacaoConversa.ts e na
// rota — as provas dela são os testes daquele módulo e da rota).
ok(folha.includes("function FolhaImportarConversa"), "C. a folha de importar conversa existe");
ok(folha.includes("De qual grupo é esta conversa?"), "C. ele CONFIRMA de qual grupo é o arquivo");
ok(folha.includes("ignora o que ele já tem"), "C. a folha explica a regra: ignora o que já tem, processa só o novo");
ok(jobsCliente.includes("já existiam e foram puladas"), "C. o resumo mostra quantas já existiam (puladas)");
ok(jobsCliente.includes("marcações desfeitas (mensagem apagada)"), "C. o resumo mostra as apagadas revertidas");
ok(servidor.includes('"/monitoramento/importar-conversa"'), "C. a rota síncrona segue no servidor (testes/emergência)");

// ── Jobs em segundo plano (01/01/2027, correção das falhas) ──
ok(servidor.includes('"/monitoramento/importacoes/:id/processar"'), "J. a rota de andar uma fatia do job existe");
ok(servidor.includes('"/monitoramento/importacoes/ativas"'), "J. a rota das importações ativas existe (a barrinha lê dela)");
ok(central.includes("<IndicadorImportacao"), "J. a barrinha mora no topo da Central (Mapa por corretor)");
ok(indicador.includes("dirigirImportacao"), "J. a barrinha dirige as fatias enquanto o sistema está aberto");
ok(folha.includes("Pode fechar esta folha"), "J. a folha avisa que pode fechar — a importação continua");
ok(folha.includes("importacoesAtivas"), "J. a folha, ao abrir com job rodando, mostra o andamento");
ok(config.includes("Importar mapa ou conversa") && config.includes("<FolhaImportar"), "C. as Configurações abrem a MESMA folha (cartão Importar)");

// ── Detecção do grupo pelo nome do arquivo (01/01/2027) ─────
// A exportação com o nome original traz o grupo no nome do
// arquivo e a folha PRÉ-seleciona pra ele só confirmar; arquivo
// renomeado → seletor VAZIO, sem grupo padrão (o padrão antigo,
// primeiro da lista, jogou 138 linhas no Base geo). Vale pros
// dois caminhos: a folha é a MESMA na Central e nas
// Configurações (asserções C/J acima).
ok(jobsCliente.includes("nomeGrupoNoNomeDoArquivo") && jobsCliente.includes("detectarGrupoPeloArquivo"), "D. o cliente dos jobs lê o grupo do nome do arquivo");
ok(folha.includes('const [grupoJid, setGrupoJid] = useState("");'), "D. o seletor de grupo da conversa nasce VAZIO");
ok(!folha.includes("grupos[0]"), "D. NENHUM grupo padrão (nada de cair no primeiro da lista)");
ok(folha.includes('<option value="">Escolha o grupo…</option>'), "D. o seletor tem a opção vazia 'Escolha o grupo…'");
ok(folha.includes("detectarGrupoPeloArquivo(f.name, grupos)"), "D. escolher o arquivo roda a detecção");
ok(folha.includes("Pelo nome do arquivo, esta conversa é do grupo"), "D. grupo detectado aparece em destaque pra ele confirmar");
ok(folha.includes("disabled={!arquivo || !grupoJid || enviando}"), "D. sem grupo escolhido, o botão de importar fica desabilitado");

console.log(`\n${total - falhas}/${total}`);
if (falhas) process.exit(1);
