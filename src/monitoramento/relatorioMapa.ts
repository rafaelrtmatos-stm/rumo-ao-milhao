// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — RELATÓRIO DO CRUZAMENTO MAPA × CADASTRO (modo relatório).
//
// Regra central do comando do Rafael: este módulo NÃO grava nada. Ele só
// compara a leitura do mapa novo (e as marcações válidas do grupo) com o
// cadastro atual e prepara o relatório em três listas para o Rafael
// aprovar. Quem grava é ele, depois do OK — nenhum caminho de código aqui
// escreve status no banco.
//
// As três listas (nomes exatos do comando):
// 1. MARCAR COMO VENDIDO — vermelho no mapa ou citado em mensagem válida,
//    mas ainda disponível no cadastro.
// 2. JÁ ESTAVA VENDIDO — vermelho no mapa e já vendido no cadastro.
// 3. SÓ AVISAR — verde/azul no mapa mas VENDIDO no cadastro. A leitura de
//    mapa NUNCA propõe voltar um lote para disponível: liberação de lote
//    vendido só existe via mensagem de cancelamento/liberação no grupo
//    (motor), nunca pela cor do mapa.
// Avisos separados: lotes "?" (sem cor clara) e lotes citados/lidos que
// não existem no cadastro.
//
// Regras que este relatório aplica junto:
// - Mapa divergente (total lido ≠ total conhecido, ou incerteza em massa):
//   PARA tudo — listas vazias e o motivo no texto (validarLeituraMapa).
// - Só valem mensagens DEPOIS do mapa mais recente: marcação anterior ao
//   último mapa fica no histórico e NÃO sobrepõe o mapa; o cruzamento
//   prioriza o mapa mais novo (filtrarMarcacoesAposMapa).
// - Formato do texto: curto, em português — quantos lotes mudam e quais;
//   como fica (disponíveis e vendidos antes × depois); os avisos; e a
//   pergunta final "Posso mandar gravar? Aguardo seu ok.".
// ─────────────────────────────────────────────────────────────────────────────

import {
  chaveLote,
  filtrarMarcacoesAposMapa,
  statusEhVermelho,
  type Marcacao,
  type PontoOficial,
} from "./motor.js";
import {
  validarLeituraMapa,
  type LeituraLote,
  type ValidacaoLeituraMapa,
} from "./leitorMapa.js";

export interface ItemRelatorioMapa {
  chave: string;
  quadra: string;
  lote: string;
  detalhe: string;
}

export interface TotaisRelatorioMapa {
  disponiveisAntes: number;
  vendidosAntes: number;
  disponiveisDepois: number;
  vendidosDepois: number;
  /** Quantos lotes mudam se o Rafael aprovar (= MARCAR COMO VENDIDO). */
  mudam: number;
}

export interface RelatorioCruzamentoMapa {
  /** true quando a leitura parou na validação (total/desenho divergente). */
  mapaDivergente: boolean;
  motivoDivergencia: string | null;
  validacao: ValidacaoLeituraMapa;
  marcarComoVendido: ItemRelatorioMapa[];
  jaEstavaVendido: ItemRelatorioMapa[];
  soAvisar: ItemRelatorioMapa[];
  /** Lotes "?" da leitura (sem cor clara) — conferir manualmente. */
  incertos: ItemRelatorioMapa[];
  /** Lotes lidos no mapa ou citados em mensagem que não existem no cadastro. */
  naoExistemNoCadastro: ItemRelatorioMapa[];
  /** Marcações ativas anteriores ao mapa mais recente (só histórico). */
  marcacoesAntigasIgnoradas: number;
  totais: TotaisRelatorioMapa;
  /** Texto curto em português, pronto para o Rafael aprovar ou não. */
  texto: string;
}

export interface ParametrosRelatorioMapa {
  /** Leitura do mapa novo (saída de lerMapa). */
  leitura: LeituraLote[];
  /** Pontos/status ATUAIS no cadastro (mapaPontos do empreendimento). */
  cadastro: PontoOficial[];
  /** Marcações do grupo (histórico do motor); as inativas são ignoradas. */
  marcacoes?: Marcacao[];
  /** Data/hora do mapa mais recente: mensagens anteriores não sobrepõem. */
  mapaMaisRecenteEm?: Date | null;
  /** Total de lotes conhecido do mapa (ex.: Paes = 208) para a validação. */
  totalEsperadoMapa?: number | null;
}

const rotulo = (quadra: string, lote: string) => `Q${quadra} L${lote}`;

function linhaLista(titulo: string, itens: ItemRelatorioMapa[]): string {
  if (itens.length === 0) return `${titulo} (0): nenhum.`;
  const corpo = itens
    .map((i) => `${rotulo(i.quadra, i.lote)} — ${i.detalhe}`)
    .join("; ");
  return `${titulo} (${itens.length}): ${corpo}.`;
}

export function gerarRelatorioCruzamentoMapa(
  params: ParametrosRelatorioMapa
): RelatorioCruzamentoMapa {
  const { leitura, cadastro } = params;
  const cadastroPorChave = new Map<string, PontoOficial>();
  for (const p of cadastro) cadastroPorChave.set(chaveLote(p.quadra, p.lote), p);

  const vendidosAntes = cadastro.filter((p) => statusEhVermelho(p.status)).length;
  const disponiveisAntes = cadastro.length - vendidosAntes;
  const totaisBase: TotaisRelatorioMapa = {
    disponiveisAntes,
    vendidosAntes,
    disponiveisDepois: disponiveisAntes,
    vendidosDepois: vendidosAntes,
    mudam: 0,
  };

  // 1) Validação: total/desenho divergente PARA a leitura (sem improvisar).
  const validacao = validarLeituraMapa(leitura, params.totalEsperadoMapa ?? null);
  if (!validacao.valida) {
    return {
      mapaDivergente: true,
      motivoDivergencia: validacao.motivo,
      validacao,
      marcarComoVendido: [],
      jaEstavaVendido: [],
      soAvisar: [],
      incertos: [],
      naoExistemNoCadastro: [],
      marcacoesAntigasIgnoradas: 0,
      totais: totaisBase,
      texto:
        `Parei a leitura do mapa: ${validacao.motivo} ` +
        `Nada foi proposto e nada foi gravado.`,
    };
  }

  const marcar = new Map<string, ItemRelatorioMapa>();
  const jaVendido = new Map<string, ItemRelatorioMapa>();
  const soAvisar = new Map<string, ItemRelatorioMapa>();
  const incertos = new Map<string, ItemRelatorioMapa>();
  const naoExistem = new Map<string, ItemRelatorioMapa>();

  const adicionar = (
    mapa: Map<string, ItemRelatorioMapa>,
    item: ItemRelatorioMapa
  ) => {
    const atual = mapa.get(item.chave);
    if (atual) {
      if (!atual.detalhe.includes(item.detalhe)) {
        atual.detalhe = `${atual.detalhe}; ${item.detalhe}`;
      }
    } else {
      mapa.set(item.chave, item);
    }
  };

  // 2) Leitura do mapa × cadastro.
  for (const l of leitura) {
    const cad = cadastroPorChave.get(l.chave);
    const item = { chave: l.chave, quadra: l.quadra, lote: l.lote };
    if (!cad) {
      adicionar(naoExistem, {
        ...item,
        detalhe: "lido no mapa, mas não existe no cadastro",
      });
      continue;
    }
    const vendidoNoCadastro = statusEhVermelho(cad.status);
    if (l.simbolo === "V") {
      if (vendidoNoCadastro) {
        adicionar(jaVendido, { ...item, detalhe: "vermelho no mapa" });
      } else {
        adicionar(marcar, { ...item, detalhe: "vermelho no mapa" });
      }
    } else if (l.simbolo === "D") {
      if (vendidoNoCadastro) {
        // NUNCA rebaixar vendido pela cor do mapa: só avisar.
        adicionar(soAvisar, {
          ...item,
          detalhe:
            "verde/azul no mapa, mas vendido no cadastro — não volta para disponível",
        });
      }
      // D + disponível no cadastro: nada muda, nada a listar.
    } else {
      adicionar(incertos, {
        ...item,
        detalhe: "sem cor clara na leitura — conferir manualmente",
      });
    }
  }

  // 3) Marcações do grupo: só as DEPOIS do mapa mais recente valem para
  //    atualização; as anteriores ficam no histórico (contadas à parte).
  const ativas = (params.marcacoes ?? []).filter(
    (m) =>
      m.estado === "aguardando_confirmacao" ||
      m.estado === "confirmada" ||
      m.estado === "vencida_a_confirmar"
  );
  let validas = ativas;
  let antigas = 0;
  if (params.mapaMaisRecenteEm) {
    validas = filtrarMarcacoesAposMapa(ativas, params.mapaMaisRecenteEm);
    antigas = ativas.length - validas.length;
  }
  for (const m of validas) {
    const item = { chave: m.chave, quadra: m.quadra, lote: m.lote };
    const cad = cadastroPorChave.get(m.chave);
    if (!cad) {
      adicionar(naoExistem, {
        ...item,
        detalhe: "citado em mensagem no grupo, mas não existe no cadastro",
      });
    } else if (statusEhVermelho(cad.status)) {
      adicionar(soAvisar, {
        ...item,
        detalhe: "citado em mensagem no grupo, mas já consta vendido no cadastro",
      });
    } else if (!marcar.has(m.chave)) {
      adicionar(marcar, {
        ...item,
        detalhe: "citado em mensagem no grupo",
      });
    } else {
      // Já entrou pelo mapa: registra as duas evidências no mesmo item.
      adicionar(marcar, {
        ...item,
        detalhe: "também citado em mensagem no grupo",
      });
    }
  }

  const marcarComoVendido = [...marcar.values()];
  const jaEstavaVendido = [...jaVendido.values()];
  const listaSoAvisar = [...soAvisar.values()];
  const listaIncertos = [...incertos.values()];
  const listaNaoExistem = [...naoExistem.values()];

  const totais: TotaisRelatorioMapa = {
    disponiveisAntes,
    vendidosAntes,
    disponiveisDepois: disponiveisAntes - marcarComoVendido.length,
    vendidosDepois: vendidosAntes + marcarComoVendido.length,
    mudam: marcarComoVendido.length,
  };

  // 4) Texto curto, no formato do comando.
  const linhas: string[] = [
    `Cruzamento mapa × cadastro: ${totais.mudam} lote(s) para marcar como vendido.`,
    linhaLista("MARCAR COMO VENDIDO", marcarComoVendido),
    linhaLista("JÁ ESTAVA VENDIDO", jaEstavaVendido),
    linhaLista("SÓ AVISAR", listaSoAvisar),
  ];
  if (listaIncertos.length > 0) {
    linhas.push(linhaLista('INCERTOS "?"', listaIncertos));
  }
  if (listaNaoExistem.length > 0) {
    linhas.push(linhaLista("NÃO EXISTEM NO CADASTRO", listaNaoExistem));
  }
  if (antigas > 0) {
    linhas.push(
      `Marcações anteriores ao mapa mais recente: ${antigas} — ficam no histórico; o mapa mais novo prevalece.`
    );
  }
  linhas.push(
    `Como fica: disponíveis ${totais.disponiveisAntes} → ${totais.disponiveisDepois}; ` +
      `vendidos ${totais.vendidosAntes} → ${totais.vendidosDepois}.`
  );
  linhas.push("Nada foi gravado.");
  linhas.push("Posso mandar gravar? Aguardo seu ok.");

  return {
    mapaDivergente: false,
    motivoDivergencia: null,
    validacao,
    marcarComoVendido,
    jaEstavaVendido,
    soAvisar: listaSoAvisar,
    incertos: listaIncertos,
    naoExistemNoCadastro: listaNaoExistem,
    marcacoesAntigasIgnoradas: antigas,
    totais,
    texto: linhas.join("\n"),
  };
}
