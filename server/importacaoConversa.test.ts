// ─────────────────────────────────────────────────────────────
// IMPORTAÇÃO MANUAL DE CONVERSA (pedido do Rafael, 01/01/2027)
// A porta manual do HISTÓRICO dos grupos: ele exporta a conversa
// no WhatsApp e importa — o sistema ignora o que já tem e
// processa só o novo, com o horário original de cada mensagem.
// Este teste trava as peças PURAS (a rota tem teste próprio em
// importacaoConversaRota.test.ts):
//   · o LEITOR do export: cabeçalho com segundos, continuações,
//     fuso America/Santarem → UTC, <Mensagem editada> (vale o
//     texto final), placeholders de mídia, documento com nome de
//     arquivo, "Mensagem apagada", remetente-número virando JID;
//   · o ID determinístico (reimportar gera os mesmos ids);
//   · a DEDUPE: segundo exato, tolerância de ±2 min, remetente
//     por nome contido (contato × pushName) e por número;
//   · os ALVOS da apagada (mesmo remetente, ±2 min, sem as já
//     apagadas);
//   · o ZIP: _chat.txt + PDFs por nome; o .txt solto.
// Rodar: ./node_modules/.bin/tsx server/importacaoConversa.test.ts
// ─────────────────────────────────────────────────────────────
import AdmZip from "adm-zip";
import {
  analisarExportacaoWhatsApp,
  encontrarAlvosApagada,
  encontrarConhecida,
  lerArquivoExportacao,
  montarIdMensagemImportada,
  remetentesBatem,
  type LinhaConhecida,
} from "./importacaoConversa.js";

let falhas = 0, total = 0;
const ok = (c: unknown, nome: string, extra?: unknown) => {
  total++;
  if (c) console.log("PASS ", nome);
  else { falhas++; console.log("FAIL ", nome, extra !== undefined ? JSON.stringify(extra) : ""); }
};

// ── O leitor ─────────────────────────────────────────────────
const CHAT = [
  "‎[09/06/2026, 16:59:51] Realiza Alenquer: As mensagens e ligações são protegidas com a criptografia de ponta a ponta.",
  "[30/10/2026, 08:08:08] Genilson Corretor: jardim_alenquer_mapa_lotes_30-10-2026_08h03.pdf • 1 página documento omitido",
  "[30/10/2026, 17:34:04] Marcelo Silva Corretor De Imoveis: Lote 36 Q09",
  "Vendido",
  "[30/10/2026, 17:40:00] 559392097358: Lote 5 quadra 20",
  "Paes de Carvalho",
  "Vendido <Mensagem editada>",
  "[30/10/2026, 18:00:00] Kari: Mensagem apagada",
  "[30/10/2026, 18:05:00] Rafael Tavares Corretor: Bom diaa imagem ocultada",
  "[30/10/2026, 23:30:00] Max Igor: figurinha omitida",
  "[30/10/2026, 23:31:00] Max Igor: áudio ocultado",
].join("\n");

const msgs = analisarExportacaoWhatsApp(CHAT);
ok(msgs.length === 8, "leitor: 8 mensagens (continuações não viram mensagem)", msgs.length);
ok(msgs[0].dataHora.toISOString() === "2026-06-09T19:59:51.000Z", "leitor: fuso — 16:59:51 local vira 19:59:51Z", msgs[0].dataHora);
ok(msgs[1].tipoMidia === "documento" && msgs[1].nomeArquivo === "jardim_alenquer_mapa_lotes_30-10-2026_08h03.pdf", "leitor: documento com nome de arquivo (mapa)", msgs[1]);
ok(msgs[2].texto === "Lote 36 Q09\nVendido" && msgs[2].tipoMidia === "texto", "leitor: continuação junta com \\n", msgs[2].texto);
ok(msgs[3].remetenteJid === "559392097358@s.whatsapp.net", "leitor: remetente-número cru vira JID", msgs[3].remetenteJid);
ok(msgs[3].editada === true && msgs[3].texto === "Lote 5 quadra 20\nPaes de Carvalho\nVendido", "leitor: editada vale o texto final, sem o sufixo", msgs[3]);
ok(msgs[4].apagada === true && msgs[4].texto === "" && msgs[4].tipoMidia === "apagada", "leitor: 'Mensagem apagada' não tem conteúdo");
ok(msgs[5].tipoMidia === "imagem" && msgs[5].texto === "Bom diaa", "leitor: placeholder sai do fim e o texto fica", msgs[5]);
ok(msgs[6].tipoMidia === "figurinha" && msgs[7].tipoMidia === "audio", "leitor: figurinha e áudio pelos placeholders");
ok(msgs[6].dataHora.toISOString() === "2026-10-31T02:30:00.000Z", "leitor: 23:30 local rola o dia em UTC (02:30Z do dia seguinte)", msgs[6].dataHora);

// ── ID determinístico ────────────────────────────────────────
const d = new Date("2026-10-30T20:34:04.000Z");
ok(
  montarIdMensagemImportada(d, "Marcelo Silva", "Lote 36 Q09\nVendido") ===
    montarIdMensagemImportada(d, "marcelo silva", "LOTE 36 Q09\nVENDIDO"),
  "id: determinístico e insensível a caixa (reimportar dedupa por id)"
);
ok(
  montarIdMensagemImportada(d, "Marcelo Silva", "Lote 36 Q09\nVendido") !==
    montarIdMensagemImportada(d, "Marcelo Silva", "Lote 37 Q09\nVendido"),
  "id: texto diferente, id diferente"
);

// ── Remetentes ───────────────────────────────────────────────
ok(remetentesBatem({ nome: "Rafael Sousa" }, { nome: "Rafael Sousa Corretor" }), "remetente: nome curto × nome de contato (contido)");
ok(remetentesBatem({ nome: "Rafael Sousa Corretor" }, { nome: "Rafael Sousa" }), "remetente: contido nos dois sentidos");
ok(!remetentesBatem({ nome: "Rafael" }, { nome: "Rafael Sousa" }), "remetente: um token só NÃO casa (genérico demais)");
ok(!remetentesBatem({ nome: "Rafael Sousa" }, { nome: "Rafael Tavares" }), "remetentes diferentes não casam");
ok(remetentesBatem({ nome: "559392097358" }, { jid: "559392097358@s.whatsapp.net" }), "remetente: número cru × JID");
ok(remetentesBatem({ jid: "5593992332012@s.whatsapp.net" }, { jid: "5593992332012@s.whatsapp.net" }), "remetente: JID × JID");

// ── Dedupe ───────────────────────────────────────────────────
const conhecida = (over: Partial<LinhaConhecida>): LinhaConhecida => ({
  id: "g:1",
  mensagem_id: "wamid.1",
  remetente_nome: "Marcelo Silva",
  remetente_jid: "5593000000000@s.whatsapp.net",
  texto_original: "Lote 36 Q09\nVendido",
  tipo_midia: "texto",
  recebida_em: "2026-10-30T20:34:04.000Z",
  resultado: { tipo: "venda" },
  ...over,
});
const msgMarcelo = msgs[2];
ok(encontrarConhecida(msgMarcelo, [conhecida({})])?.mensagem_id === "wamid.1", "dedupe: segundo exato + remetente + texto");
ok(encontrarConhecida(msgMarcelo, [conhecida({ recebida_em: "2026-10-30T20:35:30.000Z" })]) !== null, "dedupe: ±2 min casa quando o segundo falha");
ok(encontrarConhecida(msgMarcelo, [conhecida({ recebida_em: "2026-10-30T20:37:04.000Z" })]) === null, "dedupe: fora dos ±2 min NÃO casa");
ok(encontrarConhecida(msgMarcelo, [conhecida({ texto_original: "Lote 37 Q09\nVendido" })]) === null, "dedupe: texto diferente não casa");
ok(encontrarConhecida(msgMarcelo, [conhecida({ remetente_nome: "Kari" })]) === null, "dedupe: remetente diferente não casa");
ok(encontrarConhecida(msgMarcelo, [conhecida({ tipo_midia: "apagada" })]) === null, "dedupe: linha já apagada não segura a mensagem");
ok(
  encontrarConhecida(msgMarcelo, [conhecida({ remetente_nome: "Marcelo Silva Corretor De Imoveis", remetente_jid: null })]) !== null,
  "dedupe: pushName curto × nome de contato comprido (o caso real do export)"
);

// ── Alvos da apagada ─────────────────────────────────────────
const apagadaKari = msgs[4]; // 18:00:00 local = 21:00:00Z, Kari
const base: LinhaConhecida[] = [
  conhecida({ id: "g:a", mensagem_id: "wamid.a", remetente_nome: "Kari", recebida_em: "2026-10-30T20:59:00.000Z", texto_original: "Lote 1 quadra 2\nVendido" }),
  conhecida({ id: "g:b", mensagem_id: "wamid.b", remetente_nome: "Kari", recebida_em: "2026-10-30T21:01:30.000Z", texto_original: "Lote 3 quadra 2\nVendido" }),
  conhecida({ id: "g:c", mensagem_id: "wamid.c", remetente_nome: "Kari", recebida_em: "2026-10-30T21:10:00.000Z", texto_original: "longe demais" }),
  conhecida({ id: "g:d", mensagem_id: "wamid.d", remetente_nome: "Max Igor", recebida_em: "2026-10-30T21:00:10.000Z", texto_original: "de outro" }),
  conhecida({ id: "g:e", mensagem_id: "wamid.e", remetente_nome: "Kari", recebida_em: "2026-10-30T21:00:20.000Z", tipo_midia: "apagada", texto_original: "já apagada" }),
];
const alvos = encontrarAlvosApagada(apagadaKari, base);
ok(alvos.map((a) => a.mensagem_id).join(",") === "wamid.a,wamid.b", "apagada: alvos = mesmo remetente a ±2 min, mais perto primeiro, sem as já apagadas", alvos.map((a) => a.mensagem_id));
ok(encontrarAlvosApagada(apagadaKari, [base[3]]).length === 0, "apagada: outro remetente não é alvo");

// ── O arquivo (zip e txt) ────────────────────────────────────
{
  const zip = new AdmZip();
  zip.addFile("_chat.txt", Buffer.from(CHAT, "utf8"));
  zip.addFile("mapa_teste.pdf", Buffer.from("%PDF-falso", "utf8"));
  zip.addFile("IMG-20261030-WA0001.jpg", Buffer.from([0xff, 0xd8]));
  const arq = lerArquivoExportacao(zip.toBuffer(), "Conversa.zip");
  ok(!!arq && arq.eraZip && arq.textoChat === CHAT, "zip: extrai o _chat.txt");
  ok(!!arq && arq.pdfs.get("mapa_teste.pdf")?.toString("utf8") === "%PDF-falso", "zip: PDF indexado pelo nome");
  ok(!!arq && !arq.pdfs.has("IMG-20261030-WA0001.jpg"), "zip: foto não entra no índice de PDFs");
  const txt = lerArquivoExportacao(Buffer.from(CHAT, "utf8"), "Conversa.txt");
  ok(!!txt && !txt.eraZip && txt.pdfs.size === 0, "txt solto: conversa sem mídia");
  ok(lerArquivoExportacao(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]), "x.zip") === null, "zip corrompido → null");
}

console.log(`\n${total - falhas}/${total}`);
if (falhas) process.exit(1);
