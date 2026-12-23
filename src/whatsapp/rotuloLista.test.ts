// ─────────────────────────────────────────────────────────────────────────────
// Testes do RÓTULO DE HORÁRIO da lista de conversas (rodada
// usuário-comum, 23/12/2026): regra do WhatsApp pedida pelo Rafael —
// hoje mostra a HORA da última mensagem; ontem vira "Ontem"; passou
// de um dia, mostra a DATA (DD/MM/AAAA). Fuso America/Santarem.
// Rodar com:  npx tsx src/whatsapp/rotuloLista.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import { rotuloListaWhatsapp } from "./rotuloLista";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) {
    console.log(`PASS  ${nome}`);
  } else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

// "Agora" fixo: quarta 23/12/2026, 11:30 em Santarém (UTC-3) = 14:30Z.
const AGORA = new Date("2026-12-23T14:30:00.000Z");

// Hoje de manhã (10:54 Santarém = 13:54Z) → a hora, igual ao WhatsApp.
teste(
  "hoje → hora HH:MM",
  rotuloListaWhatsapp("2026-12-23T13:54:27.000Z", AGORA) === "10:54",
  rotuloListaWhatsapp("2026-12-23T13:54:27.000Z", AGORA)
);
// Hoje, primeira hora do dia (00:05 Santarém = 03:05Z) → hora.
teste(
  "hoje cedo → hora",
  rotuloListaWhatsapp("2026-12-23T03:05:00.000Z", AGORA) === "00:05",
  rotuloListaWhatsapp("2026-12-23T03:05:00.000Z", AGORA)
);
// Ontem à noite (22/12 23:40 Santarém = 23/12 02:40Z) → "Ontem"
// (a regra antiga mostraria o dia da semana ou a data).
teste(
  "ontem → 'Ontem'",
  rotuloListaWhatsapp("2026-12-23T02:40:00.000Z", AGORA) === "Ontem",
  rotuloListaWhatsapp("2026-12-23T02:40:00.000Z", AGORA)
);
// Ontem de manhã (22/12 08:00 Santarém = 11:00Z) → "Ontem".
teste(
  "ontem de manhã → 'Ontem'",
  rotuloListaWhatsapp("2026-12-22T11:00:00.000Z", AGORA) === "Ontem",
  rotuloListaWhatsapp("2026-12-22T11:00:00.000Z", AGORA)
);
// Dois dias atrás (21/12) → DATA com ano de 4 dígitos (a regra
// antiga mostraria o dia da semana: "seg").
teste(
  "anteontem → data DD/MM/AAAA",
  rotuloListaWhatsapp("2026-12-21T15:00:00.000Z", AGORA) === "21/12/2026",
  rotuloListaWhatsapp("2026-12-21T15:00:00.000Z", AGORA)
);
// O caso real do print do Rafael: "Bom dia" de 17/11 → 17/11/2026.
teste(
  "17/11 → 17/11/2026",
  rotuloListaWhatsapp("2026-11-17T12:00:00.000Z", AGORA) === "17/11/2026",
  rotuloListaWhatsapp("2026-11-17T12:00:00.000Z", AGORA)
);
// Fronteira da meia-noite no fuso: 23/12 02:59Z ainda é 22/12
// 23:59 em Santarém → "Ontem", não a hora.
teste(
  "fronteira do fuso: 02:59Z = ontem 23:59 local",
  rotuloListaWhatsapp("2026-12-23T02:59:00.000Z", AGORA) === "Ontem",
  rotuloListaWhatsapp("2026-12-23T02:59:00.000Z", AGORA)
);
// 23/12 03:00Z = 23/12 00:00 em Santarém → hoje, hora "00:00".
teste(
  "fronteira do fuso: 03:00Z = hoje 00:00 local",
  rotuloListaWhatsapp("2026-12-23T03:00:00.000Z", AGORA) === "00:00",
  rotuloListaWhatsapp("2026-12-23T03:00:00.000Z", AGORA)
);
// Sem data / data inválida → vazio (a lista não mostra nada).
teste("sem iso → vazio", rotuloListaWhatsapp(undefined, AGORA) === "");
teste("iso inválido → vazio", rotuloListaWhatsapp("não-é-data", AGORA) === "");

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
