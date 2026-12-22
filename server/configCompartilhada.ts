// ============================================================
// CONFIG COMPARTILHADA (app_config, user_id = 'shared') — leitura
// e escrita de CHAVES individuais via service role, no mesmo
// padrão do restante do servidor (Supabase JS + service role).
//
// Usado por:
// - Monitoramento: seleção de grupos que o webhook pode ler
//   (server/monitoramentoWebhook.ts).
// - Painel de consumo da Vercel: dia de início do ciclo do
//   Rafael + snapshots diários de leitura (server/vercelConsumo.ts).
//
// A escrita é read-modify-write SÓ da chave pedida (mesmo padrão
// do contador de recibos em /api/recibo/proximo-numero): as outras
// chaves da config (tema, Pix, vendedores...) nunca são tocadas.
//
// Sem SUPABASE_SERVICE_ROLE_KEY (ou sem URL), devolve null/false —
// quem chama decide o estado honesto (nada é inventado).
// ============================================================

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function clienteServicoSupabase(): SupabaseClient | null {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** Lê o objeto inteiro da config compartilhada (ou null se indisponível). */
export async function lerConfigCompartilhada(): Promise<Record<string, any> | null> {
  const supabase = clienteServicoSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("app_config")
      .select("data")
      .eq("user_id", "shared")
      .maybeSingle();
    if (error || !data) return null;
    const bruto = (data as any).data;
    return bruto && typeof bruto === "object" ? (bruto as Record<string, any>) : {};
  } catch {
    return null;
  }
}

/** Grava UMA chave da config compartilhada, preservando as demais. */
export async function gravarChaveConfigCompartilhada(
  chave: string,
  valor: unknown
): Promise<boolean> {
  const supabase = clienteServicoSupabase();
  if (!supabase) return false;
  try {
    const atual = (await lerConfigCompartilhada()) ?? {};
    const novo = { ...atual, [chave]: valor };
    const { error } = await supabase
      .from("app_config")
      .upsert({ user_id: "shared", data: novo }, { onConflict: "user_id" });
    return !error;
  } catch {
    return false;
  }
}
