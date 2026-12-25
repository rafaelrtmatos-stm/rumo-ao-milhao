// Histórico das conversas de cadastro (pedido do Rafael, 25/12/2026).
// Cada tela (Nova Venda, Contrato, Recibo) tem o seu. Fica no servidor,
// só para o usuário logado; sem conexão, espera aqui e sobe depois.
import { authFetch, getAuthToken } from '../../lib/authFetch';
import type { ConversaSalva, TipoConversa } from '../../../server/conversasCadastro';
import type { Empreendimento } from '../../types';

export type { ConversaSalva, TipoConversa };

const TEXTO_FOTO = '[Foto do documento]';

export const novoIdConversa = () =>
  `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Monta o registro a partir da conversa da tela. Null = nada enviado. */
export function montarConversaSalva(p: {
  id: string;
  tipo: TipoConversa;
  msgs: any[];
  dados: Record<string, any>;
  concluida: boolean;
  salvaEm: string;
}): ConversaSalva | null {
  const mensagens = p.msgs
    .map((m) => ({
      de: m.autor === 'eu' ? ('eu' as const) : ('sistema' as const),
      texto: m.tipo === 'foto' ? TEXTO_FOTO : String((m.tipo === 'conclusao' ? m.bloco : m.texto) || ''),
      hora: String(m.hora || ''),
    }))
    .filter((m) => m.texto.trim());
  if (!mensagens.some((m) => m.de === 'eu')) return null;
  const fim = [...p.msgs].reverse().find((m) => m.tipo === 'conclusao');
  const d = p.dados || {};
  return {
    id: p.id,
    tipo: p.tipo,
    nome: String(d.nome || '').trim(),
    quadra: String(d.quadra || '').trim(),
    lote: [d.lote, ...((d.lotesExtras as any[]) || [])].filter(Boolean).join(', '),
    concluida: p.concluida,
    salvaEm: p.salvaEm,
    mensagens,
    ...(fim?.bloco ? { ficha: fim.bloco } : {}),
  };
}

/** Texto que volta para a caixa: o que ele enviou. Se os dados vieram de
 *  foto, volta a ficha pronta (a foto não fica guardada). */
export function textoParaReaproveitar(c: ConversaSalva): string {
  const enviados = c.mensagens.filter((m) => m.de === 'eu').map((m) => m.texto);
  const textos = enviados.filter((t) => t !== TEXTO_FOTO);
  if (c.ficha && textos.length !== enviados.length) return c.ficha;
  return textos.join('\n') || c.ficha || '';
}

export function filtrarConversas(lista: ConversaSalva[], busca: string): ConversaSalva[] {
  const norm = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const termos = norm(busca).split(/\s+/).filter(Boolean);
  if (!termos.length) return lista;
  return lista.filter((c) => {
    const alvo = norm(`${c.nome} quadra ${c.quadra} lote ${c.lote} q${c.quadra} l${c.lote}`);
    return termos.every((t) => alvo.includes(t));
  });
}

export function diaDaConversa(iso: string, hoje = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const zero = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((zero(hoje) - zero(d)) / 86400000);
  if (dias === 0) return 'Hoje';
  if (dias === 1) return 'Ontem';
  return d.toLocaleDateString('pt-BR');
}

/** Aviso de lote que não está livre no mapa (lote reaproveitado). */
export function avisoLoteOcupado(
  dev: Empreendimento | null | undefined,
  dados: Record<string, any>,
): string {
  if (!dev || !dados.quadra || !dados.lote) return '';
  const n = (v: any) => String(v ?? '').trim().toUpperCase().replace(/^0+(?=\d)/, '');
  const grupos = [
    { quadra: dados.quadra, lotes: [dados.lote, ...((dados.lotesExtras as any[]) || [])] },
    ...((dados.gruposQuadras as any[]) || []),
  ];
  const ocupados: string[] = [];
  for (const g of grupos) {
    for (const l of g.lotes || []) {
      const ponto = ((dev as any).mapaPontos || []).find(
        (p: any) => n(p?.quadra) === n(g.quadra) && n(p?.lote) === n(l),
      );
      const chave = Object.keys(dev.lotesInfo || {}).find((k) => {
        const i = k.indexOf('-');
        return n(k.slice(0, i)) === n(g.quadra) && n(k.slice(i + 1)) === n(l);
      });
      const st = ponto ? ponto.status : chave ? (dev.lotesInfo as any)[chave]?.status : 'disponivel';
      if (st === 'reservado') ocupados.push(`Quadra ${g.quadra} Lote ${l} está reservado`);
      else if (st === 'vendido' || st === 'indisponivel')
        ocupados.push(`Quadra ${g.quadra} Lote ${l} não está livre no mapa (vendido ou fora da oferta)`);
    }
  }
  return ocupados.length ? `${ocupados.join('. ')}. Confira se é o lote certo.` : '';
}

// ── Servidor + fila de espera do aparelho ─────────────────────
const CHAVE_FILA = 'conversas_cadastro_pendentes';
const quemSou = (): string => {
  try {
    const corpo = String(getAuthToken() || '').split('.')[1] || '';
    return String(JSON.parse(atob(corpo.replace(/-/g, '+').replace(/_/g, '/'))).id || '');
  } catch {
    return '';
  }
};
type Pendente = { dono: string; c: ConversaSalva };
const lerFila = (): Pendente[] => {
  try {
    const f = JSON.parse(localStorage.getItem(CHAVE_FILA) || '[]');
    return Array.isArray(f) ? f : [];
  } catch {
    return [];
  }
};
const gravarFila = (f: Pendente[]) => {
  try {
    if (f.length) localStorage.setItem(CHAVE_FILA, JSON.stringify(f.slice(-50)));
    else localStorage.removeItem(CHAVE_FILA);
  } catch {}
};
const enviar = async (c: ConversaSalva): Promise<boolean> => {
  try {
    const r = await authFetch(`/api/conversas/${encodeURIComponent(c.id)}`, {
      method: 'PUT',
      body: JSON.stringify(c),
    });
    // 400 = o servidor nunca vai aceitar: não fica tentando para sempre.
    return r.ok || r.status === 400;
  } catch {
    return false;
  }
};

export async function guardarConversa(c: ConversaSalva): Promise<void> {
  const dono = quemSou();
  gravarFila([...lerFila().filter((p) => p.c.id !== c.id), { dono, c }]);
  if (await enviar(c)) gravarFila(lerFila().filter((p) => p.c.id !== c.id));
}

export async function carregarConversas(
  tipo: TipoConversa,
): Promise<{ lista: ConversaSalva[]; falhou: boolean }> {
  const dono = quemSou();
  for (const p of lerFila().filter((x) => x.dono === dono)) {
    if (!(await enviar(p.c))) break;
    gravarFila(lerFila().filter((x) => x.c.id !== p.c.id));
  }
  const espera = lerFila().filter((p) => p.dono === dono && p.c.tipo === tipo).map((p) => p.c);
  try {
    const r = await authFetch(`/api/conversas?tipo=${tipo}`);
    if (!r.ok) return { lista: espera, falhou: true };
    const servidor: ConversaSalva[] = await r.json();
    const ids = new Set(espera.map((c) => c.id));
    return {
      lista: [...espera, ...servidor.filter((c) => !ids.has(c.id))].sort((a, b) =>
        b.salvaEm.localeCompare(a.salvaEm),
      ),
      falhou: false,
    };
  } catch {
    return { lista: espera, falhou: true };
  }
}
