// ─────────────────────────────────────────────────────────────────────────────
// Testes do MARCAR NO MAPA (marcarMapa.ts) — decisão final do Rafael em
// 19/12/2026 (19:44): marcar direto no mapa; o lote fica amarelo na hora
// e ninguém marca por cima. Rodar com:
//   npx tsx src/monitoramento/marcarMapa.test.ts
// Não toca em rede, banco nem WhatsApp.
// ─────────────────────────────────────────────────────────────────────────────

import { CONFIG_PADRAO } from "./motor.js";
import {
  avaliarMarcacaoMapa,
  criarMarcacaoMapa,
  desfazerMarcacaoMapa,
  marcacaoAtivaDoLote,
  marcacaoMapaParaAguardando,
  statusEfetivoMapa,
  type MarcacaoMapaLocal,
} from "./marcarMapa.js";

let falhas = 0;
let total = 0;
function teste(nome: string, fn: () => void) {
  total++;
  try {
    fn();
    console.log(`PASS  ${nome}`);
  } catch (e: any) {
    falhas++;
    console.log(`FAIL  ${nome}\n      ${e?.message || e}`);
  }
}
function ok(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
function igual<T>(a: T, b: T, msg: string) {
  if (a !== b) throw new Error(`${msg} (esperado: ${String(b)}, veio: ${String(a)})`);
}

const AGORA = new Date(2026, 11, 19, 15, 0, 0);
const PRAZO = CONFIG_PADRAO.prazoConfirmacaoHoras; // 4h
const RAFAEL = "Rafael Tavares";

teste("1. Lote LIVRE: pode marcar → vira AMARELO com cronômetro correndo", () => {
  const av = avaliarMarcacaoMapa({
    statusMapa: "disponivel",
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  igual(av.tipo, "livre", "tipo");
  ok(av.podeMarcar, "pode marcar");

  const m = criarMarcacaoMapa({
    mapa: "MARARU VILLE 2",
    quadra: "16",
    lote: "13",
    corretorNome: RAFAEL,
    agora: AGORA,
  });
  ok(m.ativa, "marcação nasce ativa");
  igual(m.corretorNome, RAFAEL, "corretor é o usuário logado");
  igual(
    statusEfetivoMapa("disponivel", true),
    "reservado",
    "bolinha fica AMARELA (reservado) com a marcação ativa"
  );
  // Cronômetro: a conversão para a lista de aguardando preserva o instante
  // da marcação — o prazo acaba marcadaEm + prazo, no futuro.
  const ag = marcacaoMapaParaAguardando(m);
  igual(ag.marcadaEmISO, m.marcadaEmISO, "instante preservado para o cronômetro");
  const fimPrazo = new Date(ag.marcadaEmISO).getTime() + PRAZO * 3600_000;
  ok(fimPrazo > AGORA.getTime(), "prazo de confirmação está correndo (não venceu)");
  // E a marcação é encontrada como ativa do lote.
  igual(
    marcacaoAtivaDoLote([m], "MARARU VILLE 2", "16", "13")?.id,
    m.id,
    "marcação ativa localizada por quadra/lote"
  );
});

teste("2. Lote AMARELO de OUTRO (dentro do prazo): BLOQUEADO, com quem e o prazo", () => {
  const av = avaliarMarcacaoMapa({
    statusMapa: "disponivel",
    marcacaoVigente: {
      corretorNome: "Daniel Andrade",
      clienteNome: "Gildo",
      quandoTexto: "Hoje, às 14h05",
      marcadaEmISO: new Date(AGORA.getTime() - 1 * 3600_000).toISOString(),
    },
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  igual(av.tipo, "outro_no_prazo", "tipo");
  ok(!av.podeMarcar, "não pode marcar por cima");
  ok(av.motivo.includes("Daniel Andrade"), "motivo diz quem marcou");
  ok(av.motivo.includes("Gildo"), "motivo diz o cliente");
  ok(av.motivo.includes(`${PRAZO}h`), "motivo diz o prazo");
});

teste("3. Lote VERMELHO (vendido no mapa): BLOQUEADO", () => {
  const av = avaliarMarcacaoMapa({
    statusMapa: "vendido",
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  igual(av.tipo, "vendido_mapa", "tipo");
  ok(!av.podeMarcar, "não pode marcar");
  ok(av.motivo.includes("VENDIDO no mapa oficial"), "motivo claro");
});

teste("4. Lote RESERVADO no mapa oficial: BLOQUEADO", () => {
  const av = avaliarMarcacaoMapa({
    statusMapa: "reservado",
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  igual(av.tipo, "reservado_mapa", "tipo");
  ok(!av.podeMarcar, "não pode marcar");
});

teste("5. DESFAZER a própria marcação: volta a LIVRE e o histórico fica", () => {
  const m = criarMarcacaoMapa({
    mapa: "MARARU VILLE 2",
    quadra: "16",
    lote: "13",
    corretorNome: RAFAEL,
    agora: AGORA,
  });
  const depois = desfazerMarcacaoMapa([m], m.id, new Date(AGORA.getTime() + 600_000));
  igual(depois.length, 1, "o registro NÃO é apagado — histórico preservado");
  ok(!depois[0].ativa, "marcação desativada");
  ok(!!depois[0].desfeitaEmISO, "carimbo de quando desfez");
  igual(
    marcacaoAtivaDoLote(depois, "MARARU VILLE 2", "16", "13"),
    undefined,
    "nenhuma marcação ativa resta no lote"
  );
  igual(
    statusEfetivoMapa("disponivel", false),
    "disponivel",
    "bolinha volta a ficar livre (azul/verde do mapa)"
  );
  const av = avaliarMarcacaoMapa({
    statusMapa: "disponivel",
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  ok(av.podeMarcar, "dá para marcar de novo depois de desfazer");
});

teste("6. Marcação PRÓPRIA no mapa: não marca de novo, pode DESFAZER", () => {
  const m = criarMarcacaoMapa({
    mapa: "MARARU VILLE 2",
    quadra: "16",
    lote: "13",
    corretorNome: RAFAEL,
    agora: AGORA,
  });
  const av = avaliarMarcacaoMapa({
    statusMapa: "disponivel",
    minhaMarcacaoMapa: m,
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  igual(av.tipo, "propria_mapa", "tipo");
  ok(!av.podeMarcar && av.podeDesfazer, "não marca de novo; pode desfazer");
  ok(av.motivo.includes("Você marcou este lote"), "motivo explica");
});

teste("7. Marcação de outro com prazo VENCIDO e lote livre: pode marcar", () => {
  const av = avaliarMarcacaoMapa({
    statusMapa: "disponivel",
    marcacaoVigente: {
      corretorNome: "Daniel Andrade",
      clienteNome: "Gildo",
      quandoTexto: "Hoje, às 08h05",
      marcadaEmISO: new Date(AGORA.getTime() - 7 * 3600_000).toISOString(),
    },
    corretorNome: RAFAEL,
    prazoConfirmacaoHoras: PRAZO,
    agora: AGORA,
  });
  igual(av.tipo, "livre", "tipo");
  ok(av.podeMarcar, "pode marcar — a marcação anterior não se confirmou");
});

// ── Resumo ────────────────────────────────────────────────────────────────────
console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
