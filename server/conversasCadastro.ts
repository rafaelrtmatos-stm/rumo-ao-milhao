// ─────────────────────────────────────────────────────────────
// HISTÓRICO DAS CONVERSAS DE CADASTRO (pedido do Rafael,
// 25/12/2026). Cada usuário só lê e grava as PRÓPRIAS conversas:
// o dono vem do login, nunca do pedido. As fotos de documento não
// são guardadas — viram a linha "[Foto do documento]".
// ─────────────────────────────────────────────────────────────

export const TIPOS_CONVERSA = ["venda", "contrato", "recibo"] as const;
export type TipoConversa = (typeof TIPOS_CONVERSA)[number];
export const LIMITE_CONVERSAS = 300;

export interface MensagemSalva {
  de: "eu" | "sistema";
  texto: string;
  hora: string;
}
export interface ConversaSalva {
  id: string;
  tipo: TipoConversa;
  nome: string;
  quadra: string;
  lote: string;
  concluida: boolean;
  salvaEm: string;
  mensagens: MensagemSalva[];
  /** Ficha pronta: usada quando os dados vieram de foto. */
  ficha?: string;
}

const txt = (v: any, max: number) => String(v ?? "").slice(0, max);

/** Só passa o que é da conversa; qualquer outro campo (imagem) cai fora. */
export function limparConversaRecebida(id: string, c: any, agora: string): ConversaSalva | null {
  if (!/^[\w-]{6,80}$/.test(String(id || ""))) return null;
  if (!c || !TIPOS_CONVERSA.includes(c.tipo) || !Array.isArray(c.mensagens)) return null;
  const mensagens = c.mensagens
    .slice(-200)
    .map((m: any) => ({
      de: m?.de === "eu" ? ("eu" as const) : ("sistema" as const),
      texto: txt(m?.texto, 6000),
      hora: txt(m?.hora, 10),
    }))
    .filter((m: MensagemSalva) => m.texto.trim() && !/data:image\//i.test(m.texto));
  if (!mensagens.some((m: MensagemSalva) => m.de === "eu")) return null;
  const data = new Date(c.salvaEm);
  return {
    id,
    tipo: c.tipo,
    nome: txt(c.nome, 120),
    quadra: txt(c.quadra, 20),
    lote: txt(c.lote, 60),
    concluida: c.concluida === true,
    salvaEm: Number.isNaN(data.getTime()) || c.salvaEm > agora ? agora : data.toISOString(),
    mensagens,
    ...(c.ficha ? { ficha: txt(c.ficha, 6000) } : {}),
  };
}

export const SQL_TABELA_CONVERSAS = `
  CREATE TABLE IF NOT EXISTS "conversas_cadastro" (
    "id" text NOT NULL,
    "user_id" text NOT NULL,
    "tipo" text NOT NULL,
    "data" jsonb NOT NULL,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY ("user_id", "id")
  );
  CREATE INDEX IF NOT EXISTS "conversas_cadastro_lista"
    ON "conversas_cadastro" ("user_id", "tipo", "created_at" DESC);
  ALTER TABLE "conversas_cadastro" ENABLE ROW LEVEL SECURITY;
`;
