// ============================================================
// Índice das conversas de clientes (1:1) da aba WhatsApp.
//
// A lista de conversas lê só as mensagens mais recentes de TODAS
// as conversas juntas. Num dia de muito envio, a última mensagem
// ESCRITA PELO CONTATO (é dela que sai o nome) ficava fora desse
// recorte e a conversa aparecia só com o número — ou sumia.
// Aqui a tabela é varrida com colunas leves (sem texto) e fica em
// memória: nome mais recente de cada contato e a última mensagem
// de cada conversa. Só leitura: nada é gravado.
// ============================================================

export interface LinhaLeve {
  id: string;
  grupo_jid: string;
  recebida_em: string;
  remetente_nome: string | null;
  deMim: string | boolean | null;
}
export interface ContatoIndexado {
  nome?: string;
  ultimaId: string;
}

export const SUFIXO_CLIENTE = "@s.whatsapp.net";
const PAGINA = 1000;
const MAX_PAGINAS = 60;
const PARALELAS = 6;
const VALIDADE_MS = 10 * 60_000;
const VALIDADE_AGENDA_MS = 30 * 60_000;

/** Nome que serve de título: tem alguma letra ou emoji, não é só número. */
export function nomeUtil(nome: unknown): string {
  const n = typeof nome === "string" ? nome.trim() : "";
  return n && !/^[\d\s+().\-~]*$/.test(n) ? n : "";
}

/** Monta o índice. As linhas podem vir em qualquer ordem. */
export function montarIndice(linhas: LinhaLeve[]): {
  contatos: Map<string, ContatoIndexado>;
  nomesDaConta: Set<string>;
} {
  const ultimas = new Map<string, { id: string; em: number }>();
  const nomes = new Map<string, { nome: string; em: number }>();
  const nomesDaConta = new Set<string>();
  for (const l of linhas) {
    const nome = nomeUtil(l.remetente_nome);
    const minha = l.deMim === true || l.deMim === "true";
    if (minha && nome) nomesDaConta.add(nome);
    if (!String(l.grupo_jid || "").endsWith(SUFIXO_CLIENTE)) continue;
    const em = Date.parse(l.recebida_em) || 0;
    const u = ultimas.get(l.grupo_jid);
    if (!u || em > u.em) ultimas.set(l.grupo_jid, { id: l.id, em });
    if (minha || !nome) continue;
    const n = nomes.get(l.grupo_jid);
    if (!n || em > n.em) nomes.set(l.grupo_jid, { nome, em });
  }
  const contatos = new Map<string, ContatoIndexado>();
  for (const [jid, u] of ultimas) {
    const nome = nomes.get(jid)?.nome;
    contatos.set(jid, { ultimaId: u.id, ...(nome ? { nome } : {}) });
  }
  return { contatos, nomesDaConta };
}

/** Lê todas as páginas (mais recentes primeiro, com teto). */
export async function lerTodasAsPaginas(
  lerPagina: (de: number, ate: number) => Promise<LinhaLeve[]>
): Promise<LinhaLeve[]> {
  const todas: LinhaLeve[] = [];
  for (let p = 0; p < MAX_PAGINAS; p += PARALELAS) {
    const lote = await Promise.all(
      Array.from({ length: PARALELAS }, (_, i) =>
        lerPagina((p + i) * PAGINA, (p + i + 1) * PAGINA - 1)
      )
    );
    for (const linhas of lote) todas.push(...linhas);
    if (lote.some((linhas) => linhas.length < PAGINA)) break;
  }
  return todas;
}

/** Guarda o último valor bom: vencido, tenta renovar; falhou, segue
 *  com o antigo. Chamadas simultâneas dividem a mesma busca. */
function comValidade<T>(buscar: () => Promise<T>, validadeMs: number) {
  let valor: T | null = null;
  let expira = 0;
  let andamento: Promise<T | null> | null = null;
  return async (): Promise<T | null> => {
    if (Date.now() < expira) return valor;
    if (!andamento) {
      andamento = buscar()
        .then((v) => {
          valor = v;
          expira = Date.now() + validadeMs;
          return valor;
        })
        .catch(() => {
          expira = Date.now() + 60_000;
          return valor;
        })
        .finally(() => {
          andamento = null;
        });
    }
    // Com valor antigo em mãos, não faz a tela esperar.
    return valor ?? andamento;
  };
}

export function criarIndiceContatos(fontes: {
  lerPagina: (de: number, ate: number) => Promise<LinhaLeve[]>;
  /** Contatos que a Evolution conhece (remoteJid + pushName). */
  lerContatosEvolution: () => Promise<any[]>;
}) {
  const indice = comValidade(
    async () => montarIndice(await lerTodasAsPaginas(fontes.lerPagina)),
    VALIDADE_MS
  );
  const agenda = comValidade(async () => {
    const mapa = new Map<string, string>();
    for (const c of await fontes.lerContatosEvolution()) {
      const jid = String(c?.remoteJid || c?.id || "");
      const nome = nomeUtil(c?.pushName);
      if (jid.endsWith(SUFIXO_CLIENTE) && nome) mapa.set(jid, nome);
    }
    return mapa;
  }, VALIDADE_AGENDA_MS);

  return {
    /** Mensagem mais recente das conversas que não estão em `jids`. */
    async ultimasForaDe(jids: Set<string>): Promise<string[]> {
      const i = await indice();
      if (!i) return [];
      return [...i.contatos]
        .filter(([jid]) => !jids.has(jid))
        .map(([, c]) => c.ultimaId);
    },
    /** Todas as conversas individuais já gravadas aqui. */
    async jids(): Promise<string[]> {
      return [...((await indice())?.contatos.keys() || [])];
    },
    /** Conversas cujo contato se chama exatamente assim. */
    async comNome(nome: string): Promise<string[]> {
      const alvo = nomeUtil(nome).toLowerCase();
      const i = await indice();
      return !alvo || !i ? [] : [...i.contatos].filter(([, c]) => (c.nome || "").toLowerCase() === alvo).map(([jid]) => jid);
    },
    /** Nome por conversa: primeiro o das mensagens do contato; sem
     *  ele, o que a Evolution conhece (nunca o nome da própria conta). */
    async nomes(): Promise<(jid: string) => string> {
      const [i, a] = await Promise.all([indice(), agenda()]);
      return (jid) => {
        const doBanco = i?.contatos.get(jid)?.nome;
        if (doBanco) return doBanco;
        const daEvolution = a?.get(jid) || "";
        return i?.nomesDaConta.has(daEvolution) ? "" : daEvolution;
      };
    },
  };
}
