// ─────────────────────────────────────────────────────────────────────────────
// Testes do ciclo de vida da reserva na camada do Painel
// (reservas.ts) — regra do Rafael, 23/12/2026 16:20.
// Rodar com:  npx tsx src/monitoramento/reservas.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  classificarReservaCiclo,
  contarReservasPorCorretor,
  ordenarPorColocacao,
  reservaCorrendo,
  type FatosReservaCiclo,
} from "./reservas.js";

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
function igual<T>(a: T, b: T, msg: string) {
  if (a !== b) throw new Error(`${msg} (esperado: ${String(b)}, veio: ${String(a)})`);
}
function ok(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const H = 3600_000;
const T0 = new Date(2026, 11, 23, 10, 0).getTime(); // marcação às 10:00
const fatos = (p: Partial<FatosReservaCiclo>): FatosReservaCiclo => ({
  criadaEmMs: T0,
  expiraEmMs: T0 + 24 * H, // prazo configurado: 24h
  agoraMs: T0 + 1 * H,
  statusMapa: "disponivel",
  ultimoMapaEmMs: null,
  ...p,
});

// 1) Sem mapa novo, dentro do prazo → ATIVA.
teste("1. Sem mapa posterior e dentro do prazo: ativa", () => {
  igual(classificarReservaCiclo(fatos({})), "ativa", "estado");
});

// 2) Sem mapa novo, prazo acabado → VENCIDA (a confirmar, não libera).
teste("2. Sem mapa posterior e prazo acabado: vencida a confirmar", () => {
  igual(
    classificarReservaCiclo(fatos({ agoraMs: T0 + 25 * H })),
    "vencida",
    "estado"
  );
});

// 3) Mapa novo chegou, lote não vendido, dentro do prazo → EM NEGOCIAÇÃO.
teste("3. Mapa posterior sem o lote, dentro do prazo: em negociação", () => {
  igual(
    classificarReservaCiclo(
      fatos({ ultimoMapaEmMs: T0 + 2 * H, agoraMs: T0 + 3 * H })
    ),
    "em_negociacao",
    "estado"
  );
});

// 4) Mapa novo chegou, lote não vendido, prazo acabado → LIBERADA.
teste("4. Mapa posterior sem o lote, prazo acabado: liberada", () => {
  igual(
    classificarReservaCiclo(
      fatos({ ultimoMapaEmMs: T0 + 2 * H, agoraMs: T0 + 25 * H })
    ),
    "liberada",
    "estado"
  );
});

// 5) Lote vendido num mapa de dia POSTERIOR ao da marcação →
//    CONFIRMADA (quem manda é o vermelho do mapa de amanhã).
teste("5. Lote vendido no mapa do dia seguinte: confirmada", () => {
  igual(
    classificarReservaCiclo(
      fatos({ statusMapa: "vendido", ultimoMapaEmMs: T0 + 26 * H })
    ),
    "confirmada",
    "estado"
  );
});

// 11) EXCEÇÃO (23/12/2026 ~16:39): lote vermelho no mapa do MESMO
//     dia da marcação NÃO confirma — dentro do prazo, a reserva
//     fica EM NEGOCIAÇÃO (amarela); a marcação de hoje fica amarela.
teste("11. Vermelho no mapa de hoje não confirma: em negociação", () => {
  igual(
    classificarReservaCiclo(
      fatos({ statusMapa: "vendido", ultimoMapaEmMs: T0 + 2 * H, agoraMs: T0 + 3 * H })
    ),
    "em_negociacao",
    "estado"
  );
});

// 12) EXCEÇÃO + prazo: mapa do mesmo dia com o lote vermelho e o
//     prazo acabou → cai no ciclo normal: LIBERADA (o vermelho de
//     hoje não segurou a reserva além do prazo).
teste("12. Vermelho no mapa de hoje com o prazo acabado: liberada", () => {
  igual(
    classificarReservaCiclo(
      fatos({ statusMapa: "vendido", ultimoMapaEmMs: T0 + 2 * H, agoraMs: T0 + 25 * H })
    ),
    "liberada",
    "estado"
  );
});

// 13) Sem versão de mapa datada (retrato), o vermelho confirma como
//     sempre — a exceção é sobre o mapa DE HOJE.
teste("13. Vendido sem mapa datado: confirmada (retrato)", () => {
  igual(
    classificarReservaCiclo(fatos({ statusMapa: "vendido" })),
    "confirmada",
    "estado"
  );
});

// 6) Mapa ANTERIOR à marcação não conta como "mapa atualizado":
//    dentro do prazo segue ativa; fora do prazo, vencida.
teste("6. Mapa anterior à marcação não muda o ciclo", () => {
  igual(
    classificarReservaCiclo(fatos({ ultimoMapaEmMs: T0 - 1 * H })),
    "ativa",
    "dentro do prazo"
  );
  igual(
    classificarReservaCiclo(
      fatos({ ultimoMapaEmMs: T0 - 1 * H, agoraMs: T0 + 25 * H })
    ),
    "vencida",
    "fora do prazo"
  );
});

// 7) Liberação manual do admin e venda posterior encerram a reserva.
teste("7. Liberação manual → liberada; venda depois → confirmada", () => {
  igual(
    classificarReservaCiclo(fatos({ liberadaManualmente: true })),
    "liberada",
    "manual"
  );
  igual(
    classificarReservaCiclo(fatos({ vendaDepois: true })),
    "confirmada",
    "venda depois"
  );
});

// 8) reservaCorrendo: ativa/em negociação/vencida seguram o lote.
teste("8. reservaCorrendo cobre os três estados vivos", () => {
  ok(reservaCorrendo("ativa"), "ativa");
  ok(reservaCorrendo("em_negociacao"), "em_negociacao");
  ok(reservaCorrendo("vencida"), "vencida");
  ok(!reservaCorrendo("liberada"), "liberada não");
  ok(!reservaCorrendo("confirmada"), "confirmada não");
});

// 9) Ordem de colocação: a marcação mais antiga vem primeiro.
teste("9. ordenarPorColocacao é cronológica pela marcação", () => {
  const lista = [
    { id: "c", criadaEm: new Date(T0 + 5 * H).toISOString(), expiraEm: T0 + 29 * H },
    { id: "a", criadaEm: new Date(T0).toISOString(), expiraEm: T0 + 24 * H },
    { id: "b", criadaEm: new Date(T0 + 2 * H).toISOString(), expiraEm: T0 + 26 * H },
  ];
  igual(
    ordenarPorColocacao(lista).map((x) => x.id).join(","),
    "a,b,c",
    "ordem de colocação"
  );
});

// 10) Contagem por corretor: correndo, em negociação e total.
teste("10. contarReservasPorCorretor resume por pessoa", () => {
  const lista = [
    { corretorNome: "Daniel Andrade", estado: "ativa" as const },
    { corretorNome: "Daniel Andrade", estado: "em_negociacao" as const },
    { corretorNome: "Daniel Andrade", estado: "liberada" as const },
    { corretorNome: "Rafael Sousa", estado: "em_negociacao" as const },
    { corretorNome: "Rafael Sousa", estado: "confirmada" as const },
  ];
  const c = contarReservasPorCorretor(lista);
  igual(c.length, 2, "dois corretores");
  igual(c[0].corretor, "Daniel Andrade", "mais correndo primeiro");
  igual(c[0].correndo, 2, "Daniel: 2 correndo");
  igual(c[0].emNegociacao, 1, "Daniel: 1 em negociação");
  igual(c[0].total, 3, "Daniel: 3 no total");
  igual(c[1].correndo, 1, "Rafael: 1 correndo");
  igual(c[1].emNegociacao, 1, "Rafael: 1 em negociação");
});

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
