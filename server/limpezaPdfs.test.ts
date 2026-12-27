import { escolherPdfsVelhos, limparPdfsVelhos, type PdfGuardado } from "./limpezaPdfs.js";
const ok = (c: unknown, t: string) => { if (!c) { console.error("FALHOU", t); process.exit(1); } console.log("ok", t); };
const p = (id: string, dia: number, m: Partial<PdfGuardado> = {}): PdfGuardado => ({ id, em: `2026-12-${dia}T12:00:00Z`, emp: "PAES", arquivo: "paes_mapa_lotes.pdf", lido: true, ...m });
const s = (l: PdfGuardado[]) => escolherPdfsVelhos(l).sort().join();
ok(s([p("a", 20), p("d", 23), p("b", 21), p("c", 22)]) === "a,b", "ficam os 2 mais novos");
ok(s([p("a", 20), p("b", 21), p("c", 22, { lido: false })]) === "", "mais novo sem ler: não apaga nada");
ok(s([p("a", 20), p("b", 21, { lido: false }), p("c", 22)]) === "b", "cópia de segurança é a última lida");
ok(s([p("a", 20, { lido: false }), p("b", 21, { lido: false }), p("c", 22)]) === "a", "sem outra lida, fica a anterior");
ok(s([p("a", 20), p("b", 21)]) === "", "com 2 não mexe");
ok(s([p("a", 20), p("b", 21, { emp: "OUTRO" }), p("c", 22), p("x", 19, { emp: null })]) === "", "cada empreendimento por si; sem mapa não mexe");
ok(s([p("a", 18, { arquivo: "Preço - Paes de Carvalho (1).pdf" }), p("b", 21), p("c", 22)]) === "", "tabela de preço não entra");
ok(s([p("a", 18, { arquivo: "Preço - Paes.pdf", sair: true }), p("b", 21), p("c", 22, { lido: false })]) === "a", "marcado à mão sai");
{
  const linhas: any[] = [20, 21, 22].map((d) => ({ id: `m${d}`, recebida_em: `2026-12-${d}T12:00:00Z`, documento: { empreendimento: "P", nomeArquivo: "p_mapa_lotes.pdf", arquivoSalvo: true, storagePath: `g/${d}.pdf`, processadoEm: "x", leituraServidor: { vermelhos: ["1-1"] } } }));
  let falha = true; const tirados: string[] = [];
  const q = () => { let id = "", novo: any = null; const o: any = {
    select: () => o, order: () => o, limit: async () => ({ data: linhas.filter((l) => l.documento.arquivoSalvo).map((l) => ({ id: l.id, recebida_em: l.recebida_em, emp: "P", arquivo: l.documento.nomeArquivo, processado: "x", erro: null })) }),
    update: (v: any) => { novo = v; return o; }, eq: (c: string, v: string) => { if (c === "id") id = v; return o; },
    maybeSingle: async () => ({ data: linhas.find((l) => l.id === id) }), then: (r: any) => { Object.assign(linhas.find((l) => l.id === id), novo); r({ error: null }); } }; return o; };
  const sb: any = { from: q, storage: { from: () => ({ remove: async (c: string[]) => (falha ? { error: { message: "fora" } } : (tirados.push(...c), { error: null })) }) } };
  const r1 = await limparPdfsVelhos(sb, "u", "b");
  ok(r1.apagados === 0 && r1.erros.length === 1 && linhas[0].documento.arquivoSalvo, "Storage falhou: linha intacta");
  falha = false; const r2 = await limparPdfsVelhos(sb, "u", "b");
  ok(r2.apagados === 1 && tirados.join() === "g/20.pdf" && linhas[0].documento.arquivoSalvo === false && linhas[0].documento.leituraServidor.vermelhos.length === 1, "apaga o arquivo e guarda a leitura");
  ok((await limparPdfsVelhos(sb, "u", "b")).apagados === 0, "não repete");
}
