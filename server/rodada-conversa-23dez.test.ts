// ════════════════════════════════════════════════════════════════
// Testes da rodada Monitoramento + Conversa completa (23/12/2026).
// Rodar: npx tsx server/rodada-conversa-23dez.test.ts
//
// Cobre as partes PURAS das frentes novas:
//  - Frente 1: identificação de mapa pelo nome do arquivo e a
//    assinatura de aprendizado (motor).
//  - Frente 5: extração de reactionMessage / videoMessage /
//    stickerMessage do payload da Evolution (webhook).
// ════════════════════════════════════════════════════════════════
import {
  identificarEmpreendimentoNoNomeArquivo,
  assinaturaNomeArquivoMapa,
} from "../src/monitoramento/motor";
import { extrairMensagensEvolution } from "./monitoramentoWebhook";

let total = 0;
let falhas = 0;
function teste(nome: string, ok: boolean, detalhe?: string) {
  total++;
  if (ok) {
    console.log(`  ✓ ${nome}`);
  } else {
    falhas++;
    console.log(`  ✗ ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  }
}

const EMPREENDIMENTOS = [
  "Bela Vista do Mararu",
  "Mararu Ville",
  "Mararu Ville 2",
  "Chácara Cumaru",
  "Jardim Cipoal",
];

// ── Frente 1: identificação pelo nome do arquivo ─────────────
{
  const r = identificarEmpreendimentoNoNomeArquivo(
    "bela_vista_do_mararu_mapa_lotes_22-12-2026_16h41.pdf",
    EMPREENDIMENTOS
  );
  teste(
    "nome do arquivo identifica Bela Vista do Mararu",
    "nome" in r && r.nome === "Bela Vista do Mararu",
    JSON.stringify(r)
  );
}
{
  const r = identificarEmpreendimentoNoNomeArquivo(
    "mararu_ville_2_mapa_lotes_21-12-2026_09h05.pdf",
    EMPREENDIMENTOS
  );
  teste(
    "nome do arquivo identifica Mararu Ville 2 (e não o 1)",
    "nome" in r && r.nome === "Mararu Ville 2",
    JSON.stringify(r)
  );
}
{
  const r = identificarEmpreendimentoNoNomeArquivo(
    "chacara_cumaru_planta_22-12-2026.pdf",
    EMPREENDIMENTOS
  );
  teste(
    "nome do arquivo identifica Chácara Cumaru",
    "nome" in r && r.nome === "Chácara Cumaru",
    JSON.stringify(r)
  );
}
{
  const r = identificarEmpreendimentoNoNomeArquivo(
    "documento_sem_nome_22-12-2026.pdf",
    EMPREENDIMENTOS
  );
  teste(
    "arquivo sem nome de empreendimento NÃO é identificado",
    r == null || !("nome" in r),
    JSON.stringify(r)
  );
}

// ── Frente 1: assinatura de aprendizado ──────────────────────
{
  const a = assinaturaNomeArquivoMapa(
    "bela_vista_do_mararu_mapa_lotes_22-12-2026_16h41.pdf"
  );
  const b = assinaturaNomeArquivoMapa(
    "bela_vista_do_mararu_mapa_lotes_23-12-2026_08h02.pdf"
  );
  teste(
    "assinatura é estável entre datas do mesmo empreendimento",
    a === b && a.length > 0,
    `a=${a} b=${b}`
  );
  const c = assinaturaNomeArquivoMapa(
    "mararu_ville_mapa_lotes_22-12-2026_16h41.pdf"
  );
  teste(
    "assinatura difere entre empreendimentos",
    c !== a,
    `a=${a} c=${c}`
  );
  teste(
    "assinatura remove tokens genéricos (MAPA/LOTES)",
    !a.includes("MAPA") && !a.includes("LOTES"),
    a
  );
}

// ── Frente 5: extração do payload da Evolution ───────────────
const GRUPO = "120363000000000000@g.us";
function itemBase(extra: Record<string, unknown>) {
  return {
    key: {
      id: "MSG-TESTE-1",
      remoteJid: GRUPO,
      fromMe: false,
      participant: "5593999999999@s.whatsapp.net",
    },
    pushName: "Fulano Teste",
    messageTimestamp: 1766500000,
    ...extra,
  };
}
{
  const saida = extrairMensagensEvolution({
    data: itemBase({
      message: {
        reactionMessage: {
          key: { id: "ALVO-1", remoteJid: GRUPO, fromMe: false },
          text: "👍",
        },
      },
    }),
  });
  teste(
    "reactionMessage vira tipo 'reacao' com alvo e emoji",
    saida.length === 1 &&
      saida[0].tipoMidia === "reacao" &&
      saida[0].reacao?.alvoId === "ALVO-1" &&
      saida[0].reacao?.emoji === "👍",
    JSON.stringify(saida)
  );
}
{
  const saida = extrairMensagensEvolution({
    data: itemBase({
      message: {
        reactionMessage: {
          key: { id: "ALVO-2", remoteJid: GRUPO, fromMe: true },
          text: "",
        },
      },
    }),
  });
  teste(
    "reação removida chega com emoji vazio",
    saida.length === 1 &&
      saida[0].tipoMidia === "reacao" &&
      saida[0].reacao?.emoji === "",
    JSON.stringify(saida)
  );
}
{
  const saida = extrairMensagensEvolution({
    data: itemBase({
      message: { videoMessage: { caption: "vídeo do loteamento" } },
    }),
  });
  teste(
    "videoMessage vira tipo 'video' com a legenda",
    saida.length === 1 &&
      saida[0].tipoMidia === "video" &&
      saida[0].texto === "vídeo do loteamento",
    JSON.stringify(saida)
  );
}
{
  const saida = extrairMensagensEvolution({
    data: itemBase({ message: { stickerMessage: { mimetype: "image/webp" } } }),
  });
  teste(
    "stickerMessage vira tipo 'figurinha'",
    saida.length === 1 && saida[0].tipoMidia === "figurinha",
    JSON.stringify(saida)
  );
}
{
  const saida = extrairMensagensEvolution({
    data: itemBase({ message: { conversation: "Q1 L2 vendido" } }),
  });
  teste(
    "texto comum continua 'texto' (sem regressão)",
    saida.length === 1 &&
      saida[0].tipoMidia === "texto" &&
      saida[0].reacao === undefined,
    JSON.stringify(saida)
  );
}

console.log(`\n${total - falhas}/${total} testes da rodada passaram.`);
if (falhas > 0) process.exit(1);
