// Etapa 7 (25/12/2026): a reserva do grupo vence em 24 horas.
// Rodar: ./node_modules/.bin/tsx server/reserva24h.test.ts
import { vencerReservas } from "./monitoramentoVencimento.js";
import { aplicarDescidaDaMensagem } from "./monitoramentoDescida.js";
import { derivarRegistrosMonitoramento, gravarDerivacaoMonitoramento } from "./monitoramentoPersistencia.js";
let falhas = 0;
function ok(c: boolean, n: string, e?: unknown) { if (c) console.log(`PASS  ${n}`); else { falhas++; console.log(`FAIL  ${n}`, e ?? ""); } }
type Tabela = Map<string, any>;
function criarSupabaseFalso() {
  const tabelas: Record<string, Tabela> = {
    mon_mensagens: new Map(),
    mon_marcacoes: new Map(),
    mon_alertas: new Map(),
    mon_mapas_versoes: new Map(),
    mon_historico: new Map(),
    empreendimentos: new Map(),
  };
  function consulta(tabela: string) {
    const filtros: Array<(r: any) => boolean> = [];
    let modo: "select" | "upsert" | "update" = "select";
    let payload: any = null;
    let opcoes: any = null;
    const executar = () => {
      const tab = tabelas[tabela];
      if (modo === "upsert") {
        const linhas = Array.isArray(payload) ? payload : [payload];
        for (const l of linhas) {
          if (tab.has(l.id) && opcoes?.ignoreDuplicates) continue;
          tab.set(l.id, { ...(tab.get(l.id) || {}), ...l });
        }
        return { data: null, error: null };
      }
      if (modo === "update") {
        const afetadas: any[] = [];
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) {
            tab.set(id, { ...r, ...payload });
            afetadas.push({ id });
          }
        }
        // update().select() do PostgREST devolve as linhas afetadas
        // (é assim que a trava de versão detecta o conflito).
        return { data: afetadas, error: null };
      }
      const linhas = [...tab.values()].filter((r) =>
        filtros.every((f) => f(r))
      );
      return { data: linhas, error: null };
    };
    const builder: any = {
      select: () => builder,
      upsert: (l: any, o: any) => {
        modo = "upsert";
        payload = l;
        opcoes = o;
        return builder;
      },
      update: (p: any) => {
        modo = "update";
        payload = p;
        return builder;
      },
      eq: (c: string, v: any) => {
        // Filtro JSON da trava de versão: data->>_versao (legado sem
        // _versao vale "0", igual ao coalesce do servidor).
        if (c === "data->>_versao") {
          filtros.push((r) => String(r.data?._versao ?? 0) === String(v));
        } else {
          filtros.push((r) => r[c] === v);
        }
        return builder;
      },
      is: (c: string, v: any) => {
        if (c === "data->_versao") {
          filtros.push((r) => (r.data?._versao ?? null) === v);
        } else {
          filtros.push((r) => (r[c] ?? null) === v);
        }
        return builder;
      },
      neq: (c: string, v: any) => {
        filtros.push((r) => r[c] !== v);
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      in: (c: string, vs: any[]) => {
        filtros.push((r) => vs.includes(r[c]));
        return builder;
      },
      maybeSingle: async () => {
        const { data } = executar();
        return { data: (data as any[])[0] ?? null, error: null };
      },
      then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
    };
    return builder;
  }
  return {
    tabelas,
    from: (t: string) => consulta(t),
  };
}



const U = "u1", N = "Paes Teste", supa: any = criarSupabaseFalso();
supa.tabelas.empreendimentos.set("e", { id: "e", user_id: "shared", data: { nome: N, _versao: 1, mapaPontos: Array.from({ length: 9 }, (_, i) => ({ quadra: "1", lote: String(i + 1), status: "disponivel", historico: [] as any[] })) } });
const pt = (l: number) => supa.tabelas.empreendimentos.get("e").data.mapaPontos[l - 1];
const T0 = Date.parse("2026-12-25T12:00:00Z"), h = (n: number) => new Date(T0 + n * 3600_000);
async function marca(id: string, quem: string, lote: number, em: Date) {
  const l: any = { id: `g:${id}`, user_id: U, grupo_jid: "g", mensagem_id: id, remetente_jid: quem, remetente_nome: quem, texto_original: `Lote ${lote} Quadra 1 vendido`, tipo_midia: "texto", recebida_em: em.toISOString(), resultado: { tipo: "venda", chave: `1-${lote}`, lotes: [`1-${lote}`], empreendimento: N } };
  supa.tabelas.mon_mensagens.set(l.id, l);
  await gravarDerivacaoMonitoramento(supa, derivarRegistrosMonitoramento(l, U, {}));
  return aplicarDescidaDaMensagem(supa, U, l.id);
}
const est = (id: string) => supa.tabelas.mon_marcacoes.get(`g:${id}`).estado;
await marca("a", "Ana", 1, h(0));
const d = await marca("b", "Bia", 1, h(3));
ok(d.duplicidades.length === 1, "segundo corretor dentro das 24h: repetido");
await marca("a2", "Ana", 1, h(5));
await marca("c", "Ana", 2, h(0));
await marca("d", "Ana", 3, h(0));
pt(3).status = "vendido";
pt(4).status = "reservado"; pt(4).historico.push({ origem: "excecao_hoje", novoStatus: "reservado" });
await marca("e", "Caio", 4, h(0));
let r = await vencerReservas(supa, U, { agora: h(23.9) });
ok(est("a") === "aguardando_confirmacao" && est("c") === "aguardando_confirmacao" && pt(1).status === "reservado", "antes de 24h nada muda");
ok(est("d") === "confirmada" && r.vencidas === 1, "lote já vendido sai da lista na hora", r);
supa.tabelas.mon_mensagens.set("pdf", { id: "pdf", user_id: U, tipo_midia: "documento", recebida_em: h(10).toISOString(), documento: { empreendimento: N, leituraServidor: { vermelhos: ["1-2"] } } });
r = await vencerReservas(supa, U, { agora: h(24.1) });
ok(pt(1).status === "disponivel" && pt(1).reservaVencida?.corretor === "Ana" && est("a") === "liberada", "24h depois: volta a azul e guarda de quem era", r);
ok(est("b") === "aguardando_confirmacao" && est("a2") === "aguardando_confirmacao", "o segundo não herda e repetir não renova o prazo");
ok(pt(2).status === "vendido" && est("c") === "confirmada", "vermelho no PDF: vira vendido, não livre");
ok(pt(3).status === "vendido" && est("d") === "confirmada", "vendido continua vendido");
ok(pt(4).status === "reservado", "amarelo posto à mão nunca é solto");
const v = supa.tabelas.empreendimentos.get("e").data._versao;
await marca("b2", "Bia", 1, h(25));
ok(pt(1).status === "reservado" && !pt(1).reservaVencida && pt(1).historico.at(-1).usuario === "Bia" && pt(1).historico.at(-1).eraReservaVencidaDe === "Ana", "o segundo marca de novo, fica com o lote e guarda de quem era");
r = await vencerReservas(supa, U, { agora: h(30) });
ok(pt(1).status === "reservado" && est("b") === "liberada" && est("b2") === "aguardando_confirmacao", "marcação velha vencendo não derruba a nova", r);
ok(supa.tabelas.empreendimentos.get("e").data._versao === v + 1, "sem mudança não grava à toa");
// 31/12/2026: a dele não vence, a do painel no nome de outro vence sem
// marcação por trás, e a que estava parada com o recado solta.
await marca("rt", "Rafael Tavares Corretor", 5, h(30));
Object.assign(pt(6), { status: "reservado", reserva: { para: "cliente", dono: "Daniel", em: h(30).toISOString() }, historico: [{ para: "reservado", usuario: "Rafael Tavares", data: h(30).toISOString() }] });
Object.assign(pt(7), { status: "reservado", reservaVencida: { corretor: "Caio", marcadaEm: h(0).toISOString(), venceuEm: h(24).toISOString() }, historico: [{ para: "reservado", usuario: "Caio", data: h(0).toISOString(), origem: "monitoramento" }] });
r = await vencerReservas(supa, U, { agora: h(40) });
ok(pt(6).status === "reservado" && pt(7).status === "disponivel" && pt(7).reservaVencida.corretor === "Caio", "a parada solta na hora; a de 10 horas atrás segura", r);
r = await vencerReservas(supa, U, { agora: h(55) });
ok(pt(5).status === "reservado" && pt(6).status === "disponivel" && pt(6).reservaVencida.corretor === "Daniel", "a do Rafael fica; a do painel no nome de outro soltou", r);
const v2 = supa.tabelas.empreendimentos.get("e").data._versao;
await vencerReservas(supa, U, { agora: h(56) });
ok(supa.tabelas.empreendimentos.get("e").data._versao === v2, "depois de soltar, não grava mais nada");
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
process.exit(falhas ? 1 : 0);
