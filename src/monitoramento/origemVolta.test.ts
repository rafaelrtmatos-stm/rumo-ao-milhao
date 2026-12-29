// ─────────────────────────────────────────────────────────────────────────────
// Testes da MEMÓRIA DE ORIGEM DO VOLTAR (pedido do Rafael,
// 28/12/2026): conversa aberta a partir da área de reservas do
// Monitoramento (cartão "Horários das reservas" e suas abas — e,
// pelo mesmo mecanismo, das outras listas do painel) volta pra
// MESMA área, aba e rolagem ao apertar Voltar; conversa aberta
// por outro caminho mantém o voltar de sempre.
//
// Rodar:  ./node_modules/.bin/tsx src/monitoramento/origemVolta.test.ts
//
// A matemática é pura (origemVolta.ts); a fiação nas telas é
// travada por asserções estruturais, no padrão dos demais testes
// de organização deste projeto (sem infra de DOM). O gesto no
// iPhone (abrir da lista de reservas → voltar → cair na mesma
// aba/posição) só o teste ao vivo do Rafael prova.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  CHAVE_ORIGEM_VOLTA,
  VALIDADE_ORIGEM_MS,
  consumirOrigemVolta,
  espiarOrigemVolta,
  gravarOrigemVolta,
  lerOrigemTexto,
  origemValida,
  voltarVaiParaOrigem,
  type OrigemVolta,
} from "./origemVolta";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

const AGORA = 1_800_000_000_000;
const origemHorarios: OrigemVolta = {
  area: "horarios",
  aba: "vencidas",
  jid: "120363@g.us",
  rolagem: 640,
  em: AGORA - 60_000,
};

// ── 1) Validação e janela de validade ───────────────────────────
teste("origem fresca e completa é válida", origemValida(origemHorarios, AGORA));
teste(
  "origem no limite da validade ainda vale",
  origemValida({ ...origemHorarios, em: AGORA - VALIDADE_ORIGEM_MS }, AGORA)
);
teste(
  "origem vencida (passou da validade) não vale",
  !origemValida({ ...origemHorarios, em: AGORA - VALIDADE_ORIGEM_MS - 1 }, AGORA)
);
teste(
  "origem do futuro não vale",
  !origemValida({ ...origemHorarios, em: AGORA + 1000 }, AGORA)
);
teste("sem jid não vale", !origemValida({ ...origemHorarios, jid: "" }, AGORA));
teste(
  "área desconhecida não vale",
  !origemValida({ ...origemHorarios, area: "mapa" }, AGORA)
);
teste("valor nulo não vale", !origemValida(null, AGORA));
teste("valor texto não vale", !origemValida("horarios", AGORA));

// ── 2) Leitura do texto guardado ────────────────────────────────
const lida = lerOrigemTexto(JSON.stringify(origemHorarios), AGORA);
teste(
  "texto guardado volta como origem (área, aba, jid, rolagem)",
  !!lida &&
    lida.area === "horarios" &&
    lida.aba === "vencidas" &&
    lida.jid === "120363@g.us" &&
    lida.rolagem === 640
);
teste("texto ilegível vira null", lerOrigemTexto("{quebrado", AGORA) === null);
teste("texto vazio vira null", lerOrigemTexto(null, AGORA) === null);
teste(
  "texto vencido vira null",
  lerOrigemTexto(
    JSON.stringify({ ...origemHorarios, em: AGORA - VALIDADE_ORIGEM_MS - 5 }),
    AGORA
  ) === null
);
teste(
  "rolagem negativa é corrigida pra 0",
  lerOrigemTexto(JSON.stringify({ ...origemHorarios, rolagem: -50 }), AGORA)
    ?.rolagem === 0
);

// ── 3) A decisão do Voltar ──────────────────────────────────────
teste(
  "voltar vai pra origem quando a conversa aberta é a da origem",
  voltarVaiParaOrigem(origemHorarios, "120363@g.us")
);
teste(
  "voltar NÃO vai pra origem noutra conversa",
  !voltarVaiParaOrigem(origemHorarios, "outro@g.us")
);
teste(
  "sem origem, o voltar é o de sempre",
  !voltarVaiParaOrigem(null, "120363@g.us")
);
teste(
  "sem conversa aberta, o voltar é o de sempre",
  !voltarVaiParaOrigem(origemHorarios, null)
);

// ── 4) Sem sessionStorage (Node), nada quebra ───────────────────
let gravouSemErro = true;
try {
  gravarOrigemVolta(origemHorarios);
} catch {
  gravouSemErro = false;
}
teste("gravar sem storage não lança", gravouSemErro);
teste("espiar sem storage devolve null", espiarOrigemVolta(AGORA) === null);
teste("consumir sem storage devolve null", consumirOrigemVolta(AGORA) === null);
teste(
  "a chave é a combinada com as telas",
  CHAVE_ORIGEM_VOLTA === "rumo_mon_origem"
);

// ── 5) Fiação nas telas (estrutural) ────────────────────────────
const aqui = dirname(fileURLToPath(import.meta.url));
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const aba = readFileSync(join(aqui, "..", "whatsapp", "WhatsappApp.tsx"), "utf8");
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

const abrirConv = entre(central, "const abrirConversa = useCallback", "}, [onAbrirWhatsapp]);");
teste(
  "5a. o abrirConversa do painel grava a origem (com jid e rolagem)",
  abrirConv.includes("gravarOrigemVolta") &&
    abrirConv.includes("jid: c.jid") &&
    abrirConv.includes("rolagem: window.scrollY")
);
teste(
  "5b. sem origem, o abrirConversa não grava nada (fluxo de sempre)",
  abrirConv.includes("if (origem) gravarOrigemVolta")
);
teste(
  "5c. Horários abre com a origem da área e da ABA atual",
  central.includes('abrir({ jid: h.grupo, mensagemId: h.msg }, { area: "horarios", aba: qual })')
);
teste(
  "5d. as outras listas do painel usam o mesmo mecanismo",
  central.includes('{ area: "vencendo" }') &&
    central.includes('{ area: "precisa" }') &&
    central.includes('{ area: "grupos" }')
);
teste(
  "5e. o painel consome a origem ao montar (uso único)",
  central.includes("useState<OrigemVolta | null>(() => consumirOrigemVolta())")
);
teste(
  "5f. a aba do Horários reabre pela origem (abaInicial)",
  central.includes('origemVolta?.area === "horarios" ? origemVolta.aba : undefined') &&
    central.includes('useState(() => abaInicial || "contando")')
);
teste(
  "5g. a rolagem salva é devolvida ao remontar",
  central.includes("window.scrollTo(0, alvo)")
);

const deepLink = entre(aba, "abrirPendenteRef.current = null;", "// eslint-disable-next-line react-hooks/exhaustive-deps");
teste(
  "5h. a aba WhatsApp liga a origem à conversa do deep link",
  deepLink.includes("espiarOrigemVolta()") &&
    deepLink.includes("voltarVaiParaOrigem(origem, pendente.jid)") &&
    deepLink.includes("voltaOrigemRef.current = origem")
);
const abrirWa = entre(aba, "const abrirConversa = (jid: string) => {", "selJidRef.current = jid;");
teste(
  "5i. abrir outra conversa pela aba desfaz a origem",
  abrirWa.includes("voltaOrigemRef.current.jid !== jid") &&
    abrirWa.includes("voltaOrigemRef.current = null")
);
// No JSX o onClick vem ANTES do aria-label: a janela é pra trás.
const idxVoltar = aba.indexOf('aria-label="Voltar"');
const botaoVoltar = idxVoltar >= 0 ? aba.slice(Math.max(0, idxVoltar - 1400), idxVoltar) : "";
teste(
  "5j. o Voltar da conversa prefere a origem quando ela é desta conversa",
  botaoVoltar.includes("onVoltarMonitoramento") &&
    botaoVoltar.includes("voltarVaiParaOrigem(voltaOrigemRef.current, selJid)") &&
    botaoVoltar.includes("setSelJid(null)"),
  );
teste(
  "5k. o App passa o voltar-pro-Monitoramento pra aba WhatsApp",
  app.includes("onVoltarMonitoramento={() => {") &&
    app.includes('setSection("monitoramento")')
);
teste(
  "5l. a prop é opcional (sem ela, o Voltar é o de sempre)",
  aba.includes("onVoltarMonitoramento?: () => void;")
);

console.log(
  `\n${total - falhas}/${total} testes passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.`
);
if (falhas) process.exit(1);
