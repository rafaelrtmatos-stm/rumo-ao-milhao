// ─────────────────────────────────────────────────────────────────────────────
// Testes do SALVAMENTO DELTA das bolinhas (pacote essencial de
// velocidade, 28/12/2026): diff enxuto, mescla segura no servidor,
// divergência por lote e reconciliação do conflito de `_versao` sem
// jogar o salvamento fora.
//
// Rodar: ./node_modules/.bin/tsx src/lib/pontosDelta.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  ConflitoDeltaError,
  corpoAlteradosLotes,
  diffLotesInfo,
  diffPontos,
  divergenciasLotes,
  divergenciasPontos,
  mesclarLotesInfo,
  mesclarPontos,
  salvarComReconciliacao,
} from "./pontosDelta";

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

const ponto = (id: string, status = "disponivel", extra: any = {}) => ({
  id,
  quadra: "1",
  lote: id.replace("pt-", ""),
  status,
  xPercent: 10,
  yPercent: 20,
  historico: [] as any[],
  ...extra,
});

async function main() {
  // ── 1. Diff: só o que mudou viaja ─────────────────────────────
  const antes = [ponto("pt-1"), ponto("pt-2"), ponto("pt-3")];
  const depois = [
    ponto("pt-1"),
    ponto("pt-2", "reservado", { historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado" }] }),
    ponto("pt-3"),
  ];
  const diff = diffPontos(antes, depois);
  ok(diff.length === 1 && diff[0].ponto.id === "pt-2", "1. diff de pontos traz só o ponto alterado");
  ok(diff[0].base?.status === "disponivel", "1. diff guarda a base (o que a tela viu)");
  ok(diffPontos(antes, antes).length === 0, "1. sem mudança, diff vazio");
  const comNovo = diffPontos(antes, [...antes, ponto("pt-9")]);
  ok(comNovo.length === 1 && comNovo[0].base === null, "1. ponto novo entra com base null");

  const infoAntes = { "1-1": { status: "disponivel" }, "1-2": { status: "disponivel" } };
  const infoDepois = { "1-1": { status: "disponivel" }, "1-2": { status: "reservado", historicoStatus: [{ novoStatus: "reservado" }] } };
  const diffLotes = diffLotesInfo(infoAntes, infoDepois);
  ok(diffLotes.length === 1 && diffLotes[0].chave === "1-2", "1. diff de lotesInfo traz só a chave alterada");
  ok(JSON.stringify(corpoAlteradosLotes(diffLotes)) === JSON.stringify({ "1-2": infoDepois["1-2"] }), "1. corpo alterados da rota /lotes");

  // ── 2. Medição: payload enxuto vs. payload de hoje ────────────
  const pontosGrandes: any[] = [];
  const lotesGrandes: Record<string, any> = {};
  let n = 0;
  for (let q = 1; q <= 40 && n < 434; q++) {
    for (let l = 1; l <= 20 && n < 434; l++, n++) {
      pontosGrandes.push({
        id: `pt-q${q}-l${l}`, quadra: String(q), lote: String(l),
        status: n % 3 === 0 ? "indisponivel" : "disponivel",
        xPercent: 12.345, yPercent: 45.678, raioPercent: 1.1,
        atualizadoEm: "2026-12-28T10:00:00.000Z",
        historico: [
          { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data: "2026-12-27T15:22:00.000Z" },
          { tipo: "alteracao_status", de: "reservado", para: "indisponivel", usuario: "Daniel Andrade", data: "2026-12-27T16:40:00.000Z" },
        ],
      });
      lotesGrandes[`${q}-${l}`] = {
        status: "vendido", rua: "",
        historicoStatus: [{ statusAnterior: "disponivel", novoStatus: "vendido", data: "2026-12-27T15:22:00.000Z", origem: "monitoramento", usuario: "Rafael Tavares", vendaId: null, clienteId: null, clienteNome: null }],
      };
    }
  }
  const tamanhoCheio = JSON.stringify({ mapaPontos: pontosGrandes, _versao: 42 }).length
    + JSON.stringify({ lotesInfo: lotesGrandes, _versao: 42 }).length;
  const umPonto = diffPontos(pontosGrandes, pontosGrandes.map((p) => (p.id === "pt-q1-l1" ? { ...p, status: "reservado" } : p)));
  const tamanhoDelta = JSON.stringify({ alterados: umPonto.map((a) => a.ponto), _versao: 42 }).length;
  console.log(`      [medição] salvamento de 1 lote — cheio: ${(tamanhoCheio / 1024).toFixed(1)} KB · delta: ${(tamanhoDelta / 1024).toFixed(2)} KB`);
  ok(tamanhoCheio > 150 * 1024, "2. payload cheio de um dev tipo Paes passa de 150 KB");
  ok(tamanhoDelta < 2 * 1024, "2. payload delta de 1 lote fica abaixo de 2 KB");
  ok(tamanhoDelta * 50 < tamanhoCheio, "2. delta é pelo menos 50x menor que o cheio");

  // ── 3. Mescla no servidor: só os alterados mudam ──────────────
  const servidor = [ponto("pt-1"), ponto("pt-2"), ponto("pt-3", "indisponivel")];
  const mesclado = mesclarPontos(servidor, [ponto("pt-2", "reservado")]);
  ok(mesclado.length === 3 && mesclado[1].status === "reservado", "3. mescla troca o ponto alterado");
  ok(mesclado[0].status === "disponivel" && mesclado[2].status === "indisponivel", "3. mescla não toca nos demais pontos");
  const mescladoNovo = mesclarPontos(servidor, [ponto("pt-7", "reservado")]);
  ok(mescladoNovo.length === 4 && mescladoNovo[3].id === "pt-7", "3. ponto novo entra no fim");
  const lotesMesclados = mesclarLotesInfo({ "1-1": { status: "disponivel" }, "1-2": { status: "disponivel" } }, { "1-2": { status: "reservado" } });
  ok(lotesMesclados["1-1"].status === "disponivel" && lotesMesclados["1-2"].status === "reservado", "3. mescla de lotesInfo troca só a chave enviada");

  // ── 4. Divergência: a base precisa ser a do servidor ──────────
  const alteracao = diffPontos(antes, depois); // pt-2 disponivel → reservado
  ok(divergenciasPontos([ponto("pt-1"), ponto("pt-2"), ponto("pt-3")], alteracao).length === 0,
    "4. servidor igual à base = sem divergência (reconcilia)");
  ok(divergenciasPontos([ponto("pt-1"), ponto("pt-2", "indisponivel"), ponto("pt-3")], alteracao).length === 1,
    "4. outra tela mexeu no MESMO lote = divergência");
  ok(divergenciasPontos([ponto("pt-1"), ponto("pt-2"), ponto("pt-3", "reservado")], alteracao).length === 0,
    "4. outra tela mexeu em OUTRO lote = sem divergência");
  ok(divergenciasPontos([ponto("pt-1"), ponto("pt-3")], alteracao).length === 1,
    "4. lote sumiu no servidor = divergência");
  const altLote = diffLotesInfo(infoAntes, infoDepois);
  ok(divergenciasLotes({ ...infoAntes }, altLote).length === 0, "4. lotesInfo igual à base = sem divergência");
  ok(divergenciasLotes({ ...infoAntes, "1-2": { status: "vendido" } }, altLote).length === 1, "4. lotesInfo mexido por outra tela = divergência");

  // ── 5. Reconciliação ──────────────────────────────────────────
  // 5a. Sem conflito: uma tentativa só.
  {
    let tentativas = 0;
    const r = await salvarComReconciliacao({
      versaoEsperada: 7,
      tentar: async (v) => { tentativas++; return v + 1; },
      buscarRegistroAtual: async () => null,
      divergenciasNoAtual: () => ["nunca"],
    });
    ok(tentativas === 1 && r.versao === 8 && r.versaoBaseUsada === 7 && !r.registroAtual, "5a. sem conflito, salva de primeira");
  }
  // 5b. Conflito por OUTRO lote: busca o atual, confere e retenta
  //     com a versão atual — o salvamento NÃO se perde.
  {
    const registroAtual: any = { _versao: 9, mapaPontos: [ponto("pt-1"), ponto("pt-2"), ponto("pt-3", "reservado")] };
    const versoesTentadas: number[] = [];
    const r = await salvarComReconciliacao({
      versaoEsperada: 7,
      tentar: async (v) => {
        versoesTentadas.push(v);
        if (v !== 9) throw new ConflitoDeltaError(9);
        return 10;
      },
      buscarRegistroAtual: async () => registroAtual,
      divergenciasNoAtual: (reg) => divergenciasPontos(reg.mapaPontos, alteracao),
    });
    ok(JSON.stringify(versoesTentadas) === JSON.stringify([7, 9]), "5b. retentou com a versão atual do servidor");
    ok(r.versao === 10 && r.versaoBaseUsada === 9 && r.registroAtual === registroAtual, "5b. reconciliou e devolveu o registro atual");
  }
  // 5c. Conflito no MESMO lote: não sobrescreve — conflito sobe.
  {
    const registroAtual: any = { _versao: 9, mapaPontos: [ponto("pt-1"), ponto("pt-2", "indisponivel"), ponto("pt-3")] };
    let subiu = false;
    try {
      await salvarComReconciliacao({
        versaoEsperada: 7,
        tentar: async (v) => { if (v !== 9) throw new ConflitoDeltaError(9); return 10; },
        buscarRegistroAtual: async () => registroAtual,
        divergenciasNoAtual: (reg) => divergenciasPontos(reg.mapaPontos, alteracao),
      });
    } catch (e) {
      subiu = e instanceof ConflitoDeltaError;
    }
    ok(subiu, "5c. divergência no mesmo lote mantém o conflito (nada sobrescrito)");
  }
  // 5d. Segundo conflito seguido (alguém gravou entre a leitura e a
  //     retentativa): desiste e sobe o conflito.
  {
    let subiu = false;
    try {
      await salvarComReconciliacao({
        versaoEsperada: 7,
        tentar: async () => { throw new ConflitoDeltaError(9); },
        buscarRegistroAtual: async () => ({ _versao: 9, mapaPontos: antes }),
        divergenciasNoAtual: () => [],
      });
    } catch (e) {
      subiu = e instanceof ConflitoDeltaError;
    }
    ok(subiu, "5d. segundo conflito seguido desiste (a trava continua mandando)");
  }
  // 5e. Erro que não é conflito não vira reconciliação.
  {
    let subiu: any = null;
    try {
      await salvarComReconciliacao({
        versaoEsperada: 7,
        tentar: async () => { throw new Error("rede caiu"); },
        buscarRegistroAtual: async () => { throw new Error("não devia buscar"); },
        divergenciasNoAtual: () => [],
      });
    } catch (e) {
      subiu = e;
    }
    ok(subiu?.message === "rede caiu", "5e. erro comum passa direto, sem reconciliar");
  }

  console.log(`\n${total - falhas}/${total} PASS`);
  if (falhas) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
