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
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { nomeDoPeriodo } from "./CampoPeriodo";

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
ok(painel.includes('className="relative mb-2 flex items-stretch gap-1.5"'), "1. os 4 itens moram na mesma linha flex");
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

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
