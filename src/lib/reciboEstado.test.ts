// ─────────────────────────────────────────────────────────────────────────────
// Testes da frente 01/01/2027 — RECIBO EM DOIS ESTADOS, sobre
// src/lib/reciboEstado.ts, src/App.tsx e src/types.ts.
// Rodar com:  npx tsx src/lib/reciboEstado.test.ts
//
// O defeito (print do Rafael, 01/01/2027): o recibo nascia dizendo
// "Pagamento recebido" (faixa verde + selo verde) mesmo com o
// cliente sem ter pago — no caso do print, ele ainda ia pagar em
// espécie. Quem recebia a folha achava que estava quitado.
//
// O desenho provado aqui:
//  1. A verdade mora em DOIS campos da venda (reciboCarimboPago =
//     pagamento confirmado; reciboDoisEstados = nasceu no fluxo
//     novo) e o estado exibido é derivado por estadoDoRecibo —
//     a matriz inteira é testada abaixo.
//  2. O ciclo de vida compõe como o modal compõe: nasce aguardando
//     (número + marca no mesmo persistir), confirmar liga o
//     carimbo (mesmo número), desmarcar volta pra aguardando — e o
//     recibo ANTIGO (sem a marca) nunca sai do render legado.
//  3. A estrutura do fonte garante o resto: faixa âmbar com a
//     frase, selo âmbar no lugar do verde, nascimento marcando os
//     dois estados, e a lista (Histórico de Vendas) com o rótulo e
//     a ação de confirmar — tudo lido de src/App.tsx, padrão dos
//     testes de estrutura deste repo (sem infra de DOM).
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { estadoDoRecibo, rotuloReciboLista, type CamposEstadoRecibo } from "./reciboEstado";

const aqui = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");
const types = readFileSync(join(aqui, "..", "types.ts"), "utf8");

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

// ── 1. A matriz do estado derivado ────────────────────────────────
teste("venda sem nada: legado (render de sempre)", estadoDoRecibo({}) === "legado");
teste("só carimbo: pago", estadoDoRecibo({ reciboCarimboPago: true }) === "pago");
teste("só a marca de nascimento: aguardando", estadoDoRecibo({ reciboDoisEstados: true }) === "aguardando");
teste(
  "marca + carimbo: pago (confirmar vence a espera)",
  estadoDoRecibo({ reciboDoisEstados: true, reciboCarimboPago: true }) === "pago"
);
teste(
  "marca + carimbo desligado: aguardando (desmarcar volta pra espera)",
  estadoDoRecibo({ reciboDoisEstados: true, reciboCarimboPago: false }) === "aguardando"
);
teste(
  "carimbo desligado sem marca: legado (recibo antigo intacto)",
  estadoDoRecibo({ reciboCarimboPago: false }) === "legado"
);

// ── 2. O ciclo de vida, composto como o modal compõe ─────────────
// Nascimento: a reserva do número grava numeroRecibo +
// reciboDoisEstados no mesmo persistir.
const nascimento = (numero: string): CamposEstadoRecibo => ({ numeroRecibo: numero, reciboDoisEstados: true });
const confirmar = (v: CamposEstadoRecibo): CamposEstadoRecibo => ({ ...v, reciboCarimboPago: true });
const desmarcar = (v: CamposEstadoRecibo): CamposEstadoRecibo => ({ ...v, reciboCarimboPago: false });

const recemNascido = nascimento("000026");
teste("recibo novo nasce AGUARDANDO", estadoDoRecibo(recemNascido) === "aguardando");
const confirmado = confirmar(recemNascido);
teste(
  "confirmar: vira PAGO com o MESMO número",
  estadoDoRecibo(confirmado) === "pago" && confirmado.numeroRecibo === "000026"
);
teste("desmarcar o novo: volta pra AGUARDANDO", estadoDoRecibo(desmarcar(confirmado)) === "aguardando");

// Recibo antigo (emitido antes da frente): tem número, não tem a
// marca — nunca entra em aguardando, em nenhum ponto do ciclo.
const antigo: CamposEstadoRecibo = { numeroRecibo: "000025" };
teste("recibo antigo: legado", estadoDoRecibo(antigo) === "legado");
teste("recibo antigo confirmado: pago", estadoDoRecibo(confirmar(antigo)) === "pago");
teste(
  "recibo antigo desmarcado: LEGADO de novo (não vira aguardando)",
  estadoDoRecibo(desmarcar(confirmar(antigo))) === "legado"
);

// ── 3. O rótulo da lista ──────────────────────────────────────────
teste("sem número: sem rótulo", rotuloReciboLista({}) === null && rotuloReciboLista({ reciboDoisEstados: true }) === null);
teste(
  "aguardando na lista",
  rotuloReciboLista(recemNascido) === "Recibo nº 000026 · Aguardando pagamento",
  String(rotuloReciboLista(recemNascido))
);
teste("pago na lista", rotuloReciboLista(confirmado) === "Recibo nº 000026 · Pago");
teste(
  "legado na lista conta como Pago (foi emitido como recebido)",
  rotuloReciboLista(antigo) === "Recibo nº 000025 · Pago"
);

// ── 4. Estrutura do fonte (App.tsx / types.ts) ────────────────────
teste("types: campo reciboDoisEstados na venda", types.includes("reciboDoisEstados?: boolean;"));
teste(
  "modal deriva o estado da lib (fonte única)",
  app.includes('estadoDoRecibo({ reciboCarimboPago: comCarimbo, reciboDoisEstados })')
);
teste(
  "nascimento: número e marca gravados juntos",
  app.includes("persistir({ numeroRecibo: String(j.numero), reciboDoisEstados: true })")
);
teste(
  "faixa: título troca conforme o estado",
  app.includes("aguardandoPagamento ? 'Aguardando pagamento' : 'Pagamento recebido'")
);
teste(
  "faixa: fundo âmbar × verde conforme o estado",
  app.includes("background: aguardandoPagamento ? '#fef3c7' : '#e4f6ea'")
);
teste(
  "faixa: a frase do aviso entra SÓ no aguardando",
  app.includes("Este recibo só vale como comprovante após a confirmação do pagamento.") &&
    app.includes("{aguardandoPagamento && (")
);
teste(
  "topo: selo âmbar no aguardando, selo verde nos demais",
  app.includes("aguardandoPagamento ? <SeloAguardandoAmbar size={92} /> : <SeloCheckVerde size={92} />") &&
    app.includes("const SeloAguardandoAmbar")
);
teste(
  "carimbo PAGO e assinatura seguem atrelados ao pago (comCarimbo)",
  app.includes("{comCarimbo && perfilRecibo?.assinaturaReciboUrl && (") &&
    app.includes("{/* CARIMBO PAGO (opcional) */}") &&
    app.includes("{comCarimbo && (")
);
teste(
  "botão do modal: Confirmar pagamento (e Pago quando confirmado)",
  app.includes("Confirmar pagamento") && app.includes("Pago — recibo com carimbo PAGO")
);
teste(
  "lista: rótulo do recibo + ação de confirmar pros aguardando",
  app.includes("rotuloReciboLista(v)") &&
    app.includes('estRecibo === "aguardando" && onConfirmarPagamentoRecibo') &&
    app.includes("onConfirmarPagamentoRecibo={(v) => handleUpdateVendaRecibo({ ...v, reciboCarimboPago: true })}")
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
