// ============================================================
// PDFs DE MAPA GUARDADOS: 2 POR EMPREENDIMENTO (27/12/2026).
//
// Pedido do Rafael: guardar só o último mapa lido e o anterior, como cópia
// de segurança. O arquivo sai do Storage; a mensagem, a leitura e as
// bolinhas ficam. Se o mapa mais novo ainda não foi lido, nada é apagado.
// Tabela de preço e outros documentos não entram na regra.
// ============================================================
import { nomeDeArquivoNaoEMapa } from "./mapaBolinhas.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";

export const PDFS_POR_MAPA = 2;

export interface PdfGuardado {
  id: string;
  em: string;
  emp: string | null;
  arquivo: string | null;
  lido: boolean;
  /** Marcado à mão para sair (limpeza autorizada em 26/12/2026). */
  sair?: boolean;
}

/** Puro: ids dos PDFs que saem. */
export function escolherPdfsVelhos(pdfs: PdfGuardado[]): string[] {
  const sai = new Set(pdfs.filter((p) => p.sair).map((p) => p.id));
  const porMapa = new Map<string, PdfGuardado[]>();
  for (const p of pdfs) {
    if (sai.has(p.id) || !p.emp || !p.arquivo || nomeDeArquivoNaoEMapa(p.arquivo)) continue;
    const k = normalizarTexto(p.emp);
    porMapa.set(k, [...(porMapa.get(k) || []), p]);
  }
  for (const lista of porMapa.values()) {
    lista.sort((a, b) => +new Date(b.em) - +new Date(a.em));
    if (lista.length <= PDFS_POR_MAPA || !lista[0].lido) continue;
    // A cópia de segurança é o anterior que foi lido; sem nenhum, o anterior.
    const copia = lista.slice(1).find((p) => p.lido) || lista[1];
    for (const p of lista.slice(1)) if (p !== copia) sai.add(p.id);
  }
  return [...sai];
}

export async function limparPdfsVelhos(supabase: any, userId: string, bucketPadrao: string): Promise<{ apagados: number; erros: string[] }> {
  const { data, error } = await supabase
    .from("mon_mensagens")
    .select("id, recebida_em, emp:documento->>empreendimento, arquivo:documento->>nomeArquivo, processado:documento->>processadoEm, erro:documento->>erroLeitura, sair:documento->>apagarArquivo")
    .eq("user_id", userId)
    .eq("tipo_midia", "documento")
    .eq("documento->>arquivoSalvo", "true")
    .order("recebida_em", { ascending: false })
    .limit(1000);
  if (error || !Array.isArray(data)) return { apagados: 0, erros: error ? [String(error.message || error)] : [] };
  const ids = escolherPdfsVelhos(
    data.map((l: any) => ({ id: l.id, em: l.recebida_em, emp: l.emp, arquivo: l.arquivo, lido: !!l.processado && !l.erro, sair: l.sair === "true" }))
  );
  let apagados = 0;
  const erros: string[] = [];
  for (const id of ids) {
    const { data: linha, error: e1 } = await supabase.from("mon_mensagens").select("documento").eq("user_id", userId).eq("id", id).maybeSingle();
    const doc = linha?.documento;
    if (e1 || !doc?.storagePath) { if (e1) erros.push(String(e1.message || e1)); continue; }
    const { error: e2 } = await supabase.storage.from(doc.bucket || bucketPadrao).remove([doc.storagePath]);
    if (e2) { erros.push(String(e2.message || e2)); continue; }
    const { storagePath: _caminho, apagarArquivo: _marca, ...resto } = doc;
    const { error: e3 } = await supabase
      .from("mon_mensagens")
      .update({ documento: { ...resto, arquivoSalvo: false, arquivoApagadoEm: new Date().toISOString() } })
      .eq("user_id", userId)
      .eq("id", id);
    if (e3) erros.push(String(e3.message || e3));
    apagados++;
  }
  // Importação já concluída: a cópia que subiu não serve mais (o mapa do
  // empreendimento tem o próprio arquivo). 01/01/2027.
  try {
    const { data: jobs } = await supabase.from("mon_importacoes").select("id, bucket, storage_path").eq("user_id", userId).eq("status", "concluida").like("storage_path", "importacoes/%").limit(50);
    for (const j of (jobs || []) as any[]) {
      const { error: e } = await supabase.storage.from(j.bucket || bucketPadrao).remove([j.storage_path]);
      if (e) { erros.push(String(e.message || e)); continue; }
      await supabase.from("mon_importacoes").update({ storage_path: "" }).eq("user_id", userId).eq("id", j.id);
      apagados++;
    }
  } catch { /* sem a tabela de importações não há cópia a limpar */ }
  return { apagados, erros };
}
