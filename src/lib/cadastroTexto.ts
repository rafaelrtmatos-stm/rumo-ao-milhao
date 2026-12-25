// ============================================================
// TEXTO DO CADASTRO — fonte ÚNICA de leitura do cadastro fixo
// do Rafael (CADASTRO DO COMPRADOR / NOME / RG / CPF / ...).
//
// parseFicha nasceu no Cadastro por Conversa da Nova Venda
// (src/App.tsx) e foi movida pra cá SEM mudar o comportamento,
// pra ser reaproveitada — sem duplicar a lógica — pelo
// "Contrato por Cadastro Colado" do módulo de Contratos
// (pedido do Rafael em 21/12/2026: gerar contrato colando o
// cadastro, igual ao modo inteligente da venda, sem registrar
// venda). normalizarDadosChat (saída do Gemini/foto) e
// limparCargoDoNome (vendedor sem o cargo do sistema) vieram
// junto pelo mesmo motivo.
// ============================================================

import { separarRgOrgao } from './masks';

// Expande o texto do campo LOTE pros lotes individuais, na
// ordem citada. Formatos aceitos (padrão do Rafael, 24/12/2026):
// "10" · "10 e 11" · "10, 11" · "10,11,12" · "10 a 12" (faixa,
// expande um a um) — além dos separadores antigos "5/8/12" e
// "5;8;12". A faixa só expande com as duas pontas numéricas em
// ordem crescente e até 200 lotes; fora disso (invertida ou
// grande demais) entram só as pontas, como dois lotes citados —
// nada é inventado. Lote citado duas vezes entra uma vez só.
export function expandirLotesDoTexto(val: string): string[] {
  const texto = String(val || "").trim();
  if (!texto) return [];
  const lotes: string[] = [];
  const push = (l: string) => {
    const t = l.trim();
    if (t && !lotes.includes(t)) lotes.push(t);
  };
  for (const seg of texto.split(/[,\/;]/)) {
    const s = seg.trim();
    if (!s) continue;
    const faixa = s.match(/^(\d+)\s+(?:a|até|ate)\s+(\d+)$/i);
    if (faixa) {
      const ini = parseInt(faixa[1], 10);
      const fim = parseInt(faixa[2], 10);
      if (fim > ini && fim - ini <= 200) {
        for (let n = ini; n <= fim; n++) push(String(n));
      } else if (fim === ini) {
        push(String(ini));
      } else {
        push(faixa[1]);
        push(faixa[2]);
      }
      continue;
    }
    for (const parte of s.split(/\s+e\s+/i)) push(parte);
  }
  return lotes;
}

// Mescla o retorno do ViaCEP nos dados do cadastro: preenche
// cidade, UF, bairro e endereço (logradouro) SÓ onde o campo
// está vazio — o que o cadastro trouxe NUNCA é sobrescrito
// (pedido do Rafael, 24/12/2026: "o sistema deve buscar cep,
// entender bairro etc"). Fonte única da regra, usada pelo
// Cadastro por Conversa/Cadastro Colado; o formulário tem a
// mesma regra no buscarCEP (src/App.tsx).
export interface EnderecoViaCepLike {
  localidade?: string;
  uf?: string;
  bairro?: string;
  logradouro?: string;
}

// ============================================================
// LOTES EM QUADRAS DIFERENTES (lacuna 3 do plugin de cadastro
// dele, incorporada em 24/12/2026): o vínculo lote↔quadra de
// CADA lote é preservado — "Q12 L10 e Q13 L5", "quadra 12
// lotes 10 e 11 e quadra 13 lote 5", "lote 5 da quadra 13".
// extrairParesLoteQuadra devolve os grupos na ordem citada:
// [{quadra, lotes[]}]. Padrões conservadores — só casa quando
// quadra e lote(s) aparecem AMARRADOS na mesma expressão;
// menção solta de quadra ou de lote não entra aqui (quem lê é
// o caminho de sempre). Grupo repetido da mesma quadra funde
// os lotes, sem duplicar.
// ============================================================
export interface GrupoQuadraLotes {
  quadra: string;
  lotes: string[];
}

export function extrairParesLoteQuadra(texto: string): GrupoQuadraLotes[] {
  const t = String(texto || "");
  if (!t) return [];
  const LISTA = String.raw`(\d+(?:\s*(?:,|;|/)\s*\d+|\s+e\s+\d+|\s+a\s+\d+)*)`;
  const QUADRA = String.raw`([0-9A-Za-z]+)`;
  const padroes: { re: RegExp; quadraNo: number; listaNo: number }[] = [
    // "quadra 12 lote 10" · "quadra 12 lotes 10, 11" · "QUADRA: 12 LOTE: 10"
    { re: new RegExp(String.raw`quadra\s*[:#]?\s*${QUADRA}[\s,\-–—]*lotes?\s*[:#]?\s*${LISTA}`, "gi"), quadraNo: 1, listaNo: 2 },
    // "Q12 L10" (compacto)
    { re: new RegExp(String.raw`\bq\s*${QUADRA}\s*l\s*[:#]?\s*${LISTA}`, "gi"), quadraNo: 1, listaNo: 2 },
    // "lote 5 da quadra 13" · "lotes 5 e 6 na quadra 13"
    { re: new RegExp(String.raw`lotes?\s*[:#]?\s*${LISTA}\s*(?:da|na|de)?\s*quadra\s*[:#]?\s*${QUADRA}`, "gi"), quadraNo: 2, listaNo: 1 },
  ];
  const achados: { idx: number; quadra: string; lotes: string[] }[] = [];
  for (const { re, quadraNo, listaNo } of padroes) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(t)) !== null) {
      const quadra = String(m[quadraNo] || "").trim();
      const lotes = expandirLotesDoTexto(String(m[listaNo] || ""));
      if (quadra && lotes.length) achados.push({ idx: m.index, quadra, lotes });
    }
  }
  achados.sort((a, b) => a.idx - b.idx);
  const grupos: GrupoQuadraLotes[] = [];
  const chaveQuadra = (q: string) => {
    const s = q.trim().toUpperCase();
    return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
  };
  for (const a of achados) {
    const existente = grupos.find((g) => chaveQuadra(g.quadra) === chaveQuadra(a.quadra));
    if (existente) {
      for (const l of a.lotes) if (!existente.lotes.includes(l)) existente.lotes.push(l);
    } else {
      grupos.push({ quadra: a.quadra, lotes: [...a.lotes] });
    }
  }
  return grupos;
}

export function mesclarEnderecoViaCep<T extends Record<string, any>>(
  dados: T,
  addr: EnderecoViaCepLike | null | undefined
): T {
  if (!addr) return dados;
  const vazio = (v: any) => !String(v ?? "").trim();
  const out = { ...dados };
  if (vazio(out.cidade) && addr.localidade) out.cidade = addr.localidade;
  if (vazio(out.estado) && addr.uf) out.estado = addr.uf;
  if (vazio(out.bairro) && addr.bairro) out.bairro = addr.bairro;
  if (vazio(out.endereco) && addr.logradouro) out.endereco = addr.logradouro;
  return out;
}

export function parseFicha(text: string): Record<string, any> {
  const result: Record<string, any> = {};
  const lines = text.split(/\r?\n/);
  const cleanCurrency = (v: string) =>
    parseFloat(v.replace(/R\$\s*/gi, "").replace(/\./g, "").replace(",", ".").trim()) || 0;

  // CONTATO MULTILINHA (correção 22/12/2026): na ficha do
  // Rafael, os telefones vêm nas linhas SEGUINTES ao rótulo
  // "CONTATO(3):" (o rótulo fica sem valor na própria linha e
  // os números, sem ":" — o laço antigo pulava os dois). O
  // sufixo "(3)" já era removido da chave; o que faltava era
  // reconhecer LINHA QUE É SÓ TELEFONE (com DDD, ou celular
  // 9XXXX-XXXX sem DDD) em qualquer ponto do bloco colado:
  // o 1º válido vira o contato principal e o 2º, o secundário
  // (sem sobrescrever o que um rótulo explícito já deu).
  // Com código do país opcional na frente (correção
  // 23/12/2026): "+5593992112108" colado do WhatsApp é telefone
  // solto também — sem isso a linha não era reconhecida.
  const RE_FONE_COM_DDD = /^(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}$/;
  const RE_FONE_334 = /^\d{3}[-\s]\d{3}[-\s]\d{4}$/;
  const RE_FONE_SEM_DDD = /^9\d{4}[-\s]?\d{4}$/;
  // Fixo/celular antigo SEM DDD e SEM o 9: 8 dígitos COM separador
  // (ex.: "3522-1234", "9243 6963"). O separador é exigido pra não
  // confundir com RG/CEP soltos de 8 dígitos sem formatação.
  const RE_FONE_8_DIGITOS = /^\d{4}[-\s]\d{4}$/;
  const ehTelefoneSolto = (p: string) =>
    RE_FONE_COM_DDD.test(p) || RE_FONE_334.test(p) || RE_FONE_SEM_DDD.test(p) || RE_FONE_8_DIGITOS.test(p);
  const registrarTelefonesDaLinha = (linha: string) => {
    const partes = linha.split(/[/,]/).map((p) => p.trim()).filter(Boolean);
    if (!partes.length) return;
    if (!partes.every(ehTelefoneSolto)) return;
    for (const p of partes) {
      if (!result.telefone1) result.telefone1 = p;
      else if (!result.telefone2) result.telefone2 = p;
    }
  };

  // Extrai TODOS os telefones de um texto livre (valor da linha
  // CONTATO), na ordem em que aparecem: com DDD (com/sem parêntese,
  // com/sem o 9), sem DDD com o 9, e 8 dígitos com separador.
  // Auditoria 22/12/2026 (item 10): a divisão ingênua por "/" fazia
  // "CONTATO: (93) 99243-6963, (93) 99167-4003" virar UM telefone
  // só com a frase inteira — os dois números se perdiam pro
  // formulário. Quem chama usa esta extração e só cai pro texto
  // cru quando NENHUM padrão casa (formato exótico digitado à mão).
  // FRENTE 5 (22/12/2026): o formato ditado "939-921-2108"
  // (3-3-4, com traço ou espaço) não casava com nenhum padrão —
  // o telefone se perdia na frase corrida. A alternativa nova
  // vem PRIMEIRO (casamento mais longo vence na alternância).
  // A alternativa com código do país vem PRIMEIRO (correção
  // 23/12/2026): sem ela, "+5593992112108" casava um PEDAÇO do
  // número (DDD trocado) e o contato saía errado.
  const RE_FONES_NO_TEXTO =
    /\+?55\s?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}|\d{3}[-\s]\d{3}[-\s]\d{4}|\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}|9\d{4}[-\s]?\d{4}|\d{4}[-\s]\d{4}/g;
  const extrairTelefones = (texto: string): string[] =>
    (String(texto || "").match(RE_FONES_NO_TEXTO) || []).map((p) => p.trim());

  // Converte DD/MM/AAAA ou DD/MM/AA → YYYY-MM-DD (formato do input type="date")
  const toISODate = (v: string): string => {
    const m = v.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (!m) return v;
    const day = m[1].padStart(2, "0");
    const month = m[2].padStart(2, "0");
    const year = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${year}-${month}-${day}`;
  };

  for (const rawLine of lines) {
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx < 0) {
      // Linha sem rótulo: se for só telefone(s), é contato
      // (caso CONTATO(3): com os números nas linhas de baixo).
      registrarTelefonesDaLinha(rawLine.trim());
      continue;
    }
    // Normalize key: remove accents, uppercase, and strip trailing parenthetical like (3) or (2)
    const key = rawLine.slice(0, colonIdx).trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*[\(\[]\d+[\)\]]\s*$/, "").trim();
    const val = rawLine.slice(colonIdx + 1).trim();
    if (!val) continue;

    if (key === "NOME") { result.nome = val; }
    // RG SEM LETRAS (FRENTE 7, 22/12/2026): o campo guarda só
    // o NÚMERO; o sufixo de emissor ("— MTE/PA", "SSP/PA",
    // "MTE-PA") vai pra orgaoEmissor.
    else if (key === "RG") {
      const sepRg = separarRgOrgao(val);
      result.rg = sepRg.rg || val.replace(/[^\d.\-]/g, "");
      if (sepRg.orgao && !result.orgaoEmissor) result.orgaoEmissor = sepRg.orgao;
    }
    else if (["ORGAO EMISSOR", "ORGAO", "EMISSOR", "ORGAO EXPEDIDOR"].includes(key)) { result.orgaoEmissor = val; }
    else if (key === "CPF") { result.cpf = val; }
    else if (key === "ESTADO CIVIL") { result.estadoCivil = val; }
    else if (["DATA DE ANIVERSARIO", "NASCIMENTO", "DATA NASC", "DATA NASCIMENTO", "ANIVERSARIO", "DATA DE NASCIMENTO"].includes(key)) {
      result.nascimento = toISODate(val);
    }
    else if (["ENDERECO", "RUA"].includes(key)) { result.endereco = val; }
    // Correção 22/12/2026 (FRENTE 5): a condição antiga trocava
    // o "O" de "NUMERO" por "o" ANTES de comparar, então a
    // chave "NUMERO" nunca casava (só "Nº" funcionava) e o nº
    // da casa se perdia. Compara a chave crua primeiro.
    // 24/12/2026: o bloco GERADO usa "N°" (sinal de grau) e os
    // textos dele vêm com "Nº" (ordinal) — os dois viram "No"
    // na comparação, pra ida-e-volta funcionar nos dois.
    else if (["NUMERO", "NUM"].includes(key) || key.replace(/[º°]/g, "o") === "No") { result.numero = val; }
    else if (key === "BAIRRO") { result.bairro = val; }
    else if (key === "CEP") { result.cep = val; }
    else if (["CONTATO", "TELEFONE", "FONE", "TEL", "CONTATO PRINCIPAL"].includes(key)) {
      // Extração por padrão (item 10): separa os números mesmo com
      // "/", "," ou " - " entre eles. Sem nenhum padrão reconhecido,
      // mantém o comportamento antigo (divide por "/") pra não
      // perder formato exótico nenhum.
      const encontrados = extrairTelefones(val);
      const phones = encontrados.length
        ? encontrados
        : val.split("/").map((p) => p.trim()).filter(Boolean);
      if (phones[0]) result.telefone1 = phones[0];
      if (phones[1]) result.telefone2 = phones[1];
    }
    else if (["CONTATO SECUNDARIO", "TELEFONE 2", "FONE 2", "TEL 2", "CELULAR 2"].includes(key)) {
      result.telefone2 = val.split("/")[0].trim();
    }
    else if (key === "LOTE") {
      // Múltiplos lotes (24/12/2026): "10", "10 e 11", "10, 11",
      // "10,11,12" e a faixa "10 a 12" viram lote + lotesExtras —
      // a venda nasce com TODOS preenchidos. Um lote só no texto
      // preenche um só, sem inventar.
      const lotes = expandirLotesDoTexto(val);
      result.lote = lotes[0] || val;
      if (lotes.length > 1) result.lotesExtras = lotes.slice(1);
    }
    else if (key === "QUADRA") { result.quadra = val; }
    else if (key === "EMPREENDIMENTO") { result.empreendimento = val; }
    else if (["VALOR TOTAL", "VALOR"].includes(key)) { result.valorTotal = cleanCurrency(val); }
    else if (["VALOR DA PARCELA", "VALOR PARCELA", "PARCELA"].includes(key)) {
      // Linha solta do valor da parcela (refino 22/12/2026): é a
      // SEGUNDA VIA de reconhecer o plano — sem o nº de parcelas,
      // o sistema identifica o plano por este valor.
      result.valorParcela = cleanCurrency(val);
    }
    else if (key === "ENTRADA") {
      result.entrada = cleanCurrency(val);
      // Linha ÚNICA do bloco GERADO (padrão canônico 24/12/2026):
      // "ENTRADA: R$ 500,00 + 100x DE R$ 300,00" — entrada e
      // parcelas na mesma linha; a ida-e-volta extrai o plano
      // daqui também. Texto antigo colado por ele (ENTRADA
      // sozinha + QUANTIDADE DE PARCELAS separada) segue lido
      // como sempre — esta extração só AGREGA quando o padrão
      // "Nx de R$ Y" aparece na linha da entrada.
      const mPlano = val.match(/(\d+)\s*[xX]\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)/i);
      if (mPlano) {
        result.numeroParcelas = parseInt(mPlano[1], 10);
        result.valorParcela = cleanCurrency(mPlano[2]);
      }
    }
    else if (["PARCELAS", "QUANTIDADE DE PARCELAS"].includes(key)) {
      // CORREÇÃO 22/12/2026: o padrão "Nx de V" exige o separador
      // ("x" ou " de ") — sem ele, "180" sozinho casava como 18x de
      // 0 (o \d+ recuava pra deixar o último dígito pro valor da
      // parcela) e a ficha perdia um dígito da quantidade.
      const m = val.match(/^(\d+)\s*[xX]\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)/i)
        || val.match(/^(\d+)\s+de\s+(?:R\$\s*)?([\d.,]+)/i);
      if (m) { result.numeroParcelas = parseInt(m[1]); result.valorParcela = cleanCurrency(m[2]); }
      else { result.numeroParcelas = parseInt(val.replace(/\D/g, "")) || 0; }
    }
    else if (["VENCIMENTO", "DATA DE VENCIMENTO", "DATA VENCIMENTO"].includes(key)) {
      // Handle "TODO DIA 10", "DIA 10", "10", or full date "10/05/2025"
      const dayMatch = val.match(/\b(\d{1,2})\b/);
      const fullDate = toISODate(val);
      if (fullDate !== val) {
        result.dataVencimento = fullDate;
      } else if (dayMatch) {
        result.diaVencimento = dayMatch[1];
      }
    }
    else if (key === "PROFISSAO") { result.profissao = val; }
    else if (key === "CIDADE") { result.cidade = val; }
    else if (key === "ESTADO") { result.estado = val; }
    else if (key === "NACIONALIDADE") { result.nacionalidade = val; }
    else if (key === "VENDEDOR") { result.vendedor = val; }
  }
  // LOTES EM QUADRAS DIFERENTES (24/12/2026): se o texto
  // amarra lotes a 2+ quadras ("QUADRA: 12 LOTE: 10" + "e
  // quadra 13 lote 5"), o vínculo de cada lote manda: o 1º
  // grupo vira quadra/lote (+ extras da MESMA quadra) e os
  // demais vão em gruposQuadras — o formulário já sabe
  // montar um grupo por quadra. Com uma quadra só, NADA muda
  // (o caminho rotulado acima é o de sempre).
  const pares = extrairParesLoteQuadra(text);
  if (pares.length >= 2) {
    const [principal, ...demais] = pares;
    result.quadra = principal.quadra;
    result.lote = principal.lotes[0];
    if (principal.lotes.length > 1) result.lotesExtras = principal.lotes.slice(1);
    else delete result.lotesExtras;
    result.gruposQuadras = demais;
  }
  return result;
}

export function limparCargoDoNome(nome?: string): string {
  return (nome || '').replace(/\s*\((administrador|admin|corretor|angariador[^)]*)\)\s*$/i, '').trim();
}

export function normalizarDadosChat(d: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  const put = (k: string, v: any) => { if (v !== undefined && v !== null && v !== "") out[k] = v; };
  put("nome", d.nome || d.nomeComprador);
  // RG SEM LETRAS (FRENTE 7, 22/12/2026): a saída do Gemini/
  // foto pode trazer "0635847 — MTE/PA" — o rg sai só com o
  // número e o emissor vai pro campo próprio.
  const sepRgChat = d.rg ? separarRgOrgao(String(d.rg)) : null;
  put("rg", sepRgChat ? sepRgChat.rg : d.rg);
  put("orgaoEmissor", d.orgaoEmissor || d.rgOrgao || (sepRgChat ? sepRgChat.orgao : undefined));
  put("cpf", d.cpf);
  put("estadoCivil", d.estadoCivil);
  put("profissao", d.profissao);
  put("nacionalidade", d.nacionalidade);
  put("nascimento", d.nascimento);
  put("endereco", d.endereco);
  put("numero", d.numero);
  put("bairro", d.bairro);
  put("cidade", d.cidade);
  put("estado", d.estado);
  put("cep", d.cep);
  put("telefone1", d.telefone1);
  put("telefone2", d.telefone2);
  put("lote", d.lote || d.numeroLote);
  put("quadra", d.quadra);
  // Lotes extras da MESMA quadra e grupos de OUTRAS quadras
  // (24/12/2026): os prompts da IA passaram a devolver os
  // dois (lotesExtras / gruposQuadras) — sem carregar aqui,
  // o segundo lote se perdia entre a IA e a conversa, igual
  // acontecia no recibo. Só entram no formato certo: extras
  // como lista de textos; grupos como {quadra, lotes[]}.
  if (Array.isArray(d.lotesExtras) && d.lotesExtras.length) {
    put("lotesExtras", d.lotesExtras.map((l: any) => String(l)));
  }
  if (Array.isArray(d.gruposQuadras) && d.gruposQuadras.length) {
    const grupos = d.gruposQuadras
      .map((g: any) => ({
        quadra: String(g?.quadra ?? "").trim(),
        lotes: Array.isArray(g?.lotes) ? g.lotes.map((l: any) => String(l)) : [],
      }))
      .filter((g: GrupoQuadraLotes) => g.quadra && g.lotes.length);
    if (grupos.length) put("gruposQuadras", grupos);
  }
  // À vista vindo da IA: só o true é informação (false é o
  // padrão de tudo que é parcelado — não vira campo).
  if (d.avista === true) put("avista", true);
  put("empreendimento", d.empreendimento || d.empreendimentoNome);
  put("valorTotal", d.valorTotal ?? d.valorLote);
  put("entrada", d.entrada ?? d.valorEntrada);
  put("numeroParcelas", d.numeroParcelas ?? d.quantidadeParcelas);
  put("valorParcela", d.valorParcela);
  put("dataVencimento", d.dataVencimento);
  put("diaVencimento", d.diaVencimento);
  return out;
}

// ============================================================
// CASAMENTO DE EMPREENDIMENTO COM TOLERÂNCIA A ERRO (fuzzy) —
// pedido do Rafael, 21/12/2026: "o nome do empreendimento não
// está buscando; deve ter uma margem de erro pra achar, tipo
// 'paes', 'pais', pode tentar mencionar Paes de Carvalho".
//
// Fonte ÚNICA do casamento por nome: o Contrato por Cadastro
// Colado (via vendaPrefill), a Nova Venda por Conversa e a
// busca da lista de Empreendimentos usam ESTE motor — nada de
// cópias divergentes da regra.
//
// Níveis, em ordem (o primeiro que resolve, ganha):
//   1. "exato"   — igualdade após normalizar (acento/caixa/
//      pontuação fora; número por extenso e romano viram
//      dígito dos dois lados: "5 irmãos" = "Cinco Irmãos",
//      "Tapajós I" = "Tapajós 1").
//   2. "contem"  — um nome contém o outro.
//   3. "tokens"  — todos os tokens relevantes de um lado
//      estão no outro (tolera "loteamento"/"residencial").
//   4. "fuzzy"   — distância de edição por token + fonética
//      pt-BR (paes↔pais, c/k, s/z, letra dobrada, h inicial).
// Se dois candidatos EMPATAM no mesmo nível, o resultado é
// "ambiguo" com os candidatos — quem chama MOSTRA os dois pro
// Rafael escolher; o motor nunca decide sozinho no empate.
//
// DISCRIMINADOR NUNCA APROXIMADO: número de etapa/quadra do
// nome ("1"/"2") não entra no fuzzy — "mararu 2" só casa com
// quem tem o 2 no nome, nunca com o irmão sem número/com 1.
// ============================================================

const NUMERO_PALAVRA_EMP: Record<string, string> = {
  um: "1", uma: "1", dois: "2", duas: "2", tres: "3", quatro: "4",
  cinco: "5", seis: "6", sete: "7", oito: "8", nove: "9", dez: "10",
  onze: "11", doze: "12", treze: "13", quatorze: "14", catorze: "14",
  quinze: "15", dezesseis: "16", dezessete: "17", dezoito: "18",
  dezenove: "19", vinte: "20",
  i: "1", ii: "2", iii: "3", iv: "4", v: "5",
};
const RE_NUMERO_PALAVRA_EMP = new RegExp(
  `\\b(${Object.keys(NUMERO_PALAVRA_EMP).sort((a, b) => b.length - a.length).join("|")})\\b`,
  "g"
);

export function normalizarNomeEmpreendimento(s: any): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ª/g, "a")
    .replace(/º/g, "o")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(RE_NUMERO_PALAVRA_EMP, (m) => NUMERO_PALAVRA_EMP[m] || m)
    .replace(/\s+/g, " ")
    .trim();
}

function tokensRelevantesEmp(s: string): string[] {
  return s.split(" ").filter((t) => t.length >= 3 || /\d/.test(t));
}

// Simplificação fonética pt-BR de UM token (já normalizado).
// Vale pros DOIS lados da comparação — é uma régua de
// semelhança, não uma reescrita do nome.
function foneticaEmp(t: string): string {
  let s = t;
  s = s.replace(/ph/g, "f");
  s = s.replace(/ç/g, "s");
  s = s.replace(/c(?=[ei])/g, "s"); // ce/ci soam "s"
  s = s.replace(/c/g, "k"); // ca/co/cu soam "k"
  s = s.replace(/g(?=[ei])/g, "j"); // ge/gi soam "j"
  s = s.replace(/qu/g, "k");
  s = s.replace(/y/g, "i");
  s = s.replace(/w/g, "v");
  s = s.replace(/^h/, ""); // h inicial é mudo
  s = s.replace(/ae/g, "ai"); // paes -> pais
  s = s.replace(/([a-z])\1+/g, "$1"); // letra dobrada: carvallo -> carvalo
  if (s.length > 3) s = s.replace(/s$/, ""); // plural final: irmaos -> irmao
  return s;
}

function distanciaEdicaoEmp(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

// Semelhança 0..1 entre dois tokens (já normalizados).
export function similaridadeTokenEmpreendimento(a: string, b: string): number {
  if (a === b) return 1;
  const fa = foneticaEmp(a);
  const fb = foneticaEmp(b);
  if (fa === fb) return 0.97;
  const razao = (x: string, y: string) =>
    1 - distanciaEdicaoEmp(x, y) / Math.max(x.length, y.length);
  let r = Math.max(razao(a, b), razao(fa, fb));
  // Um token é o começo do outro (nome cortado / busca parcial)
  if ((a.startsWith(b) || b.startsWith(a)) && Math.min(a.length, b.length) >= 4) {
    r = Math.max(r, 0.85);
  }
  return r;
}

// Pontuação 0..1 de um nome de empreendimento (candidato) pra
// um alvo — os dois JÁ normalizados por
// normalizarNomeEmpreendimento. 0 = não casa de jeito nenhum.
export function pontuarEmpreendimento(alvoNorm: string, candidatoNorm: string): number {
  const tA = tokensRelevantesEmp(alvoNorm);
  const tC = tokensRelevantesEmp(candidatoNorm);
  if (!tA.length || !tC.length) return 0;
  // GUARDA DO DISCRIMINADOR: se o alvo tem número (etapa), o
  // candidato precisa ter EXATAMENTE os mesmos números.
  const dA = tA.filter((t) => /^\d+$/.test(t));
  const dC = tC.filter((t) => /^\d+$/.test(t));
  if (dA.length && dA.join(",") !== dC.join(",")) return 0;
  let soma = 0;
  for (const t of tA) {
    let melhor = 0;
    for (const c of tC) {
      const s = similaridadeTokenEmpreendimento(t, c);
      if (s > melhor) melhor = s;
    }
    if (melhor < 0.6) return 0; // token do alvo sem par razoável
    soma += melhor;
  }
  let score = soma / tA.length;
  // Candidato com número e alvo sem: provavelmente é outra
  // etapa — penaliza, sem zerar (ex.: "obra de deus" só tem o 2).
  if (!dA.length && dC.length) score *= 0.88;
  // Tokens extras do candidato pesam um pouco.
  score -= 0.02 * Math.max(0, tC.length - tA.length);
  return Math.max(0, Math.min(1, score));
}

export type ViaCasamentoEmpreendimento =
  | "exato"
  | "contem"
  | "tokens"
  | "fuzzy"
  | "ambiguo"
  | "nenhum";

export interface SugestaoEmpreendimento<T> {
  /** O empreendimento resolvido — null quando ambíguo ou nenhum. */
  match: T | null;
  via: ViaCasamentoEmpreendimento;
  /** Candidatos a mostrar quando via = "ambiguo" (ou [match]). */
  candidatos: T[];
  /** Confiança 0..1 do melhor candidato. */
  score: number;
}

const LIMIAR_FUZZY_EMP = 0.74;
const MARGEM_FUZZY_EMP = 0.07;

export function sugerirEmpreendimentoPorNome<T extends { nome?: any }>(
  nome: any,
  lista: T[] = []
): SugestaoEmpreendimento<T> {
  const nenhum: SugestaoEmpreendimento<T> = { match: null, via: "nenhum", candidatos: [], score: 0 };
  const alvo = normalizarNomeEmpreendimento(nome);
  if (!alvo) return nenhum;
  const comNorm = (lista || [])
    .map((d) => ({ d, n: normalizarNomeEmpreendimento(d?.nome) }))
    .filter((x) => x.n);
  if (!comNorm.length) return nenhum;

  // 1) igualdade normalizada
  const igual = comNorm.find((x) => x.n === alvo);
  if (igual) return { match: igual.d, via: "exato", candidatos: [igual.d], score: 1 };

  // Desempate dentro de um nível: menor "sobra" vence; se a
  // sobra empatar, é ambíguo de verdade (mostra os dois).
  const desempatar = (
    cands: { d: T; n: string }[],
    sobra: (n: string) => number
  ): { unico: { d: T; n: string } | null; empatados: { d: T; n: string }[] } => {
    const ordenados = [...cands].sort((a, b) => sobra(a.n) - sobra(b.n));
    const melhorSobra = sobra(ordenados[0].n);
    const empatados = ordenados.filter((x) => sobra(x.n) === melhorSobra);
    return { unico: empatados.length === 1 ? empatados[0] : null, empatados };
  };

  // 2) um contém o outro
  const contem = comNorm.filter((x) => x.n.includes(alvo) || alvo.includes(x.n));
  if (contem.length === 1) {
    return { match: contem[0].d, via: "contem", candidatos: [contem[0].d], score: 0.95 };
  }
  if (contem.length > 1) {
    const { unico, empatados } = desempatar(contem, (n) => Math.abs(n.length - alvo.length));
    if (unico) return { match: unico.d, via: "contem", candidatos: [unico.d], score: 0.95 };
    return { match: null, via: "ambiguo", candidatos: empatados.map((x) => x.d), score: 0.9 };
  }

  // 3) tokens com COBERTURA do alvo: todo token relevante do
  // que foi DITO precisa ter par no candidato (exato ou fuzzy
  // ≥ 0,6 por token). Correção 22/12/2026 (caso real do
  // Rafael): "Paz de Carvalho" casava com "Da Paz" porque os
  // tokens DELE (só "paz") estavam contidos no alvo — mas o
  // alvo traz "carvalho", que o "Da Paz" não cobre; quem
  // compartilha as palavras distintivas do que foi dito é o
  // "Paes de Carvalho" (paz≈paes pela fonética + carvalho
  // exato). Candidato curto contido no alvo NÃO resolve mais
  // sozinho neste nível: a via reversa (candidato inteiro
  // dentro do alvo) só vale com 2+ tokens relevantes E sem
  // número de etapa em jogo — etapa continua nunca aproximada.
  const tAlvo = tokensRelevantesEmp(alvo);
  if (tAlvo.length) {
    const cobre = (de: string[], em: string[]) =>
      de.every((t) =>
        em.some((c) => similaridadeTokenEmpreendimento(t, c) >= 0.6)
      );
    const digitosAlvo = tAlvo.filter((t) => /^\d+$/.test(t)).join(",");
    const porTokens = comNorm.filter((x) => {
      const tDev = tokensRelevantesEmp(x.n);
      if (!tDev.length) return false;
      if (cobre(tAlvo, tDev)) return true;
      if (tDev.length < 2) return false;
      if (digitosAlvo && tDev.filter((t) => /^\d+$/.test(t)).join(",") !== digitosAlvo) {
        return false;
      }
      return cobre(tDev, tAlvo);
    });
    if (porTokens.length === 1) {
      return { match: porTokens[0].d, via: "tokens", candidatos: [porTokens[0].d], score: 0.9 };
    }
    if (porTokens.length > 1) {
      const sobra = (n: string) => {
        const tDev = tokensRelevantesEmp(n);
        const comuns = tDev.filter((t) => tAlvo.includes(t)).length;
        return tDev.length - comuns + (tAlvo.length - comuns);
      };
      const { unico, empatados } = desempatar(porTokens, sobra);
      if (unico) return { match: unico.d, via: "tokens", candidatos: [unico.d], score: 0.9 };
      return { match: null, via: "ambiguo", candidatos: empatados.map((x) => x.d), score: 0.85 };
    }
  }

  // 4) fuzzy: distância de edição + fonética, com guarda de número
  const pontuados = comNorm
    .map((x) => ({ d: x.d, score: pontuarEmpreendimento(alvo, x.n) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (pontuados.length && pontuados[0].score >= LIMIAR_FUZZY_EMP) {
    const melhor = pontuados[0];
    const segundo = pontuados[1];
    if (segundo && segundo.score >= LIMIAR_FUZZY_EMP && melhor.score - segundo.score < MARGEM_FUZZY_EMP) {
      return { match: null, via: "ambiguo", candidatos: [melhor.d, segundo.d], score: melhor.score };
    }
    return { match: melhor.d, via: "fuzzy", candidatos: [melhor.d], score: melhor.score };
  }
  return nenhum;
}
