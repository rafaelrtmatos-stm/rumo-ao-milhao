// ============================================================
// NÚMEROS SOLTOS NO CADASTRO POR CONVERSA (pedido do Rafael,
// 25/12/2026): RG sozinho virava "valor total ou entrada?", CEP
// sem traço só valia depois do RG, o nº da casa sem a palavra
// "número" se perdia, e a busca do CEP pela rua aceitava o CEP
// GERAL da cidade (68200-000, Alenquer) como se fosse da rua.
// Só regras puras aqui — a tela e as consultas ficam na conversa.
// ============================================================
export interface EnderecoCorreios {
  cep: string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

export interface OpcaoConversa {
  rotulo: string;
  dados: Record<string, any>;
}

const digitos = (v: any) => String(v ?? '').replace(/\D/g, '');

export const normalizarRua = (v: any) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const RE_TIPO =
  /^(avenida|av|rua|r|travessa|trav|tv|alameda|al|rodovia|rod|estrada|beco|praca|largo|via|passagem|psg)\s+/;
const TIPO_CANONICO: Record<string, string> = {
  av: 'avenida', r: 'rua', trav: 'travessa', tv: 'travessa', al: 'alameda', rod: 'rodovia', psg: 'passagem',
};

export function separarTipoRua(v: any): { tipo: string; nome: string } {
  const n = normalizarRua(v);
  const m = n.match(RE_TIPO);
  if (!m) return { tipo: '', nome: n };
  return { tipo: TIPO_CANONICO[m[1]] || m[1], nome: n.slice(m[0].length).trim() };
}

// Nome da rua sem "rua/avenida": é o que vai para a busca (com o
// tipo junto, "rua Maracanã" não achava a "Avenida Maracanã").
export const nomeDaRuaParaBusca = (v: any) =>
  String(v ?? '')
    .trim()
    .replace(/^(?:avenida|av\.?|rua|r\.|travessa|trav\.?|tv\.?|alameda|al\.?|rodovia|rod\.?|estrada|beco|pra[çc]a|largo|via|passagem|psg\.?)\s+/i, '')
    .trim();

const bairroCombina = (a: any, b: any) => {
  const x = normalizarRua(a);
  const y = normalizarRua(b);
  if (!x || !y) return false;
  return ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
};

export const rotuloEndereco = (a: EnderecoCorreios) => {
  const cidade = [a.localidade, a.uf].filter(Boolean).join('/');
  const rua = [a.logradouro, a.bairro].filter(Boolean).join(', ');
  return rua ? `${rua} — ${cidade}` : `CEP geral de ${cidade}`;
};

// Escolhe o CEP entre os resultados dos Correios. Entra sozinho só
// quando sobra UM com o mesmo tipo, o mesmo nome e o bairro batendo.
// Fora disso vira opção para tocar. CEP geral de cidade (sem rua)
// nunca é "o CEP da rua".
export function escolherCepDaRua(
  resultados: EnderecoCorreios[],
  endereco: string,
  bairro: string
): { certo?: EnderecoCorreios; opcoes: EnderecoCorreios[] } {
  const alvo = separarTipoRua(endereco);
  if (!alvo.nome) return { opcoes: [] };
  const vistos = new Set<string>();
  const ruas = (resultados || []).filter((r) => {
    if (!r?.cep || !String(r.logradouro || '').trim() || vistos.has(r.cep)) return false;
    const nome = separarTipoRua(r.logradouro).nome;
    if (!` ${nome} `.includes(` ${alvo.nome} `)) return false;
    vistos.add(r.cep);
    return true;
  });
  const exatas = ruas.filter((r) => separarTipoRua(r.logradouro).nome === alvo.nome);
  const base = exatas.length ? exatas : ruas;
  const doBairro = base.filter((r) => bairroCombina(r.bairro, bairro));
  if (exatas.length && doBairro.length === 1) {
    const tipo = separarTipoRua(doBairro[0].logradouro).tipo;
    const mesmoBairro = normalizarRua(doBairro[0].bairro) === normalizarRua(bairro);
    if ((!alvo.tipo || tipo === alvo.tipo) && (mesmoBairro || base.length === 1)) {
      return { certo: doBairro[0], opcoes: [] };
    }
  }
  // As do bairro que ele disse vêm primeiro.
  return { opcoes: [...doBairro, ...base.filter((r) => !doBairro.includes(r))].slice(0, 5) };
}

export const opcaoDeCep = (a: EnderecoCorreios): OpcaoConversa => ({
  rotulo: `${a.cep} · ${rotuloEndereco(a)}`,
  dados: {
    cep: a.cep,
    ...(a.logradouro ? { endereco: a.logradouro } : {}),
    ...(a.bairro ? { bairro: a.bairro } : {}),
    ...(a.localidade ? { cidade: a.localidade } : {}),
    ...(a.uf ? { estado: a.uf } : {}),
  },
});

// Faixa de CEP do Pará: 66000-000 a 68899-999.
export const cepDoPara = (v: any) => {
  const n = Number(digitos(v));
  return digitos(v).length === 8 && n >= 66000000 && n <= 68899999;
};

// RG solto: 6 a 9 números corridos (o do Pará tem 6 ou 7), ou com
// pontos ("6.741.509"). 9 números começando em 9 é celular sem DDD;
// 8 números podem ser CEP e são decididos na consulta.
export const pareceRgSolto = (p: string) =>
  /^(?:\d{6,7}|[0-8]\d{8})$/.test(p) || /^\d{1,2}\.\d{3}\.\d{3}(?:-\d)?$/.test(p);

// Telefone com número a mais: 12 ou 13 números com cara de DDD+9 e
// sem o 55 do país.
export const telefonesComNumeroAMais = (texto: string): string[] => {
  const corridos: string[] = String(texto || '').match(/\d+/g) || [];
  return corridos.filter((n) => (n.length === 12 || n.length === 13) && n[2] === '9' && !n.startsWith('55'));
};

export const avisoTelefone = (n: string) => {
  const sobra = n.length - 11;
  return sobra > 0
    ? `⚠️ O telefone **${n}** tem ${sobra === 1 ? '1 número' : `${sobra} números`} a mais e não entrou. Me manda ele certo?`
    : `⚠️ O telefone **${n}** tem ${n.length} números; celular com DDD tem 11. Se faltou algum, me manda de novo.`;
};

// Número curto sozinho depois do endereço: nº da casa, a não ser que
// também possa ser o plano (múltiplo de 10 ou 12) ou o dia.
export function camposDoNumeroCurto(n: number, faltantes: string[]): string[] {
  const campos = ['numero'];
  if (faltantes.includes('plano') && n >= 10 && n <= 240 && (n % 10 === 0 || n % 12 === 0)) campos.push('plano');
  if (faltantes.includes('vencimento') && n >= 1 && n <= 31) campos.push('vencimento');
  return campos;
}

export const NOME_CAMPO: Record<string, string> = {
  valorTotal: 'valor total',
  entrada: 'entrada',
  rg: 'RG',
  numero: 'número da casa',
  plano: 'plano (parcelas)',
  vencimento: 'dia do vencimento',
};

export const dadosDoCampo = (campo: string, valor: number, texto: string): Record<string, any> =>
  campo === 'plano'
    ? { numeroParcelas: valor }
    : campo === 'vencimento'
      ? { diaVencimento: String(valor) }
      : campo === 'valorTotal' || campo === 'entrada'
        ? { [campo]: valor }
        : { [campo]: texto };

// Resposta por escrito à pergunta "esse número é de quê?".
export function campoNaResposta(texto: string, campos: string[]): string | null {
  const t = normalizarRua(texto);
  const regras: [RegExp, string][] = [
    [/\btotal\b/, 'valorTotal'],
    [/\bentrada\b/, 'entrada'],
    [/\brg\b|identidade/, 'rg'],
    [/\bplano\b|parcela/, 'plano'],
    [/\bvenc|\bdia\b/, 'vencimento'],
    [/\bcasa\b|\bnumero\b|\bn\b/, 'numero'],
  ];
  return regras.find(([re, c]) => campos.includes(c) && re.test(t))?.[1] || null;
}
