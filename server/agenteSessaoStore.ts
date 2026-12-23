// ============================================================
// AGENTE DOS MAPAS — loja de produção do estado da sessão
// (Fase 2, 23/12/2026).
//
// O estado da sessão do agente (hash da chave, relato de
// passagem, tentativas) mora na tabela mon_config do
// Monitoramento, na linha do DONO resolvido, dentro de
// data.agenteSessao — lido/gravado SÓ pelo servidor, via service
// role. NÃO vai pro app_config 'shared': o GET /api/config
// devolve aquela linha inteira pra qualquer usuário logado, e
// nem o HASH da chave do agente deve circular assim.
//
// Sem dono resolvido ou sem service role, a loja devolve null /
// false e o gestor cai pra memória — com o status dizendo
// "persistido: false", sem fingir gravação.
// ============================================================

import { clienteServicoSupabase } from "./configCompartilhada.js";
import { resolverUsuarioDonoMonitoramento } from "./monitoramentoWebhook.js";
import {
  criarLojaMemoriaAgente,
  type EstadoAgente,
  type LojaEstadoAgente,
} from "./agenteSessao.js";

const CHAVE_NO_MON_CONFIG = "agenteSessao";

export function criarLojaSessaoMonConfig(): LojaEstadoAgente {
  return {
    async ler(): Promise<EstadoAgente | null> {
      const supabase = clienteServicoSupabase();
      const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
      if (!supabase || !dono) return null;
      try {
        const { data, error } = await supabase
          .from("mon_config")
          .select("data")
          .eq("user_id", dono)
          .maybeSingle();
        if (error || !data) return null;
        const bruto = (data as any).data?.[CHAVE_NO_MON_CONFIG];
        return bruto && typeof bruto === "object" ? (bruto as EstadoAgente) : null;
      } catch {
        return null;
      }
    },
    async gravar(estado: EstadoAgente): Promise<boolean> {
      const supabase = clienteServicoSupabase();
      const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
      if (!supabase || !dono) return false;
      try {
        const { data } = await supabase
          .from("mon_config")
          .select("data")
          .eq("user_id", dono)
          .maybeSingle();
        const atual =
          (data as any)?.data && typeof (data as any).data === "object"
            ? ((data as any).data as Record<string, any>)
            : {};
        const novo = { ...atual, [CHAVE_NO_MON_CONFIG]: estado };
        const { error } = await supabase
          .from("mon_config")
          .upsert({ user_id: dono, data: novo }, { onConflict: "user_id" });
        return !error;
      } catch {
        return false;
      }
    },
  };
}

/**
 * Loja de produção completa: tenta o mon_config; se a gravação
 * falhar (sem dono resolvido, sem service role, tabela fora do
 * ar), cai pra memória do processo — a sessão continua VÁLIDA
 * neste servidor (a chave antiga segue reconhecida como
 * encerrada, a nova segue valendo) e o gestor reporta
 * persistido:false, sem fingir gravação em banco.
 */
export function criarLojaSessaoAgenteProducao(): LojaEstadoAgente {
  const banco = criarLojaSessaoMonConfig();
  const memoria = criarLojaMemoriaAgente();
  let caiuPraMemoria = false;
  return {
    async ler() {
      if (caiuPraMemoria) return memoria.ler();
      const doBanco = await banco.ler();
      if (doBanco) return doBanco;
      // Banco vazio pode ser "nunca gravou" OU "indisponível":
      // se a memória tiver algo, é ela quem manda nesta sessão.
      return memoria.ler();
    },
    async gravar(estado: EstadoAgente) {
      if (!caiuPraMemoria) {
        const ok = await banco.gravar(estado);
        if (ok) {
          await memoria.gravar(estado);
          return true;
        }
        caiuPraMemoria = true;
      }
      await memoria.gravar(estado);
      return false; // honesto: não persistiu em banco
    },
  };
}
