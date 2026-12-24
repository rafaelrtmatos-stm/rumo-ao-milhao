// ============================================================
// BACKFILL DO MONITORAMENTO (rodada 23/12/2026) — popula
// mon_marcacoes, mon_alertas, mon_mapas_versoes e mon_historico
// a partir do `resultado` que JÁ EXISTE em mon_mensagens.
//
// Rodar (no ambiente do servidor, com SUPABASE_SERVICE_ROLE_KEY):
//   npx tsx scripts/backfill-monitoramento.ts [--dry-run]
//
// O que ele faz:
//   · lê TODAS as linhas de mon_mensagens (paginado), SEM
//     reprocessar mensagem nenhuma (não roda o motor, não chama
//     a Evolution, não toca no `resultado`);
//   · deriva as linhas das 4 tabelas pela MESMA ponte do ao vivo
//     (server/monitoramentoPersistencia.ts — ids
//     determinísticos);
//   · grava com upsert idempotente: rodar 2x (ou 10x) NÃO
//     duplica nada — a segunda rodada só confirma o que já está.
//
// Divergência com o mapa oficial NÃO é derivada no backfill: ela
// depende do status do lote no cadastro NA ÉPOCA da marcação, e
// o cadastro de hoje não é prova do de ontem. A duplicidade é
// derivada do histórico completo (mesmo lote, corretores
// diferentes), com o mesmo critério do ao vivo.
//
// Existe um gêmeo em SQL puro pra rodar pelo SQL Editor/MCP sem
// o ambiente do servidor: supabase/migrations/003_backfill_
// monitoramento.sql — os dois produzem as MESMAS linhas.
// ============================================================

import { clienteServicoSupabase } from "../server/configCompartilhada.js";
import {
  derivarRegistrosMonitoramento,
  gravarDerivacaoMonitoramento,
  type LinhaMensagemMon,
  type MarcacaoDoLoteMon,
} from "../server/monitoramentoPersistencia.js";

const DRY_RUN = process.argv.includes("--dry-run");
const PAGINA = 500;

async function main() {
  const supabase = clienteServicoSupabase();
  if (!supabase) {
    console.error(
      "Sem cliente de serviço: defina SUPABASE_URL (ou VITE_SUPABASE_URL) e SUPABASE_SERVICE_ROLE_KEY."
    );
    process.exit(1);
  }

  // 1) Lê todas as mensagens (paginado, ordem estável).
  const linhas: Array<LinhaMensagemMon & { user_id: string }> = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select(
        "id, user_id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento"
      )
      .order("recebida_em", { ascending: true })
      .range(desde, desde + PAGINA - 1);
    if (error) {
      console.error("Falha lendo mon_mensagens:", error.message);
      process.exit(1);
    }
    linhas.push(...((data || []) as any[]));
    if (!data || data.length < PAGINA) break;
  }
  console.log(`mon_mensagens: ${linhas.length} linha(s) lida(s).`);

  // 2) Contexto de duplicidade: por (dono, empreendimento,
  //    chave), todas as marcações/vendas do histórico.
  const porLote = new Map<string, MarcacaoDoLoteMon[]>();
  for (const l of linhas) {
    const r: any = l.resultado || {};
    if (r.tipo !== "venda" && r.tipo !== "marcacao") continue;
    if (typeof r.chave !== "string" || !r.chave) continue;
    const k = `${l.user_id}|${r.empreendimento || ""}|${r.chave}`;
    const arr = porLote.get(k) || [];
    arr.push({
      mensagemId: l.mensagem_id,
      clienteNome: typeof r.clienteNome === "string" ? r.clienteNome : null,
      corretorNome: l.remetente_nome || null,
    });
    porLote.set(k, arr);
  }

  // 3) Deriva + grava, linha a linha.
  const totais = { marcacoes: 0, alertas: 0, mapas: 0, historico: 0 };
  const erros: string[] = [];
  for (const l of linhas) {
    const r: any = l.resultado || {};
    const k = `${l.user_id}|${r.empreendimento || ""}|${r.chave || ""}`;
    const derivacao = derivarRegistrosMonitoramento(l, l.user_id, {
      origemHistorico: "backfill",
      marcacoesDoLote: porLote.get(k) || [],
      // Sem statusLoteCadastro: divergência histórica não se
      // deriva (ver o cabeçalho).
    });
    if (
      !derivacao.marcacoes.length &&
      !derivacao.alertas.length &&
      !derivacao.mapas.length
    ) {
      continue;
    }
    if (DRY_RUN) {
      totais.marcacoes += derivacao.marcacoes.length;
      totais.alertas += derivacao.alertas.length;
      totais.mapas += derivacao.mapas.length;
      totais.historico += derivacao.historico.length;
      continue;
    }
    const g = await gravarDerivacaoMonitoramento(supabase, derivacao);
    totais.marcacoes += g.marcacoes;
    totais.alertas += g.alertas;
    totais.mapas += g.mapas;
    totais.historico += g.historico;
    erros.push(...g.erros);
  }

  console.log(
    `${DRY_RUN ? "[dry-run] derivaria" : "gravado"}: ` +
      `mon_marcacoes=${totais.marcacoes} mon_alertas=${totais.alertas} ` +
      `mon_mapas_versoes=${totais.mapas} mon_historico=${totais.historico}`
  );
  if (erros.length) {
    console.log(`erros (${erros.length}):`);
    for (const e of [...new Set(erros)].slice(0, 10)) console.log(" -", e);
  }

  // 4) Conferência: contagens reais das tabelas.
  for (const t of [
    "mon_marcacoes",
    "mon_alertas",
    "mon_mapas_versoes",
    "mon_historico",
  ]) {
    const { count } = await supabase
      .from(t)
      .select("id", { count: "exact", head: true });
    console.log(`conferência ${t}: ${count ?? "?"} linha(s)`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
