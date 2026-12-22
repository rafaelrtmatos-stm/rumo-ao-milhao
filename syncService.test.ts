// ─────────────────────────────────────────────────────────────────────────────
// Teste da FRENTE 4 (sincronização automática, 22/12/2026 à noite):
// a limpeza do corpo de envio da fila (prepararEnvioSync).
//
// O defeito: itens de empreendimento enfileirados pelos caminhos de
// reserva carregavam as imagens do mapa em base64 DENTRO do
// payload; o envio estourava o limite de corpo (413) e o item
// falhava para sempre — a fila nunca zerava e o banner "alterações
// aguardando sync" não saía nem com internet. O caminho direto já
// mandava o corpo limpo + a imagem pela rota /mapa; a fila, não.
//
// Rodar com:  npx tsx syncService.test.ts
// (só a função pura é exercitada — nada de IndexedDB/rede aqui)
// ─────────────────────────────────────────────────────────────────────────────

import { prepararEnvioSync } from "./src/lib/syncPayload";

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

const BASE64_GRANDE = "data:image/webp;base64," + "A".repeat(700_000);

// 1) Empreendimento com mapa embutido: o corpo sai LIMPO e a
//    imagem vai separada pra rota /mapa.
const itemPesado = {
  entity: "empreendimento",
  operation: "upsert",
  payload: {
    id: "dev-cumaru",
    nome: "Chácara Cumaru",
    mapaImagemBase64: BASE64_GRANDE,
    mapaImagemLeveBase64: BASE64_GRANDE,
    mapaImagemMedResBase64: BASE64_GRANDE,
    mapaImagemHighResBase64: BASE64_GRANDE,
    mapaPdfOriginalBase64: BASE64_GRANDE,
    mapaImagemUrl: "data:image/webp;base64,AAAA",
    mapaPdfUrl: "https://exemplo.supabase.co/storage/mapas/cumaru.pdf",
    mapaPontos: [{ id: "p1", x: 10, y: 20, status: "disponivel" }],
  },
};
const prep = prepararEnvioSync(itemPesado) as any;
teste("corpo sem mapaImagemBase64", prep.corpo.mapaImagemBase64 === undefined);
teste("corpo sem as variantes de base64", prep.corpo.mapaImagemLeveBase64 === undefined && prep.corpo.mapaImagemMedResBase64 === undefined && prep.corpo.mapaImagemHighResBase64 === undefined && prep.corpo.mapaPdfOriginalBase64 === undefined);
teste("corpo sem mapaImagemUrl em data:", prep.corpo.mapaImagemUrl === undefined);
teste("mapaPdfUrl http preservada", prep.corpo.mapaPdfUrl === "https://exemplo.supabase.co/storage/mapas/cumaru.pdf");
teste("dados do empreendimento preservados", prep.corpo.nome === "Chácara Cumaru" && Array.isArray(prep.corpo.mapaPontos));
teste("imagem separada pra rota /mapa", prep.mapaBase64 === BASE64_GRANDE);
teste(
  "corpo final é PEQUENO (era o 413)",
  JSON.stringify(prep.corpo).length < 2_000,
  `tamanho=${JSON.stringify(prep.corpo).length}`
);
teste(
  "o payload GUARDADO na fila não é alterado",
  (itemPesado.payload as any).mapaImagemBase64 === BASE64_GRANDE
);

// 2) Empreendimento sem imagem: nada de mapa separado.
const prep2 = prepararEnvioSync({
  entity: "empreendimento",
  operation: "upsert",
  payload: { id: "dev-x", nome: "Sem mapa" },
}) as any;
teste("sem imagem: mapaBase64 ausente", prep2.mapaBase64 === undefined);
teste("sem imagem: corpo intacto", prep2.corpo.nome === "Sem mapa");

// 3) Outras entidades passam direto, sem limpeza.
const prep3 = prepararEnvioSync({
  entity: "cliente",
  operation: "upsert",
  payload: { id: "c1", nome: "Cliente", fotoBase64: BASE64_GRANDE },
}) as any;
teste("cliente: payload passa direto", prep3.corpo.fotoBase64 === BASE64_GRANDE && prep3.mapaBase64 === undefined);

// 4) Delete de empreendimento: corpo é o payload (a rota ignora).
const prep4 = prepararEnvioSync({
  entity: "empreendimento",
  operation: "delete",
  payload: { id: "dev-x" },
}) as any;
teste("delete: sem limpeza nem mapa", prep4.mapaBase64 === undefined);

console.log(`\n${total - falhas}/${total} passaram`);
process.exit(falhas > 0 ? 1 : 0);
