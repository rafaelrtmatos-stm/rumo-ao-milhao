// ─────────────────────────────────────────────────────────────────────────────
// Teste da ETAPA 1 DA AUDITORIA (25/12/2026) — ATOMICIDADE da
// trava de versão: DUAS GRAVAÇÕES SIMULTÂNEAS com a mesma
// versão-base.
//
// O defeito que este teste fecha: na primeira versão da trava,
// a rota LIA o estado fresco, CONFIRIA a versão e só DEPOIS
// gravava (upsert sem condição). Entre a conferência e a
// gravação havia uma janela: duas telas podiam conferir a
// mesma versão ao mesmo tempo e as duas "passavam" — a última
// escrita vencia e a outra se perdia em silêncio.
//
// A correção: a versão esperada viaja NA CONDIÇÃO da escrita
// (UPDATE condicional em data->>'versaoRegistro'; registro
// legado sem o campo = base 0 via IS NULL). Se nenhuma linha
// muda, a gravação é recusada (a rota responde 409
// conflito_versao). É a primitiva gravarComTravaVersao — a
// MESMA que as rotas de gravação usam quando o Supabase é a
// fonte principal, e a mesma dos fluxos de servidor (descida
// automática e leitura de mapas, via gravarCadastroComVersao).
//
// Propriedades provadas aqui:
//   1. duas gravações simultâneas com a mesma base →
//      exatamente UMA vence; a outra é recusada;
//   2. o estado final tem SÓ a mudança da vencedora;
//   3. a versão sobe UMA vez só (1 → 2, não 1 → 3);
//   4. a perdedora, recarregando e regravando sobre o estado
//      fresco, consegue gravar SEM apagar a mudança da
//      vencedora (versão 2 → 3, as duas mudanças presentes);
//   5. o mesmo vale pro registro LEGADO (sem versaoRegistro,
//      base 0): duas simultâneas, uma só vence;
//   6. no nível da ROTA (ler → conferir → gravar condicional),
//      as duas conferências passam na janela antiga, mas a
//      segunda ESCRITA é recusada com conflito_versao (409).
//
// DADOS 100% SINTÉTICOS e persistência simulada em memória —
// NADA toca o banco real. O Supabase falso avalia os filtros
// NO MOMENTO da execução da escrita (como o UPDATE atômico do
// Postgres), não na montagem da consulta — é isso que torna a
// "simultaneidade" do teste honesta.
//
// Rodar: ./node_modules/.bin/tsx server/travaVersaoConcorrencia.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  ErroVersaoEmpreendimento,
  aplicarPatchPontos,
  comNovaVersao,
  conferirVersaoBase,
  gravarComTravaVersao,
  versaoDoRegistro,
} from "./empreendimentoVersao.js";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

const clone = (v: any) => JSON.parse(JSON.stringify(v));

function ponto(data: any, quadra: string, lote: string) {
  return (data.mapaPontos || []).find(
    (p: any) => p.quadra === quadra && p.lote === lote
  );
}

// ── Supabase falso (filtros avaliados na EXECUÇÃO) ──────────
function valorColuna(r: any, c: string): any {
  const m = c.match(/^(.*?)->>(.+)$/);
  if (m) {
    const v = r?.[m[1]]?.[m[2]];
    return v === undefined || v === null ? null : String(v);
  }
  return r?.[c];
}

function criarSupabaseFalso() {
  const tabelas: Record<string, Map<string, any>> = {
    empreendimentos: new Map(),
  };
  function consulta(tabela: string) {
    const filtros: Array<(r: any) => boolean> = [];
    let modo: "select" | "update" = "select";
    let payload: any = null;
    let opcoes: any = null;
    const executar = () => {
      const tab = tabelas[tabela];
      if (modo === "update") {
        let afetadas = 0;
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) {
            tab.set(id, { ...r, ...payload });
            afetadas++;
          }
        }
        return {
          data: null,
          error: null,
          count: opcoes?.count === "exact" ? afetadas : undefined,
        };
      }
      const linhas = [...tab.values()].filter((r) => filtros.every((f) => f(r)));
      return { data: linhas, error: null };
    };
    const builder: any = {
      select: () => builder,
      update: (p: any, o: any) => {
        modo = "update";
        payload = p;
        opcoes = o;
        return builder;
      },
      eq: (c: string, v: any) => {
        filtros.push((r) => valorColuna(r, c) === v);
        return builder;
      },
      is: (c: string, v: any) => {
        filtros.push((r) => (valorColuna(r, c) ?? null) === v);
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
  return { tabelas, from: (t: string) => consulta(t) };
}

// ── Banco simulado com gravação CONDICIONAL (nível da rota) ─
// O par confere-e-grava é SÍNCRONO (sem await no meio): é o
// equivalente, dentro de um processo, ao UPDATE condicional
// atômico do banco — e ao caminho só-local do servidor.
class BancoCondicional {
  registros = new Map<string, any>();
  semear(id: string, data: any) {
    this.registros.set(id, { id, data: clone(data) });
  }
  lerFresco(id: string): any | null {
    const r = this.registros.get(id);
    return r ? clone(r.data) : null;
  }
  /** Escrita condicional: só grava se a versão gravada ainda
   *  for a base esperada; senão lança conflito_versao (a rota
   *  responde 409). Devolve a nova versão. */
  gravarCondicional(id: string, base: number, dataSemVersao: any): number {
    const atual = this.registros.get(id);
    if (!atual || versaoDoRegistro(atual.data) !== base) {
      throw new ErroVersaoEmpreendimento(
        "conflito_versao",
        atual ? versaoDoRegistro(atual.data) : null,
        "a versão mudou durante a gravação"
      );
    }
    this.registros.set(id, { id, data: comNovaVersao(clone(dataSemVersao), base) });
    return base + 1;
  }
}

async function main() {
  console.log("=== ETAPA 1 — ATOMICIDADE: DUAS GRAVAÇÕES SIMULTÂNEAS ===");
  console.log("Dados sintéticos: 'Loteamento Sintético Concorrência' (fictício), persistência simulada em memória.");
  console.log("");

  // ── PARTE 1 — a primitiva real (gravarComTravaVersao) ────
  console.log("--- Parte 1: gravação condicional no Supabase (primitiva das rotas) ---");
  const supa = criarSupabaseFalso();
  const ID = "emp-sintetico-concorrencia";
  supa.tabelas.empreendimentos.set(ID, {
    id: ID,
    data: {
      id: ID,
      nome: "Loteamento Sintético Concorrência",
      mapaPontos: [
        { quadra: "1", lote: "1", status: "disponivel", historico: [] },
        { quadra: "1", lote: "2", status: "disponivel", historico: [] },
      ],
      lotesInfo: {},
      versaoRegistro: 1,
    },
  });
  const lerSupa = () => clone(supa.tabelas.empreendimentos.get(ID).data);

  // As duas telas carregam a versão 1 e preparam, CADA UMA, a
  // sua gravação: a tela A reserva o lote 1; a tela B reserva
  // o lote 2. As duas partem da MESMA base (1).
  const copiaA = lerSupa();
  const copiaB = lerSupa();
  copiaA.mapaPontos[0].status = "reservado";
  copiaB.mapaPontos[1].status = "reservado";

  // AS DUAS GRAVAM AO MESMO TEMPO (Promise.all, sem esperar
  // uma terminar pra outra começar).
  const [gravouA, gravouB] = await Promise.all([
    gravarComTravaVersao(supa, ID, 1, copiaA),
    gravarComTravaVersao(supa, ID, 1, copiaB),
  ]);
  ok(gravouA !== gravouB,
    "1. exatamente UMA das duas gravações simultâneas venceu (a outra foi recusada → 409 na rota)");
  const vencedor = gravouA ? copiaA : copiaB;
  const loteVencedor = gravouA ? "1" : "2";
  const lotePerdedor = gravouA ? "2" : "1";
  const depois = lerSupa();
  ok(versaoDoRegistro(depois) === 2,
    "2. a versão subiu UMA vez só (1 → 2)");
  ok(ponto(depois, "1", loteVencedor)?.status === "reservado",
    "2. a mudança da vencedora está no estado final");
  ok(ponto(depois, "1", lotePerdedor)?.status === "disponivel",
    "2. a mudança da perdedora NÃO entrou (o estado final é só o da vencedora)");
  ok(JSON.stringify(depois.mapaPontos) === JSON.stringify(vencedor.mapaPontos),
    "2. o estado final é exatamente o objeto da vencedora");

  // A PERDEDORA recarrega (versão 2), aplica a mudança dela
  // sobre o estado fresco e grava de novo: agora passa, e a
  // mudança da vencedora sobrevive.
  const frescoPerdedora = lerSupa();
  const indicePerdedor = frescoPerdedora.mapaPontos.findIndex(
    (p: any) => p.lote === lotePerdedor
  );
  frescoPerdedora.mapaPontos[indicePerdedor].status = "reservado";
  const gravouRetentativa = await gravarComTravaVersao(supa, ID, 2, frescoPerdedora);
  const fimParte1 = lerSupa();
  ok(gravouRetentativa === true && versaoDoRegistro(fimParte1) === 3,
    "3. a perdedora, recarregando, gravou (versão 2 → 3)");
  ok(
    ponto(fimParte1, "1", "1")?.status === "reservado" &&
      ponto(fimParte1, "1", "2")?.status === "reservado",
    "3. no fim, as DUAS mudanças estão presentes (nada se perdeu)"
  );

  // ── PARTE 2 — registro LEGADO (base 0) simultâneo ────────
  console.log("");
  console.log("--- Parte 2: registro legado (sem versaoRegistro) ---");
  const IDL = "emp-sintetico-legado";
  supa.tabelas.empreendimentos.set(IDL, {
    id: IDL,
    data: {
      id: IDL,
      nome: "Loteamento Legado Sintético",
      mapaPontos: [
        { quadra: "5", lote: "1", status: "disponivel", historico: [] },
        { quadra: "5", lote: "2", status: "disponivel", historico: [] },
      ],
      // sem versaoRegistro: legado = versão 0
    },
  });
  const lerLegado = () => clone(supa.tabelas.empreendimentos.get(IDL).data);
  const legA = lerLegado();
  const legB = lerLegado();
  legA.mapaPontos[0].status = "vendido";
  legB.mapaPontos[1].status = "vendido";
  const [gravouLegA, gravouLegB] = await Promise.all([
    gravarComTravaVersao(supa, IDL, 0, legA),
    gravarComTravaVersao(supa, IDL, 0, legB),
  ]);
  const fimLegado = lerLegado();
  ok(gravouLegA !== gravouLegB,
    "4. no legado, exatamente UMA gravação simultânea venceu (a condição IS NULL só casa uma vez)");
  ok(versaoDoRegistro(fimLegado) === 1,
    "4. o legado ganhou versaoRegistro 1 (subiu uma vez só)");

  // ── PARTE 3 — nível da rota: a janela antiga, fechada ────
  console.log("");
  console.log("--- Parte 3: ler → conferir → gravar condicional (semântica da rota) ---");
  const banco = new BancoCondicional();
  const IDR = "emp-sintetico-rota";
  banco.semear(IDR, {
    id: IDR,
    nome: "Loteamento Sintético Rota",
    mapaPontos: [
      { quadra: "9", lote: "1", status: "disponivel", historico: [] },
      { quadra: "9", lote: "2", status: "disponivel", historico: [] },
    ],
    lotesInfo: {},
    versaoRegistro: 1,
  });

  // AS DUAS TELAS LÊEM E CONFEREM AO MESMO TEMPO — na versão
  // antiga da trava, as duas passavam aqui e a última escrita
  // vencia. A conferência, sozinha, NÃO fecha a corrida:
  const frescoA = banco.lerFresco(IDR);
  const baseA = conferirVersaoBase(frescoA, 1);
  const frescoB = banco.lerFresco(IDR);
  const baseB = conferirVersaoBase(frescoB, 1);
  ok(baseA === 1 && baseB === 1,
    "5. as duas conferências passaram com a mesma base (a janela existia na conferência)");

  const pontosA = frescoA.mapaPontos.map((p: any) =>
    p.lote === "1" ? { ...p, status: "reservado" } : p
  );
  const pontosB = frescoB.mapaPontos.map((p: any) =>
    p.lote === "2" ? { ...p, status: "vendido" } : p
  );

  // A PRIMEIRA ESCRITA passa; a SEGUNDA, com a condição na
  // escrita, é recusada — mesmo tendo passado na conferência.
  const novaVersaoA = banco.gravarCondicional(IDR, baseA, {
    ...aplicarPatchPontos(frescoA, pontosA),
    id: IDR,
  });
  let erroB: any = null;
  try {
    banco.gravarCondicional(IDR, baseB, {
      ...aplicarPatchPontos(frescoB, pontosB),
      id: IDR,
    });
  } catch (e) {
    erroB = e;
  }
  const fimRota = banco.lerFresco(IDR);
  ok(novaVersaoA === 2, "6. a primeira escrita gravou (versão 1 → 2)");
  ok(erroB instanceof ErroVersaoEmpreendimento && erroB.codigo === "conflito_versao",
    "6. a segunda escrita foi RECUSADA na escrita (conflito_versao → 409), apesar de ter passado na conferência");
  ok(ponto(fimRota, "9", "1")?.status === "reservado" && ponto(fimRota, "9", "2")?.status === "disponivel",
    "6. o estado final tem SÓ a mudança da primeira escrita");
  ok(versaoDoRegistro(fimRota) === 2, "6. a versão subiu uma vez só");

  console.log("");
  if (falhas === 0) {
    console.log(`RESULTADO: ${total}/${total} verificações passaram — duas gravações simultâneas NÃO passam juntas: uma vence, a outra recebe conflito (409), e a versão sobe uma vez só.`);
  } else {
    console.log(`RESULTADO: ${falhas} FALHA(S) em ${total} verificações.`);
  }
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error("ERRO no teste:", e);
  process.exit(1);
});
