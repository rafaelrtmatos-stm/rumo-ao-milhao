// ─────────────────────────────────────────────────────────────────────────────
// Testes do protocolo de calibração da leitura de mapas.
// Rodar com:  npx tsx src/monitoramento/calibracaoMapa.test.ts
// Cobre: perfis de legenda por empreendimento (verde × azul), checagem de
// ponto na área da legenda, ligação de bolinhas vetoriais ao lote mais
// próximo, marcas da imagem de conferência e a comparação com gabarito
// (causas prováveis). Não toca em rede, banco nem arquivos reais.
// ─────────────────────────────────────────────────────────────────────────────

import { chaveLote, type PontoOficial } from "./motor.js";
import type { LeituraLote } from "./leitorMapa.js";
import {
  checarPontosNaLegenda,
  compararComGabarito,
  gerarMarcasConferencia,
  legendaDoPerfil,
  ligarBolinhasAosLotes,
  montarPerfilCalibracao,
  perfilLegendaPara,
  type BolinhaVetorial,
} from "./calibracaoMapa.js";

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

const ponto = (
  quadra: string,
  lote: string,
  status: string,
  x = 50,
  y = 50
): PontoOficial => ({ quadra, lote, status, xPercent: x, yPercent: y });

const leitura = (
  quadra: string,
  lote: string,
  statusDetectado: string | null,
  simbolo: "V" | "D" | "?",
  contagem = { vermelho: 0, verdeAzul: 0, amarelo: 0, indefinidos: 81, total: 81 }
): LeituraLote => ({
  chave: chaveLote(quadra, lote),
  quadra,
  lote,
  statusDetectado,
  statusFinal: statusDetectado ?? "disponivel",
  simbolo,
  contagem,
  confianca: simbolo === "?" ? "baixa" : "alta",
  precisaConferencia: simbolo === "?",
  corMedia: { r: 0, g: 0, b: 0 },
  distanciaMedia: 0,
});

// 1) Perfil do Mararu: disponível é AZUL --------------------------------------
teste("1. Perfil do Mararu Ville 2 usa AZUL como disponível", () => {
  const perfil = perfilLegendaPara("MARARU VILLE 2");
  igual(perfil.corDisponivel, "azul", "Mararu = azul");
  const legenda = legendaDoPerfil(perfil);
  const disp = legenda.find((i) => i.status === "disponivel");
  igual(disp?.hex, "#2563eb", "hex de disponível do Mararu é o azul");
});

// 2) Perfil do Vitória Régia: AZUL --------------------------------------------
teste("2. Perfil do Vitória Régia usa AZUL como disponível", () => {
  igual(perfilLegendaPara("Vitória Régia").corDisponivel, "azul", "VR = azul");
});

// 3) Padrão (sem perfil): VERDE ------------------------------------------------
teste("3. Empreendimento sem perfil cai no padrão VERDE", () => {
  const perfil = perfilLegendaPara("Jardim Alenquer");
  igual(perfil.corDisponivel, "verde", "padrão = verde");
  igual(perfil.hexDisponivel, "#22c55e", "hex verde padrão");
});

// 4) Ponto na área da legenda é detectado --------------------------------------
teste("4. Checagem aponta ponto oficial dentro da área da legenda", () => {
  const pontos = [ponto("1", "1", "disponivel", 50, 50), ponto("1", "2", "disponivel", 95, 95)];
  const r = checarPontosNaLegenda(pontos, [
    { rotulo: "legenda", xMinPercent: 90, xMaxPercent: 100, yMinPercent: 90, yMaxPercent: 100 },
  ]);
  ok(!r.ok, "checagem deve falhar com ponto na legenda");
  igual(r.pontosNaLegenda.length, 1, "um ponto na legenda");
  igual(r.pontosNaLegenda[0].chave, "1-2", "é o lote 1-2");
});

// 5) Nenhum ponto na legenda → ok ----------------------------------------------
teste("5. Checagem passa quando nenhum ponto está na legenda", () => {
  const pontos = [ponto("1", "1", "disponivel", 50, 50)];
  const r = checarPontosNaLegenda(pontos, [
    { rotulo: "legenda", xMinPercent: 90, xMaxPercent: 100, yMinPercent: 0, yMaxPercent: 10 },
  ]);
  ok(r.ok, "sem ponto na legenda = ok");
});

// 6) Bolinha vetorial liga no lote mais próximo; quadrado da legenda fica fora -
teste("6. Ligação vetorial: bolinha perto liga; a da legenda fica sem lote", () => {
  const perfil = perfilLegendaPara("MARARU VILLE 2");
  const pontos = [ponto("16", "6", "disponivel", 40, 40), ponto("16", "7", "disponivel", 60, 40)];
  const bolinhas: BolinhaVetorial[] = [
    { xPercent: 40.4, yPercent: 39.8, hex: "#dc2626" },
    { xPercent: 97, yPercent: 97, hex: "#2563eb" }, // quadrado da legenda
  ];
  const { ligacoes, semLote } = ligarBolinhasAosLotes(bolinhas, pontos, perfil);
  igual(ligacoes.length, 1, "uma ligação");
  igual(ligacoes[0].chave, "16-6", "ligou no lote 16-6");
  igual(ligacoes[0].statusDetectado, "vendido", "vermelho = vendido");
  igual(semLote.length, 1, "quadrado da legenda sem lote");
});

// 7) Marcas de conferência saem nas coordenadas oficiais -----------------------
teste("7. Marcas de conferência carregam V/D/? nas coordenadas dos lotes", () => {
  const pontos = [ponto("1", "1", "disponivel", 10, 20), ponto("1", "2", "vendido", 30, 40)];
  const marcas = gerarMarcasConferencia(
    [leitura("1", "1", "disponivel", "D"), leitura("1", "2", null, "?")],
    pontos
  );
  igual(marcas.length, 2, "duas marcas");
  igual(marcas[0].simbolo, "D", "primeira marca D");
  igual(marcas[0].xPercent, 10, "x da coordenada oficial");
  igual(marcas[1].simbolo, "?", "segunda marca ?");
});

// 8) Calibração: acerto, erro forte, erro de borda e "?" separados -------------
teste("8. Comparação com gabarito classifica acertos, erros e incertos", () => {
  const gabarito = new Map<string, string>([
    ["1-1", "disponivel"],
    ["1-2", "vendido"],
    ["1-3", "disponivel"],
    ["1-4", "vendido"],
  ]);
  const leituras: LeituraLote[] = [
    leitura("1", "1", "disponivel", "D", { vermelho: 0, verdeAzul: 81, amarelo: 0, indefinidos: 0, total: 81 }), // acerto
    leitura("1", "2", "disponivel", "D", { vermelho: 0, verdeAzul: 81, amarelo: 0, indefinidos: 0, total: 81 }), // erro forte (era vendido)
    leitura("1", "3", "vendido", "V", { vermelho: 45, verdeAzul: 36, amarelo: 0, indefinidos: 0, total: 81 }), // erro de borda (era disponível)
    leitura("1", "4", null, "?"), // incerto
  ];
  const r = compararComGabarito(leituras, gabarito);
  igual(r.total, 4, "total 4");
  igual(r.acertos, 1, "um acerto");
  igual(r.erros.length, 2, "dois erros");
  igual(r.incertos.length, 1, "um incerto");
  igual(r.erros[0].causaProvavel, "cor-contraria-forte", "erro forte classificado");
  igual(r.erros[1].causaProvavel, "janela-borda-ou-vizinho", "erro de borda classificado");
  igual(r.incertos[0].causaProvavel, "sem-cor-clara", "incerto classificado");
});

// 9) indisponivel no gabarito conta como lado vendido --------------------------
teste("9. Gabarito 'indisponivel' acerta com leitura 'vendido'", () => {
  const gabarito = new Map<string, string>([["5-1", "indisponivel"]]);
  const r = compararComGabarito(
    [leitura("5", "1", "vendido", "V", { vermelho: 81, verdeAzul: 0, amarelo: 0, indefinidos: 0, total: 81 })],
    gabarito
  );
  igual(r.acertos, 1, "indisponivel × vendido = acerto");
});

// 10) Perfil de calibração monta o objeto salvável -----------------------------
teste("10. montarPerfilCalibracao gera o perfil com legenda e resultado", () => {
  const perfil = montarPerfilCalibracao({
    empreendimento: "Mararu Ville 2",
    fonteMapa: "imagem-base + gabarito do cadastro",
    dimensoesImagemPx: { largura: 1801, altura: 2199 },
    perfilLegenda: perfilLegendaPara("MARARU VILLE 2"),
    janelaPx: 9,
    folgaCanais: 60,
    raioBolinhaPintadaPx: 4,
    totalEsperado: 421,
    resultado: { total: 421, acertos: 421, erros: [], incertos: [], taxaAcerto: 1 },
    iteracoes: ["iteração 1: janela 9, raio 4"],
  });
  igual(perfil.legenda.corDisponivel, "azul", "perfil salva cor azul");
  igual(perfil.resultado.acertos, 421, "perfil salva acertos");
  igual(perfil.parametros.janelaPx, 9, "perfil salva janela");
});

// ── Resumo ────────────────────────────────────────────────────────────────────
console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
