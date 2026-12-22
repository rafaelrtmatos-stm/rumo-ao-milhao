import { PartyDetailedInfo, SavedParty } from '../types/contract';
import { apiFetch } from './apiClient';

// ============================================================
// Contatos salvos (Contratado / Vendedor), reutilizáveis entre
// contratos. Gerenciados em Configurações e selecionáveis via dropdown
// ao criar/editar um contrato.
//
// Migrado de supabase.auth.getSession() + supabase.from('saved_parties')
// direto para /api/saved-parties - mesmo motivo de contractsRepository.ts
// (login local não gera sessão real do Supabase Auth).
// ============================================================

export async function fetchSavedParties(): Promise<SavedParty[]> {
  const { parties } = await apiFetch<{ parties: SavedParty[] }>('saved-parties');
  return parties;
}

export async function saveParty(party: PartyDetailedInfo, id?: string): Promise<SavedParty> {
  const { party: saved } = await apiFetch<{ party: SavedParty }>('saved-parties', {
    method: 'POST',
    body: JSON.stringify({ id, party }),
  });
  return saved;
}

export async function deleteSavedParty(id: string): Promise<void> {
  await apiFetch<{ ok: true }>(`saved-parties?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ============================================================
// VENDEDOR NOVO VIRA CADASTRO (pedido do Rafael, 22/12/2026
// 08:58): ao GERAR um contrato com uma parte vendedora que
// NÃO está nos vendedores salvos, ela é salva automaticamente
// pra aparecer na lista na próxima vez. Dedupe: casa por CPF
// quando houver; sem CPF, por nome normalizado. Se já existir,
// NÃO duplica nem sobrescreve. É best-effort: qualquer falha
// aqui NUNCA bloqueia a geração do contrato.
// ============================================================

export const normalizarNomeParte = (s: any) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

export const cpfDigitosParte = (s: any) => String(s || '').replace(/\D/g, '');

export type ResultadoGarantirParte = 'salva' | 'existente' | 'ignorada' | 'falha';

export async function garantirParteSalva(
  party: PartyDetailedInfo | null | undefined
): Promise<ResultadoGarantirParte> {
  try {
    const nome = String(party?.nome || '').trim();
    if (!party || !nome) return 'ignorada';
    const cpf = cpfDigitosParte(party.cpfCnpj);
    const nomeNorm = normalizarNomeParte(nome);
    const existentes = await fetchSavedParties();
    // Regra do Rafael: COM CPF, casa por CPF; SEM CPF, casa
    // pelo nome normalizado.
    const jaExiste = (existentes || []).some((p) => {
      if (cpf) {
        return cpfDigitosParte(p.cpfCnpj || p.data?.cpfCnpj) === cpf;
      }
      return normalizarNomeParte(p.nome || p.data?.nome) === nomeNorm;
    });
    if (jaExiste) return 'existente';
    await saveParty(party);
    return 'salva';
  } catch {
    return 'falha';
  }
}

// Qual parte do contrato é "a parte vendedora" pro cadastro
// automático: terreno/objeto/locação → o VENDEDOR do contrato
// (na locação, é o locador); exclusividade → o CONTRATADO
// (comprador no módulo — é a "outra parte" do cartão).
export function parteParaCadastroAutomatico(
  contract: { tipo?: string; vendedor?: PartyDetailedInfo; comprador?: PartyDetailedInfo } | null | undefined
): PartyDetailedInfo | null {
  if (!contract) return null;
  if (contract.tipo === 'exclusividade') return contract.comprador || null;
  return contract.vendedor || null;
}
