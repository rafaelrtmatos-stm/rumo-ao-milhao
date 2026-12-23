// ============================================================
// PLANOS / CONDIÇÕES DE PAGAMENTO DO EMPREENDIMENTO
// (movido de src/App.tsx em 22/12/2026 — rodada de unificação:
// o Cadastro por Conversa e o Cadastro Colado precisam
// resolver os planos SEM importar o App inteiro; o App importa
// daqui e reexporta pros usos atuais, sem mudar comportamento).
//
// REAJUSTE PELO PLANO (esclarecimento do Rafael, 22/12/2026
// 10:41): empreendimentos cujas condições cadastradas têm
// VÁRIOS planos com totais DIFERENTES (ex.: 36, 120 e 180
// parcelas) funcionam PELO PLANO — o valor total vem do plano
// escolhido, não é exigido do usuário. A regra dispara pelo
// FORMATO DOS DADOS (≥2 planos com totais distintos nas
// condições cadastradas), nunca por nome de empreendimento.
//
// CORREÇÃO 22/12/2026 (defeito ao vivo, print das 13:19): nos
// registros reais do Mararu Ville, Mararu Ville 2 e Bela Vista
// do Mararu, `precosRegras` são regras de PINTURA por cor (com
// campo `cor` e script = lista de lotes), NÃO planos — e as
// duas regras têm parcelas=180. A extração as colapsava num
// "plano" só e a resolução nunca caía pras tabelas: a conversa
// exigia o valor total. Agora: regra com `cor` fica fora da
// extração, e conjunto do registro que não dispara a regra
// cede lugar à tabela conhecida do empreendimento.
// ============================================================

export interface PlanoEmpreendimento {
  meses: number;
  valorParcela: number;
  total: number;
  entrada: number;
  descricao?: string;
}

export interface TabelaEmpreendimento {
  tipo: 'bela_vista' | 'mararu_ville';
  nomeExibicao: string;
  lotePadrao: string;
  valorBase: number;
  entradaPadrao: number;
  dimensoes: {
    frente: string;
    fundos: string;
    lateralDir: string;
    lateralEsq: string;
    areaTotal: string;
  };
  planos: Record<number, PlanoEmpreendimento>;
  planosLista: PlanoEmpreendimento[];
}

export const TABELAS_EMPREENDIMENTOS: Record<string, TabelaEmpreendimento> = {
  bela_vista: {
    tipo: 'bela_vista',
    nomeExibicao: 'Bela Vista do Mararu',
    lotePadrao: '10m × 30m',
    valorBase: 35600,
    entradaPadrao: 600,
    dimensoes: {
      frente: '10',
      fundos: '10',
      lateralDir: '30',
      lateralEsq: '30',
      areaTotal: '300',
    },
    planos: {
      36: { meses: 36, valorParcela: 972.25, total: 35601.00, entrada: 600, descricao: '36 Meses' },
      120: { meses: 120, valorParcela: 291.68, total: 46134.10, entrada: 600, descricao: '120 Meses' },
      180: { meses: 180, valorParcela: 194.45, total: 58636.06, entrada: 600, descricao: '180 Meses' },
    },
    planosLista: [
      { meses: 36, valorParcela: 972.25, total: 35601.00, entrada: 600, descricao: '36 Meses' },
      { meses: 120, valorParcela: 291.68, total: 46134.10, entrada: 600, descricao: '120 Meses' },
      { meses: 180, valorParcela: 194.45, total: 58636.06, entrada: 600, descricao: '180 Meses' },
    ],
  },
  mararu_ville: {
    tipo: 'mararu_ville',
    nomeExibicao: 'Mararu Ville',
    lotePadrao: '10m × 20m',
    valorBase: 46600,
    entradaPadrao: 600,
    dimensoes: {
      frente: '10',
      fundos: '10',
      lateralDir: '20',
      lateralEsq: '20',
      areaTotal: '200',
    },
    planos: {
      36: { meses: 36, valorParcela: 1277.78, total: 46600.00, entrada: 600, descricao: '36 Meses' },
      120: { meses: 120, valorParcela: 383.33, total: 65383.20, entrada: 600, descricao: '120 Meses' },
      180: { meses: 180, valorParcela: 255.56, total: 83590.44, entrada: 600, descricao: '180 Meses' },
    },
    planosLista: [
      { meses: 36, valorParcela: 1277.78, total: 46600.00, entrada: 600, descricao: '36 Meses' },
      { meses: 120, valorParcela: 383.33, total: 65383.20, entrada: 600, descricao: '120 Meses' },
      { meses: 180, valorParcela: 255.56, total: 83590.44, entrada: 600, descricao: '180 Meses' },
    ],
  },
};

export function getTabelaPlanosEmpreendimento(nome?: string): TabelaEmpreendimento | null {
  if (!nome) return null;
  const n = String(nome).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  
  if (n.includes("bela vista")) {
    return TABELAS_EMPREENDIMENTOS.bela_vista;
  }
  
  if (n.includes("mararu")) {
    const isVille2 = n.includes("ville 2") || n.includes("ville ii") || n.includes("mararu 2") || n.includes("mararu ii") || n.includes("vile 2") || n.includes("vile ii");
    const base = TABELAS_EMPREENDIMENTOS.mararu_ville;
    return isVille2 ? { ...base, nomeExibicao: "Mararu Ville 2" } : base;
  }
  
  return null;
}

// ── Resolução de planos pelo FORMATO DOS DADOS ──────────────
// Um plano normalizado: nº de parcelas → total/entrada/parcela.
export interface PlanoCondicao {
  parcelas: number;
  total: number;
  entrada: number;
  valorParcela: number;
}

const numDe = (v: any): number => {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v ?? '').replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
};

// Extrai planos das condições CADASTRADAS no registro do
// empreendimento (precosRegras estruturadas ou com script,
// condicoesPagamento em lista ou mapa, precosPadrao, planos) —
// qualquer empreendimento com esse formato entra na regra,
// sem nome fixo em código.
export function extrairPlanosDoRegistro(dev: any): PlanoCondicao[] {
  if (!dev) return [];
  const out = new Map<number, PlanoCondicao>();
  const add = (parcelas: any, total: any, entrada: any, valorParcela: any) => {
    const p = Math.round(numDe(parcelas));
    const t = numDe(total);
    if (!(p > 0) || !(t > 0) || out.has(p)) return;
    out.set(p, {
      parcelas: p,
      total: t,
      entrada: numDe(entrada),
      valorParcela: numDe(valorParcela),
    });
  };

  const regras: any[] = Array.isArray(dev.precosRegras) ? dev.precosRegras : [];
  for (const r of regras) {
    if (!r) continue;
    // Regra de PINTURA do mapa NÃO é plano de pagamento: a regra
    // com campo `cor` é o preço por cor/faixa do lote (o script
    // dela é a LISTA DE LOTES daquela cor). Tratá-la como plano
    // colapsava as faixas num "plano" só — as duas regras do
    // Mararu/Bela Vista têm parcelas=180, então a extração
    // devolvia um único plano (180 → valor da 1ª regra) e a
    // conversa exigia o valor total (defeito ao vivo de
    // 22/12/2026 13:19, print do Rafael no Mararu Ville 2).
    if (r.cor != null && String(r.cor).trim() !== '') continue;
    const script = String(r.script || '');
    const doScript = (re: RegExp) => script.match(re)?.[1];
    add(
      r.parcelas ?? r.numeroParcelas ?? r.meses ?? doScript(/PARCELAS:\s*(\d+)/i),
      r.valor ?? r.preco ?? r.valorTotal ?? r.total ?? doScript(/VALOR:\s*([\d.,]+)/i),
      r.entrada ?? doScript(/ENTRADA:\s*([\d.,]+)/i),
      r.parcela ?? r.valorParcela ?? doScript(/PARCELA:\s*([\d.,]+)/i)
    );
  }

  const cond = dev.condicoesPagamento;
  if (Array.isArray(cond)) {
    for (const c of cond) {
      if (!c) continue;
      add(c.parcelas ?? c.numeroParcelas ?? c.meses, c.total ?? c.valor ?? c.valorTotal, c.entrada, c.parcela ?? c.valorParcela);
    }
  } else if (cond && typeof cond === 'object') {
    const lista = Array.isArray(cond.planos) ? cond.planos : [];
    for (const c of lista) {
      if (!c) continue;
      add(c.parcelas ?? c.numeroParcelas ?? c.meses, c.total ?? c.valor ?? c.valorTotal, c.entrada, c.parcela ?? c.valorParcela);
    }
    for (const [k, v] of Object.entries(cond)) {
      if (v && typeof v === 'object') {
        const c: any = v;
        add(c.parcelas ?? c.numeroParcelas ?? c.meses ?? k, c.total ?? c.valor ?? c.valorTotal, c.entrada, c.parcela ?? c.valorParcela);
      }
    }
  }

  const padrao: any[] = Array.isArray(dev.precosPadrao) ? dev.precosPadrao : [];
  for (const c of padrao) {
    if (!c) continue;
    add(c.parcelas ?? c.numeroParcelas ?? c.meses, c.total ?? c.valor ?? c.valorTotal ?? c.preco, c.entrada, c.parcela ?? c.valorParcela);
  }
  if (Array.isArray(dev.planos)) {
    for (const c of dev.planos) {
      if (!c) continue;
      add(c.parcelas ?? c.numeroParcelas ?? c.meses, c.total ?? c.valor ?? c.valorTotal, c.entrada, c.parcela ?? c.valorParcela);
    }
  }

  return [...out.values()].sort((a, b) => a.parcelas - b.parcelas);
}

// Todos os planos conhecidos do empreendimento. Quem manda:
// 1) o REGISTRO, quando os planos extraídos dele formam o
//    conjunto que dispara a regra (≥2 planos, totais distintos)
//    — plano estruturado cadastrado é a fonte mais fiel;
// 2) a TABELA do app (TABELAS_EMPREENDIMENTOS, resolvida pelo
//    nome cadastrado — mecanismo existente), quando o registro
//    não traz planos OU traz um conjunto que NÃO dispara a
//    regra (ex.: um plano só, resíduo de regra de preço por
//    faixa). Antes, qualquer plano extraído — mesmo um só —
//    impedia a queda pra tabela e a regra nunca disparava
//    (defeito de 22/12/2026 no Mararu/Bela Vista);
// 3) o que o registro trouxe (plano único segue plano único:
//    a conversa continua exigindo o valor total, como sempre).
export function resolverPlanosEmpreendimento(dev: any): PlanoCondicao[] {
  const doRegistro = extrairPlanosDoRegistro(dev);
  if (temPlanosMultiplosComTotaisDistintos(doRegistro)) return doRegistro;
  const tab = dev?.nome ? getTabelaPlanosEmpreendimento(dev.nome) : null;
  if (tab) {
    return tab.planosLista.map((p) => ({
      parcelas: p.meses,
      total: p.total,
      entrada: p.entrada,
      valorParcela: p.valorParcela,
    }));
  }
  return doRegistro;
}

// A regra do reajuste dispara SÓ pelo formato: 2+ planos com
// totais diferentes entre si. Plano único (ou totais iguais)
// mantém o comportamento de sempre (valor total exigido).
export function temPlanosMultiplosComTotaisDistintos(planos: PlanoCondicao[]): boolean {
  if (!planos || planos.length < 2) return false;
  return new Set(planos.map((p) => Math.round(p.total * 100))).size >= 2;
}

export function planoPorNumeroParcelas(
  planos: PlanoCondicao[],
  numeroParcelas: any
): PlanoCondicao | null {
  const n = Math.round(numDe(numeroParcelas));
  if (!(n > 0)) return null;
  return planos.find((p) => p.parcelas === n) || null;
}

// SEGUNDA VIA DE RECONHECIMENTO (refino do Rafael, 22/12/2026
// 13:43): sem o nº de parcelas, o plano também é identificado
// pelo VALOR DA PARCELA — casamento em centavos com tolerância
// (padrão ±R$ 0,05, pra absorver arredondamento de ficha).
// Um casamento só → esse plano. Dois ou mais planos com o
// MESMO valor de parcela → ambíguo: quem chama NÃO chuta —
// pergunta o nº de parcelas. Nenhum → sem correspondência.
export interface PlanoPorValorParcela {
  plano: PlanoCondicao | null;
  ambiguo: boolean;
  candidatos: PlanoCondicao[];
}

export function planoPorValorParcela(
  planos: PlanoCondicao[],
  valorParcela: any,
  toleranciaCentavos = 5
): PlanoPorValorParcela {
  const alvo = Math.round(numDe(valorParcela) * 100);
  if (!(alvo > 0)) return { plano: null, ambiguo: false, candidatos: [] };
  const candidatos = (planos || []).filter(
    (p) => Math.abs(Math.round(p.valorParcela * 100) - alvo) <= toleranciaCentavos
  );
  if (candidatos.length === 1) {
    return { plano: candidatos[0], ambiguo: false, candidatos };
  }
  return { plano: null, ambiguo: candidatos.length > 1, candidatos };
}

// ── CASAMENTO POR ENTRADA + PARCELAS (FRENTE 5, 22/12/2026) ──
// Pergunta do Rafael: "500 de entrada e 100 parcelas de 300 no
// Paes — o sistema não sabe o total?" Sabe: no cadastro do
// Paes, a tabela mora nas REGRAS DE PREÇO (a regra da cor:
// valor 30500, entrada 500, parcela 300, parcelas 100). A
// extração de planos IGNORA as regras de cor de propósito (a
// lição do Mararu: pintura não é plano) — mas pro CASAMENTO
// por entrada elas são a tabela de preços do empreendimento.
// extrairPlanosCompletosDoRegistro = planos normais + as
// regras de cor como planos candidatos, sem duplicar tuplas.
// NADA é inventado: só casa o que está gravado no cadastro.
export function extrairPlanosCompletosDoRegistro(dev: any): PlanoCondicao[] {
  const out: PlanoCondicao[] = [...extrairPlanosDoRegistro(dev)];
  const chave = (p: PlanoCondicao) =>
    `${p.parcelas}|${Math.round(p.entrada * 100)}|${Math.round(p.valorParcela * 100)}|${Math.round(p.total * 100)}`;
  const vistos = new Set(out.map(chave));
  const regras: any[] = Array.isArray(dev?.precosRegras) ? dev.precosRegras : [];
  for (const r of regras) {
    if (!r) continue;
    // Só as regras DE COR entram aqui — as demais já vieram
    // pela extração normal (que as trata como plano).
    if (r.cor == null || String(r.cor).trim() === '') continue;
    const script = String(r.script || '');
    const doScript = (re: RegExp) => script.match(re)?.[1];
    const plano: PlanoCondicao = {
      parcelas: Math.round(numDe(r.parcelas ?? r.numeroParcelas ?? r.meses ?? doScript(/PARCELAS:\s*(\d+)/i))),
      total: numDe(r.valor ?? r.preco ?? r.valorTotal ?? r.total ?? doScript(/VALOR:\s*([\d.,]+)/i)),
      entrada: numDe(r.entrada ?? doScript(/ENTRADA:\s*([\d.,]+)/i)),
      valorParcela: numDe(r.parcela ?? r.valorParcela ?? doScript(/PARCELA:\s*([\d.,]+)/i)),
    };
    if (!(plano.parcelas > 0) || !(plano.total > 0)) continue;
    if (vistos.has(chave(plano))) continue;
    vistos.add(chave(plano));
    out.push(plano);
  }
  return out.sort((a, b) => a.parcelas - b.parcelas);
}

export interface CasamentoEntradaPlano {
  plano: PlanoCondicao | null;
  ambiguo: boolean;
  candidatos: PlanoCondicao[];
}

// Casa ENTRADA + Nº DE PARCELAS (+ valor da parcela, quando
// informado) com os planos do cadastro. Um total só entre os
// candidatos → resolve (candidatos com o mesmo total são o
// mesmo plano pra efeito de total). Totais diferentes →
// ambíguo: quem chama NÃO chuta. Sem candidato → sem casamento
// (aí o total continua sendo perguntado, como sempre).
export function planoPorEntradaEParcelas(
  planos: PlanoCondicao[],
  entrada: any,
  numeroParcelas: any,
  valorParcela?: any
): CasamentoEntradaPlano {
  const n = Math.round(numDe(numeroParcelas));
  const e = Math.round(numDe(entrada) * 100);
  if (!(n > 0) || !(e > 0)) return { plano: null, ambiguo: false, candidatos: [] };
  const vp = Math.round(numDe(valorParcela) * 100);
  const candidatos = (planos || []).filter(
    (p) =>
      p.parcelas === n &&
      Math.round(p.entrada * 100) === e &&
      (!(vp > 0) || Math.abs(Math.round(p.valorParcela * 100) - vp) <= 5)
  );
  if (!candidatos.length) return { plano: null, ambiguo: false, candidatos };
  const totais = new Set(candidatos.map((p) => Math.round(p.total * 100)));
  if (totais.size === 1) return { plano: candidatos[0], ambiguo: false, candidatos };
  return { plano: null, ambiguo: true, candidatos };
}
