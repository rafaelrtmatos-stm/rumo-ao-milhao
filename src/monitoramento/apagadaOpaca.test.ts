// ─────────────────────────────────────────────────────────────────────────────
// Teste da APAGADA OPACA (correção do Rafael, 28/12/2026 20:58):
// quando a mensagem da marcação é apagada no grupo, o sistema NÃO
// apaga o registro dela — a marcação/mensagem continua aparecendo,
// só que OPACA (esmaecida). Nas palavras dele: "não é pra ele
// apagar, é pra ele deixar a mesma mensagem lá, mas ela opaca."
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/apagadaOpaca.test.ts
//
// O que trava aqui:
//   · no Histórico do lote, a marcação original de uma APAGADA
//     entra com `opaco` (inteira e legível), NUNCA com `riscado` —
//     o selo 🗑 APAGADA vizinho é quem diz que ela foi apagada;
//   · a EDITADA não muda: a original dela segue `riscado`;
//   · as DUAS telas que desenham o histórico (modal e gaveta do
//     Simples, em App.tsx) aplicam a opacidade na entrada `opaco`;
//   · na conversa do Monitoramento (WhatsappMonitor), a bolha da
//     mensagem apagada mostra o conteúdo ORIGINAL (pelo tipo que
//     ela tinha antes de apagar) com a bolha esmaecida — não troca
//     mais o conteúdo pelo aviso "mensagem apagada" sozinho.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { montarHistoricoLote } from "./historicoLote";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

const aqui = dirname(fileURLToPath(import.meta.url));
const EMP = "1798049392345";
const centralBase: any = {
  corretores: [{ id: "c-rafael", nome: "Rafael Tavares Matos" }],
  horarios: [],
  lotes: [],
};

// ── 1) Função: apagada de VENDA também fica opaca ────────────────
{
  const ev = {
    emp: EMP, tipo: "apagada", em: "2026-12-28T20:10:00.000Z",
    de: [{ q: "37", l: "9" }], para: [],
    por: "Daniel Andrade", marcadaEm: "2026-12-28T19:55:00.000Z", tipoMarcacao: "venda",
  };
  const central = { ...centralBase, eventos: [ev] };
  const es = montarHistoricoLote({ ponto: { quadra: "37", lote: "9", status: "disponivel", historico: [] }, central, empId: EMP });
  const orig = es.find((e) => e.tipo === "marcacao");
  ok(!!orig && orig.titulo === "Venda marcada no grupo", "1. apagada de venda: a original continua no histórico com o título dela");
  ok(!!orig && orig.opaco === true && !orig.riscado, "1. apagada de venda: a original é OPACA, não riscada");
  ok(!!orig && orig.detalhe.includes("Daniel Andrade") && orig.quando === ev.marcadaEm, "1. apagada de venda: quem marcou e quando marcou seguem visíveis");
  const ap = es.find((e) => e.tipo === "apagada");
  ok(!!ap && ap.selo === "🗑 APAGADA" && ap.destaque === "vermelho", "1. o selo APAGADA continua do lado, dizendo o porquê da opacidade");
}

// ── 2) Função: a EDITADA segue riscada (não mudou) ───────────────
{
  const ev = {
    emp: EMP, tipo: "editada", em: "2026-12-28T20:12:00.000Z",
    de: [{ q: "2", l: "16" }], para: [{ q: "16", l: "12" }],
    por: "Daniel Andrade", marcadaEm: "2026-12-28T19:47:00.000Z", tipoMarcacao: "marcacao",
  };
  const central = { ...centralBase, eventos: [ev] };
  const es = montarHistoricoLote({ ponto: { quadra: "2", lote: "16", status: "disponivel", historico: [] }, central, empId: EMP });
  const orig = es.find((e) => e.tipo === "marcacao");
  ok(!!orig && orig.riscado === true && !orig.opaco, "2. editada: a original do lote antigo segue RISCADA, sem opaco — o caso da editada não mudou");
}

// ── 3) Estrutura: as duas telas do histórico aplicam o opaco ─────
{
  const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");
  const usos = app.split("e.opaco").length - 1;
  ok(usos >= 2, "3. App.tsx: o `e.opaco` é aplicado nas DUAS renderizações do histórico (modal e gaveta do Simples)");
  ok(app.includes('"opacity-60"'), "3. App.tsx: a entrada opaca ganha a classe de opacidade reduzida (opacity-60)");
  ok(app.includes('"text-slate-400 line-through"'), "3. App.tsx: o riscado continua existindo — mas só pra EDITADA");
}

// ── 4) Estrutura: a bolha da conversa mostra a mensagem opaca ────
{
  const bolha = readFileSync(join(aqui, "WhatsappMonitor.tsx"), "utf8");
  ok(
    !bolha.includes('conteudo = <span className="italic text-[#667781]">mensagem apagada</span>;'),
    "4. conversa: o conteúdo da apagada NÃO é mais trocado pelo aviso sozinho"
  );
  ok(bolha.includes("tipoAntes"), "4. conversa: a bolha usa o tipo que a mensagem tinha antes de apagar (tipoAntes)");
  ok(bolha.includes("opacity: 0.6"), "4. conversa: a bolha da apagada é desenhada esmaecida (opacity 0.6)");
  ok(bolha.includes("mensagem apagada"), "4. conversa: a legendinha 'mensagem apagada' continua, dizendo o porquê");
}

console.log(`\n${total - falhas}/${total} PASS`);
if (falhas) process.exit(1);
