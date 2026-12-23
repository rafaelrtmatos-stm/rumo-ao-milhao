// ============================================================
// GÊNERO SUGERIDO PELO NOME (FRENTE 6, 22/12/2026 — escopo
// corrigido pelo Rafael: SÓ no lado do CONTRATO, onde os
// pronomes são usados; na VENDA não existe campo de gênero e
// nada aqui é chamado pelos fluxos de venda).
//
// A regra dele: "tem que talvez saber pelo nome, mas eu posso
// escolher". Ou seja:
// - o sistema SUGERE pelo primeiro nome (heurística de nomes
//   brasileiros comuns);
// - nome ambíguo ou desconhecido = NÃO chuta (retorna null) —
//   quem chama deixa em branco e a trava de pronomes atual
//   segue valendo (nomeia o campo, não inventa);
// - a sugestão NUNCA é definitiva: o campo no formulário é
//   visível e editável, e a escolha dele sobrescreve.
// ============================================================

const normalizarPrimeiroNome = (nome: string): string =>
  String(nome || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim()
    .split(/\s+/)[0] || '';

// Nomes que servem pros dois gêneros (ou sem pista confiável):
// nunca chutar.
const AMBIGUOS = new Set([
  'ALEX', 'ARIEL', 'DARCI', 'DARCY', 'DOMINIQUE', 'CRIS',
  'SAM', 'KIM', 'NERI', 'IVANILDE', 'JOSI', 'LU',
]);

const FEMININOS = new Set([
  'MARIA', 'ANA', 'JULIANA', 'FERNANDA', 'CAMILA', 'BEATRIZ', 'ALICE',
  'LAURA', 'MANUELA', 'VALENTINA', 'SOFIA', 'SOPHIA', 'ISABELA', 'ISABELLA',
  'HELENA', 'ELOAH', 'MAITE', 'ANTONELLA', 'LARISSA', 'MARIANA', 'ALINE',
  'BRUNA', 'CARLA', 'DANIELA', 'PATRICIA', 'LETICIA', 'AMANDA', 'JESSICA',
  'VANESSA', 'TATIANE', 'TATIANA', 'PRISCILA', 'RENATA', 'ROBERTA', 'LUCIANA',
  'CRISTIANE', 'CRISTIANA', 'SIMONE', 'MICHELE', 'MICHELLE', 'ANDREIA',
  'ANDREA', 'CLAUDIA', 'SANDRA', 'ROSANA', 'ROSANGELA', 'APARECIDA', 'FATIMA',
  'REGINA', 'SONIA', 'MARCIA', 'ADRIANA', 'ELIANE', 'SOLANGE', 'MARLENE',
  'IVONE', 'TEREZINHA', 'JOSEFA', 'FRANCISCA', 'ANTONIA', 'SEVERINA',
  'RAIMUNDA', 'LINDALVA', 'EDILANE', 'EDILENE', 'CLEUDINEIA', 'INGRID',
  'RUTHE', 'ELIS', 'CONSUELO', 'KELLY', 'JENNIFER', 'JESSYCA', 'THAIS',
  'TAIS', 'THAISSA', 'LARISSE', 'GISELE', 'GISELLE', 'FABIANA', 'FERNANDES',
  'VIVIANE', 'VIVIANA', 'LUCIANE', 'LUCIENE', 'ELIENE', 'ELIANA', 'JOSIANE',
  'JOSILENE', 'MARILENE', 'MARILIA', 'CECILIA', 'OTILIA', 'EMILIA', 'LILIA',
  'JULIA', 'VITORIA', 'VITORIA', 'GABRIELA', 'GABRIELLE', 'RAFAELA', 'MIRELLA',
  'MIRELE', 'ESTER', 'ESTHER', 'RUTE', 'RUTH', 'NOEMI', 'SARA', 'SARAH',
  'REBECA', 'RAQUEL', 'DEBORA', 'MIRIAM', 'LEIA', 'EVA', 'EDNA', 'ELZA',
  'ELISA', 'ELISE', 'LOUISE', 'LOUISE', 'ALICE', 'ALINE', 'ALINNE',
  'KAREN', 'KARINE', 'KARINA', 'CARINE', 'CARINA', 'SABRINA', 'MARINA',
  'MARTINA', 'CATARINA', 'KAUANE', 'KAUANY', 'EMANUELLE', 'EMANUELA',
  'MANUELLE', 'ISABELLE', 'ISABELLY', 'GIOVANNA', 'GIOVANA', 'LUISA',
  'LUIZA', 'LORENA', 'LORENA', 'LORRANE', 'RAYSSA', 'RAISSA', 'MILENA',
  'MILLENA', 'YASMIN', 'IASMIN', 'JASMIM', 'NICOLLE', 'NICOLE', 'NICOLLY',
  'AGATHA', 'AGATA', 'AYLA', 'ISIS', 'IRIS', 'LIZ', 'LIS', 'FLOR',
  'PEROLA', 'AURORA', 'CELESTE', 'SERENA', 'MELISSA', 'MELINA', 'MEL',
  'BRISA', 'SOL', 'LUAR', 'ESTRELA', 'ANDRESSA', 'ANDRESA', 'ANDREZA',
]);

const MASCULINOS = new Set([
  'RAFAEL', 'DANIEL', 'GABRIEL', 'MIGUEL', 'LUCAS', 'MATHEUS', 'MATEUS',
  'PEDRO', 'JOAO', 'JOSE', 'CARLOS', 'PAULO', 'MARCOS', 'FELIPE', 'BRUNO',
  'RODRIGO', 'ANDRE', 'LUIS', 'LUIZ', 'ANTONIO', 'FRANCISCO', 'MANOEL',
  'RAIMUNDO', 'SEBASTIAO', 'EDILSON', 'ELENILSON', 'WALISSON', 'WALACE',
  'GENILSON', 'ORACILIO', 'JAILSON', 'RIVANILDO', 'HARLAN', 'JOSIEL',
  'JOSUE', 'DOMINGOS', 'BENJAMIM', 'ALACID', 'EMANOEL', 'EMANUEL', 'SAMUEL',
  'ISMAEL', 'NATANAEL', 'EZEQUIEL', 'LEONARDO', 'FERNANDO', 'RICARDO',
  'EDUARDO', 'MARCELO', 'FABIO', 'MARCIO', 'SERGIO', 'JORGE', 'ANDERSON',
  'WANDERSON', 'EDSON', 'NILSON', 'GILSON', 'IVAN', 'ALAN', 'JOHN', 'ELTON',
  'MAX', 'IGOR', 'VINICIUS', 'CAIO', 'ENZO', 'ARTHUR', 'ARTUR', 'BERNARDO',
  'HEITOR', 'DAVI', 'LEVI', 'THEO', 'GAEL', 'RAVI', 'NOAH', 'OTAVIO',
  'AUGUSTO', 'CESAR', 'JULIO', 'VICTOR', 'VITOR', 'HUGO', 'GUSTAVO',
  'HENRIQUE', 'ENRICO', 'PIETRO', 'LUCA', 'LUCIO', 'MARIO', 'DARIO',
  'FLAVIO', 'OTAVIO', 'SILVIO', 'DECIO', 'ELIO', 'HELIO', 'ROGELIO',
  'WESLEY', 'WESLLY', 'KELVIN', 'KEVIN', 'BRYAN', 'RYAN', 'DYLAN',
  'ERICK', 'ERIC', 'PATRICK', 'DERICK', 'NICK', 'FRANK', 'MARK',
  'JAMES', 'CHARLES', 'GEORGE', 'RICHARD', 'ROBERT', 'WILLIAM', 'WILLIAN',
  'WILSON', 'WILSON', 'EDIVALDO', 'EDVALDO', 'EDNALDO', 'REGINALDO',
  'REINALDO', 'RONALDO', 'RIVALDO', 'ROMILDO', 'ROSIVALDO', 'VALDEMAR',
  'VALDIR', 'VALTER', 'WALTER', 'VANDERLEI', 'VANDERSON', 'EVANDRO',
  'LEANDRO', 'LISANDRO', 'ALESSANDRO', 'ALEXANDRE', 'ALEXANDRO', 'SANDRO',
  'LEONARDO', 'BERNARDO', 'GERARDO', 'EDUARDO', 'RICARDO', 'OSVALDO',
  'OSWALDO', 'ARNALDO', 'AGNALDO', 'AGUINALDO', 'SEBASTIAO', 'CRISTIANO',
  'CRISTIANO', 'FABIANO', 'LUCIANO', 'JULIANO', 'JULIANO', 'ADRIANO',
  'MARIANO', 'EMILIANO', 'MAXIMILIANO', 'SEVERINO', 'FIRMINO', 'GERMINO',
  'BELARMINO', 'SATURNINO', 'CONSTANTINO', 'FLORENTINO', 'VALENTINO',
  'ALBINO', 'FAUSTINO', 'JUSTINO', 'MARTINO', 'PAULINO', 'QUIRINO',
]);

/**
 * Sugere 'M' | 'F' a partir do PRIMEIRO nome. Retorna null
 * quando o nome é ambíguo ou desconhecido — nunca chuta.
 */
export function sugerirGeneroPorNome(nome: string): 'M' | 'F' | null {
  const primeiro = normalizarPrimeiroNome(nome);
  if (!primeiro || primeiro.length < 2) return null;
  if (AMBIGUOS.has(primeiro)) return null;
  if (FEMININOS.has(primeiro)) return 'F';
  if (MASCULINOS.has(primeiro)) return 'M';
  // Terminações fortes em nomes brasileiros: -A → feminino
  // (exceções masculinas estão na lista acima e já venceram);
  // -O → masculino (exceção feminina idem).
  if (primeiro.endsWith('A')) return 'F';
  if (primeiro.endsWith('O')) return 'M';
  return null;
}

/**
 * Correção falada/digitada na conversa: "é masculino",
 * "é feminino", "sou homem", "muda pra feminino" etc.
 * Retorna o gênero corrigido ou null se a frase não é uma
 * correção de gênero.
 */
export function detectarCorrecaoGenero(texto: string): 'M' | 'F' | null {
  // Sem acentos: o \b do regex é ASCII e o "é" escapava dele
  // ("é masculino" não casava) — normaliza antes de casar.
  const t = String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
  if (!t) return null;
  const rotulo = (palavra: string): 'M' | 'F' =>
    palavra === 'masculino' || palavra === 'homem' ? 'M' : 'F';
  const m = t.match(
    /\b(?:e|eh|sou|corrigindo|na verdade|muda pra|mudar pra|troca pra|trocar pra)\s+(masculino|feminino|homem|mulher)\b/
  );
  if (m) return rotulo(m[1]);
  const sozinho = t.match(/^(masculino|feminino)\s*[.!]?\s*$/);
  if (sozinho) return rotulo(sozinho[1]);
  return null;
}

export const rotuloGenero = (g: string | null | undefined): string =>
  g === 'F' ? 'feminino' : g === 'M' ? 'masculino' : '';
