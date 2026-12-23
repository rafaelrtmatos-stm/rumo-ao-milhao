// ─────────────────────────────────────────────────────────────────────────────
// Testes da POSIÇÃO DE LEITURA da conversa (rodada usuário-comum,
// 23/12/2026): abrir onde parou — a rolagem para na última mensagem
// já vista e a setinha conta as que ficaram abaixo. A matemática é
// pura (posicaoLeitura.ts); o gesto/rolagem no iPhone só o teste ao
// vivo do Rafael prova.
// Rodar com:  npx tsx src/whatsapp/posicaoLeitura.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  alvoDaAbertura,
  contarAposPosicao,
  indiceUltimaVista,
  type MsgPosicao,
} from "./posicaoLeitura";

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

const msgs: MsgPosicao[] = [
  { id: "m1", em: "2026-12-23T11:00:00.000Z" },
  { id: "m2", em: "2026-12-23T11:05:00.000Z" },
  { id: "m3", em: "2026-12-23T11:10:00.000Z" },
  { id: "m4", em: "2026-12-23T11:15:00.000Z" },
  { id: "m5", em: "2026-12-23T11:20:00.000Z" },
];

// Posição salva no meio: última vista é a m3 (índice 2) e a
// abertura para nela — m4 e m5 ficam abaixo da dobra.
teste("índice da última vista no meio", indiceUltimaVista(msgs, "2026-12-23T11:10:00.000Z") === 2);
teste("alvo da abertura é a última vista", alvoDaAbertura(msgs, "2026-12-23T11:10:00.000Z") === 2);
teste("contador abaixo da posição", contarAposPosicao(msgs, "2026-12-23T11:10:00.000Z") === 2);

// Posição entre duas mensagens (11:12): vale a anterior (m3).
teste(
  "posição entre mensagens cai na anterior",
  indiceUltimaVista(msgs, "2026-12-23T11:12:00.000Z") === 2 &&
    contarAposPosicao(msgs, "2026-12-23T11:12:00.000Z") === 2
);

// Posição no fim (última mensagem): abre no fim, contador zero.
teste("posição no fim → alvo -1 (fim)", alvoDaAbertura(msgs, "2026-12-23T11:20:00.000Z") === -1);
teste("posição no fim → 0 abaixo", contarAposPosicao(msgs, "2026-12-23T11:20:00.000Z") === 0);

// Posição além do fim (relógio/refresh): também fim.
teste("posição além do fim → alvo -1", alvoDaAbertura(msgs, "2026-12-23T12:00:00.000Z") === -1);

// Sem posição (primeira abertura): fim, como sempre foi.
teste("sem posição → alvo -1 (fim)", alvoDaAbertura(msgs, undefined) === -1);
teste("sem posição → contador 0", contarAposPosicao(msgs, undefined) === 0);
teste("sem posição → índice -1", indiceUltimaVista(msgs, null) === -1);

// Posição anterior a todas (janela carregada começa depois da
// posição): a parada é a PRIMEIRA mensagem da janela, e o
// contador conta todas as que ficaram abaixo da posição.
teste(
  "posição antes de todas → alvo é a primeira da janela",
  alvoDaAbertura(msgs, "2026-12-23T10:00:00.000Z") === 0
);
teste(
  "posição antes de todas → contador conta todas",
  contarAposPosicao(msgs, "2026-12-23T10:00:00.000Z") === 5
);

// Conversa vazia: tudo neutro.
teste("conversa vazia → alvo -1", alvoDaAbertura([], "2026-12-23T11:00:00.000Z") === -1);
teste("conversa vazia → contador 0", contarAposPosicao([], "2026-12-23T11:00:00.000Z") === 0);

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
