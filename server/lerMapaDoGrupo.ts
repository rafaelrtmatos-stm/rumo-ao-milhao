// ============================================================
// LEITURA DO PDF DO GRUPO, EM QUALQUER POSIÇÃO (31/12/2026: "mesmo
// cortado, tem que ler de acordo com o que vem no grupo. Mesmo girado").
//
//   · compara com o mapa ORIGINAL, mesmo que o do sistema esteja cortado;
//   · tenta o PDF nas 4 posições. Loteamento com quadras iguais encaixa em
//     mais de uma, então quem decide é a cor: a posição certa repete as
//     vendas que o sistema já tem. Na dúvida, nada é lido.
// ============================================================
import { lerPeloDesenho, lerPeloEncaixe, lerPeloGabarito, quadrasComNumeracaoSuspeita, type Bolinha, type ResultadoLeitura } from "./mapaBolinhas.js";
import { gabaritosDoMapa, pontosParaEncaixe } from "./gabaritosMapa.js";
import { chaveLote, statusEhVermelho } from "../src/monitoramento/motor.js";
import { cadastroParaLeitura } from "../src/lib/bolinhaMapa.js";

export type Giro = 0 | 90 | 180 | 270;
export interface LeituraDoGrupo { lido: ResultadoLeitura; /** altura/largura da posição em que foi lido */ proporcao: number; giro: Giro }

/** Gira no sentido horário. */
export const girarPonto = <T extends { x: number; y: number }>(p: T, g: Giro): T =>
  g === 90 ? { ...p, x: 1 - p.y, y: p.x } : g === 180 ? { ...p, x: 1 - p.x, y: 1 - p.y } : g === 270 ? { ...p, x: p.y, y: 1 - p.x } : p;

const vermelho = (s: unknown) => statusEhVermelho(s as any);

export function lerMapaDoGrupo(empId: string, dev: any, bolinhas: Bolinha[], proporcao: number): LeituraDoGrupo {
  const cad = cadastroParaLeitura(dev);
  const antes = new Map<string, boolean>(cad.pontos.map((p: any) => [chaveLote(p?.quadra, p?.lote), vermelho(p?.status)]));
  const pontos = pontosParaEncaixe(empId, cad.pontos.map((p: any) => ({
    quadra: String(p?.quadra ?? ""),
    lote: String(p?.lote ?? ""),
    // Bolinha que saiu de cima do número: vale o lugar de antes.
    ...(p?.leitura && p.leitura.px === p.xPercent && p.leitura.py === p.yPercent
      ? { x: Number(p.leitura.x) / 100, y: Number(p.leitura.y) / 100 }
      : { x: Number(p?.xPercent) / 100, y: Number(p?.yPercent) / 100 }),
  })));
  const gabaritos = gabaritosDoMapa(empId);

  /** Vendido no sistema que aparece livre, e o total de cores diferentes. */
  const cores = (r: ResultadoLeitura) => {
    let vendidos = 0, livres = 0, dif = 0;
    for (const l of r.ok ? r.lotes : []) {
      const a = antes.get(chaveLote(l.quadra, l.lote)), v = vermelho(l.cor);
      if (a === undefined) continue;
      if (a) vendidos++;
      if (a && !v) livres++;
      if (a !== v) dif++;
    }
    // TRAVA DAS CORES: vendido não volta a livre em massa.
    return { livres, dif, batem: livres <= Math.max(5, vendidos * 0.12) };
  };
  const seguros = (r: ResultadoLeitura, prop: number) => {
    if (!r.ok) return 0;
    const presas = new Set(quadrasComNumeracaoSuspeita(r, r.incertos, prop));
    return r.lotes.filter((l) => !presas.has(l.quadra)).length;
  };
  const naPosicao = (giro: Giro) => {
    const b = bolinhas.map((x) => girarPonto(x, giro)), prop = giro % 180 ? 1 / proporcao : proporcao;
    const t = gabaritos.map((g) => lerPeloGabarito(b, g, prop));
    const lido = t.length ? t.filter((x) => x.ok).sort((x, y) => y.lotes.length - x.lotes.length)[0] || t[0] : lerPeloEncaixe(b, pontos, prop);
    return { lido, proporcao: prop, giro, ...cores(lido) };
  };

  const direto = naPosicao(0);
  let r: LeituraDoGrupo & { dif: number } = direto;
  const viradas = ([90, 180, 270] as const).map(naPosicao).filter((v) => v.lido.ok && v.batem).sort((a, b) => a.dif - b.dif);
  const folga = (melhor: { dif: number }, outro?: { dif: number }) => !outro || outro.dif >= melhor.dif * 3 + 4;
  const duvida = (motivo: string) => ({ ...direto, lido: { ...direto.lido, ok: false, lotes: [], lugares: [], semDono: [], motivo } });
  if (viradas.length) {
    const v = viradas[0];
    if (direto.lido.ok ? v.dif < direto.dif : true) {
      if (folga(v, viradas[1]) && (!direto.lido.ok || folga(v, direto))) r = v;
      else return duvida("o mapa encaixa em mais de uma posição (pode estar girado) e as cores não deixam certeza de qual é a certa. Nada foi mudado.");
    }
  }

  // MESMO MAPA, OUTRO DESENHO: a leitura de sempre falhou ou deixou mais de
  // 1 em 10 lotes de fora. Vale a que ler mais, se as cores baterem.
  if (!r.lido.ok || seguros(r.lido, r.proporcao) < r.lido.universo.length * 0.9) {
    const outro = lerPeloDesenho(bolinhas, pontos, proporcao, cad.proporcao || proporcao), c = cores(outro);
    if (outro.ok && c.batem && seguros(outro, proporcao) > seguros(r.lido, r.proporcao)) return { lido: outro, proporcao, giro: 0 };
    if (!r.lido.ok && outro.ok && !c.batem) return duvida(`o desenho mudou e as cores não batem: ${c.livres} lotes vendidos no sistema aparecem livres neste PDF. Nada foi mudado.`);
  }

  // MAPA COMPLETO × CADASTRO DE UMA ETAPA (01/01/2027, fato do
  // negócio dito pelo Rafael): nada leu — nem gabarito, nem
  // encaixe de sempre, nem outro desenho. O PDF do grupo traz o
  // empreendimento INTEIRO (todas as etapas) e o cadastro é de
  // uma etapa só: o encaixe ancorado nas vendas procura o
  // subconjunto DESTA etapa no desenho inteiro e lê o que é
  // dela; o resto do PDF fica de fora. Só entra como último
  // recurso, sem competir com gabarito nem com a arbitragem de
  // giro (que já tiveram a vez deles acima).
  if (!r.lido.ok) {
    const encaixe = lerPeloEncaixe(bolinhas, pontos, proporcao, {
      proporcaoCadastro: cad.proporcao || proporcao,
      // Na MESMA forma de chave que o encaixe monta por dentro
      // ("quadra-lote" cru do cadastro, sem normalizar zero).
      // `pontos` segue a ordem de `cad.pontos` (pontosParaEncaixe
      // só troca a posição), então o status vem pelo índice.
      vendidas: new Set(
        pontos.filter((p: any) => antes.get(chaveLote(p.quadra, p.lote))).map((p: any) => `${p.quadra}-${p.lote}`)
      ),
      disponiveis: new Set(
        pontos
          .filter((_: any, i: number) => String(cad.pontos[i]?.status ?? "") === "disponivel")
          .map((p: any) => `${p.quadra}-${p.lote}`)
      ),
    });
    if (encaixe.ok) return { lido: encaixe, proporcao, giro: 0 };
    // Sem gabarito, o motivo que vale é o desta tentativa (é o
    // encaixe mais forte e fala em cobertura do cadastro); com
    // gabarito, fica o motivo dele, como sempre foi.
    if (!gabaritos.length) return { lido: encaixe, proporcao, giro: 0 };
  }
  return { lido: r.lido, proporcao: r.proporcao, giro: r.giro };
}
