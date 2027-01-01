// ─────────────────────────────────────────────────────────────
// RESERVAR AUTOMÁTICO (pacote do Rafael, 27/12/2026)
// A ponte do site (api/reservar-lote.js) avisa aqui quando um
// cliente conclui uma reserva. Com a opção "Reservar automático"
// LIGADA no mapa de reservas do empreendimento:
//   · ~5s depois do cadastro, o cliente recebe o CARTÃO PIX como
//     IMAGEM no WhatsApp (a arte da Geo Florestal), com o copia e
//     cola na legenda e o QR já com o valor da entrada;
//   · reserva ATIVA do Rafael comprada pelo "Vender meus
//     reservados" recebe o Pix, mas NUNCA vai pro grupo.
// ORDEM DO RAFAEL (29/12/2026): "nada de enviar para o grupo" —
// o automático NÃO posta mais NENHUMA marcação no grupo, nem de
// lote livre. Postagem no grupo agora é TUDO MANUAL, feita por
// ele: nesta mesma data saiu também a caixinha "Enviar reserva
// no grupo" do Reservar do Monitoramento e a rota dela foi
// desligada — nenhum fluxo do sistema posta no grupo sozinho.
// Com a opção desligada, este endpoint não faz NADA — o fluxo de
// hoje segue intacto. Chave Pix e beneficiário: fonte única
// (server/pixFonte.ts). Envio: Evolution, instância monitoramento
// (o número dele), pelas mesmas variáveis do Monitoramento.
// ─────────────────────────────────────────────────────────────
import { lerEmpreendimentosCopia } from "./copiaEmpreendimentos.js";
import { Router } from "express";
import { timingSafeEqual } from "crypto";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { createRequire } from "module";
import { tmpdir } from "os";
import path from "path";
import { clienteServicoSupabase, lerConfigCompartilhada } from "./configCompartilhada.js";
import { encontrarEmpreendimento, parteLoteComparavel } from "./cadastroMapaPontos.js";
import { normalizarConfigMapa } from "./mapaReservas.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";
import { pixDaConfig, payloadPix, formatarChavePix, formatarValorPix, nomeExibicao, type PixFonte } from "./pixFonte.js";
import { resolverUsuarioDonoMonitoramento } from "./monitoramentoWebhook.js";

export const SQL_RESERVA_AUTOMATICA = `
  ALTER TABLE "reservas_site" ADD COLUMN IF NOT EXISTS "automatico_em" timestamptz;
`;

const CODIGO_RE = /^[a-z0-9]{24}$/;
const CHAVE_RE = /^[A-Za-z0-9 ._]{1,12}-[A-Za-z0-9 ._]{1,12}$/;

// ── Formato da marcação no grupo (o dele, conferido nas mensagens
//    reais dele: "Lote 11, 12 e 13\nQuadra 37\nPaes de Carvalho\n
//    Vendido\nRafael Tavares") ──────────────────────────────────
export function listaDeLotes(lotes: string[]): string {
  const l = lotes.map(String);
  if (l.length <= 1) return l[0] || "";
  if (l.length === 2) return `${l[0]} e ${l[1]}`;
  return `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`;
}

export interface LoteQl { quadra: string; lote: string }

/** Uma mensagem por quadra, 5 linhas, sem nenhuma linha a mais.
 *  A 4ª linha é a situação: "Vendido" ou "Reservado" (a mesma
 *  marcação, outra situação). É o formato das marcações que ELE
 *  posta na mão no grupo — desde 29/12/2026 o sistema não posta
 *  mais nada sozinho (nem o automático, nem o Reservar do
 *  Monitoramento, cuja caixinha "Enviar reserva no grupo" saiu). */
export function montarTextosMarcacao(lotes: LoteQl[], nomeGrupo: string, situacao: "Vendido" | "Reservado" = "Vendido"): string[] {
  const porQuadra = new Map<string, string[]>();
  for (const l of lotes) {
    const q = String(l.quadra);
    porQuadra.set(q, [...(porQuadra.get(q) || []), String(l.lote)]);
  }
  return [...porQuadra.entries()].map(
    ([q, ls]) => `Lote ${listaDeLotes(ls)}\nQuadra ${q}\n${nomeGrupo}\n${situacao}\nRafael Tavares`
  );
}

/** O plano de postagem da RESERVA (28/12/2026): os lotes
 *  ordenados (quadra e lote, numérico) e, pra cada quadra, o texto
 *  de 5 linhas com a situação pedida e os lotes dela. Conta pura,
 *  testável sem servidor. A situação padrão é "Reservado". Era o
 *  que a rota do Reservar do Monitoramento mandava pro grupo com
 *  a situação "Vendido" — postagem desligada em 29/12/2026 por
 *  ordem do Rafael (grupo agora é tudo manual, feito por ele). */
export function planoPostagemReserva(
  lotes: LoteQl[],
  nomeGrupo: string,
  situacao: "Vendido" | "Reservado" = "Reservado"
): { quadra: string; lotes: LoteQl[]; texto: string }[] {
  const cmp = (a: string, b: string) => a.localeCompare(b, "pt", { numeric: true });
  const ordenados = [...lotes].sort((x, y) => cmp(String(x.quadra), String(y.quadra)) || cmp(String(x.lote), String(y.lote)));
  const textos = montarTextosMarcacao(ordenados, nomeGrupo, situacao);
  const porQuadra = new Map<string, LoteQl[]>();
  for (const l of ordenados) {
    const q = String(l.quadra);
    porQuadra.set(q, [...(porQuadra.get(q) || []), l]);
  }
  return [...porQuadra.entries()].map(([quadra, ls], i) => ({ quadra, lotes: ls, texto: textos[i] }));
}

/** Rótulo dos lotes pro cartão Pix: "Quadra 37 · Lote 9",
 *  "Quadra 37 · Lotes 11, 12 e 13", "Quadra 37 · Lote 9 · Quadra 36 · Lote 2". */
export function rotuloLotes(lotes: LoteQl[]): string {
  const porQuadra = new Map<string, string[]>();
  for (const l of lotes) porQuadra.set(String(l.quadra), [...(porQuadra.get(String(l.quadra)) || []), String(l.lote)]);
  return [...porQuadra.entries()]
    .map(([q, ls]) => `Quadra ${q} · Lote${ls.length > 1 ? "s" : ""} ${listaDeLotes(ls)}`)
    .join(" · ");
}

/** Entrada do cadastro salvo: a linha canônica "ENTRADA: R$ 500,00 + 100x DE R$ 300,00". */
export function valorEntradaDaMensagem(mensagem: string): number | null {
  const m = String(mensagem || "").match(/ENTRADA:\s*R\$\s*([\d.]+,\d{2})/i);
  if (!m) return null;
  const v = Number(m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Telefone do cliente → só dígitos com o 55 do Brasil. */
export function normalizarTelefoneBr(tel: unknown): string | null {
  let d = String(tel || "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length === 12 || d.length === 13 ? d : null;
}

// ── Evolution (mesmas variáveis do Monitoramento) ─────────────
function evolutionBase(): { url: string; key: string; instancia: string } | null {
  const url = (process.env.EVOLUTION_API_URL || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  if (!url || !key) return null;
  return { url, key, instancia: process.env.EVOLUTION_INSTANCE_NAME || "monitoramento" };
}

async function evolutionPost(caminho: string, corpo: unknown, timeoutMs = 12000): Promise<{ ok: boolean; status: number }> {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base.url}${caminho}`, {
      method: "POST",
      headers: { apikey: base.key, "content-type": "application/json" },
      body: JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    return { ok: r.ok, status: r.status };
  } finally {
    clearTimeout(timer);
  }
}

export async function enviarTextoEvolution(jid: string, texto: string) {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  return evolutionPost(`/message/sendText/${base.instancia}`, { number: jid, text: texto });
}

export async function enviarImagemEvolution(numero: string, base64: string, legenda: string) {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  return evolutionPost(`/message/sendMedia/${base.instancia}`, {
    number: numero,
    mediatype: "image",
    media: base64,
    caption: legenda,
    fileName: "pix-entrada.png",
  });
}

// ── Cartão Pix como IMAGEM (a arte da Geo Florestal) ──────────
export interface DadosCartaoPix {
  valor: number;
  payload: string;
  pix: PixFonte;
  empreendimentoNome: string;
  lotesRotulo: string;
}

export function dadosDoCartao(pix: PixFonte, valor: number, empreendimentoNome: string, lotes: LoteQl[]): DadosCartaoPix {
  return {
    valor,
    payload: payloadPix(pix, valor, `Entrada ${rotuloLotes(lotes)} ${empreendimentoNome}`.slice(0, 50)),
    pix,
    empreendimentoNome: nomeExibicao(empreendimentoNome),
    lotesRotulo: rotuloLotes(lotes),
  };
}

export function montarLegendaPix(d: DadosCartaoPix): string {
  return (
    `Pagamento da entrada — ${d.empreendimentoNome} · ${d.lotesRotulo}\n` +
    `Valor: ${formatarValorPix(d.valor)}\n\n` +
    `Chave Pix (copia e cola):\n${d.payload}`
  );
}

/** Escapa texto pro SVG. */
function escSvg(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Largura estimada de um texto (fator por caractere conforme o
 *  peso), pra encolher a fonte até caber — o mesmo espírito do
 *  ajuste que o canvas fazia com measureText. */
function fonteQueCabe(texto: string, tamInicial: number, maxLarg: number, negrito: boolean): number {
  const fator = negrito ? 0.6 : 0.5;
  let tam = tamInicial;
  while (tam > 14 && texto.length * tam * fator > maxLarg) tam -= 2;
  return tam;
}

/** A arte do cartão em SVG (640×720), réplica da prévia aprovada
 *  pelo Rafael em 28/12/2026: faixa verde com o nome fantasia,
 *  "Pagamento via Pix", "Pagamento da entrada", o QR no meio
 *  dentro da caixinha, a chave formatada e o beneficiário — tudo
 *  lido da fonte única (pixFonte). O valor vai dentro do QR. */
export function montarSvgCartaoPix(d: DadosCartaoPix, qrBase64: string): string {
  const W = 640, H = 720;
  const titulo = (d.pix.nomeCartao || d.pix.nomeBeneficiario || "").toUpperCase();
  const beneficiario = (d.pix.nomeBeneficiario || "").toUpperCase();
  const chaveFmt = formatarChavePix(d.pix.chave);
  const ehCnpj = chaveFmt.replace(/\D/g, "").length === 14 && chaveFmt.includes("/");
  const fTitulo = fonteQueCabe(titulo, 40, 600, true);
  const fChave = fonteQueCabe(chaveFmt, 33, 600, true);
  const fBenef = fonteQueCabe(beneficiario, 22, 600, false);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  <rect width="${W}" height="121" fill="#14532D"/>
  <text x="320" y="60" font-family="sans-serif" font-size="${fTitulo}" font-weight="bold" fill="#ffffff" text-anchor="middle">${escSvg(titulo)}</text>
  <text x="320" y="97" font-family="sans-serif" font-size="26" fill="#ffffff" text-anchor="middle">Pagamento via Pix</text>
  <text x="320" y="170" font-family="sans-serif" font-size="34" font-weight="bold" fill="#14213D" text-anchor="middle">Pagamento da entrada</text>
  <text x="320" y="207" font-family="sans-serif" font-size="21" fill="#64748B" text-anchor="middle">Escaneie o QR Code com o app do seu banco</text>
  <rect x="149" y="244" width="342" height="339" fill="#ffffff" stroke="#D1D5DB" stroke-width="2"/>
  <image x="170" y="263" width="300" height="300" href="data:image/png;base64,${qrBase64}"/>
  <text x="320" y="640" font-family="sans-serif" font-size="26" font-weight="bold" fill="#14213D" text-anchor="middle">${ehCnpj ? "Chave Pix (CNPJ)" : "Chave Pix"}</text>
  <text x="320" y="675" font-family="sans-serif" font-size="${fChave}" font-weight="bold" fill="#14213D" text-anchor="middle">${escSvg(chaveFmt)}</text>
  <text x="320" y="705" font-family="sans-serif" font-size="${fBenef}" fill="#475569" text-anchor="middle">${escSvg(beneficiario)}</text>
</svg>`;
}

/** A Vercel não tem NENHUMA fonte instalada: sem isto, o sharp
 *  desenha a arte mas o texto sai como quadradinhos vazios (visto
 *  na primeira conferência em produção, 28/12). A saída é apontar
 *  o fontconfig pras Liberation Sans que o pdfjs-dist — dependência
 *  que o servidor já usa e já está no pacote publicado — carrega
 *  em standard_fonts (desenho limpo, métrica de Arial). */
let fontesPreparadas = false;
export function prepararFontesDoCartao(): void {
  if (fontesPreparadas) return;
  fontesPreparadas = true;
  try {
    if (process.env.FONTCONFIG_FILE) return;
    const candidatos: string[] = [path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts")];
    try {
      const req = createRequire(path.join(process.cwd(), "package.json"));
      candidatos.unshift(path.join(path.dirname(req.resolve("pdfjs-dist/package.json")), "standard_fonts"));
    } catch { /* fica com os candidatos por cwd */ }
    const dir = candidatos.find((c) => existsSync(path.join(c, "LiberationSans-Regular.ttf")));
    if (!dir) return;
    const cache = path.join(tmpdir(), "rumo-fontconfig-cache");
    mkdirSync(cache, { recursive: true });
    const conf = path.join(tmpdir(), "rumo-fonts.conf");
    writeFileSync(
      conf,
      `<fontconfig>\n  <dir>${dir}</dir>\n  <cachedir>${cache}</cachedir>\n` +
        `  <alias><family>sans-serif</family><prefer><family>Liberation Sans</family></prefer></alias>\n</fontconfig>\n`
    );
    process.env.FONTCONFIG_FILE = conf;
  } catch { /* sem a configuração, o sharp usa a fonte que houver */ }
}

export type CarregadorSharp = () => Promise<any>;
const carregarSharpPadrao: CarregadorSharp = async () => {
  prepararFontesDoCartao();
  return (await import("sharp")).default;
};

/** Desenha o cartão completo (sharp + SVG, decisão do Rafael de
 *  28/12/2026). Se o sharp não estiver disponível no ambiente ou
 *  o desenho falhar/travar, devolve o QR sozinho (via "qr") — a
 *  legenda carrega valor, chave e beneficiário do mesmo jeito e o
 *  pagamento nunca deixa de sair por causa da arte. */
export async function renderizarCartaoPix(
  d: DadosCartaoPix,
  carregarSharp: CarregadorSharp = carregarSharpPadrao
): Promise<{ base64: string; via: "cartao" | "qr" }> {
  const QRCode = (await import("qrcode")).default;
  try {
    const qrCartao: Buffer = await QRCode.toBuffer(d.payload, { width: 600, margin: 1 });
    const png = await Promise.race([
      (async () => {
        const sharp = await carregarSharp();
        const svg = montarSvgCartaoPix(d, qrCartao.toString("base64"));
        return (await sharp(Buffer.from(svg)).png().toBuffer()) as Buffer;
      })(),
      new Promise<never>((_, rejeita) => setTimeout(() => rejeita(new Error("cartao_lento")), 10000)),
    ]);
    return { base64: png.toString("base64"), via: "cartao" };
  } catch {
    const qrBuf: Buffer = await QRCode.toBuffer(d.payload, { width: 520, margin: 2 });
    return { base64: qrBuf.toString("base64"), via: "qr" };
  }
}

// ── Idempotência da postagem da reserva no grupo ─────────────
// BUG (29/12/2026 13:26): ele fez uma reserva com a caixinha
// "Enviar no grupo", o sistema mostrou que tinha FALHADO — mas a
// mensagem de "Vendido" saiu DUAS VEZES no grupo. Causa: a rota
// POST /monitoramento/reservar-grupo não tinha idempotência
// nenhuma. O envio é demorado (leituras + Evolution); quando a
// RESPOSTA se perde no caminho (rede/4G), o cliente cai no cartão
// de falha e o "Tentar postar de novo" chama a rota outra vez —
// que postava tudo de novo no grupo que já tinha recebido.
// Correção: registro durável (config compartilhada) por RESERVA
// — empreendimento + lotes + carimbo da reserva (o `data` da
// entrada `aguardandoGrupo` no histórico do ponto, que identifica
// ESTE evento de reserva; cancelar e reservar de novo gera um
// carimbo novo e posta de novo, como deve ser). Por grupo, a
// rota TRAVA ("enviando") ANTES de enviar e assenta ("postado")
// depois: repetição dentro da janela devolve o post existente
// em vez de postar outra vez. Falha de verdade apaga a trava —
// tentar de novo continua possível. Uma reserva = no máximo
// UMA mensagem por grupo.
/** Chave do registro na config compartilhada (app_config). */
export const CHAVE_POSTAGENS_RESERVA_GRUPO = "monitorPostagensReservaGrupo";

export interface PostagemGrupoEstado {
  /** enviando: uma chamada está postando agora (trava);
   *  postado: todas as mensagens desta reserva saíram neste
   *  grupo; parcial: uma tentativa morreu no meio — `quadras`
   *  guarda as que JÁ saíram, pra retomada não repostar. */
  estado: "enviando" | "postado" | "parcial";
  /** ISO do assentamento (postado) ou do início da tentativa. */
  em: string;
  mensagemIds?: string[];
  /** Quadras cujas mensagens já saíram neste grupo. */
  quadras?: string[];
}
export type RegistroPostagensReserva = Record<string, { grupos: Record<string, PostagemGrupoEstado> }>;

/** Janela em que "já postado" vale: a maior duração de reserva
 *  que o sistema usa (24h). Depois disso, o mesmo conjunto de
 *  lotes é outro evento. */
export const JANELA_POSTAGEM_RESERVA_MS = 24 * 60 * 60 * 1000;
/** Trava de envio em andamento: passou disso sem assentar, a
 *  tentativa morreu no meio (servidor caiu) e pode tentar de novo. */
export const TRAVA_ENVIO_RESERVA_MS = 3 * 60 * 1000;
const PODA_POSTAGEM_RESERVA_MS = 48 * 60 * 60 * 1000;
const MAX_POSTAGENS_RESERVA = 200;

/** O carimbo de UMA entrada `aguardandoGrupo` do histórico: o
 *  instante do LANÇAMENTO da reserva no sistema. Desde o horário
 *  informado (01/01/2027) o `data` da entrada é o horário em que o
 *  corretor reservou — dois lançamentos com o mesmo horário
 *  informado teriam o mesmo `data` e a idempotência confundiria um
 *  com o outro; o lançamento de verdade mora em `registradoEm` e é
 *  ele que amarra ESTE evento. Entrada antiga, sem `registradoEm`,
 *  usa o `data`, como sempre foi. */
export function carimboDaEntradaReserva(h: any): string {
  const reg = typeof h?.registradoEm === "string" ? h.registradoEm : "";
  if (reg) return reg;
  return typeof h?.data === "string" ? h.data : "";
}

export function chavePostagemReserva(empreendimentoId: string, lotes: LoteQl[], carimboReserva = ""): string {
  const chaves = (lotes || [])
    .map((l) => `${parteLoteComparavel(l.quadra)}-${parteLoteComparavel(l.lote)}`)
    .sort();
  return `${empreendimentoId}|${chaves.join(",")}${carimboReserva ? `|${carimboReserva}` : ""}`;
}

export type DecisaoPostagemReserva = "postar" | "ja_postado" | "em_andamento";

/** O que fazer com um grupo nesta chamada: postar, reconhecer
 *  que já postou (repetição da mesma reserva) ou reconhecer que
 *  outra chamada da MESMA reserva está postando agora. */
export function decisaoPostagemReserva(estado: PostagemGrupoEstado | undefined, agoraMs: number): DecisaoPostagemReserva {
  if (!estado) return "postar";
  const em = +new Date(estado.em);
  if (!Number.isFinite(em)) return "postar";
  if (estado.estado === "postado" && agoraMs - em < JANELA_POSTAGEM_RESERVA_MS) return "ja_postado";
  if (estado.estado === "enviando" && agoraMs - em < TRAVA_ENVIO_RESERVA_MS) return "em_andamento";
  // "parcial" (morreu no meio) e trava velha: pode (re)postar —
  // o laço pula as quadras que o estado guardou como já postas.
  return "postar";
}

// ── Verificação da postagem (BUG 31/12/2026 16:22) ───────────
// A reserva de Q46 L1–6 (Paes 3ª Etapa) POSTOU no grupo (a
// mensagem caiu às 16:22 e o registro assentou "postado"), mas a
// RESPOSTA da rota se perdeu no caminho de volta pro celular
// (4G: o fetch morreu com "Load failed") e o app mostrou o
// cartão "Reserva feita, mas a mensagem do grupo falhou" — um
// FALSO fracasso, com o risco de ele tocar "Tentar postar de
// novo" e duplicar. Lição: resposta perdida NÃO é prova de que
// não postou. Antes de declarar falha, o sistema CONFERE, por
// grupo, nesta ordem: (1) a mensagem de verdade no feed do grupo
// (mon_mensagens — grupo certo, texto do plano ou id conhecido,
// janela colada no carimbo da reserva) — é a verdade do grupo;
// (2) o registro de idempotência assentado "postado"; (3) trava
// "enviando" fresca = ainda pode estar postando → INCERTO, não
// falha. Só é "não postou" quando nada disso aparece — e aí o
// retry é seguro porque a rota é idempotente e retoma parcial.

/** Texto comparável: o feed pode guardar a mensagem com
 *  quebras/espaços levemente diferentes do texto do plano. */
export function normalizarTextoPostagem(texto: unknown): string {
  return String(texto ?? "").replace(/\s+/g, " ").trim();
}

/** A mensagem desta postagem apareceu no grupo? Confere pelo id
 *  (quando o registro guardou os ids do envio) ou pelo texto
 *  exato do plano (normalizado). */
export function mensagemConferePostagem(
  textosPlano: string[],
  candidatos: { mensagem_id?: unknown; texto_original?: unknown }[],
  idsConhecidos: string[] = []
): boolean {
  const ids = new Set((idsConhecidos || []).map(String).filter(Boolean));
  const textos = new Set((textosPlano || []).map(normalizarTextoPostagem).filter(Boolean));
  for (const c of candidatos || []) {
    if (c?.mensagem_id && ids.has(String(c.mensagem_id))) return true;
    const t = normalizarTextoPostagem(c?.texto_original);
    if (t && textos.has(t)) return true;
  }
  return false;
}

export type VerificacaoPostagem = "postado" | "nao_postado" | "incerto";

/** O veredito da conferência de UM grupo. `quadrasPlano` são as
 *  quadras das mensagens desta reserva naquele grupo. */
export function decidirVerificacaoPostagem(args: {
  estado: PostagemGrupoEstado | undefined;
  achouNoGrupo: boolean;
  quadrasPlano: string[];
  agoraMs: number;
}): VerificacaoPostagem {
  // A verdade do grupo vence qualquer registro.
  if (args.achouNoGrupo) return "postado";
  const { estado, agoraMs } = args;
  if (estado) {
    const em = +new Date(estado.em);
    if (Number.isFinite(em)) {
      if (estado.estado === "postado" && agoraMs - em < JANELA_POSTAGEM_RESERVA_MS) return "postado";
      if (estado.estado === "enviando" && agoraMs - em < TRAVA_ENVIO_RESERVA_MS) return "incerto";
      if (estado.estado === "parcial") {
        // Parcial com TODAS as quadras do plano já marcadas como
        // feitas: as mensagens saíram; só o assento final falhou.
        const feitas = new Set((estado.quadras || []).map(String));
        if (args.quadrasPlano.length > 0 && args.quadrasPlano.every((q) => feitas.has(String(q)))) return "postado";
      }
    }
  }
  return "nao_postado";
}

/** Tira do registro as reservas velhas (a janela já passou) e
 *  limita o tamanho — o registro mora na config compartilhada e
 *  não pode crescer pra sempre. */
export function podarPostagensReserva(registro: RegistroPostagensReserva, agoraMs: number): RegistroPostagensReserva {
  const vivos = Object.entries(registro || {}).filter(([, v]) => {
    const tempos = Object.values(v?.grupos || {}).map((g) => +new Date(g?.em || "")).filter((x) => Number.isFinite(x));
    return tempos.length > 0 && agoraMs - Math.max(...tempos) < PODA_POSTAGEM_RESERVA_MS;
  });
  const maisNovo = (v: { grupos: Record<string, PostagemGrupoEstado> }) =>
    Math.max(...Object.values(v?.grupos || {}).map((g) => +new Date(g?.em || "") || 0));
  vivos.sort((a, b) => maisNovo(b[1]) - maisNovo(a[1]));
  const saida: RegistroPostagensReserva = {};
  for (const [k, v] of vivos.slice(0, MAX_POSTAGENS_RESERVA)) saida[k] = v;
  return saida;
}

// ── Grupos onde o mapa do empreendimento roda ─────────────────
/** Grupos (JIDs) onde já houve marcação DESTE empreendimento no
 *  Monitoramento — é onde o mapa dele roda. Cruzado com os grupos
 *  liberados na configuração, quando ela existe. */
export async function gruposDoEmpreendimento(
  supabase: any,
  donoUserId: string,
  empreendimentoId: string,
  config: Record<string, any>
): Promise<{ jids: string[]; nomeGrupo: string; nomes: Record<string, string> }> {
  const { data: emps } = await lerEmpreendimentosCopia(supabase);
  const linhas = Array.isArray(emps) ? emps : [];
  const emp = linhas.find((l: any) => String(l.id) === String(empreendimentoId));
  const nomeCadastro = String(emp?.data?.nome || "");

  const { data: nomesRows } = await supabase
    .from("mon_marcacoes")
    .select("empreendimento_id")
    .eq("user_id", donoUserId)
    .limit(2000);
  const nomesMon = [...new Set((nomesRows || []).map((r: any) => String(r.empreendimento_id || "")).filter(Boolean))];
  // As marcações do grupo levam o nome sem a etapa: vale para todas elas.
  const semEtapa = (n: string) => normalizarTexto(n).replace(/\s*\d+\s*[ªºA]?\s*ETAPA.*$/, "").trim();
  const canonicos = nomesMon.filter((n) => {
    try {
      if (/etapa/i.test(nomeCadastro) && normalizarTexto(String(n)) === semEtapa(nomeCadastro)) return true;
      return String(encontrarEmpreendimento(linhas as any, n, "")?.id || "") === String(empreendimentoId);
    } catch {
      return false;
    }
  });
  const nomeGrupo = nomeExibicao(canonicos[0] || nomeCadastro);

  let jids: string[] = [];
  if (canonicos.length) {
    const { data: marcas } = await supabase
      .from("mon_marcacoes")
      .select("mensagem_id")
      .eq("user_id", donoUserId)
      .in("empreendimento_id", canonicos)
      .limit(2000);
    const ids = [...new Set((marcas || []).map((m: any) => String(m.mensagem_id || "")).filter(Boolean))];
    const achados = new Set<string>();
    for (let i = 0; i < ids.length; i += 300) {
      const { data: msgs } = await supabase
        .from("mon_mensagens")
        .select("grupo_jid")
        .eq("user_id", donoUserId)
        .in("id", ids.slice(i, i + 300));
      for (const m of msgs || []) if (m.grupo_jid) achados.add(String(m.grupo_jid));
    }
    jids = [...achados];
  }
  const sel = config?.monitoramentoGruposSelecionados?.jids;
  if (Array.isArray(sel) && sel.length) jids = jids.filter((j) => sel.includes(j));

  const nomes: Record<string, string> = {};
  const cache = config?.monitoramentoWhatsappGruposCache?.grupos;
  if (Array.isArray(cache)) for (const g of cache) if (g?.jid) nomes[String(g.jid)] = String(g.nome || "");
  return { jids, nomeGrupo, nomes };
}

// ── O processamento em si (deps injetáveis pros testes) ───────
export interface EntradaAutomatico {
  codigo: string;
  empreendimentoId: string;
  telefone?: string;
  /** Chaves "Q-L" dos lotes que estavam LIVRES e foram marcados. */
  livres: string[];
  /** Chaves "Q-L" de reservas ATIVAS dele compradas (nunca grupo). */
  dele: string[];
  entradaValor?: number | null;
}
export interface DepsAutomatico {
  supabase: any;
  config: Record<string, any>;
  donoUserId: string | null;
  enviarTexto: (jid: string, texto: string) => Promise<{ ok: boolean; status: number }>;
  enviarImagem: (numero: string, base64: string, legenda: string) => Promise<{ ok: boolean; status: number }>;
  esperar: (ms: number) => Promise<void>;
}

const paraLotes = (chaves: string[]): LoteQl[] =>
  (chaves || [])
    .filter((k) => CHAVE_RE.test(String(k || "")))
    .map((k) => {
      const i = String(k).indexOf("-");
      return { quadra: String(k).slice(0, i), lote: String(k).slice(i + 1) };
    })
    .slice(0, 40);

export async function processarReservaAutomatica(deps: DepsAutomatico, e: EntradaAutomatico) {
  const sb = deps.supabase;
  if (!sb) return { feito: false, motivo: "sem_banco" };
  if (!CODIGO_RE.test(e.codigo || "")) return { feito: false, motivo: "codigo_invalido" };

  const { data: reserva } = await sb.from("reservas_site").select("codigo, empreendimento_id, lotes, nome, mensagem, situacao, automatico_em").eq("codigo", e.codigo).maybeSingle();
  if (!reserva) return { feito: false, motivo: "reserva_nao_encontrada" };
  if (reserva.automatico_em) return { feito: false, motivo: "ja_processado" };
  if (reserva.situacao !== "aberta") return { feito: false, motivo: "reserva_fechada" };

  const { data: mapaRow } = await sb.from("mapas_reserva").select("config, ligado").eq("empreendimento_id", e.empreendimentoId).maybeSingle();
  const cfgMapa = normalizarConfigMapa(mapaRow?.config);
  // A chave-mestra é o Mapa de reservas: desligado, nada disto existe,
  // mesmo que uma opção tenha ficado ligada da última vez.
  if (!mapaRow?.ligado || !cfgMapa.reservarAutomatico) return { feito: false, motivo: "desligado" };

  // Trava de uma vez só: quem gravou o carimbo processa; o resto lê
  // "já processado". Sem isso, dois avisos iguais postariam dobrado.
  const agoraIso = new Date().toISOString();
  const { data: claim } = await sb
    .from("reservas_site")
    .update({ automatico_em: agoraIso })
    .eq("codigo", e.codigo)
    .is("automatico_em", null)
    .select("codigo");
  if (!claim?.length) return { feito: false, motivo: "ja_processado" };

  const lotesLivres = paraLotes(e.livres);
  const lotesDele = paraLotes(e.dele);
  const resumo: any = { feito: true, grupo: null, pix: null };

  // 1) Grupo: NADA é postado — ordem do Rafael de 29/12/2026
  // ("nada de enviar para o grupo"). O automático só manda o Pix
  // pro cliente (passo 2). Marcação no grupo, só manual, feita
  // por ele na mão.
  resumo.grupo = { postagemDesligada: true };

  // 2) Cartão Pix pro cliente (~5s depois do cadastro).
  const todos = [...lotesLivres, ...lotesDele];
  const numero = normalizarTelefoneBr(e.telefone);
  if (todos.length && numero) {
    try {
      const valor = (e.entradaValor && e.entradaValor > 0 ? e.entradaValor : null) ?? valorEntradaDaMensagem(reserva.mensagem);
      const pix = pixDaConfig(deps.config);
      if (!valor) resumo.pix = { erro: "sem_valor_de_entrada" };
      else if (!pix) resumo.pix = { erro: "pix_nao_configurado" };
      else {
        const { data: empRow } = await sb.from("empreendimentos").select("data").eq("id", e.empreendimentoId).maybeSingle();
        const dados = dadosDoCartao(pix, valor, String(empRow?.data?.nome || ""), todos);
        const img = await renderizarCartaoPix(dados);
        await deps.esperar(5000);
        const r = await deps.enviarImagem(numero, img.base64, montarLegendaPix(dados));
        resumo.pix = { enviado: !!r.ok, via: img.via, valor };
      }
    } catch (err: any) {
      resumo.pix = { erro: String(err?.message || err) };
    }
  } else if (todos.length) {
    resumo.pix = { erro: "sem_telefone_valido" };
  }
  return resumo;
}

// ── Rota (a ponte chama com o segredo guardado na config) ────
export function createReservaAutomaticaRouter() {
  const router = Router();
  const autorizado = async (req: any) => {
    const cfg = await lerConfigCompartilhada();
    const segredo = String(cfg?.reservaAutomaticaSegredo || "");
    const dado = String(req.headers?.["x-reserva-automatica-segredo"] || "");
    if (segredo.length < 16 || dado.length !== segredo.length) return null;
    try {
      if (!timingSafeEqual(Buffer.from(dado), Buffer.from(segredo))) return null;
    } catch {
      return null;
    }
    return cfg as Record<string, any>;
  };

  // Caminho PRÓPRIO (não é /reservas-site/automatico): o router das
  // reservas do site tem /reservas-site/:codigo e engoliria este POST.
  router.post("/reserva-automatica", async (req: any, res: any) => {
    try {
    const cfg = await autorizado(req);
    if (!cfg) return res.status(401).json({ ok: false, erro: "nao_autorizado" });
    const supabase = clienteServicoSupabase();
    if (!supabase) return res.status(503).json({ ok: false, erro: "sem_banco" });
    const b = req.body || {};
      const r = await processarReservaAutomatica(
        {
          supabase,
          config: cfg,
          donoUserId: await resolverUsuarioDonoMonitoramento().catch(() => null),
          enviarTexto: enviarTextoEvolution,
          enviarImagem: enviarImagemEvolution,
          esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
        },
        {
          codigo: String(b.codigo || ""),
          empreendimentoId: String(b.empreendimento_id || b.empreendimentoId || ""),
          telefone: b.telefone,
          livres: Array.isArray(b.livres) ? b.livres.map(String) : [],
          dele: Array.isArray(b.dele) ? b.dele.map(String) : [],
          entradaValor: Number(b.entrada) > 0 ? Number(b.entrada) : null,
        }
      );
      return res.json({ ok: true, ...r });
    } catch (e: any) {
      console.error("[reserva-automatica]", e?.message || e);
      return res.status(502).json({ ok: false, erro: "falhou" });
    }
  });

  // Conferência da arte no ar (não envia nada): devolve o PNG do
  // cartão com dados de exemplo, pra provar que o desenho funciona
  // no servidor de verdade.
  router.get("/reserva-automatica/cartao-teste", async (req: any, res: any) => {
    try {
      const cfg = await autorizado(req);
      if (!cfg) return res.status(401).json({ ok: false, erro: "nao_autorizado" });
      const pix = pixDaConfig(cfg);
      if (!pix) return res.status(503).json({ ok: false, erro: "pix_nao_configurado" });
      const dados = dadosDoCartao(pix, 500, "Paes de Carvalho 2ª Etapa", [{ quadra: "37", lote: "9" }]);
      const img = await renderizarCartaoPix(dados);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("X-Cartao-Via", img.via);
      return res.send(Buffer.from(img.base64, "base64"));
    } catch (e: any) {
      console.error("[reserva-automatica/cartao-teste]", e?.message || e);
      return res.status(502).json({ ok: false, erro: "falhou" });
    }
  });
  return router;
}
