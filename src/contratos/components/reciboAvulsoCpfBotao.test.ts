// ─────────────────────────────────────────────────────────────────────────────
// Testes da rodada 24/12/2026 (Recibo Avulso — CPF na folha +
// botão de lotes adicionais), sobre src/App.tsx e src/lib/masks.ts.
// Rodar com:  npx tsx src/contratos/components/reciboAvulsoCpfBotao.test.ts
//
// DEFEITO 1 (print do Rafael, 24/12 21:21): o formulário do
//   Recibo Avulso mostrava o CPF (931.440.672-53, cliente
//   ANTONIO ALEX BARBOSA DAS CHAGAS, Q41 L8, R$ 1.000,00), mas
//   o recibo GERADO imprimia "CPF: —". Causa: a folha do
//   ReciboModalPadrao lia o CPF SÓ do cliente cadastrado
//   (clients.find pelo clienteId da venda) — a venda fake do
//   avulso não tem clienteId; o CPF dela mora em
//   venda.clienteCpf, que a folha nunca lia. Conserto: a folha
//   usa resolverCpfDoRecibo(cliente?.cpf, venda.clienteCpf) —
//   cadastrado manda, senão o da venda; nenhum = "—".
//   (Sem infra de DOM neste projeto, a "saída" é conferida
//   compondo a linha da folha com o resolvedor real + a
//   estrutura do modal lida do fonte, padrão dos testes da
//   aba WhatsApp.)
// DEFEITO 2: o botão de adicionar grupo no formulário do
//   avulso era ícone "+" + texto "+ Quadra" = "+ + Quadra".
//   Pedido do Rafael: UM "+" só (o ícone) e o texto
//   "Adicionar mais lote". O comportamento (acrescentar o
//   grupo {quadra, lotes}) não muda.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { resolverCpfDoRecibo } from "../../lib/masks";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "..", "..", "App.tsx"), "utf8");

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, extra?: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}${extra ? `\n      ${extra}` : ""}`);
  }
}

// A linha da folha, composta do mesmo jeito que o JSX do modal:
//   CPF: {cpfRecibo || '—'}
const linhaFolha = (cpfCliente?: string | null, cpfVenda?: string | null) =>
  `CPF: ${resolverCpfDoRecibo(cpfCliente, cpfVenda) || "—"}`;

// ── DEFEITO 1: comportamento do resolvedor (o caso do print) ──
teste(
  "avulso sem cliente cadastrado: o CPF do formulário aparece na folha",
  linhaFolha(null, "931.440.672-53") === "CPF: 931.440.672-53",
  linhaFolha(null, "931.440.672-53")
);
teste(
  "avulso sem cliente e sem CPF: a folha segue com '—'",
  linhaFolha(null, "") === "CPF: —" &&
    linhaFolha(undefined, undefined) === "CPF: —",
  linhaFolha(null, "")
);
teste(
  "venda com cliente cadastrado: o CPF do cliente manda",
  linhaFolha("111.444.777-35", "931.440.672-53") === "CPF: 111.444.777-35",
  linhaFolha("111.444.777-35", "931.440.672-53")
);
teste(
  "cliente cadastrado SEM CPF: vale o CPF carregado na venda",
  linhaFolha("", "931.440.672-53") === "CPF: 931.440.672-53" &&
    linhaFolha("   ", "931.440.672-53") === "CPF: 931.440.672-53",
  linhaFolha("", "931.440.672-53")
);

// ── DEFEITO 1: estrutura do modal (a folha usa o resolvedor) ──
const iniModal = app.indexOf("const ReciboModalPadrao");
const fimModal = app.indexOf("const ContratosSection", iniModal);
const modal = iniModal >= 0 && fimModal > iniModal ? app.slice(iniModal, fimModal) : "";
teste("ReciboModalPadrao localizado no fonte", modal.length > 0);
teste(
  "o modal resolve o CPF com cliente → venda (resolverCpfDoRecibo)",
  modal.includes(
    "const cpfRecibo = resolverCpfDoRecibo(client?.cpf, (vendaAtual as any).clienteCpf);"
  )
);
teste(
  "a folha nova imprime cpfRecibo (e não mais client?.cpf direto)",
  modal.includes("CPF: {cpfRecibo || '—'}") &&
    !modal.includes("client?.cpf || '—'") &&
    !modal.includes('client?.cpf || "___.___.___-__"')
);
teste(
  "o modelo antigo em texto corrido não aparece mais sob a folha",
  !modal.includes("Instrumento de Quitação de Valores")
);
teste(
  "a conversa dentro do modal também grava o CPF na venda",
  modal.includes("if (parsed.clienteCpf) patch.clienteCpf = parsed.clienteCpf;")
);
teste(
  "a montagem do 'Gerar Recibo' do avulso segue passando o CPF do formulário",
  app.includes("clienteCpf: reciboAvulsoData.clienteCpf,")
);

// ── DEFEITO 2: o botão do avulso ──
teste(
  "não existe mais '+ Quadra' em tela nenhuma",
  !app.includes("+ Quadra")
);
// Localiza pelo onClick (único) — o texto aparece também em
// comentário, o que deslocaria a busca pelo rótulo.
const idxTxt = app.indexOf(
  "setAvulsoLotesAdicionais(prev => [...prev, {quadra:'', lotes:''}])"
);
const iniBtn = idxTxt >= 0 ? app.lastIndexOf("<button", idxTxt) : -1;
const fimBtn = idxTxt >= 0 ? app.indexOf("</button>", idxTxt) : -1;
const botao = iniBtn >= 0 && fimBtn > iniBtn ? app.slice(iniBtn, fimBtn) : "";
teste("botão 'Adicionar mais lote' localizado no avulso", botao.length > 0);
teste(
  "o botão tem UM '+' só: o ícone, sem '+' no texto",
  botao.includes("<svg") &&
    botao.includes("Adicionar mais lote") &&
    !botao.includes("+ Adicionar") &&
    !botao.includes("+ Quadra"),
  botao.slice(-200)
);
teste(
  "o comportamento do botão não mudou (acrescenta o grupo quadra/lotes)",
  botao.includes(
    "setAvulsoLotesAdicionais(prev => [...prev, {quadra:'', lotes:''}])"
  )
);
teste(
  "o botão equivalente da Nova Venda segue intacto (acrescenta grupo igual)",
  app.includes("setLotesAdicionais(prev => [...prev, {quadra: '', lotes: ''}])")
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
