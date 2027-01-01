// ─────────────────────────────────────────────────────────────
// IMPORTAÇÃO MANUAL DE MAPA (pedido do Rafael, 01/01/2027)
// Hoje o mapa marcado só entra pelo grupo de WhatsApp. Esta é a
// porta manual: no Mapa por corretor, o chip do "Último PDF" abre
// uma folha onde ele escolhe o empreendimento em vista, o arquivo
// (o mesmo PDF que iria pro grupo; imagem é convertida em PDF no
// aparelho antes de enviar) e o HORÁRIO em que o mapa foi salvo.
// Daí pra frente é a tubulação de sempre, sem atalho: o arquivo
// sobe pro mesmo bucket, a linha entra em mon_mensagens com
// recebida_em = horário informado (é ele que ordena as versões),
// a regra do mapa mais novo decide se ele vale, e o leitor do
// servidor lê e aplica como lê os de grupo. Este módulo guarda
// as peças puras (documento da fila, horário, nomes) — a rota
// mora em monitoramentoWebhook.ts, ao lado da fila de PDFs.
// ─────────────────────────────────────────────────────────────

/** Grupo sintético das importações manuais: não é um grupo de
 *  WhatsApp (não casa com nenhum JID real, não entra em seleção
 *  de grupos nem em trava de leitura por grupo) — é só a origem
 *  gravada na linha, pra fila e pros Mapas recebidos mostrarem
 *  de onde o arquivo veio. */
export const GRUPO_IMPORTACAO_MANUAL = "manual";

/** O documento da fila (mesma forma do DocumentoFila dos mapas
 *  de grupo): empreendimento JÁ identificado (ele escolheu na
 *  folha), arquivo salvo, pendente de leitura. */
export function montarDocumentoImportacaoManual(opts: {
  nomeArquivo: string;
  bucket: string;
  storagePath: string;
  empreendimento: string;
}): Record<string, unknown> {
  return {
    nomeArquivo: opts.nomeArquivo,
    mimeType: "application/pdf",
    bucket: opts.bucket,
    storagePath: opts.storagePath,
    arquivoSalvo: true,
    status: "pendente",
    processadoEm: null,
    empreendimento: opts.empreendimento,
    identificadoPor: "manual",
  };
}

/** Nome do arquivo guardado: limpo (sem caracteres estranhos) e
 *  sempre .pdf — o conteúdo guardado É um PDF (imagem vira PDF
 *  no aparelho antes do envio). */
export function nomeLimpoDoArquivoImportado(nomeOriginal: string): string {
  const limpo = String(nomeOriginal || "").replace(/[^\w.\-]+/g, "_").slice(-120);
  const base = limpo.replace(/\.(pdf|png|jpe?g|webp)$/i, "") || "mapa";
  return `${base}.pdf`;
}

/** Id da mensagem da importação (a linha é `manual:<id>`): único
 *  por importação, sem depender de relógio de parede repetido. */
export function montarIdImportacao(agoraMs: number, sorteio: number): string {
  return `imp-${agoraMs.toString(36)}-${Math.floor(Math.abs(sorteio) * 0xffffffff).toString(36)}`;
}

/** O horário em que o mapa foi salvo, como ele informou na
 *  folha: nasce com o agora e ele pode trocar por um mais antigo
 *  (é esse horário que ordena as versões). Inválido é erro;
 *  futuro (além de 5 min de folga de relógio) é travado no agora
 *  e a folha avisa o horário que valeu. */
export function validarHorarioImportacao(
  horario: unknown,
  agora: Date
): { ok: true; horario: Date; ajustado: boolean } | { ok: false; erro: string } {
  const bruto = typeof horario === "string" ? horario.trim() : "";
  if (!bruto) return { ok: false, erro: "Diga o horário em que o mapa foi salvo." };
  const t = new Date(bruto).getTime();
  if (!Number.isFinite(t)) return { ok: false, erro: "O horário do mapa não é uma data válida." };
  if (t > agora.getTime() + 5 * 60_000) return { ok: true, horario: agora, ajustado: true };
  return { ok: true, horario: new Date(t), ajustado: false };
}
