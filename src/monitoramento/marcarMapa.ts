// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — MARCAR NO MAPA (decisão final do Rafael, 19/12/2026).
//
// Depois de descartar o envio ao grupo (19:39) e a tela de digitar para
// verificar (19:43 — "vai ficar mais pesado... melhor só verificação"),
// ele simplificou de vez às 19:44: marcar DIRETO NO MAPA, dentro do
// sistema. Nas palavras dele: marcando no mapa, o lote "vai ficar amarelo,
// tipo reservado", em tempo real, e aí ninguém consegue marcar de novo —
// "então já fica resolvido".
//
// Como funciona aqui (aba Mapa, ficha do lote):
//   • lote LIVRE (azul) → botão "Marcar este lote": marca na hora com o
//     usuário logado (Rafael Tavares) como corretor; a bolinha vira
//     AMARELA (aguardando confirmação), com nome dele + data/hora, e o
//     cronômetro do prazo de confirmação começa — igual às marcações que
//     vêm do grupo;
//   • lote AMARELO (marcado por outro, dentro do prazo) ou VERMELHO
//     (vendido no mapa) → botão bloqueado, com a explicação na ficha
//     (quem marcou, quando, situação e prazo) — não tem como marcar
//     por cima;
//   • desfazer a própria marcação na mesma ficha, preservando o
//     histórico (a marcação desfeita continua registrada).
//
// HONESTIDADE DE ESCOPO: no modo local, a marcação vale neste aparelho
// (estado local, como o resto da prévia). O tempo real COMPARTILHADO
// entre aparelhos/usuários depende da base do monitoramento — migration
// 002, ainda NÃO aplicada. Nada aqui finge o contrário.
// ─────────────────────────────────────────────────────────────────────────────

import { chaveLote, statusEhVermelho } from "./motor";
import type { MarcacaoAguardando } from "./pipelineLocal";

export interface MarcacaoMapaLocal {
  id: string;
  mapa: string;
  quadra: string;
  lote: string;
  /** Quem marcou — o usuário logado (Rafael Tavares). */
  corretorNome: string;
  clienteNome: string | null;
  marcadaEmISO: string;
  textoOriginal: string;
  ativa: boolean;
  /** Preenchido quando ele desfaz — o histórico é preservado. */
  desfeitaEmISO?: string;
}

export function criarMarcacaoMapa(args: {
  mapa: string;
  quadra: string;
  lote: string;
  corretorNome: string;
  clienteNome?: string | null;
  agora: Date;
}): MarcacaoMapaLocal {
  const chave = chaveLote(args.quadra, args.lote);
  return {
    id: `mapa-local-${args.agora.getTime()}-${chave}`,
    mapa: args.mapa,
    quadra: args.quadra,
    lote: args.lote,
    corretorNome: args.corretorNome,
    clienteNome: args.clienteNome ?? null,
    marcadaEmISO: args.agora.toISOString(),
    textoOriginal: "Marcação feita direto no mapa, no sistema",
    ativa: true,
  };
}

/** Desfaz SEM apagar: a marcação sai de ativa e fica no histórico. */
export function desfazerMarcacaoMapa(
  lista: MarcacaoMapaLocal[],
  id: string,
  agora: Date
): MarcacaoMapaLocal[] {
  return lista.map((m) =>
    m.id === id ? { ...m, ativa: false, desfeitaEmISO: agora.toISOString() } : m
  );
}

export function marcacaoAtivaDoLote(
  lista: MarcacaoMapaLocal[],
  mapa: string,
  quadra: string,
  lote: string
): MarcacaoMapaLocal | undefined {
  const chave = chaveLote(quadra, lote);
  return lista.find(
    (m) => m.ativa && m.mapa === mapa && chaveLote(m.quadra, m.lote) === chave
  );
}

/**
 * Status que a bolinha MOSTRA: lote disponível com marcação ativa vira
 * "reservado" (amarelo); sem marcação ativa, vale o status oficial.
 */
export function statusEfetivoMapa(statusOficial: string, temMarcacaoAtiva: boolean): string {
  if (temMarcacaoAtiva && statusOficial === "disponivel") return "reservado";
  return statusOficial;
}

/** Converte para o formato das listas "Aguardando confirmação" (cronômetro). */
export function marcacaoMapaParaAguardando(m: MarcacaoMapaLocal): MarcacaoAguardando {
  return {
    id: m.id,
    empreendimento: m.mapa,
    quadra: m.quadra,
    lote: m.lote,
    corretorNome: m.corretorNome,
    clienteNome: m.clienteNome,
    marcadaEmISO: m.marcadaEmISO,
    textoOriginal: m.textoOriginal,
  };
}

// ── Avaliação da ficha: pode marcar? por que não? ───────────────────────────

export interface MarcacaoVigenteInfo {
  corretorNome: string;
  clienteNome: string | null;
  /** Texto pronto de quando marcou (ex.: "Hoje, às 10h00"). */
  quandoTexto: string;
  /** ISO de quando marcou, quando confiável (marcações aguardando). */
  marcadaEmISO: string | null;
}

export type TipoAvaliacaoMapa =
  | "livre"
  | "propria_mapa" // ele marcou direto no mapa — pode desfazer
  | "propria_grupo" // ele já marcou pelo grupo — aguarda confirmação
  | "outro_no_prazo" // outro corretor marcou e o prazo ainda corre
  | "vendido_mapa"
  | "reservado_mapa";

export interface AvaliacaoMarcacaoMapa {
  tipo: TipoAvaliacaoMapa;
  podeMarcar: boolean;
  podeDesfazer: boolean;
  /** Explicação curta para a ficha (quem, quando, situação, prazo). */
  motivo: string;
}

function horaCurtaLocal(d: Date): string {
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export function avaliarMarcacaoMapa(args: {
  statusMapa: string;
  minhaMarcacaoMapa?: MarcacaoMapaLocal | null;
  marcacaoVigente?: MarcacaoVigenteInfo | null;
  corretorNome: string;
  prazoConfirmacaoHoras: number;
  agora: Date;
}): AvaliacaoMarcacaoMapa {
  const { statusMapa, minhaMarcacaoMapa, marcacaoVigente, prazoConfirmacaoHoras, agora } = args;

  // 1) A marcação é dele, feita no mapa: pode desfazer, não marcar de novo.
  if (minhaMarcacaoMapa?.ativa) {
    return {
      tipo: "propria_mapa",
      podeMarcar: false,
      podeDesfazer: true,
      motivo:
        `Você marcou este lote hoje às ${horaCurtaLocal(new Date(minhaMarcacaoMapa.marcadaEmISO))} — ` +
        `está amarelo, aguardando confirmação no mapa oficial (prazo de ${prazoConfirmacaoHoras}h). ` +
        `Enquanto isso, ninguém marca este lote de novo.`,
    };
  }

  // 2) Vermelho no mapa oficial: vendido/indisponível.
  if (statusEhVermelho(statusMapa)) {
    return {
      tipo: "vendido_mapa",
      podeMarcar: false,
      podeDesfazer: false,
      motivo: marcacaoVigente
        ? `Este lote já está VENDIDO no mapa oficial. ${marcacaoVigente.corretorNome} marcou` +
          `${marcacaoVigente.clienteNome ? ` para ${marcacaoVigente.clienteNome}` : ""} (${marcacaoVigente.quandoTexto}) e o mapa confirmou — não dá para marcar por cima.`
        : "Este lote já está VENDIDO no mapa oficial — não dá para marcar por cima.",
    };
  }

  // 3) Amarelo no cadastro: já reservado no mapa oficial.
  if (statusMapa === "reservado") {
    return {
      tipo: "reservado_mapa",
      podeMarcar: false,
      podeDesfazer: false,
      motivo: marcacaoVigente
        ? `Este lote já está RESERVADO no mapa oficial — ${marcacaoVigente.corretorNome} marcou` +
          `${marcacaoVigente.clienteNome ? ` para ${marcacaoVigente.clienteNome}` : ""} (${marcacaoVigente.quandoTexto}).`
        : "Este lote já está RESERVADO no mapa oficial — não dá para marcar por cima.",
    };
  }

  // 4) Marcação vigente (do grupo) sobre um lote ainda livre no mapa.
  if (marcacaoVigente) {
    const dele = marcacaoVigente.corretorNome === args.corretorNome;
    if (dele) {
      return {
        tipo: "propria_grupo",
        podeMarcar: false,
        podeDesfazer: false,
        motivo:
          `Você já marcou este lote no grupo (${marcacaoVigente.quandoTexto}) — ` +
          `está aguardando confirmação no mapa oficial.`,
      };
    }
    const prazoVencido =
      !!marcacaoVigente.marcadaEmISO &&
      agora.getTime() >=
        new Date(marcacaoVigente.marcadaEmISO).getTime() + prazoConfirmacaoHoras * 3600_000;
    if (prazoVencido) {
      return {
        tipo: "livre",
        podeMarcar: true,
        podeDesfazer: false,
        motivo:
          `${marcacaoVigente.corretorNome} havia marcado este lote (${marcacaoVigente.quandoTexto}), ` +
          `mas o prazo de confirmação (${prazoConfirmacaoHoras}h) venceu e o lote segue livre no mapa — dá para marcar.`,
      };
    }
    return {
      tipo: "outro_no_prazo",
      podeMarcar: false,
      podeDesfazer: false,
      motivo:
        `${marcacaoVigente.corretorNome} marcou este lote ${marcacaoVigente.quandoTexto}` +
        `${marcacaoVigente.clienteNome ? ` para ${marcacaoVigente.clienteNome}` : ""} ` +
        `e está dentro do prazo de confirmação (${prazoConfirmacaoHoras}h). ` +
        `Enquanto o prazo corre, ninguém marca por cima.`,
    };
  }

  // 5) Livre de verdade.
  return {
    tipo: "livre",
    podeMarcar: true,
    podeDesfazer: false,
    motivo:
      "Lote livre no mapa oficial, sem marcação vigente — dá para marcar agora. " +
      "Ao marcar, a bolinha fica amarela até o mapa oficial confirmar.",
  };
}

// ── Persistência local (mesmo padrão do restante da prévia) ────────────────

const CHAVE_MARCACOES_MAPA = "monitoramento_marcacoes_mapa_v1";

export function lerMarcacoesMapa(): MarcacaoMapaLocal[] {
  try {
    const bruto = localStorage.getItem(CHAVE_MARCACOES_MAPA);
    if (bruto) {
      const lista = JSON.parse(bruto) as MarcacaoMapaLocal[];
      if (Array.isArray(lista)) {
        return lista.filter(
          (m) =>
            m &&
            typeof m.mapa === "string" &&
            typeof m.quadra === "string" &&
            typeof m.lote === "string" &&
            typeof m.marcadaEmISO === "string"
        );
      }
    }
  } catch {
    /* ignora */
  }
  return [];
}

export function salvarMarcacoesMapa(lista: MarcacaoMapaLocal[]) {
  try {
    localStorage.setItem(CHAVE_MARCACOES_MAPA, JSON.stringify(lista));
  } catch {
    /* ignora */
  }
}
