// ─────────────────────────────────────────────────────────────────────────────
// Teste da ETAPA 1 DA AUDITORIA (25/12/2026) — TRAVA DE VERSÃO
// nas gravações de empreendimento, cenário das DUAS TELAS:
//
//   duas telas carregam o MESMO empreendimento na MESMA versão;
//   a tela NOVA altera um lote e grava (tem que passar);
//   a tela ANTIGA, com a versão velha, tenta gravar outro lote
//   (tem que ser RECUSADA com conflito de versão);
//   e o lote gravado pela tela nova tem que CONTINUAR lá.
//
// DADOS 100% SINTÉTICOS (empreendimento fictício, lotes
// fictícios) e persistência simulada em memória — NADA toca o
// banco real. As primitivas testadas são as MESMAS que as
// rotas e os fluxos de servidor usam (empreendimentoVersao.ts).
//
// Rodar: ./node_modules/.bin/tsx server/travaVersaoDuasTelas.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  ErroVersaoEmpreendimento,
  aplicarPatchPontos,
  comNovaVersao,
  conferirVersaoBase,
  gravarCadastroComVersao,
  versaoBaseDoPedido,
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

// ── Banco simulado (o "servidor" do cenário) ────────────────
// Guarda o registro como o Supabase guarda: { id, data }.
class BancoSimulado {
  registros = new Map<string, any>();
  semear(id: string, data: any) {
    this.registros.set(id, { id, data: clone(data) });
  }
  /** Leitura fresca — é o que a rota faz antes de gravar. */
  lerFresco(id: string): any | null {
    const r = this.registros.get(id);
    return r ? clone(r.data) : null;
  }
  gravar(id: string, data: any) {
    this.registros.set(id, { id, data: clone(data) });
  }
}

/**
 * A gravação da rota PUT /:id/pontos no cenário SEQUENCIAL:
 * lê fresco, confere a versão-base do corpo, aplica SÓ o campo
 * mapaPontos sobre o fresco, incrementa a versão e grava. Erro
 * de versão propaga (a rota responde 400/409). Na rota real a
 * escrita é CONDICIONAL (a versão esperada vai na condição do
 * UPDATE) — é o que fecha a corrida entre duas gravações
 * SIMULTÂNEAS, provada em travaVersaoConcorrencia.test.ts;
 * aqui as telas gravam uma depois da outra, então a escrita
 * simples do banco simulado basta.
 */
function salvarPontosComoRota(banco: BancoSimulado, id: string, corpo: any) {
  const fresco = banco.lerFresco(id);
  const base = conferirVersaoBase(fresco, versaoBaseDoPedido(corpo));
  const novo = comNovaVersao(
    { ...aplicarPatchPontos(fresco || {}, corpo.mapaPontos), id },
    base
  );
  banco.gravar(id, novo);
  return base + 1;
}

function ponto(data: any, quadra: string, lote: string) {
  return (data.mapaPontos || []).find(
    (p: any) => p.quadra === quadra && p.lote === lote
  );
}

// ── Supabase falso (pro CAS dos fluxos de servidor) ─────────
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

// ── O cenário das duas telas ────────────────────────────────
async function main() {
  console.log("=== ETAPA 1 — TRAVA DE VERSÃO: TESTE DAS DUAS TELAS ===");
  console.log("Dados sintéticos: 'Loteamento Sintético Etapa 1' (fictício), persistência simulada em memória.");
  console.log("");

  const banco = new BancoSimulado();
  const ID = "emp-sintetico-etapa1";
  banco.semear(ID, {
    id: ID,
    nome: "Loteamento Sintético Etapa 1",
    mapaPontos: [
      { quadra: "1", lote: "1", status: "disponivel", historico: [] },
      { quadra: "1", lote: "2", status: "disponivel", historico: [] },
    ],
    lotesInfo: {},
    versaoRegistro: 1,
  });

  // As duas telas abrem o empreendimento — cada uma com a SUA
  // cópia, as duas na versão 1.
  const telaNova = banco.lerFresco(ID);
  const telaAntiga = banco.lerFresco(ID);
  ok(versaoDoRegistro(telaNova) === 1 && versaoDoRegistro(telaAntiga) === 1,
    "1. as duas telas carregaram o empreendimento na versão 1");

  // TELA NOVA: marca o lote 1 como reservado e grava.
  const pontosTelaNova = telaNova.mapaPontos.map((p: any) =>
    p.lote === "1" ? { ...p, status: "reservado" } : p
  );
  const novaVersao = salvarPontosComoRota(banco, ID, {
    mapaPontos: pontosTelaNova,
    versaoRegistro: versaoDoRegistro(telaNova),
  });
  ok(novaVersao === 2, "2. a tela NOVA gravou (versão 1 → 2)");
  ok(ponto(banco.lerFresco(ID), "1", "1")?.status === "reservado",
    "2. o lote 1 ficou reservado no banco");

  // TELA ANTIGA: tenta gravar o lote 2 como vendido, ainda com
  // a versão 1 (a cópia velha dela).
  const pontosTelaAntiga = telaAntiga.mapaPontos.map((p: any) =>
    p.lote === "2" ? { ...p, status: "vendido" } : p
  );
  let erroAntiga: any = null;
  try {
    salvarPontosComoRota(banco, ID, {
      mapaPontos: pontosTelaAntiga,
      versaoRegistro: versaoDoRegistro(telaAntiga),
    });
  } catch (e) {
    erroAntiga = e;
  }
  ok(erroAntiga instanceof ErroVersaoEmpreendimento && erroAntiga.codigo === "conflito_versao",
    "3. a tela ANTIGA foi RECUSADA (conflito_versao)");
  const depoisDaRecusa = banco.lerFresco(ID);
  ok(versaoDoRegistro(depoisDaRecusa) === 2,
    "3. a versão do banco continuou 2 (a recusa não gravou nada)");
  ok(ponto(depoisDaRecusa, "1", "1")?.status === "reservado",
    "3. o lote da tela nova CONTINUA reservado (nada foi apagado)");
  ok(ponto(depoisDaRecusa, "1", "2")?.status === "disponivel",
    "3. o lote 2 NÃO virou vendido (a gravação velha não passou)");

  // SEM VERSÃO: pedido sem versaoRegistro é recusado também.
  let erroSemVersao: any = null;
  try {
    salvarPontosComoRota(banco, ID, { mapaPontos: pontosTelaAntiga });
  } catch (e) {
    erroSemVersao = e;
  }
  ok(erroSemVersao instanceof ErroVersaoEmpreendimento && erroSemVersao.codigo === "sem_versao",
    "4. pedido SEM versão foi recusado (sem_versao)");
  ok(ponto(banco.lerFresco(ID), "1", "2")?.status === "disponivel",
    "4. o lote 2 segue disponivel depois da recusa sem versão");

  // TELA ANTIGA RECARREGA (versão 2) e grava o lote 2 — agora
  // passa, e o lote da tela nova sobrevive à gravação dela.
  const telaAntigaRecarregada = banco.lerFresco(ID);
  const pontosRecarregados = telaAntigaRecarregada.mapaPontos.map((p: any) =>
    p.lote === "2" ? { ...p, status: "vendido" } : p
  );
  const versaoFinal = salvarPontosComoRota(banco, ID, {
    mapaPontos: pontosRecarregados,
    versaoRegistro: versaoDoRegistro(telaAntigaRecarregada),
  });
  const estadoFinal = banco.lerFresco(ID);
  ok(versaoFinal === 3 && versaoDoRegistro(estadoFinal) === 3,
    "5. depois de recarregar, a tela antiga gravou (versão 2 → 3)");
  ok(ponto(estadoFinal, "1", "2")?.status === "vendido",
    "5. o lote 2 ficou vendido");
  ok(ponto(estadoFinal, "1", "1")?.status === "reservado",
    "5. e o lote 1 da tela nova CONTINUA reservado no fim");

  // ── CAS dos fluxos de servidor (descida / leitura de mapa) ──
  console.log("");
  console.log("--- Gravação condicional (servidor) sobre registro legado ---");
  const supa = criarSupabaseFalso();
  supa.tabelas.empreendimentos.set("emp-legado", {
    id: "emp-legado",
    data: {
      id: "emp-legado",
      nome: "Loteamento Legado Sintético",
      mapaPontos: [
        { quadra: "5", lote: "1", status: "disponivel", historico: [] },
        { quadra: "5", lote: "2", status: "disponivel", historico: [] },
      ],
      // sem versaoRegistro: registro legado = versão 0
    },
  });

  // Um fluxo lê o cadastro (versão 0) e reserva o lote 1.
  const lido1 = clone(supa.tabelas.empreendimentos.get("emp-legado"));
  const pontoLido1 = lido1.data.mapaPontos[0];
  pontoLido1.status = "reservado";
  const g1 = await gravarCadastroComVersao(supa, lido1, [
    { quadra: "5", lote: "1", statusBase: "disponivel", ponto: pontoLido1 },
  ]);
  ok(g1.gravou === true, "6. fluxo de servidor gravou no registro legado (versão 0 → 1)");
  ok(versaoDoRegistro(supa.tabelas.empreendimentos.get("emp-legado").data) === 1,
    "6. o registro ganhou versaoRegistro 1");

  // OUTRO fluxo, que tinha lido o cadastro ANTES (versão 0),
  // mexe no lote 2 — o lote 1 do primeiro fluxo tem que ficar.
  const lidoVelho = {
    id: "emp-legado",
    data: {
      id: "emp-legado",
      nome: "Loteamento Legado Sintético",
      mapaPontos: [
        { quadra: "5", lote: "1", status: "disponivel", historico: [] },
        { quadra: "5", lote: "2", status: "disponivel", historico: [] },
      ],
    },
  };
  const pontoLidoVelho = lidoVelho.data.mapaPontos[1];
  pontoLidoVelho.status = "reservado";
  const g2 = await gravarCadastroComVersao(supa, lidoVelho, [
    { quadra: "5", lote: "2", statusBase: "disponivel", ponto: pontoLidoVelho },
  ]);
  const estadoLegado = supa.tabelas.empreendimentos.get("emp-legado").data;
  ok(g2.gravou === true, "7. o fluxo com a leitura velha aplicou SÓ o lote dele sobre o estado fresco");
  ok(ponto(estadoLegado, "5", "1")?.status === "reservado",
    "7. o lote 1 do primeiro fluxo CONTINUA reservado");
  ok(ponto(estadoLegado, "5", "2")?.status === "reservado",
    "7. o lote 2 do segundo fluxo foi reservado");
  ok(versaoDoRegistro(estadoLegado) === 2, "7. a versão avançou pra 2");

  // CONFLITO DE VERDADE: um terceiro fluxo tenta mexer no
  // lote 1 achando que ele está disponivel — mas ele já foi
  // reservado. Nada pode ser gravado.
  const lido3 = clone(supa.tabelas.empreendimentos.get("emp-legado"));
  lido3.data.versaoRegistro = 0; // leitura velha, anterior às duas gravações
  const pontoLido3 = lido3.data.mapaPontos[0];
  pontoLido3.status = "vendido";
  const g3 = await gravarCadastroComVersao(supa, lido3, [
    { quadra: "5", lote: "1", statusBase: "disponivel", ponto: pontoLido3 },
  ]);
  const estadoAposConflito = supa.tabelas.empreendimentos.get("emp-legado").data;
  ok(g3.gravou === false && !!g3.conflito,
    "8. lote tocado por outra gravação = conflito, NADA foi gravado");
  ok(ponto(estadoAposConflito, "5", "1")?.status === "reservado",
    "8. o lote 1 segue reservado (a tentativa de 'vendido' não passou)");

  console.log("");
  if (falhas === 0) {
    console.log(`RESULTADO: ${total}/${total} verificações passaram — a tela antiga é recusada e nada do que a nova gravou se perde.`);
  } else {
    console.log(`RESULTADO: ${falhas} FALHA(S) em ${total} verificações.`);
  }
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error("ERRO no teste:", e);
  process.exit(1);
});
