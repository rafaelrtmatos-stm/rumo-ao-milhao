// ─────────────────────────────────────────────────────────────
// IMPORTAÇÃO MANUAL DE CONVERSA (pedido do Rafael, 01/01/2027)
// A porta manual do HISTÓRICO dos grupos: ele exporta a conversa
// no WhatsApp (arquivo .zip com mídia, ou o .txt solto) e importa
// aqui — o sistema lê a conversa INTEIRA, ignora o que ele já tem
// (dedupe mensagem a mensagem contra mon_mensagens) e processa só
// o que é novo, em ordem cronológica, cada marcação com o horário
// ORIGINAL da mensagem (nunca o da importação — senão o relógio
// de 24h e a ordem dos mapas quebram). É a reserva do automático:
// o caso típico é o WhatsApp desconectado, quando as mensagens
// novas não chegaram pela Evolution.
//
// Regras dele que moram aqui:
//  · mensagem APAGADA no arquivo nunca vira marcação; numa
//    reimportação, se uma mensagem conhecida aparecer apagada, a
//    marcação que ela criou é REVERTIDA (a rota chama o mesmo
//    desfazer do ao vivo) — e se o par horário+remetente casar
//    com mais de uma conhecida, NADA é desfeito no escuro: vai
//    pra Revisão;
//  · remetente é o NOME DE EXIBIÇÃO do export (ou o número cru,
//    que vira JID) — quem casa nome→corretor é a Central, como
//    no ao vivo; ambíguo/desconhecido cai pra Revisão sozinho
//    pelo motor, sem tratamento especial aqui;
//  · as linhas importadas ganham o selo de origem "importacao"
//    no resultado (a conversa aparece completa na aba WhatsApp,
//    distinguível do que chegou ao vivo). ATENÇÃO: o selo é
//    "importacao", NÃO "importado" — "importado" é o selo antigo
//    (23/12/2026) de histórico SOMENTE LEITURA, que a derivação
//    e a descida ignoram de propósito; a importação de conversa
//    PROCESSA as mensagens novas (é o pedido dele de 01/01).
//
// Este módulo guarda as peças puras (leitor do export, ids
// determinísticos, casamento da dedupe e das apagadas, leitura
// do zip) — a rota mora em monitoramentoWebhook.ts, ao lado da
// de importar mapa.
// ─────────────────────────────────────────────────────────────

import { createHash } from "crypto";
import AdmZip from "adm-zip";
import { normalizarTexto } from "../src/monitoramento/motor.js";

/** Selo de origem gravado no `resultado` das linhas importadas. */
export const ORIGEM_IMPORTACAO_CONVERSA = "importacao";

export type TipoMidiaExportada =
  | "texto"
  | "documento"
  | "imagem"
  | "video"
  | "audio"
  | "figurinha"
  | "apagada";

export interface MensagemExportada {
  /** Horário ORIGINAL da mensagem (fuso do export convertido
   *  pra UTC — America/Santarem, UTC-3 fixo). */
  dataHora: Date;
  /** Nome de exibição do remetente, como veio no export. */
  remetenteNome: string;
  /** Quando o "remetente" do export é um número cru: o JID dele. */
  remetenteJid?: string;
  /** Texto final da mensagem (edição já vale o texto final;
   *  placeholders de mídia já saíram do texto). */
  texto: string;
  tipoMidia: TipoMidiaExportada;
  /** Linha "Mensagem apagada": nunca vira marcação. */
  apagada: boolean;
  /** Trazia o sufixo <Mensagem editada> (já removido do texto). */
  editada: boolean;
  /** Documento com nome de arquivo (só com mídia dá pra casar
   *  com o arquivo do zip; sem mídia é só a referência). */
  nomeArquivo?: string;
}

/** Marcas invisíveis que o WhatsApp planta no export (LRM/RLM e
 *  os controles de direção): não são conteúdo. */
const MARCAS_INVISIVEIS = /[\u200e\u200f\u202a-\u202e\u2060\ufeff]/g;
const limparMarcas = (s: string) => s.replace(MARCAS_INVISIVEIS, "");

/** Cabeçalho de mensagem do export: [DD/MM/AAAA, HH:MM:SS] —
 *  aceita ano de 2 dígitos e horário sem segundos (variações de
 *  aparelho), com a marca invisível que às vezes abre a linha. */
const RE_CABECALHO =
  /^\u200e?\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*/;

/** O export sai no fuso do celular dele (America/Santarem,
 *  UTC-3 o ano inteiro desde 2019): o horário lido é local;
 *  somando 3h sai o UTC que o sistema guarda. */
function dataDoCabecalho(
  dia: string,
  mes: string,
  ano: string,
  hora: string,
  min: string,
  seg?: string
): Date | null {
  let a = Number(ano);
  if (a < 100) a += 2000;
  // Valida a data LOCAL como veio escrita (31/02 não vira
  // mensagem); só depois soma as 3h do fuso — somar antes
  // rolaria o dia das mensagens da noite e a validação as
  // derrubaria por engano.
  const local = new Date(
    Date.UTC(a, Number(mes) - 1, Number(dia), Number(hora), Number(min), Number(seg || 0))
  );
  if (
    local.getUTCDate() !== Number(dia) ||
    local.getUTCMonth() !== Number(mes) - 1 ||
    local.getUTCFullYear() !== a ||
    local.getUTCHours() !== Number(hora)
  ) {
    return null;
  }
  return new Date(local.getTime() + 3 * 3600_000);
}

const PLACEHOLDERS: Array<{ re: RegExp; tipo: TipoMidiaExportada }> = [
  { re: /\s*figurinha omitida\s*$/i, tipo: "figurinha" },
  { re: /\s*imagem ocultada\s*$/i, tipo: "imagem" },
  { re: /\s*vídeo omitido\s*$/i, tipo: "video" },
  { re: /\s*audio ocultado\s*$/i, tipo: "audio" },
  { re: /\s*áudio ocultado\s*$/i, tipo: "audio" },
];

/** Documento com nome: "nome.pdf • 1 página documento omitido"
 *  ou "nome.pdf documento omitido". Devolve o nome do arquivo e
 *  o que sobra de texto (normalmente nada). */
function separarDocumento(texto: string): { nomeArquivo?: string; resto: string } | null {
  if (!/documento omitido\s*$/i.test(texto)) return null;
  let resto = texto.replace(/\s*documento omitido\s*$/i, "").trim();
  resto = resto.replace(/\s*•\s*\d+\s*páginas?\s*$/i, "").trim();
  resto = resto.replace(/\s*•\s*$/, "").trim();
  if (/\.[a-z0-9]{2,5}$/i.test(resto) && resto.length <= 200 && !resto.includes("\n")) {
    return { nomeArquivo: resto, resto: "" };
  }
  // "documento omitido" sem nome de arquivo reconhecível: é um
  // documento genérico, o nome não veio no texto.
  if (!resto) return { nomeArquivo: undefined, resto: "" };
  return null;
}

function finalizarMensagem(bruta: {
  dataHora: Date;
  remetente: string;
  texto: string;
}): MensagemExportada | null {
  let texto = limparMarcas(bruta.texto).replace(/\s+$/g, "");
  const remetenteLimpo = limparMarcas(bruta.remetente).trim();

  // Edição: o sufixo <Mensagem editada> fecha a mensagem (pode
  // vir colado no fim da última linha); vale o texto final.
  let editada = false;
  if (/<Mensagem editada>\s*$/i.test(texto)) {
    editada = true;
    texto = texto.replace(/\s*<Mensagem editada>\s*$/i, "").replace(/\s+$/g, "");
  }

  // Apagada: a linha inteira é o aviso — sem conteúdo nenhum.
  if (texto.trim() === "Mensagem apagada") {
    return {
      dataHora: bruta.dataHora,
      remetenteNome: remetenteLimpo,
      ...remetenteComoJid(remetenteLimpo),
      texto: "",
      tipoMidia: "apagada",
      apagada: true,
      editada: false,
    };
  }

  // Documento nomeado (mapa em PDF, na prática).
  const doc = separarDocumento(texto.trim());
  if (doc) {
    return {
      dataHora: bruta.dataHora,
      remetenteNome: remetenteLimpo,
      ...remetenteComoJid(remetenteLimpo),
      texto: doc.resto,
      tipoMidia: "documento",
      apagada: false,
      editada,
      ...(doc.nomeArquivo ? { nomeArquivo: doc.nomeArquivo } : {}),
    };
  }

  // Placeholders de mídia no fim do texto (com ou sem legenda).
  let tipoMidia: TipoMidiaExportada = "texto";
  for (const p of PLACEHOLDERS) {
    if (p.re.test(texto)) {
      tipoMidia = p.tipo;
      texto = texto.replace(p.re, "").replace(/\s+$/g, "");
      break;
    }
  }
  if (tipoMidia === "texto" && /\s*documento omitido\s*$/i.test(texto)) {
    tipoMidia = "documento";
    texto = texto.replace(/\s*documento omitido\s*$/i, "").replace(/\s+$/g, "");
  }

  return {
    dataHora: bruta.dataHora,
    remetenteNome: remetenteLimpo,
    ...remetenteComoJid(remetenteLimpo),
    texto: tipoMidia === "texto" ? texto : texto.trim(),
    tipoMidia,
    apagada: false,
    editada,
  };
}

/** "Remetente" que é um número cru (o export usa o número quando
 *  a pessoa não está nos contatos): vira JID, que é como o ao
 *  vivo identifica — a Central casa o corretor pelo número. */
function remetenteComoJid(remetente: string): { remetenteJid?: string } {
  const soNumero = remetente.replace(/[\s()+-]/g, "");
  if (/^\d{10,15}$/.test(soNumero)) {
    return { remetenteJid: `${soNumero}@s.whatsapp.net` };
  }
  return {};
}

/**
 * O LEITOR DO EXPORT. Formato: linhas
 * `[DD/MM/AAAA, HH:MM:SS] Remetente: texto`, com o texto podendo
 * continuar nas linhas seguintes (sem cabeçalho). Linhas antes da
 * primeira mensagem são ignoradas. Devolve as mensagens na ordem
 * do arquivo (cronológica).
 */
export function analisarExportacaoWhatsApp(textoChat: string): MensagemExportada[] {
  const linhas = String(textoChat || "").replace(/\r\n?/g, "\n").split("\n");
  const brutas: Array<{ dataHora: Date; remetente: string; texto: string }> = [];
  let atual: { dataHora: Date; remetente: string; texto: string } | null = null;
  for (const linha of linhas) {
    const m = RE_CABECALHO.exec(linha);
    if (m) {
      const data = dataDoCabecalho(m[1], m[2], m[3], m[4], m[5], m[6]);
      if (data) {
        const resto = linha.slice(m[0].length);
        const corte = resto.indexOf(": ");
        atual = {
          dataHora: data,
          remetente: corte >= 0 ? resto.slice(0, corte) : "",
          texto: corte >= 0 ? resto.slice(corte + 2) : resto,
        };
        brutas.push(atual);
        continue;
      }
    }
    if (atual) atual.texto += `\n${linha}`;
  }
  const saida: MensagemExportada[] = [];
  for (const b of brutas) {
    const f = finalizarMensagem(b);
    if (f) saida.push(f);
  }
  return saida;
}

/**
 * ID determinístico da mensagem importada: o export NÃO traz o
 * ID do WhatsApp, então o id nasce do conteúdo (horário +
 * remetente + texto) — reimportar o mesmo arquivo gera os
 * MESMOS ids e a dedupe por id (mon_mensagens + memória) segura
 * a repetição antes mesmo do casamento por conteúdo.
 */
export function montarIdMensagemImportada(
  dataHora: Date,
  remetente: string,
  texto: string
): string {
  const base = `${dataHora.toISOString()}|${normalizarTexto(remetente)}|${normalizarTexto(texto)}`;
  return `imp-conv-${createHash("sha1").update(base).digest("hex").slice(0, 20)}`;
}

// ── Dedupe (a regra dele: "ignora o que já tem") ────────────

/** Linha de mon_mensagens como a dedupe enxerga. */
export interface LinhaConhecida {
  id: string;
  mensagem_id: string;
  remetente_nome?: string | null;
  remetente_jid?: string | null;
  texto_original?: string | null;
  tipo_midia?: string | null;
  recebida_em: string;
  resultado?: any;
}

const digitos = (s?: string | null) => String(s || "").replace(/\D/g, "");

/** Dois remetentes são a mesma pessoa? Nome normalizado igual,
 *  número igual, ou o nome curto contido no nome comprido (o
 *  export traz o nome do CONTATO dele — "Rafael Sousa Corretor"
 *  — e o ao vivo traz o pushName — "Rafael Sousa": um contém o
 *  outro). Tokens genéricos sozinhos não casam: a contenção é
 *  dos tokens TODOS do nome menor. */
export function remetentesBatem(
  a: { nome?: string | null; jid?: string | null },
  b: { nome?: string | null; jid?: string | null }
): boolean {
  const da = digitos(a.jid);
  const db = digitos(b.jid);
  if (da && db) return da === db;
  // Número cru como "nome" (export sem contato) × JID conhecido.
  const na = normalizarTexto(a.nome || "");
  const nb = normalizarTexto(b.nome || "");
  if (da && /^\d+$/.test(nb.replace(/\s/g, ""))) return da === nb.replace(/\s/g, "");
  if (db && /^\d+$/.test(na.replace(/\s/g, ""))) return db === na.replace(/\s/g, "");
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = na.split(" ").filter(Boolean);
  const tb = nb.split(" ").filter(Boolean);
  const [menor, maior] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (menor.length < 2) return false;
  const conjunto = new Set(maior);
  return menor.every((t) => conjunto.has(t));
}

const TOLERANCIA_DEDUPE_MS = 120_000;

/**
 * A conhecida que corresponde a esta mensagem do export, ou
 * null: mesmo remetente + mesmo texto normalizado, no MESMO
 * segundo; falhando o segundo exato, dentro de ±2 min (relógios
 * do celular × servidor podem divergir por segundos). É este
 * casamento que faz "ignora o que já tem" sem ID de mensagem.
 */
export function encontrarConhecida(
  msg: MensagemExportada,
  conhecidas: LinhaConhecida[]
): LinhaConhecida | null {
  const textoAlvo = normalizarTexto(msg.texto);
  const remetenteMsg = { nome: msg.remetenteNome, jid: msg.remetenteJid };
  const t = msg.dataHora.getTime();
  let tolerada: LinhaConhecida | null = null;
  let menorDelta = Infinity;
  for (const l of conhecidas) {
    if (l.tipo_midia === "apagada" || l.resultado?.apagada === true) continue;
    if (normalizarTexto(l.texto_original || "") !== textoAlvo) continue;
    if (!remetentesBatem(remetenteMsg, { nome: l.remetente_nome, jid: l.remetente_jid })) continue;
    const delta = Math.abs(new Date(l.recebida_em).getTime() - t);
    if (delta === 0) return l;
    if (delta <= TOLERANCIA_DEDUPE_MS && delta < menorDelta) {
      tolerada = l;
      menorDelta = delta;
    }
  }
  return tolerada;
}

/**
 * Os alvos possíveis de uma linha APAGADA do export: a apagada
 * não traz texto — só horário + remetente. Candidatas: linhas
 * conhecidas do mesmo remetente a ±2 min (a mais próxima
 * primeiro), que ainda NÃO estejam apagadas. Uma só → a rota
 * reverte a marcação dela; mais de uma → ambíguo, Revisão;
 * nenhuma → a mensagem nunca existiu aqui.
 */
export function encontrarAlvosApagada(
  msg: MensagemExportada,
  conhecidas: LinhaConhecida[]
): LinhaConhecida[] {
  const remetenteMsg = { nome: msg.remetenteNome, jid: msg.remetenteJid };
  const t = msg.dataHora.getTime();
  return conhecidas
    .filter((l) => {
      if (l.tipo_midia === "apagada" || l.resultado?.apagada === true) return false;
      if (!remetentesBatem(remetenteMsg, { nome: l.remetente_nome, jid: l.remetente_jid })) return false;
      return Math.abs(new Date(l.recebida_em).getTime() - t) <= TOLERANCIA_DEDUPE_MS;
    })
    .sort(
      (a, b) =>
        Math.abs(new Date(a.recebida_em).getTime() - t) -
        Math.abs(new Date(b.recebida_em).getTime() - t)
    );
}

// ── O arquivo (.zip com mídia ou .txt solto) ────────────────

export interface ArquivoExportacao {
  textoChat: string;
  /** PDFs do zip, por nome de arquivo (é por ele que as linhas
   *  de documento da conversa casam com os arquivos). */
  pdfs: Map<string, Buffer>;
  eraZip: boolean;
}

const ehZip = (bytes: Buffer) =>
  bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;

/**
 * Lê o arquivo que ele subiu: .zip → extrai o _chat.txt (ou o
 * .txt da conversa) e os PDFs pelos nomes; .txt solto → a
 * conversa sem mídia nenhuma. Nome de chat desconhecido ou zip
 * sem conversa → null (a rota devolve o erro certo).
 */
export function lerArquivoExportacao(
  bytes: Buffer,
  nomeArquivo: string
): ArquivoExportacao | null {
  if (!ehZip(bytes)) {
    if (!/\.txt$/i.test(nomeArquivo) && bytes.includes(0)) return null;
    return { textoChat: bytes.toString("utf8"), pdfs: new Map(), eraZip: false };
  }
  let zip: AdmZip;
  try {
    zip = new AdmZip(bytes);
  } catch {
    return null;
  }
  const entradas = zip.getEntries().filter((e) => !e.isDirectory);
  const base = (n: string) => n.split("/").pop() || n;
  const txts = entradas.filter((e) => /\.txt$/i.test(base(e.entryName)));
  const chat =
    txts.find((e) => base(e.entryName).toLowerCase() === "_chat.txt") ||
    txts.sort((a, b) => b.header.size - a.header.size)[0];
  if (!chat) return null;
  const pdfs = new Map<string, Buffer>();
  for (const e of entradas) {
    if (/\.pdf$/i.test(base(e.entryName))) {
      pdfs.set(base(e.entryName), e.getData());
    }
  }
  return { textoChat: chat.getData().toString("utf8"), pdfs, eraZip: true };
}
