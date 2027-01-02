// Testes da LINHA ÚNICA de controles do "Mapa por corretor"
// (prévia aprovada pelo Rafael, 29/12/2026). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/mapaCorretorLinhaUnica.test.ts
//
// O que trava aqui:
//   · os controles do painel viraram UMA LINHA com 4 itens, nesta
//     ordem: seletor do mapa · botão de data do período · botão
//     Filtros (com o selo) · chaveamento "Reservas vencidas" — as
//     linhas empilhadas de antes ("Qual mapa?" com rótulo, Período
//     com rótulo, Filtros em botão de largura toda) saíram;
//   · o botão de data é compacto (ícone de calendário + nome do
//     período, sem o rótulo "Período" em cima) e o calendário abre
//     com os atalhos EMBAIXO: Tudo · Hoje · 7 dias · 30 dias;
//   · a linha solta do "Último PDF" acima do mapa SUMIU: virou um
//     cartãozinho branco SOBRE o mapa, no canto superior esquerdo,
//     e o botão de expandir desceu pra logo abaixo dele, no mesmo
//     canto (na tela cheia o cartãozinho some e fica só o "Sair").
//
// Rodada de 01/01/2027 (prints dele das 23:04 e 23:05):
//   · a linha de controles foi ENXUTADA (alturas de 44→36px,
//     fontes e ícones menores, chave das vencidas pequena) — as
//     4 funções continuam na linha, na mesma ordem;
//   · o cartãozinho do Último PDF virou UMA LINHA SÓ, discreta:
//     a linha do modo ("Só quando eu tocar") saiu da frente e
//     mora só dentro da folha que abre no toque;
//   · a lista do seletor abre com o empreendimento do ÚLTIMO PDF
//     primeiro; os demais seguem em ordem alfabética.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { nomeDoPeriodo } from "./CampoPeriodo";
import { ordemDoSeletorDeMapas } from "./centralTela";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const campo = readFileSync(join(aqui, "CampoPeriodo.tsx"), "utf8");
const css = readFileSync(join(aqui, "../index.css"), "utf8");

// O painel "Mapa por corretor" é a função MapaCorretor.
const painel = tela.slice(tela.indexOf("function MapaCorretor"), tela.indexOf("function Mapas"));

// ── 1) A linha única, na ordem da prévia ────────────────────────
const iMapa = painel.indexOf('aria-label="Qual mapa?"');
const iPer = painel.indexOf("<CampoPeriodo");
const iFiltros = painel.indexOf(">Filtros</span>");
const iChave = painel.indexOf('nome="Mostrar reservas vencidas"');
ok(iMapa >= 0 && iPer > iMapa && iFiltros > iPer && iChave > iFiltros, "1. linha única: mapa, período, Filtros e Reservas vencidas, nesta ordem");
ok(painel.includes('className="relative mb-2 flex items-stretch gap-1"'), "1. os 4 itens moram na mesma linha flex");
ok(!painel.includes('nome="Qual mapa?"'), "1. o seletor com rótulo 'Qual mapa?' empilhado saiu (o nome vai no próprio seletor)");
ok(!tela.includes("mon-filtros") && !css.includes(".mon-filtros{"), "1. a grade antiga de controles (mon-filtros) saiu da tela e do CSS");

// ── 2) O botão de data e o calendário ───────────────────────────
ok(campo.includes("<Calendar") && !campo.includes('<p className="text-xs text-slate-500">Período</p>'), "2. botão de data compacto: ícone de calendário, sem o rótulo em cima");
ok(campo.includes('className="text-[15px] font-extrabold text-slate-900">Período</p>'), "2. o calendário aberto tem o título 'Período'");
ok(campo.includes('["Tudo", "Hoje", "7 dias", "30 dias"]') && !campo.includes('"Este mês"'), "2. atalhos do calendário: Tudo · Hoje · 7 dias · 30 dias");
ok(campo.indexOf('className="mon-vk"') < campo.indexOf('grid grid-cols-4'), "2. os atalhos ficam EMBAIXO do calendário");
ok(nomeDoPeriodo({ periodo: "Tudo", de: "", ate: "" }) === "Tudo", "2. nome do período: Tudo");
ok(nomeDoPeriodo({ periodo: "Personalizado", de: "2026-12-23", ate: "2026-12-23" }) === "23/12", "2. personalizado de um dia só mostra o dia");
ok(nomeDoPeriodo({ periodo: "Personalizado", de: "2026-12-23", ate: "2026-12-25" }) === "23/12 a 25/12", "2. personalizado em faixa mostra de–até (o intervalo escolhido)");

const pecas = readFileSync(join(aqui, "pecasCentral.tsx"), "utf8");
ok(pecas.includes('<section style={{ overflow: "visible" }}'), "2. o cartão não corta o calendário no celular");
ok(campo.includes('ref={caixa} className="min-w-0 flex-1 flex"'), "2. o calendário se centraliza na linha inteira, não no botão");
ok(/\.mon-vj\{[^}]*z-index:30/.test(css), "2. o calendário fica por cima do mapa e dos botões de zoom");

// ── 3) Último PDF sobre o mapa + expandir logo abaixo ───────────
ok(!painel.includes("pdf.erro || (pdf.vermelhos"), "3. a linha solta do Último PDF acima do mapa sumiu");
const iMapaToque = painel.indexOf("<MapaToque");
const regiaoMapa = painel.slice(iMapaToque, painel.indexOf("Baixar mapa"));
const iCard = regiaoMapa.indexOf("Último PDF:");
const iExpandir = regiaoMapa.indexOf('aria-label={telaCheia ? "Sair da tela cheia"');
ok(iCard >= 0 && regiaoMapa.includes("absolute left-2.5 top-2.5"), "3. o cartãozinho do Último PDF fica sobre o mapa, no canto superior esquerdo");
ok(iExpandir > iCard, "3. o botão de expandir vem logo abaixo do cartãozinho");
ok(regiaoMapa.includes("{!telaCheia && ("), "3. na tela cheia o cartãozinho some (lá é só o mapa e o Sair)");
ok(regiaoMapa.includes("quandoCurto(pdfAuto.em)"), "3. o cartãozinho mostra a data/hora real da última importação automática (quandoCurto do pdfAuto)");

// ── 4) Rodada 01/01/2027: linha enxuta, cartãozinho discreto ────
const campoTela = readFileSync(join(aqui, "CampoPeriodo.tsx"), "utf8");
const pecasTela = readFileSync(join(aqui, "pecasCentral.tsx"), "utf8");
const folha = readFileSync(join(aqui, "FolhaAtualizacaoMapa.tsx"), "utf8");
ok(painel.includes('min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-[13px] font-semibold text-slate-900'), "4. seletor enxuto: 36px, fonte 13, raio menor");
ok(campoTela.includes('min-h-[36px] h-full rounded-lg') && campoTela.includes("<Calendar size={16}"), "4. botão de data enxuto: 36px e ícone 16");
ok(painel.includes('min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 flex items-center gap-1') && painel.includes("<Filter size={16}"), "4. Filtros enxuto: 36px, ícone 16, selo menor");
ok(painel.includes('className="min-w-[20px] h-5 px-1 rounded-full'), "4. o selo do Filtros encolheu (20×20, fonte 11)");
ok(painel.includes("<Chave pequena on={vencidas}"), "4. a chave das Reservas vencidas é a pequena na linha");
ok(pecasTela.includes('pequena ? "w-[42px] h-[24px]" : "w-[52px] h-8"'), "4. a Chave pequena é opcional — o tamanho de sempre segue o padrão nas outras telas");
ok(!regiaoMapa.includes("rotuloQuando") && !regiaoMapa.includes("Tem mapa novo. Toque aqui"), "4. a segunda linha do cartãozinho (o modo) saiu da frente do mapa");
ok(regiaoMapa.includes('text-[11px] font-semibold leading-tight shadow'), "4. o cartãozinho é uma linha só, compacta (fonte 11)");
ok(folha.includes('"Só quando eu tocar"') && folha.includes("Quando atualizar sozinho"), "4. o modo mora dentro da folha que abre no toque do cartãozinho");

// ── 5) A lista do seletor: o do último PDF primeiro ────────────
const lista = [{ id: "ceu", nome: "Céu Azul 2" }, { id: "paes2", nome: "Paes de Carvalho, 2ª etapa" }, { id: "paes3", nome: "Paes de Carvalho, 3ª etapa" }, { id: "mararu", nome: "Mararu Ville" }];
ok(ordemDoSeletorDeMapas(lista, [{ emp: "paes3", em: "2026-12-30T10:00:00.000Z" }, { emp: "paes2", em: "2026-12-31T21:12:00.000Z" }]).map((x) => x.id).join(",") === "paes2,ceu,mararu,paes3", "5. o do PDF mais recente vai pro topo; o resto segue alfabético");
ok(ordemDoSeletorDeMapas(lista, []).map((x) => x.id).join(",") === "ceu,mararu,paes2,paes3", "5. sem PDF recente de ninguém, a lista é a alfabética de sempre");
ok(ordemDoSeletorDeMapas(lista).map((x) => x.id).join(",") === "ceu,mararu,paes2,paes3", "5. sem mapasAuto (resposta antiga), a lista é a alfabética de sempre");
ok(ordemDoSeletorDeMapas(lista, [{ emp: "fora", em: "2027-01-01T00:00:00.000Z" }, { emp: "mararu", em: "2026-12-31T10:00:00.000Z" }])[0].id === "mararu", "5. o mais recente fora da lista não conta: vale o mais recente DOS da lista");
ok(painel.includes("{ordemDoSeletorDeMapas(devs, d.mapasAuto).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}"), "5. o seletor desenha a lista nessa ordem");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
