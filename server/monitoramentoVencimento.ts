// ============================================================
// RESERVA DE 24 HORAS (etapa 7, 25/12/2026).
//
// Conta do horário da mensagem. Acabou o prazo:
//   · lote já vendido no sistema, ou vermelho no último PDF lido depois
//     da marcação → fica VENDIDO e a marcação sai da lista;
//   · senão → a marcação vence e o lote VOLTA A AZUL (decisão do Rafael,
//     31/12/2026; antes ficava reservado até alguém mexer). Fica o recado
//     de quem perdeu o prazo e o histórico. Só entra quando a bolinha tem
//     a prova de que foi esta mensagem que a reservou.
//   · a reserva do PRÓPRIO Rafael não vence: segue até ele vender ou
//     cancelar, ou o mapa da equipe vir vermelho.
// Quem marcou em segundo não herda o lote: precisa marcar de novo.
// ============================================================
import { lerEmpreendimentosCopia } from "./copiaEmpreendimentos.js";
import {
  acharPonto,
  encontrarEmpreendimento,
  statusNormalizado,
  type LinhaEmpreendimento,
} from "./cadastroMapaPontos.js";
import { criarExecutorSupabase, gravarComTrava, versaoDoRegistro } from "./empreendimentoVersao.js";
import { chaveLote, normalizarTexto } from "../src/monitoramento/motor.js";
import { acompanharFicha, classificarPontoCliente, reservaDoPainel, reservaVencidaDoPonto, soltarVencida } from "./mapaReservas.js";

export interface ResumoVencimento {
  vencidas: number;
  /** Lotes cuja reserva venceu (voltaram a azul, com o recado). */
  liberados: string[];
  vendidos: string[];
  erros: string[];
}

/** Último PDF lido de cada empreendimento: quando chegou e o que é vermelho. */
export async function vermelhosPorEmpreendimento(
  supabase: any,
  userId: string
): Promise<Map<string, { em: number; chaves: Set<string> }>> {
  const mapa = new Map<string, { em: number; chaves: Set<string> }>();
  const { data } = await supabase
    .from("mon_mensagens")
    .select("id, recebida_em, documento")
    .eq("user_id", userId)
    .eq("tipo_midia", "documento")
    .order("recebida_em", { ascending: false })
    .limit(200);
  for (const l of Array.isArray(data) ? data : []) {
    const v = l.documento?.leituraServidor?.vermelhos;
    if (!Array.isArray(v) || !l.documento.empreendimento) continue;
    const k = normalizarTexto(l.documento.empreendimento);
    const em = new Date(l.recebida_em).getTime();
    if (!mapa.has(k) || mapa.get(k)!.em < em) mapa.set(k, { em, chaves: new Set(v.map(String)) });
  }
  return mapa;
}

export async function vencerReservas(
  supabase: any,
  userId: string,
  opcoes: { agora?: Date; prazoHoras?: number } = {}
): Promise<ResumoVencimento> {
  const r: ResumoVencimento = { vencidas: 0, liberados: [], vendidos: [], erros: [] };
  const agora = opcoes.agora ?? new Date();
  const agoraISO = agora.toISOString();
  const prazoMs = (opcoes.prazoHoras && opcoes.prazoHoras > 0 ? opcoes.prazoHoras : 24) * 3600_000;
  try {
    const { data, error } = await supabase
      .from("mon_marcacoes")
      .select("*")
      .eq("user_id", userId)
      .in("estado", ["aguardando_confirmacao", "em_negociacao"]);
    if (error) throw new Error(error.message || String(error));
    const venceu = (m: any) => {
      const fim = m.expira_em ? new Date(m.expira_em).getTime() : new Date(m.ocorrida_em).getTime() + prazoMs;
      return fim <= agora.getTime();
    };
    // As que ainda estão no prazo entram só pra sair da lista se o lote já
    // foi vendido.
    const abertas: any[] = Array.isArray(data) ? data : [];
    if (!abertas.length) { await soltarParadas(supabase, agoraISO, r); return r; }
    const vermelhos = await vermelhosPorEmpreendimento(supabase, userId);

    const porEmp = new Map<string, any[]>();
    for (const m of abertas) {
      const k = m.empreendimento_id || "";
      porEmp.set(k, [...(porEmp.get(k) || []), m]);
    }
    for (const [nome, marcas] of porEmp) {
      let final = new Map<string, { estado: string; motivo: string }>();
      let gravou = false;
      let soltos: string[] = [];
      let vendidos: string[] = [];
      for (let t = 0; t < 6 && !gravou; t++) {
        if (t) await new Promise((ok) => setTimeout(ok, 60 * t));
        const { data: emps, error: e2 } = await lerEmpreendimentosCopia(supabase, true);
        if (e2 || !Array.isArray(emps)) throw new Error("cadastro indisponível");
        final = new Map();
        soltos = [];
        vendidos = [];
        const mexidos = new Map<string, LinhaEmpreendimento>();
        for (const m of marcas) {
          const chave = chaveLote(m.quadra, m.lote);
          const cad = encontrarEmpreendimento(emps, nome, m.texto_original || "", [m]);
          const ponto = cad ? acharPonto(cad.data, m.quadra, m.lote) : null;
          const status = ponto ? statusNormalizado(ponto.status) || "disponivel" : "";
          if (status === "vendido" || status === "indisponivel" || status === "bloqueado") {
            final.set(m.id, { estado: "confirmada", motivo: "lote_vendido" });
            continue;
          }
          if (!venceu(m)) continue;
          const pdf = vermelhos.get(normalizarTexto(nome));
          const vermelhoNoPdf =
            !!pdf && pdf.em > new Date(m.ocorrida_em).getTime() && pdf.chaves.has(chave);
          const mudar = (para: string, motivo: string) => {
            const de = ponto.status || "disponivel";
            ponto.status = para;
            ponto.atualizadoEm = agoraISO;
            if (!Array.isArray(ponto.historico)) ponto.historico = [];
            ponto.historico.push({
              tipo: "alteracao_status",
              de,
              para,
              usuario: "Monitoramento (prazo de 24h)",
              data: agoraISO,
              origem: "monitoramento",
              motivo,
              corretor: m.corretor_nome || null,
              chave,
            });
            mexidos.set(cad!.id, cad!);
          };
          if (ponto && vermelhoNoPdf && status === "reservado") {
            mudar("vendido", "vermelho_no_pdf");
            vendidos.push(chave);
            final.set(m.id, { estado: "confirmada", motivo: "vermelho_no_pdf" });
            continue;
          }
          // Reserva dele: segura o lote até ele resolver.
          if (ponto && !vermelhoNoPdf && ["dele", "cliente"].includes(classificarPontoCliente(ponto, agora.getTime()))) continue;
          final.set(m.id, {
            estado: vermelhoNoPdf ? "confirmada" : "liberada",
            motivo: vermelhoNoPdf ? "vermelho_no_pdf" : "prazo_vencido",
          });
          // Prova: a ÚLTIMA mudança da bolinha foi esta mensagem reservando.
          const h = Array.isArray(ponto?.historico) ? ponto.historico[ponto.historico.length - 1] : null;
          const whats = String(m.mensagem_id || "").split(":").pop();
          if (
            ponto &&
            status === "reservado" &&
            !ponto.vendaId &&
            !ponto.contratoReservaId &&
            !reservaDoPainel(ponto) &&
            h?.origem === "monitoramento" &&
            h.para === "reservado" &&
            h.mensagemId === whats
          ) {
            ponto.reservaVencida = {
              corretor: m.corretor_nome || null,
              corretorJid: m.corretor_jid || null,
              marcadaEm: m.ocorrida_em,
              venceuEm: m.expira_em || new Date(new Date(m.ocorrida_em).getTime() + prazoMs).toISOString(),
            };
            mudar("disponivel", "prazo_vencido");
            acompanharFicha(cad!.data, ponto, "disponivel");
            soltos.push(chave);
          }
        }
        gravou = true;
        for (const cad of mexidos.values()) {
          const g = await gravarComTrava(criarExecutorSupabase(supabase), {
            id: cad.id,
            userId: "shared",
            dados: cad.data,
            versaoEsperada: versaoDoRegistro(cad.data),
          });
          if (!g.ok) gravou = false;
        }
      }
      if (!gravou) {
        r.erros.push(`${nome}: mapa em uso em outra tela, fica pra próxima volta`);
        continue;
      }
      r.liberados.push(...soltos);
      r.vendidos.push(...vendidos);
      for (const m of marcas) {
        const f = final.get(m.id);
        if (!f) continue;
        const { error: e3 } = await supabase
          .from("mon_marcacoes")
          .update({
            estado: f.estado,
            ...(f.estado === "confirmada" ? { confirmada_em: agoraISO } : {}),
            data: { ...(m.data || {}), encerradaEm: agoraISO, encerradaPor: f.motivo },
            updated_at: agoraISO,
          })
          .eq("id", m.id)
          .eq("user_id", userId);
        if (e3) r.erros.push(`${m.chave}: ${e3.message || e3}`);
        else r.vencidas++;
      }
    }
    await soltarParadas(supabase, agoraISO, r);
  } catch (e) {
    r.erros.push(e instanceof Error ? e.message : String(e));
  }
  return r;
}

/** Reservas que venceram sem marcação aberta por trás: as que já estavam
 *  paradas com o recado e as feitas no painel no nome de outro corretor. */
async function soltarParadas(supabase: any, agoraISO: string, r: ResumoVencimento) {
  const agoraMs = Date.parse(agoraISO);
  const parada = (p: any) =>
    statusNormalizado(p?.status) === "reservado" && !p.vendaId && !p.contratoReservaId &&
    (!!p.reservaVencida || !!reservaDoPainel(p)) && reservaVencidaDoPonto(p, agoraMs);
  const pontosDe = (l: any) => (Array.isArray(l?.data?.mapaPontos) ? l.data.mapaPontos : []);
  const { data: vista } = await lerEmpreendimentosCopia(supabase);
  const ids = (vista || []).filter((l) => pontosDe(l).some(parada)).map((l) => l.id);
  if (!ids.length) return;
  const { data: linhas } = await lerEmpreendimentosCopia(supabase, true);
  for (const l of (linhas || []).filter((x) => ids.includes(x.id))) {
    const soltos = pontosDe(l).filter(parada).map((p: any) => soltarVencida(l.data, p, agoraISO)).filter(Boolean) as string[];
    if (!soltos.length) continue;
    // Outra tela gravou no meio: fica para a próxima volta, de minuto em minuto.
    const g = await gravarComTrava(criarExecutorSupabase(supabase), { id: l.id, userId: "shared", dados: l.data, versaoEsperada: versaoDoRegistro(l.data) });
    if (g.ok) r.liberados.push(...soltos);
  }
}
