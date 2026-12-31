// Histórico do lote no painel (ficha) que o Ver Mapa abre ao tocar
// na bolinha (decisão do Rafael, 28/12/2026): clicou na bolinha,
// aparecem as opções do lote e — se alguém vendeu ou reservou — o
// HISTÓRICO dele: quem vendeu/reservou, quando, o cliente e a origem.
//
// NENHUMA fonte nova: a linha do tempo é montada só do que o sistema
// já guarda —
//   1. a venda registrada (sales): comprador, vendedor, data;
//   2. as marcações do Monitoramento daquele lote (central.horarios,
//      vindas de mon_marcacoes): quem marcou, quando, o desfecho e o
//      prazo quando a reserva está contando;
//   3. o histórico da bolinha (mapaPontos[].historico) e o da ficha
//      (lotesInfo[].historicoStatus): trocas de situação com
//      usuário/cliente/data/origem, contratos gerados e vínculos
//      anteriores liberados;
//   4. a marca de divergência da bolinha (mapa azul × venda
//      confirmada), quando existe;
//   5. a trilha de editadas/apagadas (central.eventos, de
//      mon_historico): a mensagem da marcação editada ou apagada
//      no grupo, com a hora do evento — na edição, a marcação
//      original entra riscada; na apagada, ela fica INTEIRA e
//      legível, só opaca (correção do Rafael, 28/12/2026 20:58:
//      "não é pra apagar, é pra deixar a mesma mensagem lá, mas
//      ela opaca") — registro que fica mesmo com a mensagem
//      sumida do WhatsApp.
// A reserva aberta PELO SITE entra pela tela (é uma leitura ao vivo
// da mesma reserva que a continuação da venda usa) e é juntada com
// ordenarHistoricoLote.
import type { CentralTela } from "./centralTela";

export type TipoEntradaHistoricoLote =
  | "venda"
  | "reserva"
  | "marcacao"
  | "status"
  | "divergencia"
  | "contrato"
  | "liberacao"
  | "site"
  | "editada"
  | "apagada";

export interface EntradaHistoricoLote {
  tipo: TipoEntradaHistoricoLote;
  titulo: string;
  detalhe: string;
  /** ISO (ou data) de quando aconteceu; null quando não há registro. */
  quando: string | null;
  /** Selo em pílula antes do título (prévia 28/12/2026): "✎ EDITADA"
   *  ou "🗑 APAGADA". */
  selo?: string;
  /** Caixa de destaque da entrada: âmbar (editada) ou vermelha
   *  (apagada), como na prévia aprovada. */
  destaque?: "ambar" | "vermelho";
  /** Entrada que não vale mais (a marcação original depois da
   *  EDIÇÃO): riscada e acinzentada. */
  riscado?: boolean;
  /** A marcação original de uma APAGADA (correção do Rafael,
   *  28/12/2026 20:58): NÃO some nem risca — continua inteira e
   *  legível, só esmaecida (opacidade reduzida); quem diz que ela
   *  foi apagada é o selo APAGADA da entrada vizinha. */
  opaco?: boolean;
}

const parte = (v: unknown) =>
  String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");

const rotuloStatus = (s: unknown): string => {
  const t = String(s ?? "").trim().toLowerCase();
  if (t === "disponivel") return "Disponível";
  if (t === "reservado") return "Reservado";
  if (t === "vendido") return "Vendido";
  if (t === "indisponivel" || t === "bloqueado") return "Indisponível";
  return t ? t[0].toUpperCase() + t.slice(1) : "—";
};

const NOME_TIPO_HIST: Record<string, string> = { cliente: "já tem cliente", vender: "para vender" };
const ehMonitoramento = (origem: unknown) =>
  /monitoramento/i.test(String(origem ?? ""));

const rotuloOrigem = (origem: unknown): string | null => {
  const o = String(origem ?? "").trim();
  if (!o) return null;
  if (o === "monitoramento") return "via Monitoramento (grupo)";
  if (o === "monitoramento_mapa") return "pela leitura do mapa do grupo";
  if (o === "mapa") return "no mapa (manual)";
  if (o === "site") return "pelo site";
  return o;
};

/** "2026-12-27" → "27/12/2026"; ISO com hora → "27/12/2026 às 12:03"
 *  (horário de Santarém). Data inválida volta como veio. */
export function formatarQuandoHistorico(iso?: string | null): string {
  const bruto = String(iso ?? "").trim();
  if (!bruto) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) {
    const [a, m, d] = bruto.split("-");
    return `${d}/${m}/${a}`;
  }
  const data = new Date(bruto);
  if (Number.isNaN(data.getTime())) return bruto;
  return data.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Santarem",
  }).replace(", ", " às ");
}

/** Mais novo primeiro; sem data vai pro fim. Não mexe no original. */
export function ordenarHistoricoLote(
  entradas: EntradaHistoricoLote[]
): EntradaHistoricoLote[] {
  const tempo = (e: EntradaHistoricoLote) => {
    const t = e.quando ? +new Date(e.quando) : NaN;
    return Number.isFinite(t) ? t : -Infinity;
  };
  return [...entradas].sort((a, b) => tempo(b) - tempo(a));
}

export function montarHistoricoLote(args: {
  ponto: any;
  info?: any;
  venda?: any | null;
  central?: CentralTela | null;
  empId: string;
}): EntradaHistoricoLote[] {
  const { ponto, info, venda, central, empId } = args;
  if (!ponto) return [];
  const entradas: EntradaHistoricoLote[] = [];
  const juntar = (partes: (string | null | undefined | false)[]) =>
    partes.filter(Boolean).join(" · ");

  // 1) Venda registrada.
  if (venda) {
    const cliente = venda.clienteNome || ponto.clienteNome || null;
    entradas.push({
      tipo: "venda",
      titulo: venda.status === "cancelado" ? "Venda cancelada" : "Vendido",
      detalhe: juntar([
        venda.vendedor ? `por ${venda.vendedor}` : null,
        cliente ? `cliente ${cliente}` : null,
      ]),
      quando: venda.dataVenda || ponto.dataVenda || null,
    });
  }

  // 2) Divergência ATUAL (mapa azul × venda confirmada).
  const div = ponto.divergencia;
  const temDivergenciaAtual = div?.tipo === "mapa_azul_venda_confirmada";
  if (temDivergenciaAtual) {
    entradas.push({
      tipo: "divergencia",
      titulo: "Divergência no mapa do grupo",
      detalhe: juntar([
        "o mapa leu este lote como disponível",
        div.corretor
          ? `${div.fonte === "venda" ? "a venda" : "a marcação confirmada"} de ${div.corretor} vale — o lote segue vendido e protegido`
          : "a venda confirmada vale — o lote segue vendido e protegido",
      ]),
      quando: div.mapaChegouEm || null,
    });
  }

  // 3) Marcações do Monitoramento deste lote (mon_marcacoes via central).
  const horarios = (central?.horarios || []).filter(
    (h) =>
      h.emp === empId &&
      parte(h.q) === parte(ponto.quadra) &&
      parte(h.l) === parte(ponto.lote)
  );
  const temMarcacoes = horarios.length > 0;
  for (const h of horarios) {
    const nome =
      central?.corretores.find((c) => c.id === h.c)?.nome || "Corretor";
    const titulo =
      h.s === "contando"
        ? "Reserva no grupo — contando"
        : h.s === "vendido"
          ? "Venda marcada no grupo"
          : h.s === "possivel"
            ? "Marcação no grupo — aguardando confirmação"
            : h.s === "vencida"
              ? "Reserva no grupo — vencida"
              : "Marcação no grupo — encerrada";
    entradas.push({
      tipo: "marcacao",
      titulo,
      detalhe: juntar([
        `por ${nome}`,
        h.s === "contando" && h.fim
          ? `prazo até ${formatarQuandoHistorico(h.fim)}`
          : null,
        "mensagem no grupo de vendas",
      ]),
      quando: h.em || null,
    });
  }

  // 4) Histórico da bolinha + historicoStatus da ficha, sem duplicar.
  //    A troca de status vinda do Monitoramento NÃO entra de novo
  //    quando as marcações (item 3) já contam o mesmo fato — sem a
  //    central carregada, ela é o único registro e entra normal.
  const vistos = new Set<string>();
  let contouVencida = false;
  const historicos: any[] = [
    ...(Array.isArray(ponto.historico) ? ponto.historico : []),
    ...(Array.isArray(info?.historicoStatus)
      ? info.historicoStatus.map((h: any) => ({
          tipo: "alteracao_status",
          para: h.novoStatus,
          usuario: h.usuario,
          clienteNome: h.clienteNome,
          data: h.data,
          origem: h.origem,
        }))
      : []),
  ];
  for (const h of historicos) {
    if (!h || typeof h !== "object") continue;
    if (h.tipo === "alteracao_status") {
      // A bolinha e a ficha gravam a mesma troca com milésimos de diferença.
      const chaveDup = `${String(h.data || "").slice(0, 16)}|${h.para || ""}|${h.usuario || ""}`;
      if (vistos.has(chaveDup)) continue;
      vistos.add(chaveDup);
      if (ehMonitoramento(h.origem) && temMarcacoes) continue;
      if (h.motivo === "prazo_vencido" && h.para === "disponivel") {
        contouVencida = true;
        entradas.push({ tipo: "reserva", titulo: "Reserva vencida", detalhe: juntar([h.corretor || ponto.reservaVencida?.corretor ? `era de ${h.corretor || ponto.reservaVencida.corretor}` : null, "o lote voltou a ficar livre"]), quando: h.data || null });
        continue;
      }
      if (h.motivo === "reserva_cancelada") {
        entradas.push({ tipo: "liberacao", titulo: "Reserva cancelada", detalhe: juntar([h.reservaDe ? `era de ${h.reservaDe}` : null, h.usuario ? `cancelada por ${h.usuario}` : null]), quando: h.data || null });
        continue;
      }
      if (h.para === "reservado" && h.tipoReserva) {
        entradas.push({ tipo: "reserva", titulo: h.reservaDe ? `Reservado por ${h.reservaDe}` : "Reservado, sem corretor", detalhe: juntar([NOME_TIPO_HIST[h.tipoReserva], h.usuario && h.usuario !== h.reservaDe ? `marcado por ${h.usuario}` : null, h.eraReservaVencidaDe ? `antes era de ${h.eraReservaVencidaDe}, que venceu` : null]), quando: h.data || null });
        continue;
      }
      entradas.push({
        tipo: h.para === "reservado" ? "reserva" : "status",
        titulo: h.de
          ? `Situação: ${rotuloStatus(h.de)} → ${rotuloStatus(h.para)}`
          : `Situação: ${rotuloStatus(h.para)}`,
        detalhe: juntar([
          h.usuario ? `por ${h.usuario}` : null,
          h.clienteNome ? `cliente ${h.clienteNome}` : null,
          rotuloOrigem(h.origem),
        ]),
        quando: h.data || null,
      });
    } else if (h.tipo === "tipo_reserva") {
      entradas.push({ tipo: "reserva", titulo: `Reserva trocada para "${NOME_TIPO_HIST[h.tipoReserva] || ""}"`, detalhe: h.usuario ? `por ${h.usuario}` : "", quando: h.data || null });
    } else if (h.tipo === "dono_reserva") {
      entradas.push({ tipo: "reserva", titulo: h.reservaDe ? `Reserva passou para ${h.reservaDe}` : "Reserva ficou sem corretor", detalhe: juntar([h.de ? `era de ${h.de}` : null, h.usuario ? `por ${h.usuario}` : null]), quando: h.data || null });
    } else if (h.tipo === "contrato_gerado") {
      entradas.push({
        tipo: "contrato",
        titulo: "Contrato gerado",
        detalhe: juntar([
          h.numeroContrato ? `nº ${h.numeroContrato}` : null,
          h.clienteNome ? `cliente ${h.clienteNome}` : null,
          h.usuario ? `por ${h.usuario}` : null,
          "o lote segue livre (contrato não marca venda)",
        ]),
        quando: h.data || null,
      });
    } else if (h.tipo === "divergencia_mapa_azul") {
      if (temDivergenciaAtual && div?.mapaMensagemId === h.mapaMensagemId)
        continue;
      entradas.push({
        tipo: "divergencia",
        titulo: "Divergência no mapa do grupo",
        detalhe: juntar([
          "o mapa leu este lote como disponível",
          h.corretor ? `a venda de ${h.corretor} seguiu valendo` : null,
        ]),
        quando: h.data || null,
      });
    } else if (h.tipo === "divergencia_resolvida") {
      entradas.push({
        tipo: "divergencia",
        titulo: "Divergência resolvida",
        detalhe: "o mapa seguinte leu o lote como vendido e confirmou a venda",
        quando: h.data || null,
      });
    } else if (h.clienteAnterior || h.dataLiberacao) {
      const nome = h.clienteAnterior || h.clienteNome || null;
      entradas.push({
        tipo: "liberacao",
        titulo: h.dataLiberacao ? "Vínculo anterior liberado" : "Vínculo anterior",
        detalhe: juntar([
          nome ? `${nome} comprou` : null,
          h.dataVenda ? `em ${formatarQuandoHistorico(h.dataVenda)}` : null,
          h.dataLiberacao
            ? `liberado em ${formatarQuandoHistorico(h.dataLiberacao)}`
            : null,
        ]),
        quando: h.dataLiberacao || h.dataVenda || null,
      });
    }
  }

  // 6) Trilha de editadas/apagadas (central.eventos, de
  //    mon_historico): a mensagem da marcação foi editada ou apagada
  //    no grupo. No lote que PASSOU A VALER, a entrada EDITADA vem
  //    com a marcação original riscada ("valia Quadra A, Lote B");
  //    no lote que a marcação DEIXOU PELA EDIÇÃO, a entrada conta a
  //    saída e a marcação original entra riscada. Na APAGADA, a
  //    marcação original fica inteira e legível, só OPACA
  //    (correção do Rafael, 28/12/2026 20:58) — quem marcou e
  //    quando marcou ficam guardados mesmo com a mensagem sumida
  //    do WhatsApp, nos dois casos.
  const rotulosLotes = (lista: { q: string; l: string }[]) =>
    lista.map((x) => `Quadra ${x.q}, Lote ${x.l}`).join("; ");
  const ehEste = (x: { q: string; l: string }) =>
    parte(x.q) === parte(ponto.quadra) && parte(x.l) === parte(ponto.lote);
  const entradaOriginal = (
    ev: NonNullable<CentralTela["eventos"]>[number]
  ): EntradaHistoricoLote => ({
    tipo: "marcacao",
    titulo:
      ev.tipoMarcacao === "venda"
        ? "Venda marcada no grupo"
        : "Reserva no grupo",
    detalhe: juntar([
      ev.por ? `por ${ev.por}` : null,
      "mensagem no grupo de vendas",
    ]),
    quando: ev.marcadaEm || null,
  });
  for (const ev of central?.eventos || []) {
    if (ev.emp !== empId) continue;
    const emDe = (ev.de || []).some(ehEste);
    const emPara = (ev.para || []).some(ehEste);
    if (!emDe && !emPara) continue;
    if (ev.tipo === "apagada") {
      entradas.push({
        tipo: "apagada",
        selo: "🗑 APAGADA",
        destaque: "vermelho",
        titulo: "Marcação apagada",
        detalhe:
          "a mensagem foi apagada no grupo; a marcação foi desfeita e o lote liberado",
        quando: ev.em || null,
      });
      // Apagada: a original NÃO risca nem some — fica opaca.
      entradas.push({ ...entradaOriginal(ev), opaco: true });
    } else if (emPara && !emDe) {
      entradas.push({
        tipo: "editada",
        selo: "✎ EDITADA",
        destaque: "ambar",
        titulo: "Mensagem editada",
        detalhe: `passou a valer Quadra ${ponto.quadra}, Lote ${ponto.lote}`,
        quando: ev.em || null,
      });
      if (ev.de?.length) {
        entradas.push({
          tipo: "editada",
          titulo: "Marcação original",
          detalhe: `valia ${rotulosLotes(ev.de)}`,
          quando: ev.marcadaEm || null,
          riscado: true,
        });
      }
    } else if (emDe && !emPara) {
      entradas.push({
        tipo: "editada",
        selo: "✎ EDITADA",
        destaque: "ambar",
        titulo: "Mensagem editada",
        detalhe: juntar([
          "a marcação deste lote foi desfeita pela edição",
          ev.para?.length ? `passou a valer ${rotulosLotes(ev.para)}` : null,
          "a bolinha voltou a livre",
        ]),
        quando: ev.em || null,
      });
      entradas.push({ ...entradaOriginal(ev), riscado: true });
    } else {
      entradas.push({
        tipo: "editada",
        selo: "✎ EDITADA",
        destaque: "ambar",
        titulo: "Mensagem editada",
        detalhe: "a mensagem desta marcação foi editada — o lote não mudou",
        quando: ev.em || null,
      });
    }
  }

  // 5) Reserva vencida guardada na bolinha — só quando as marcações
  //    do Monitoramento não estão na tela pra contar o mesmo fato.
  if (!temMarcacoes && !contouVencida && ponto.reservaVencida?.corretor) {
    entradas.push({
      tipo: "reserva",
      titulo: "Reserva vencida (Monitoramento)",
      detalhe: `era de ${ponto.reservaVencida.corretor}`,
      quando: ponto.reservaVencida.venceuEm || ponto.reservaVencida.data || null,
    });
  }

  return ordenarHistoricoLote(entradas).slice(0, 12);
}
