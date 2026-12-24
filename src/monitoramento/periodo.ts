// ─────────────────────────────────────────────────────────────────────────────
// PERÍODO DO PAINEL — janelas de tempo (funções puras, testáveis).
//
// Auditoria de 24/12/2026: a tela do Rafael ficou congelada num
// retrato das 11:38 de 23/12 por ~13h. Uma das duas causas era
// esta janela: o `fim: Date.now()` era capturado na montagem do
// componente (useMemo sem o relógio nas dependências) e nunca
// andava — o período "hoje" terminava pra sempre na hora em que
// o app abriu. Agora o chamador injeta o `agora` (o tick de 30s
// do Painel) e a janela anda com o relógio: "hoje" termina
// sempre em AGORA.
// ─────────────────────────────────────────────────────────────────────────────

export type Periodo = "hoje" | "ontem" | "semana" | "mes" | "personalizado";

export function limitesPeriodo(
  periodo: Periodo,
  de: string,
  ate: string,
  agoraMs: number = Date.now()
): { inicio: number; fim: number } {
  const agora = new Date(agoraMs);
  const inicioDia = new Date(
    agora.getFullYear(),
    agora.getMonth(),
    agora.getDate()
  ).getTime();
  switch (periodo) {
    case "hoje":
      return { inicio: inicioDia, fim: agoraMs };
    case "ontem":
      return { inicio: inicioDia - 86400000, fim: inicioDia - 1 };
    case "semana":
      return { inicio: inicioDia - 6 * 86400000, fim: agoraMs };
    case "mes":
      return { inicio: inicioDia - 29 * 86400000, fim: agoraMs };
    case "personalizado": {
      const ini = de ? new Date(`${de}T00:00:00`).getTime() : 0;
      const fim = ate ? new Date(`${ate}T23:59:59`).getTime() : agoraMs;
      return { inicio: ini, fim };
    }
  }
}
