// ─────────────────────────────────────────────────────────────────────────────
// Testes do motor de regras + leitor de mapa do Monitoramento.
// Rodar com:  npx tsx src/monitoramento/motor.test.ts
// Cenários baseados nos casos reais conhecidos do Paes de Carvalho
// (marcações e duplicidades de 14–18/12/2026). Não toca em rede,
// banco nem WhatsApp: é só o cérebro, com entradas simuladas.
// ─────────────────────────────────────────────────────────────────────────────

import {
  CONFIG_PADRAO,
  avaliarLoteLivre,
  calcularExpiracao,
  calcularRanking,
  classificarMensagem,
  cruzarComMapa,
  identificarEmpreendimentoNoTexto,
  processarMensagens,
  type MensagemEntrada,
  type PontoOficial,
} from "./motor.js";
import {
  LEGENDA_PADRAO,
  compararVersoes,
  hexParaRgb,
  lerMapa,
  validarLeituraMapa,
} from "./leitorMapa.js";
import { gerarRelatorioCruzamentoMapa } from "./relatorioMapa.js";

let falhas = 0;
let total = 0;

function teste(nome: string, fn: () => void) {
  total++;
  try {
    fn();
    console.log(`PASS  ${nome}`);
  } catch (e: any) {
    falhas++;
    console.log(`FAIL  ${nome}\n      ${e?.message || e}`);
  }
}

function ok(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
function igual<T>(a: T, b: T, msg: string) {
  if (a !== b) throw new Error(`${msg} (esperado: ${String(b)}, veio: ${String(a)})`);
}

const D = (hora: number, min = 0, dia = 15) => new Date(2026, 11, dia, hora, min);
const msg = (
  id: string,
  remetenteNome: string,
  texto: string,
  dataHora: Date
): MensagemEntrada => ({ id, grupoId: "realiza-alenquer", remetenteNome, texto, dataHora });
const ponto = (quadra: string, lote: string, status: string): PontoOficial => ({
  quadra,
  lote,
  status,
  xPercent: 50,
  yPercent: 50,
});

// 1) Marcação simples ---------------------------------------------------------
teste("1. Marcação simples vira marcação com cliente e confiança alta", () => {
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Q15 L06 reservado para o cliente Carlos", D(10)),
  ]);
  igual(r.marcacoes.length, 1, "uma marcação");
  const m = r.marcacoes[0];
  igual(m.tipo, "marcacao", "tipo");
  igual(m.quadra, "15", "quadra");
  igual(m.lote, "06", "lote");
  igual(m.chave, "15-6", "chave normalizada");
  igual(m.clienteNome, "Carlos", "cliente");
  igual(m.confianca, "alta", "confiança");
  igual(m.estado, "aguardando_confirmacao", "estado inicial amarelo");
  igual(m.textoOriginal, "Q15 L06 reservado para o cliente Carlos", "evidência guardada");
});

// 2) Formatos de quadra/lote --------------------------------------------------
teste("2. Formatos Q15 L06 / QD 15 LT 06 / QUADRA 15 LOTE 06 dão a mesma chave", () => {
  for (const texto of [
    "Q15 L06 reservado para Maria",
    "QD 15 LT 06 reservado para Maria",
    "QUADRA 15 LOTE 06 reservado para Maria",
    "Quadra 15, Lote 06 reservado para Maria",
  ]) {
    const c = classificarMensagem(texto);
    igual(c.quadra, "15", `quadra em "${texto}"`);
    igual(c.lote, "06", `lote em "${texto}"`);
    igual(c.tipo, "marcacao", `tipo em "${texto}"`);
  }
});

// 3) Duplicidade real Q16 L06 (Cristiane × Ruthe) ------------------------------
teste("3. Duplicidade Q16 L06: Cristiane × Ruthe gera alerta com resumo neutro", () => {
  const r = processarMensagens([
    msg("m1", "Rafael Tavares", "Q16 L06 reservado para Cristiane", D(10, 0)),
    msg("m2", "Daniel Andrade", "Q16 L06 vendido para Ruthe", D(10, 38)),
  ]);
  const cruz = cruzarComMapa(r.marcacoes, [ponto("16", "06", "disponivel")], CONFIG_PADRAO, {
    agora: D(11),
  });
  const dup = cruz.alertas.find((a) => a.tipo === "duplicidade");
  ok(!!dup, "alerta de duplicidade existe");
  ok(dup!.resumo.includes("Cristiane"), "resumo cita Cristiane");
  ok(dup!.resumo.includes("Ruthe"), "resumo cita Ruthe");
  ok(dup!.resumo.includes("38 minutos depois"), "resumo cita o intervalo de 38 minutos");
  ok(dup!.resumo.includes("Rafael Tavares"), "resumo cita o primeiro corretor");
  igual(dup!.evidencias.length, 2, "duas mensagens originais como prova");
  const estado = cruz.estados.find((e) => e.chave === "16-6");
  igual(estado?.corBolinha, "amarelo", "bolinha amarela enquanto não confirma no mapa");
});

// 4) Mesmo cliente, vários lotes ----------------------------------------------
teste("4. Mesmo cliente com 2 lotes (e repetindo 1) NÃO é duplicidade", () => {
  const r = processarMensagens([
    msg("m1", "João 3.16", "Q10 L01 reservado para Maria", D(9)),
    msg("m2", "João 3.16", "Q10 L02 reservado para Maria", D(9, 5)),
    msg("m3", "João 3.16", "Q10 L01 reservado para Maria", D(9, 10)),
  ]);
  const cruz = cruzarComMapa(
    r.marcacoes,
    [ponto("10", "01", "disponivel"), ponto("10", "02", "disponivel")],
    CONFIG_PADRAO,
    { agora: D(10) }
  );
  ok(!cruz.alertas.some((a) => a.tipo === "duplicidade"), "nenhum alerta de duplicidade");
});

// 5) Cancelamento posterior -----------------------------------------------------
teste("5. Cancelamento posterior cancela sem duplicidade falsa e preserva histórico", () => {
  const r = processarMensagens([
    msg("m1", "Max Igor", "Q20 L05 reservado para Ana", D(9)),
    msg("m2", "Max Igor", "Q20 L05 cancelado, a cliente desistiu", D(11)),
  ]);
  igual(r.marcacoes.length, 1, "histórico preservado (1 registro)");
  igual(r.marcacoes[0].estado, "cancelada", "estado cancelada");
  igual(r.ativas.length, 0, "nenhuma marcação ativa");
  const cruz = cruzarComMapa(r.marcacoes, [ponto("20", "05", "disponivel")], CONFIG_PADRAO, {
    agora: D(12),
  });
  ok(!cruz.alertas.some((a) => a.tipo === "duplicidade"), "sem duplicidade falsa");
  igual(
    cruz.estados.find((e) => e.chave === "20-5")?.corBolinha,
    "azul",
    "lote volta a ficar azul no painel (mapa oficial não mudou)"
  );
});

// 6) Consulta -------------------------------------------------------------------
teste("6. Consulta NÃO vira marcação", () => {
  const c = classificarMensagem("Alguém tem o Q15 L06 disponível?");
  igual(c.tipo, "consulta", "classificada como consulta");
  const r = processarMensagens([msg("m1", "Kari", "Alguém tem o Q15 L06 disponível?", D(9))]);
  igual(r.marcacoes.length, 0, "nenhuma marcação criada");
  igual(r.consultas.length, 1, "registrada como consulta");
});

// 7) Venda sem confirmação no mapa após o prazo ---------------------------------
teste("7. Venda no grupo + mapa novo após 4h ainda disponível = alerta; sem mapa novo, não", () => {
  const r = processarMensagens([msg("m1", "Genilson", "Q30 L10 vendido para Pedro", D(10))]);
  const pontos = [ponto("30", "10", "disponivel")];

  const comMapaNovo = cruzarComMapa(r.marcacoes, pontos, CONFIG_PADRAO, {
    agora: D(16),
    ultimaVersaoMapaEm: D(15, 30),
  });
  ok(
    comMapaNovo.alertas.some((a) => a.tipo === "venda_sem_confirmacao_mapa"),
    "alerta gerado com mapa novo depois do prazo"
  );

  const semMapaNovo = cruzarComMapa(r.marcacoes, pontos, CONFIG_PADRAO, { agora: D(16) });
  ok(
    !semMapaNovo.alertas.some((a) => a.tipo === "venda_sem_confirmacao_mapa"),
    "sem mapa novo, nenhum alerta (não pune)"
  );

  const mapaDentroDoPrazo = cruzarComMapa(r.marcacoes, pontos, CONFIG_PADRAO, {
    agora: D(13),
    ultimaVersaoMapaEm: D(12),
  });
  ok(
    !mapaDentroDoPrazo.alertas.some((a) => a.tipo === "venda_sem_confirmacao_mapa"),
    "mapa novo dentro do prazo, nenhum alerta"
  );
});

// 8) Vermelho no mapa sem marcação ----------------------------------------------
teste("8. Lote que ficou vermelho no mapa sem marcação no grupo gera alerta", () => {
  const cruz = cruzarComMapa(
    [],
    [ponto("31", "01", "vendido")],
    CONFIG_PADRAO,
    { agora: D(12), pontosAnteriores: [ponto("31", "01", "disponivel")] }
  );
  ok(cruz.alertas.some((a) => a.tipo === "mapa_sem_marcacao"), "alerta mapa_sem_marcacao");
});

// 9) Lote já indisponível marcado de novo ----------------------------------------
teste("9. Marcar lote que já era vermelho na versão anterior gera alerta", () => {
  const r = processarMensagens([msg("m1", "Rafael Tavares", "Q33 L14 reservado para Gildo", D(10))]);
  const cruz = cruzarComMapa(r.marcacoes, [ponto("33", "14", "vendido")], CONFIG_PADRAO, {
    agora: D(11),
    pontosAnteriores: [ponto("33", "14", "vendido")],
  });
  ok(
    cruz.alertas.some((a) => a.tipo === "lote_indisponivel_marcado"),
    "alerta lote_indisponivel_marcado"
  );
  igual(r.marcacoes[0].estado, "aguardando_confirmacao", "vermelho antigo não confirma a marcação");
});

// 10) Reserva vencida -------------------------------------------------------------
teste("10. Reserva vencida vira 'a confirmar' e NÃO libera o lote", () => {
  const config = { ...CONFIG_PADRAO, reservaValidade: { modo: "horas" as const, valor: 24 } };
  const r = processarMensagens(
    [msg("m1", "Oracilio Corrêa", "Q12 L03 reservado para Luiza", D(10, 0, 15))],
    config
  );
  const cruz = cruzarComMapa(r.marcacoes, [ponto("12", "03", "disponivel")], config, {
    agora: D(10, 0, 17),
  });
  igual(r.marcacoes[0].estado, "vencida_a_confirmar", "estado vencida_a_confirmar");
  ok(cruz.alertas.some((a) => a.tipo === "reserva_vencida"), "alerta de reserva vencida");
  igual(
    cruz.estados.find((e) => e.chave === "12-3")?.corBolinha,
    "amarelo",
    "bolinha continua amarela — sistema não libera sozinho"
  );
});

// 11) Correção posterior -----------------------------------------------------------
teste("11. Correção do mesmo corretor substitui sem duplicidade falsa", () => {
  const r = processarMensagens([
    msg("m1", "Rafael Tavares", "Q15 L06 reservado para Carlos", D(10)),
    msg("m2", "Rafael Tavares", "Correção: é o Q15 L07 para o Carlos", D(10, 20)),
  ]);
  igual(r.marcacoes.length, 2, "histórico com as duas");
  igual(r.marcacoes[0].estado, "corrigida", "primeira vira corrigida");
  igual(r.ativas.length, 1, "só uma ativa");
  igual(r.ativas[0].chave, "15-7", "ativa é o lote corrigido");
  const cruz = cruzarComMapa(
    r.marcacoes,
    [ponto("15", "06", "disponivel"), ponto("15", "07", "disponivel")],
    CONFIG_PADRAO,
    { agora: D(11) }
  );
  ok(!cruz.alertas.some((a) => a.tipo === "duplicidade"), "sem duplicidade falsa");
});

// 12) Ranking (regra das 4h) ---------------------------------------------------------
teste("12. Ranking só conta confirmação no mapa dentro de 4h; duplicidade só resolvida", () => {
  const base = processarMensagens([
    msg("a", "Daniel Andrade", "Q15 L01 vendido para A", D(10)),
    msg("b", "Daniel Andrade", "Q15 L02 vendido para B", D(10)),
    msg("c", "Rafael Tavares", "Q15 L03 vendido para C", D(10)),
    msg("d", "Rafael Tavares", "Q15 L04 vendido para D", D(10)),
    msg("e", "Rafael Tavares", "Q15 L05 vendido para E", D(10)),
  ]);
  const [a, b, c, d, e] = base.marcacoes;
  const ranking = calcularRanking(
    [
      { marcacao: a, confirmadaEm: D(12) }, // 2h → conta
      { marcacao: b, confirmadaEm: D(15) }, // 5h → fora do prazo, não conta
      { marcacao: c, confirmadaEm: null }, // sem confirmação → não conta
      { marcacao: d, confirmadaEm: D(11), duplicidadePendente: true }, // pendente → não conta
      { marcacao: e, confirmadaEm: D(11), duplicidadePendente: true, vencedorDuplicidade: true }, // resolvida p/ ele → conta
    ],
    CONFIG_PADRAO
  );
  const daniel = ranking.find((l) => l.corretor === "Daniel Andrade");
  const rafael = ranking.find((l) => l.corretor === "Rafael Tavares");
  igual(daniel?.vendasConfirmadas, 1, "Daniel com 1 (a outra confirmou fora do prazo)");
  igual(rafael?.vendasConfirmadas, 1, "Rafael com 1 (só a duplicidade resolvida a favor dele)");
});

// 13) Deduplicação por ID --------------------------------------------------------------
teste("13. Mesma mensagem enviada 2x é processada 1x só", () => {
  const m = msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10));
  const r = processarMensagens([m, m]);
  igual(r.marcacoes.length, 1, "uma marcação");
  igual(r.ignoradasDuplicadas, 1, "uma ignorada como duplicada");
});

// 14) Leitor de mapa ---------------------------------------------------------------------
teste("14. Leitor de mapa: cor certa = confiança alta; cor estranha = conferência", () => {
  const azul = hexParaRgb("#2563eb");
  const vermelho = hexParaRgb("#dc2626");
  const cinza = { r: 128, g: 128, b: 128 };
  const centros: Record<string, { x: number; y: number; cor: typeof azul }> = {
    A: { x: 10, y: 10, cor: azul },
    B: { x: 50, y: 50, cor: vermelho },
    C: { x: 90, y: 90, cor: cinza },
  };
  const amostrar = (x: number, y: number) => {
    for (const c of Object.values(centros)) {
      if (Math.abs(x - c.x) <= 1 && Math.abs(y - c.y) <= 1) return c.cor;
    }
    return cinza;
  };
  const pontos: PontoOficial[] = [
    { quadra: "1", lote: "1", status: "disponivel", xPercent: 10, yPercent: 10 },
    { quadra: "1", lote: "2", status: "disponivel", xPercent: 50, yPercent: 50 },
    { quadra: "1", lote: "3", status: "disponivel", xPercent: 90, yPercent: 90 },
  ];
  const leitura = lerMapa(amostrar, pontos);
  igual(leitura[0].statusDetectado, "disponivel", "A detectado disponível");
  igual(leitura[0].confianca, "alta", "A confiança alta");
  igual(leitura[1].statusDetectado, "vendido", "B detectado vendido (primeiro status da cor vermelha)");
  igual(leitura[1].confianca, "alta", "B confiança alta");
  ok(leitura[2].precisaConferencia, "C vai para conferência");
  igual(leitura[2].statusFinal, "disponivel", "C mantém o status anterior");
  const mudancas = compararVersoes(pontos, leitura);
  igual(mudancas.length, 1, "só B mudou de status");
  igual(mudancas[0].chave, "1-2", "mudança é o lote B");
});

// 15) Validade "fim do dia" ------------------------------------------------------------------
teste("15. Reserva com validade 'fim do dia' vence às 23:59 do mesmo dia", () => {
  const expira = calcularExpiracao(D(10, 30), {
    reservaValidade: { modo: "fim_do_dia", valor: 0 },
    prazoConfirmacaoHoras: 4,
  });
  igual(expira.getDate(), 15, "mesmo dia");
  igual(expira.getHours(), 23, "hora 23");
  igual(expira.getMinutes(), 59, "minuto 59");
});

// 16) Janela 9×9: contagem de pixels por família de cor -------------------------
teste("16. Leitor: janela 9x9 conta pixels — maioria vermelha = V, verde = D", () => {
  const VERM = { r: 220, g: 38, b: 38 };
  const VERDE = { r: 34, g: 197, b: 94 };
  const BRANCO = { r: 255, g: 255, b: 255 };
  const amostrar = (x: number, y: number) => {
    if (Math.abs(x - 20) <= 2 && Math.abs(y - 50) <= 2) return VERM;
    if (Math.abs(x - 80) <= 2 && Math.abs(y - 50) <= 2) return VERDE;
    return BRANCO;
  };
  const pontos: PontoOficial[] = [
    { quadra: "1", lote: "1", status: "disponivel", xPercent: 20, yPercent: 50 },
    { quadra: "1", lote: "2", status: "disponivel", xPercent: 80, yPercent: 50 },
    { quadra: "1", lote: "3", status: "disponivel", xPercent: 22, yPercent: 50 },
  ];
  // Janela de 9px numa imagem de 900px → ±0,5% ao redor do centro.
  const leitura = lerMapa(amostrar, pontos, LEGENDA_PADRAO, {
    janelaPx: 9,
    larguraImagemPx: 900,
    alturaImagemPx: 900,
  });
  igual(leitura[0].contagem.total, 81, "grade 9×9 dentro da janela = 81 amostras");
  igual(leitura[0].contagem.vermelho, 81, "janela toda vermelha");
  igual(leitura[0].simbolo, "V", "maioria vermelha = V");
  igual(leitura[0].statusFinal, "vendido", "status vendido");
  igual(leitura[0].confianca, "alta", "janela unânime = confiança alta");
  igual(leitura[1].simbolo, "D", "maioria verde = D (verde é disponível na legenda)");
  igual(leitura[1].statusFinal, "disponivel", "status disponível pelo verde");
  // Ponto na borda da região vermelha: 5 de 9 colunas vermelhas (45/81) —
  // o vermelho vence a contagem, mas fraco: vai para conferência sem chutar.
  igual(leitura[2].contagem.vermelho, 45, "borda: 45 de 81 amostras vermelhas");
  igual(leitura[2].simbolo, "V", "vermelho ainda vence a contagem");
  ok(leitura[2].precisaConferencia, "maioria fraca vai para conferência");
  igual(leitura[2].statusFinal, "disponivel", "maioria fraca mantém o status anterior");
});

// 17) Lote "?" sem cor clara ------------------------------------------------------
teste("17. Leitor: lote sem cor clara vira '?' e vai para conferência", () => {
  const amostrar = () => ({ r: 240, g: 240, b: 240 }); // quase branco: sem cor clara
  const leitura = lerMapa(amostrar, [
    { quadra: "2", lote: "1", status: "disponivel", xPercent: 50, yPercent: 50 },
  ]);
  igual(leitura[0].simbolo, "?", "sem cor clara = ?");
  igual(leitura[0].statusDetectado, null, "nenhum status detectado");
  ok(leitura[0].precisaConferencia, "vai para a lista de conferência");
  igual(leitura[0].statusFinal, "disponivel", "mantém o status anterior — nunca adivinha");
});

// 18) Validação de total ------------------------------------------------------------
teste("18. Validação: total divergente (ou incerteza em massa) para a leitura", () => {
  const amostrar = () => ({ r: 220, g: 38, b: 38 });
  const pontos: PontoOficial[] = [0, 1, 2].map((i) => ({
    quadra: "13",
    lote: `0${i + 1}`,
    status: "disponivel",
    xPercent: 10 + i * 10,
    yPercent: 50,
  }));
  const leitura = lerMapa(amostrar, pontos);
  const v = validarLeituraMapa(leitura, 208); // Paes tem 208 — ler 3 é divergente
  igual(v.valida, false, "total lido ≠ total conhecido = leitura inválida");
  ok((v.motivo || "").includes("208"), "motivo cita o total esperado");
  const rel = gerarRelatorioCruzamentoMapa({
    leitura,
    cadastro: pontos,
    totalEsperadoMapa: 208,
  });
  igual(rel.mapaDivergente, true, "relatório sinaliza mapa divergente");
  igual(rel.marcarComoVendido.length, 0, "mapa divergente não propõe nada");

  // Mesmo com o total batendo, incerteza em massa = desenho diferente do conhecido.
  const leituraIncerta = lerMapa(() => ({ r: 200, g: 200, b: 200 }), pontos);
  const v2 = validarLeituraMapa(leituraIncerta, 3);
  igual(v2.valida, false, "maioria '?' também para a leitura");
});

// 19) SÓ AVISAR: mapa nunca rebaixa vendido ------------------------------------------
teste("19. Relatório: verde no mapa × vendido no cadastro cai em SÓ AVISAR", () => {
  const cadastro: PontoOficial[] = [
    { quadra: "13", lote: "11", status: "vendido", xPercent: 50, yPercent: 50 },
  ];
  const leitura = lerMapa(() => ({ r: 34, g: 197, b: 94 }), cadastro);
  igual(leitura[0].simbolo, "D", "o mapa lê disponível (verde)");
  const rel = gerarRelatorioCruzamentoMapa({ leitura, cadastro });
  igual(rel.soAvisar.length, 1, "um item em SÓ AVISAR");
  igual(rel.soAvisar[0].chave, "13-11", "é o lote vendido no cadastro");
  igual(rel.marcarComoVendido.length, 0, "nada para marcar como vendido");
  igual(rel.totais.vendidosDepois, 1, "vendidos NÃO diminuem — leitura de mapa nunca rebaixa vendido");
  igual(rel.totais.disponiveisDepois, 0, "disponíveis não aumentam pela cor do mapa");
});

// 20) Formatos novos de lote -----------------------------------------------------------
teste("20. Formatos 'Lote 4/5 Quadra 34' e '34-4' normalizam para Q34 L4/L5", () => {
  const c = classificarMensagem("Lote 4/5 Quadra 34 vendido para Ana");
  igual(c.quadra, "34", "quadra do formato Lote 4/5");
  igual(c.lotes.length, 2, "dois lotes extraídos");
  igual(c.lotes[0].lote, "4", "primeiro lote");
  igual(c.lotes[1].lote, "5", "segundo lote");
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Lote 4/5 Quadra 34 vendido para Ana", D(10)),
  ]);
  igual(r.marcacoes.length, 2, "uma marcação por lote citado");
  ok(r.marcacoes.some((m) => m.chave === "34-4"), "chave 34-4 criada");
  ok(r.marcacoes.some((m) => m.chave === "34-5"), "chave 34-5 criada");
  const c2 = classificarMensagem("34-4 vendido para Ana");
  igual(c2.quadra, "34", "quadra do formato QUADRA-LOTE solto");
  igual(c2.lote, "4", "lote do formato QUADRA-LOTE solto");
  igual(c2.tipo, "venda", "QUADRA-LOTE com verbo de venda classifica como venda");
});

// 21) Dedup por citação ------------------------------------------------------------------
teste("21. Resposta citando a mensagem da venda é a MESMA marcação", () => {
  const original = msg("m1", "Daniel Andrade", "Q16 L06 reservado para Cristiane", D(10));
  const resposta: MensagemEntrada = {
    ...msg("m2", "Rafael Tavares", "Q16 L06 reservado para Cristiane", D(10, 5)),
    citadaId: "m1",
  };
  const r = processarMensagens([original, resposta]);
  igual(r.marcacoes.length, 1, "só uma marcação — a resposta não conta de novo");
  igual(r.ignoradasPorCitacao, 1, "resposta contada como citação da mesma venda");
});

// 22) Mensagem apagada ---------------------------------------------------------------------
teste("22. Mensagem apagada/revogada é ignorada", () => {
  const apagada: MensagemEntrada = {
    ...msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10)),
    apagada: true,
  };
  const r = processarMensagens([apagada]);
  igual(r.marcacoes.length, 0, "nenhuma marcação criada");
  igual(r.ignoradasApagadas, 1, "contada como apagada");
});

// 23) Relatório completo: três listas + mapa mais novo prevalece ------------------------------
teste("23. Relatório: três listas montadas e marcação anterior ao mapa não sobrepõe o mapa", () => {
  const cadastro: PontoOficial[] = [
    { quadra: "34", lote: "4", status: "disponivel", xPercent: 10, yPercent: 50 },
    { quadra: "34", lote: "5", status: "vendido", xPercent: 30, yPercent: 50 },
    { quadra: "34", lote: "6", status: "disponivel", xPercent: 50, yPercent: 50 },
    { quadra: "34", lote: "7", status: "vendido", xPercent: 70, yPercent: 50 },
  ];
  const VERM = { r: 220, g: 38, b: 38 };
  const VERDE = { r: 34, g: 197, b: 94 };
  // Mapa novo: 34-4 e 34-5 vermelhos; 34-6 e 34-7 verdes.
  const leitura = lerMapa((x) => (x < 40 ? VERM : VERDE), cadastro);
  const mapaEm = D(12, 0, 16); // mapa mais recente: dia 16, 12h

  const r = processarMensagens([
    msg("a1", "Daniel Andrade", "Q34 L06 vendido para Ana", D(10, 0, 15)), // ANTES do mapa
    msg("a2", "Daniel Andrade", "Q34 L06 vendido para Ana", D(10, 0, 17)), // DEPOIS do mapa
    msg("a3", "Rafael Tavares", "Q99 L01 vendido para Bia", D(10, 0, 17)), // não existe no cadastro
  ]);
  const rel = gerarRelatorioCruzamentoMapa({
    leitura,
    cadastro,
    marcacoes: r.marcacoes,
    mapaMaisRecenteEm: mapaEm,
  });
  igual(rel.mapaDivergente, false, "leitura válida");
  ok(rel.marcarComoVendido.some((i) => i.chave === "34-4"), "34-4 vermelho no mapa → MARCAR COMO VENDIDO");
  ok(rel.marcarComoVendido.some((i) => i.chave === "34-6"), "34-6 citado DEPOIS do mapa → MARCAR COMO VENDIDO");
  igual(rel.marcarComoVendido.length, 2, "exatamente 2 para marcar");
  ok(rel.jaEstavaVendido.some((i) => i.chave === "34-5"), "34-5 vermelho e já vendido → JÁ ESTAVA VENDIDO");
  ok(rel.soAvisar.some((i) => i.chave === "34-7"), "34-7 verde no mapa mas vendido → SÓ AVISAR");
  ok(rel.naoExistemNoCadastro.some((i) => i.chave === "99-1"), "99-1 citado não existe no cadastro");
  igual(rel.marcacoesAntigasIgnoradas, 1, "a marcação anterior ao mapa ficou só no histórico");
  igual(rel.totais.disponiveisAntes, 2, "antes: 2 disponíveis");
  igual(rel.totais.vendidosAntes, 2, "antes: 2 vendidos");
  igual(rel.totais.disponiveisDepois, 0, "depois: 0 disponíveis");
  igual(rel.totais.vendidosDepois, 4, "depois: 4 vendidos");
  ok(
    rel.texto.trimEnd().endsWith("Posso mandar gravar? Aguardo seu ok."),
    "texto termina pedindo o OK do Rafael"
  );

  // Só a marcação ANTIGA (sem a posterior): o mapa mais novo prevalece.
  const rAntiga = processarMensagens([
    msg("a1", "Daniel Andrade", "Q34 L06 vendido para Ana", D(10, 0, 15)),
  ]);
  const relAntiga = gerarRelatorioCruzamentoMapa({
    leitura,
    cadastro,
    marcacoes: rAntiga.marcacoes,
    mapaMaisRecenteEm: mapaEm,
  });
  ok(
    !relAntiga.marcarComoVendido.some((i) => i.chave === "34-6"),
    "marcação anterior ao mapa NÃO sobrepõe o mapa (34-6 fora da lista)"
  );
});

// 24) LOTE LIVRE: mapa novo + prazo vencido + lote não vermelho ----------------
teste("24. Lote livre: mapa novo chegou, prazo passou e o lote não ficou vermelho", () => {
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10)),
  ]);
  const pontos = [ponto("15", "06", "disponivel")];
  const cruz = cruzarComMapa(r.marcacoes, pontos, CONFIG_PADRAO, {
    agora: D(16),
    ultimaVersaoMapaEm: D(15, 30),
  });
  const alerta = cruz.alertas.find((a) => a.tipo === "lote_livre");
  ok(!!alerta, "alerta LOTE LIVRE gerado");
  ok(alerta!.resumo.includes("Daniel Andrade"), "resumo cita quem marcou");
  ok(alerta!.resumo.includes("não se confirmou"), "resumo diz que não se confirmou");
  ok(alerta!.resumo.includes("livre de novo"), "resumo diz que o lote está livre de novo");
  igual(cruz.marcacoes[0].estado, "lote_livre", "marcação saiu do aguardando");
  igual(cruz.marcacoes[0].confirmadaEm, null, "não conta como confirmada (ranking)");
  const estado = cruz.estados.find((e) => e.chave === "15-6");
  igual(estado!.corBolinha, "azul", "bolinha volta a azul (disponível)");
  igual(estado!.marcacoesAtivas.length, 0, "nenhuma marcação vigente no lote");
  ok(
    !cruz.alertas.some((a) => a.tipo === "venda_sem_confirmacao_mapa"),
    "sem alerta duplicado de venda sem confirmação para o mesmo caso"
  );
  const aval = avaliarLoteLivre({
    marcacao: { ...r.marcacoes[0], estado: "aguardando_confirmacao" },
    mapaNovoEm: D(15, 30),
    statusNoMapaNovo: "disponivel",
    config: CONFIG_PADRAO,
    agora: D(16),
  });
  ok(aval.loteLivre, "avaliarLoteLivre confirma o caso diretamente");
  igual(aval.base, "mapa_novo", "base do alerta: mapa novo sem confirmação");
});

// 25) LOTE LIVRE (b): lote ficou vermelho dentro do prazo → confirma -----------
teste("25. Lote livre NÃO dispara quando o mapa novo confirma (vermelho) no prazo", () => {
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10)),
  ]);
  const cruz = cruzarComMapa(r.marcacoes, [ponto("15", "06", "indisponivel")], CONFIG_PADRAO, {
    agora: D(12, 30),
    ultimaVersaoMapaEm: D(12),
    pontosAnteriores: [ponto("15", "06", "disponivel")],
  });
  ok(!cruz.alertas.some((a) => a.tipo === "lote_livre"), "sem alerta de lote livre");
  igual(cruz.marcacoes[0].estado, "confirmada", "marcação confirmada pelo mapa");
  ok(cruz.marcacoes[0].confirmadaEm !== null, "confirmadaEm carimbado");
  const estado = cruz.estados.find((e) => e.chave === "15-6");
  igual(estado!.corBolinha, "vermelho", "bolinha vermelha (confirmado)");
});

// 26) LOTE LIVRE (c): nenhum mapa novo + prazo vencido + lote livre → ALERTA ---
// (Regra ampliada em 19/12/2026: o cenário sem mapa novo TAMBÉM libera,
// com a narrativa diferenciada da base "sem_mapa_novo".)
teste("26. Lote livre dispara SEM mapa novo quando o prazo vence e o lote segue livre", () => {
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10)),
  ]);
  const cruz = cruzarComMapa(r.marcacoes, [ponto("15", "06", "disponivel")], CONFIG_PADRAO, {
    agora: D(20), // 10h depois: o prazo de 4h já venceu faz tempo
  });
  const alerta = cruz.alertas.find((a) => a.tipo === "lote_livre");
  ok(!!alerta, "sem mapa novo + prazo vencido + lote livre = alerta LOTE LIVRE");
  ok(alerta!.resumo.includes("Nenhum mapa novo"), "narrativa diferencia a base: nenhum mapa novo");
  ok(alerta!.resumo.includes("segue livre"), "narrativa diz que o lote segue livre");
  igual(cruz.marcacoes[0].estado, "lote_livre", "marcação liberada");
  const estado = cruz.estados.find((e) => e.chave === "15-6");
  igual(estado!.corBolinha, "azul", "bolinha volta a azul");
  const aval = avaliarLoteLivre({
    marcacao: { ...r.marcacoes[0], estado: "aguardando_confirmacao" },
    mapaNovoEm: null,
    statusNoMapaNovo: "disponivel",
    config: CONFIG_PADRAO,
    agora: D(20),
  });
  ok(aval.loteLivre, "avaliarLoteLivre confirma o cenário (b)");
  igual(aval.base, "sem_mapa_novo", "base do alerta: sem mapa novo");
});

// 28) LOTE LIVRE (c2): nenhum mapa novo + prazo AINDA correndo → sem alerta ----
teste("28. Lote livre NÃO dispara sem mapa novo enquanto o prazo não vence", () => {
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10)),
  ]);
  const cruz = cruzarComMapa(r.marcacoes, [ponto("15", "06", "disponivel")], CONFIG_PADRAO, {
    agora: D(12), // 2h depois: prazo de 4h ainda correndo (tempo do cronômetro)
  });
  ok(!cruz.alertas.some((a) => a.tipo === "lote_livre"), "prazo correndo, sem alerta");
  igual(cruz.marcacoes[0].estado, "aguardando_confirmacao", "segue aguardando confirmação");
  const estado = cruz.estados.find((e) => e.chave === "15-6");
  igual(estado!.corBolinha, "amarelo", "bolinha segue amarela");
  const aval = avaliarLoteLivre({
    marcacao: r.marcacoes[0],
    mapaNovoEm: null,
    statusNoMapaNovo: "disponivel",
    config: CONFIG_PADRAO,
    agora: D(12),
  });
  ok(!aval.loteLivre && aval.motivo.includes("prazo"), "motivo: prazo ainda não venceu");
});

// 27) LOTE LIVRE (d): mapa novo chegou, mas o prazo ainda não venceu -----------
teste("27. Lote livre NÃO dispara enquanto o prazo de confirmação não vence", () => {
  const r = processarMensagens([
    msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10)),
  ]);
  const cruz = cruzarComMapa(r.marcacoes, [ponto("15", "06", "disponivel")], CONFIG_PADRAO, {
    agora: D(12), // 2h depois: prazo de 4h ainda correndo
    ultimaVersaoMapaEm: D(11),
  });
  ok(!cruz.alertas.some((a) => a.tipo === "lote_livre"), "prazo correndo, sem alerta");
  igual(cruz.marcacoes[0].estado, "aguardando_confirmacao", "segue aguardando confirmação");
  const estado = cruz.estados.find((e) => e.chave === "15-6");
  igual(estado!.corBolinha, "amarelo", "bolinha segue amarela");
  const aval = avaliarLoteLivre({
    marcacao: r.marcacoes[0],
    mapaNovoEm: D(11),
    statusNoMapaNovo: "disponivel",
    config: CONFIG_PADRAO,
    agora: D(12),
  });
  ok(!aval.loteLivre && aval.motivo.includes("prazo"), "motivo: prazo ainda não venceu");
});

// ── GRUPO MULTI-EMPREENDIMENTOS (22/12/2026) ────────────────────────────────
const NOMES_EMP = [
  "PAES DE CARVALHO",
  "MARARU VILLE",
  "MARARU VILLE 2",
  "BELA VISTA DO MARARU",
  "JARDIM CIPOAL",
  "VITORIA REGIA",
];
const CTX_MULTI = {
  modo: "multi" as const,
  empreendimentosConhecidos: NOMES_EMP,
};

// 29) MULTI (k): mensagem nomeia o empreendimento → marcação no mapa certo
teste("29. Multi: mensagem com o nome marca no empreendimento identificado", () => {
  const r = processarMensagens(
    [msg("k1", "Daniel Andrade", "Paes de Carvalho Q16 L06 vendido para Cristiane", D(10))],
    CONFIG_PADRAO,
    CTX_MULTI
  );
  igual(r.marcacoes.length, 1, "uma marcação criada");
  igual(r.marcacoes[0].empreendimento, "PAES DE CARVALHO", "empreendimento identificado");
  igual(r.marcacoes[0].chave, "16-6", "lote certo");
  igual(r.revisao.length, 0, "nada na revisão");
});

// 30) MULTI (k2): abreviação com erro de digitação ("pais") identifica o Paes
teste("30. Multi: 'pais' (erro de digitação) identifica o Paes de Carvalho", () => {
  const ident = identificarEmpreendimentoNoTexto("pais q33 l14 vendido", NOMES_EMP);
  ok(ident !== null && "nome" in ident, "identificou");
  igual(ident && "nome" in ident ? ident.nome : "", "PAES DE CARVALHO", "virou Paes de Carvalho");
  const r = processarMensagens(
    [msg("k2", "Rafael Sousa", "Pais Q33 L14 vendido para Marcos", D(11))],
    CONFIG_PADRAO,
    CTX_MULTI
  );
  igual(r.marcacoes.length, 1, "marcação criada pela abreviação");
  igual(r.marcacoes[0].empreendimento, "PAES DE CARVALHO", "empreendimento certo");
});

// 31) MULTI (l): mensagem com lote e SEM nome → nada marcado + item na revisão
teste("31. Multi: sem nome do empreendimento, nada marca e vai pra revisão", () => {
  const r = processarMensagens(
    [msg("l1", "Max Igor", "Q10 L05 vendido para Cliente", D(12))],
    CONFIG_PADRAO,
    CTX_MULTI
  );
  igual(r.marcacoes.length, 0, "nenhuma marcação");
  igual(r.revisao.length, 1, "um item na revisão");
  igual(r.revisao[0].motivo, "sem_empreendimento_identificado", "motivo certo");
  igual(r.revisao[0].textoOriginal, "Q10 L05 vendido para Cliente", "texto original guardado");
  igual(r.revisao[0].remetenteNome, "Max Igor", "remetente guardado");
});

// 32) MULTI (l2): dois empreendimentos citados → ambíguo, revisão, sem chutar
teste("32. Multi: dois empreendimentos na mensagem é ambíguo e vai pra revisão", () => {
  const r = processarMensagens(
    [msg("l2", "Kari", "Paes de Carvalho e Jardim Cipoal Q01 L01 vendido", D(13))],
    CONFIG_PADRAO,
    CTX_MULTI
  );
  igual(r.marcacoes.length, 0, "nenhuma marcação");
  igual(r.revisao.length, 1, "um item na revisão");
  igual(r.revisao[0].motivo, "empreendimento_ambiguo", "motivo ambíguo");
  ok(
    (r.revisao[0].candidatos || []).includes("PAES DE CARVALHO") &&
      (r.revisao[0].candidatos || []).includes("JARDIM CIPOAL"),
    "candidatos listados"
  );
});

// 33) MULTI: nome mais específico vence ("Mararu Ville 2" sobre "Mararu Ville")
teste("33. Multi: 'Mararu Ville 2' identifica a 2ª etapa, não a 1ª", () => {
  const r = processarMensagens(
    [msg("k3", "Daniel Andrade", "Mararu Ville 2 Q05 L10 vendido", D(14))],
    CONFIG_PADRAO,
    CTX_MULTI
  );
  igual(r.marcacoes.length, 1, "uma marcação");
  igual(r.marcacoes[0].empreendimento, "MARARU VILLE 2", "etapa certa");
  igual(r.revisao.length, 0, "nada na revisão");
});

// 34) ÚNICO (m): grupo de um empreendimento só NÃO exige nome na mensagem
teste("34. Único: sem nome na mensagem, marca como sempre (vínculo do grupo)", () => {
  const r = processarMensagens(
    [msg("m1", "Daniel Andrade", "Q15 L06 reservado para Carlos", D(10))],
    CONFIG_PADRAO,
    { modo: "unico", empreendimento: "PAES DE CARVALHO" }
  );
  igual(r.marcacoes.length, 1, "marcação criada sem nome na mensagem");
  igual(r.marcacoes[0].empreendimento, "PAES DE CARVALHO", "etiqueta do vínculo");
  igual(r.revisao.length, 0, "revisão vazia no modo único");
});

// ── Resumo ────────────────────────────────────────────────────────────────────────
console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
