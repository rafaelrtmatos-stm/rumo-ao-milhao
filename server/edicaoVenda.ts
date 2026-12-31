// ─────────────────────────────────────────────────────────────
// EDITAR VENDA (pedido do Rafael, 25/12/2026) — regra pura, sem
// banco. Quem chama (rota POST /api/vendas/:id/editar) entrega os
// registros LIDOS NA HORA, travados na transação: a troca de lote
// mexe só nos dois lotes envolvidos e nunca grava o mapa que estava
// aberto no aparelho por cima do mapa do banco.
// ─────────────────────────────────────────────────────────────

import { diaDaVenda, erroDoDia, gravarDia } from "./dataDaVenda.js";

export const CAMPOS_EDITAVEIS_VENDA = [
  "clienteNome",
  "quadra",
  "numeroLote",
  "valorLote",
  "valorEntrada",
  "quantidadeParcelas",
  "valorParcela",
  "dataVencimento",
  "dataVenda",
] as const;

const CAMPOS_NUMERO = new Set(["valorLote", "valorEntrada", "quantidadeParcelas", "valorParcela"]);

/** "09" e "9" são o mesmo lote; "19A" continua "19A". */
export const normLote = (v: any): string =>
  String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
export const chaveLote = (quadra: any, lote: any): string => `${normLote(quadra)}-${normLote(lote)}`;
const chaveDeInfo = (k: string): string => {
  const i = k.indexOf("-");
  return i < 0 ? normLote(k) : chaveLote(k.slice(0, i), k.slice(i + 1));
};
export const vendaAtiva = (v: any) => !!v && v.status !== "cancelado" && v.status !== "rascunho";

export type SituacaoLote = "disponivel" | "reservado" | "indisponivel" | "vendido" | "inexistente";

/** Bolinha do mapa manda; lotesInfo só vale quando não há bolinha. */
export function situacaoDoLote(dev: any, quadra: any, lote: any): SituacaoLote {
  const alvo = chaveLote(quadra, lote);
  const ponto = (dev?.mapaPontos || []).find((p: any) => chaveLote(p?.quadra, p?.lote) === alvo);
  if (ponto) return (ponto.status || "disponivel") as SituacaoLote;
  const k = Object.keys(dev?.lotesInfo || {}).find((x) => chaveDeInfo(x) === alvo);
  if (k) return ((dev.lotesInfo[k] as any)?.status || "disponivel") as SituacaoLote;
  return "inexistente";
}

export interface EntradaEdicao {
  venda: any;
  dev: any | null;
  /** Troca de empreendimento (26/12/2026): o de destino, lido do banco. */
  devNovo?: any | null;
  /** Vendas dos empreendimentos envolvidos, lidas do banco agora. */
  vendas: any[];
  patch: Record<string, any>;
  /** Lote que a tela mostrava ao abrir a edição. */
  antes?: { quadra?: string; numeroLote?: string; empreendimentoId?: string };
  /** Ele viu o aviso de lote reservado/fora da oferta e confirmou. */
  confirmarOcupado?: boolean;
  usuario?: string | null;
  agora: string;
}

export type ResultadoEdicao =
  | { ok: true; venda: any; dev: any | null; devNovo?: any | null; trocou: boolean; liberou: boolean }
  | { ok: false; status: number; codigo: string; erro: string };

const falha = (status: number, codigo: string, erro: string): ResultadoEdicao => ({
  ok: false,
  status,
  codigo,
  erro,
});

export function aplicarEdicaoVenda(e: EntradaEdicao): ResultadoEdicao {
  const { venda, dev, agora } = e;
  if (!venda) return falha(404, "sem_venda", "Venda não encontrada. Atualize a tela.");
  if (!vendaAtiva(venda)) return falha(409, "inativa", "Esta venda está cancelada ou é rascunho.");
  if (
    e.antes &&
    (chaveLote(e.antes.quadra, e.antes.numeroLote) !== chaveLote(venda.quadra, venda.numeroLote) ||
      (e.antes.empreendimentoId && e.antes.empreendimentoId !== venda.empreendimentoId))
  ) {
    return falha(409, "mudou", "Esta venda foi alterada em outro aparelho. Feche e abra a edição de novo.");
  }

  const mudancas: Record<string, any> = {};
  for (const campo of CAMPOS_EDITAVEIS_VENDA) {
    if (!(campo in (e.patch || {}))) continue;
    let valor: any = e.patch[campo];
    if (campo === "dataVenda") {
      const dia = String(valor ?? "").trim();
      const erro = erroDoDia(dia, new Date(agora));
      if (erro) return falha(400, "data", erro);
      if (dia !== diaDaVenda(venda.dataVenda)) mudancas.dataVenda = gravarDia(dia, new Date(agora));
      continue;
    }
    if (CAMPOS_NUMERO.has(campo)) {
      valor = Number(valor);
      if (!Number.isFinite(valor) || valor < 0) {
        return falha(400, "valor", "Confira os valores: há um número inválido.");
      }
    } else {
      valor = String(valor ?? "").trim();
    }
    const igual =
      campo === "quadra" || campo === "numeroLote"
        ? normLote(venda[campo]) === normLote(valor)
        : CAMPOS_NUMERO.has(campo)
          ? Number(venda[campo] || 0) === valor
          : String(venda[campo] ?? "").trim() === valor;
    if (!igual) mudancas[campo] = valor;
  }
  const idNovo = String(e.patch?.empreendimentoId || "").trim();
  const mudouEmp = !!idNovo && idNovo !== venda.empreendimentoId;
  if (mudouEmp) {
    if (!e.devNovo || String(e.devNovo.id) !== idNovo) return falha(404, "sem_empreendimento", "Empreendimento não encontrado.");
    mudancas.empreendimentoId = idNovo;
    mudancas.empreendimentoNome = e.devNovo.nome || "";
    // A rua é do lote: a do empreendimento antigo não vale mais.
    if (venda.rua) mudancas.rua = "";
  }
  if ("clienteNome" in mudancas && !mudancas.clienteNome) return falha(400, "nome", "Informe o nome do cliente.");
  if (Object.keys(mudancas).length === 0) return falha(400, "nada", "Nada foi alterado.");

  const quadra = mudancas.quadra ?? venda.quadra;
  const lote = mudancas.numeroLote ?? venda.numeroLote;
  if (!quadra || !lote) return falha(400, "lote", "Informe a quadra e o lote.");
  const trocou = mudouEmp || "quadra" in mudancas || "numeroLote" in mudancas;
  const destino = mudouEmp ? e.devNovo : dev;

  const outras = (e.vendas || []).filter(
    (v) => v?.id !== venda.id && vendaAtiva(v),
  );
  const donaDe = (emp: any, q: any, l: any) =>
    outras.find((v) => v.empreendimentoId === emp && chaveLote(v.quadra, v.numeroLote) === chaveLote(q, l));

  if (trocou) {
    if (!destino) return falha(404, "sem_empreendimento", "Empreendimento não encontrado.");
    const outra = donaDe(mudouEmp ? idNovo : venda.empreendimentoId, quadra, lote);
    if (outra) {
      return falha(409, "vendido", `Quadra ${quadra} Lote ${lote} já está vendido para ${outra.clienteNome || "outro cliente"}.`);
    }
    const sit = situacaoDoLote(destino, quadra, lote);
    if (sit === "inexistente" && !(mudouEmp && semMapaDeLotes(destino))) return falha(400, "inexistente", `Quadra ${quadra} Lote ${lote} não existe neste empreendimento.`);
    if (sit !== "disponivel" && !e.confirmarOcupado) {
      return falha(
        409,
        "ocupado",
        sit === "inexistente"
          ? `Quadra ${quadra} Lote ${lote} ainda não está cadastrado em ${destino.nome || "outro empreendimento"}. Ao confirmar, ele é incluído.`
          : sit === "reservado"
          ? `Quadra ${quadra} Lote ${lote} está reservado.`
          : `Quadra ${quadra} Lote ${lote} está fora da oferta (vermelho no mapa), sem venda cadastrada aqui.`,
      );
    }
  }

  const antes: Record<string, any> = {};
  for (const k of Object.keys(mudancas)) antes[k] = venda[k] ?? null;
  const novaVenda: any = {
    ...venda,
    ...mudancas,
    historicoEdicoes: [
      ...(Array.isArray(venda.historicoEdicoes) ? venda.historicoEdicoes : []),
      { data: agora, usuario: e.usuario || null, antes, depois: mudancas },
    ],
    ...(venda.contratoGerado ? { contratoDesatualizado: true } : {}),
  };
  if (!trocou) return { ok: true, venda: novaVenda, dev: "dataVenda" in mudancas ? datarLote(dev, novaVenda) : null, trocou: false, liberou: false };

  // Lote antigo só é liberado se nenhuma outra venda ativa o segura.
  const liberou = !donaDe(venda.empreendimentoId, venda.quadra, venda.numeroLote) && !!dev;
  let novoDev = dev;
  if (liberou) novoDev = mudarLote(novoDev, venda.quadra, venda.numeroLote, "disponivel", novaVenda, venda, agora, e.usuario);
  if (mudouEmp) {
    const falta = situacaoDoLote(e.devNovo, quadra, lote) === "inexistente";
    const base = falta ? incluirLote(e.devNovo, quadra, lote) : e.devNovo;
    if (falta && typeof base.totalLotes === "number") base.totalLotes += 1;
    const devNovo = mudarLote(base, quadra, lote, "vendido", novaVenda, venda, agora, e.usuario);
    return { ok: true, venda: novaVenda, dev: liberou ? novoDev : null, devNovo, trocou: true, liberou };
  }
  novoDev = mudarLote(novoDev, quadra, lote, "vendido", novaVenda, venda, agora, e.usuario);
  return { ok: true, venda: novaVenda, dev: novoDev, trocou: true, liberou };
}

/** A data que o lote mostra acompanha a da venda dele. Sem lote ligado a
 *  esta venda, o mapa não é tocado. */
function datarLote(dev: any, venda: any): any | null {
  if (!dev) return null;
  let mexeu = false;
  const datar = (x: any) => {
    if (!x || x.vendaId !== venda.id) return x;
    mexeu = true;
    return { ...x, dataVenda: venda.dataVenda };
  };
  const novo = { ...dev };
  if (dev.lotesInfo) novo.lotesInfo = Object.fromEntries(Object.entries(dev.lotesInfo).map(([k, v]) => [k, datar(v)]));
  if (Array.isArray(dev.mapaPontos)) novo.mapaPontos = dev.mapaPontos.map(datar);
  return mexeu ? novo : null;
}

/** Lote que ainda não existe no cadastro (o usuário confirmou na tela):
 *  entra na lista da quadra sem mexer nos outros lotes dela. */
export function incluirLote(dev: any, quadra: any, lote: any): any {
  const q = String(quadra).trim();
  const l = normLote(lote);
  const porQuadra: Record<string, any> = { ...(dev.lotesPorQuadra || {}) };
  const chave = Object.keys(porQuadra).find((k) => normLote(k) === normLote(q)) ?? q;
  const atual = porQuadra[chave];
  if (atual && typeof atual === "object") {
    const lista = String(atual.especificos || "").split(",").map((x) => x.trim()).filter(Boolean);
    porQuadra[chave] = { ...atual, especificos: [...lista, l].join(",") };
  } else {
    porQuadra[chave] = [...String(atual || "").split(",").map((x) => x.trim()).filter(Boolean), l].join(",");
  }
  const quadras = String(dev.quadras || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!quadras.some((x) => normLote(x) === normLote(q))) quadras.push(q);
  return { ...dev, lotesPorQuadra: porQuadra, quadras: quadras.join(", ") };
}

/** Empreendimento sem bolinhas: o lote pode não estar cadastrado ainda. */
export const semMapaDeLotes = (dev: any): boolean => !(Array.isArray(dev?.mapaPontos) && dev.mapaPontos.length);

export function mudarLote(
  dev: any,
  quadra: any,
  lote: any,
  novo: "disponivel" | "vendido",
  venda: any,
  vendaAntes: any,
  agora: string,
  usuario?: string | null,
  origem = "edicao_venda",
): any {
  const alvo = chaveLote(quadra, lote);
  const sitAntes = situacaoDoLote(dev, quadra, lote);
  const lotesInfo: Record<string, any> = { ...(dev.lotesInfo || {}) };
  const chaves = Object.keys(lotesInfo).filter((k) => chaveDeInfo(k) === alvo);
  if (chaves.length === 0) chaves.push(alvo);
  for (const k of chaves) {
    const info: any = { ...(lotesInfo[k] || {}) };
    info.historicoStatus = [
      ...(Array.isArray(info.historicoStatus) ? info.historicoStatus : []),
      {
        statusAnterior: info.status || "disponivel",
        novoStatus: novo,
        data: agora,
        origem,
        usuario: usuario || null,
        vendaId: venda.id,
        clienteId: venda.clienteId || null,
        clienteNome: vendaAntes.clienteNome || venda.clienteNome || null,
      },
    ];
    info.status = novo;
    if (novo === "vendido") {
      info.vendaId = venda.id;
      info.clienteId = venda.clienteId;
      info.clienteNome = venda.clienteNome;
      info.dataVenda = venda.dataVenda;
    } else {
      for (const c of ["vendaId", "clienteId", "clienteNome", "dataVenda", "empreendimentoNome", "contratoReservaId"]) delete info[c];
    }
    lotesInfo[k] = info;
  }
  const mapaPontos = Array.isArray(dev.mapaPontos)
    ? dev.mapaPontos.map((p: any) => {
        if (chaveLote(p?.quadra, p?.lote) !== alvo) return p;
        const q: any = { ...p, status: novo === "vendido" ? "indisponivel" : "disponivel", atualizadoEm: agora };
        if (novo === "vendido") {
          q.vendaId = venda.id;
          q.clienteNome = venda.clienteNome;
          q.dataVenda = venda.dataVenda;
        } else {
          for (const c of ["vendaId", "clienteNome", "dataVenda", "contratoReservaId"]) delete q[c];
        }
        return q;
      })
    : dev.mapaPontos;

  const out: any = { ...dev, lotesInfo, mapaPontos };
  const soma = (campo: string, n: number) => {
    if (typeof dev[campo] === "number") out[campo] = Math.max(0, out[campo] + n);
  };
  const grupo = (s: string) => (s === "disponivel" ? "d" : s === "reservado" ? "r" : "v");
  const de = grupo(sitAntes);
  const para = grupo(novo);
  if (de !== para) {
    for (const [g, n] of [[de, -1], [para, 1]] as [string, number][]) {
      if (g === "d") soma("lotesDisponiveis", n);
      else if (g === "r") soma("lotesReservados", n);
      else {
        soma("lotesVendidos", n);
        soma("lotesIndisponiveis", n);
      }
    }
  }
  return out;
}
