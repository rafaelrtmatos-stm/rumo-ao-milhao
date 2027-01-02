// npx tsx server/arquivosPainel.test.ts
import { apagarArquivos, montarArquivos } from "./arquivosPainel.js";
let falhas = 0;
const ok = (c: boolean, n: string) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) falhas++; };
const a = (b: string, n: string, o: any = {}) => ({ b, n, s: 10, t: "application/pdf", h: b + n, d: "2026-12-01", ...o });
const dados = { refs: ["mapas/em%20uso.webp"], arquivos: [
  a("mapas", "em uso.webp", { t: "image/webp" }), a("mapas", "velho.pdf"), a("mapas", "gabarito/1.jpg"), a("contract-templates", "x.docx"),
  a("monitoramento-pdfs", "g/1/m.pdf", { id: "1", emp: "PAES", em: "2026-12-20", h: "z" }), a("monitoramento-pdfs", "g/2/m.pdf", { id: "2", emp: "Paes", em: "2026-12-25", h: "z" }),
  a("monitoramento-pdfs", "g/3/t.pdf", { id: "3", emp: "Paes", em: "2026-12-30", nome: "Tabela de Preços.pdf" }),
  a("whatsapp-midia", "55/abc", { t: "video/mp4", quem: "Maria" }), a("fotos-site", "regioes/regiao-2-1780364588826.png"),
] };
const l = montarArquivos(dados), x = (c: string) => l.find((i) => i.chave === c)!;
ok(x("mapas/em uso.webp").emUso && x("mapas/gabarito/1.jpg").emUso && x("contract-templates/x.docx").emUso && x("fotos-site/regioes/regiao-2-1780364588826.png").emUso, "em uso fica travado");
ok(!x("mapas/velho.pdf").emUso && !x("whatsapp-midia/55/abc").emUso, "solto pode sair");
ok(x("monitoramento-pdfs/g/2/m.pdf").emUso && x("monitoramento-pdfs/g/1/m.pdf").repetido && x("monitoramento-pdfs/g/1/m.pdf").mapaAntigo, "fica o mapa mais novo do empreendimento");
ok(!x("monitoramento-pdfs/g/3/t.pdf").mapaAntigo, "tabela de preço não conta como mapa");
ok(x("whatsapp-midia/55/abc").nome === "Vídeo" && x("whatsapp-midia/55/abc").detalhe === "Maria", "mídia com nome legível");
const removidos: string[] = [], grav: any[] = [];
const sb = { rpc: async () => ({ data: dados, error: null }), storage: { from: (b: string) => ({ remove: async (n: string[]) => { removidos.push(...n.map((i) => `${b}/${i}`)); return { error: null }; } }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { documento: { storagePath: "p", nomeArquivo: "m.pdf" } } }) }) }), update: (d: any) => ({ eq: async (_: any, id: string) => { grav.push([id, d.documento]); } }) }) };
const r = await apagarArquivos(sb, ["mapas/velho.pdf", "mapas/em uso.webp", "monitoramento-pdfs/g/1/m.pdf", "monitoramento-pdfs/g/2/m.pdf", "mapas/nao-existe"]);
ok(removidos.sort().join() === "mapas/velho.pdf,monitoramento-pdfs/g/1/m.pdf" && r.emUso === 2, "servidor recusa o que está em uso");
ok(grav.length === 1 && grav[0][0] === "1" && grav[0][1].arquivoSalvo === false && !grav[0][1].storagePath, "a mensagem fica, sem apontar para o arquivo");
process.exit(falhas ? 1 : 0);
