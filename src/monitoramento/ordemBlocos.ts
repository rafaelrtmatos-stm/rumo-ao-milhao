// Ordem dos blocos do Painel do Monitoramento (ordem do Rafael,
// 29/12/2026): ele quer organizar a própria aba — o que vem
// primeiro, subir e descer os blocos — pela engrenagem da página,
// que abre as Configurações DESTA aba. A ordem é DELE: salva no
// servidor, por usuário (payload da Central: `ordemBlocos`), e
// reabrir o app mantém a ordem. Sem ordem salva, vale a ordem em
// que a tela sempre abriu (ORDEM_PADRAO_BLOCOS). Contas puras,
// sem React — a tela (CentralMonitoramento) e a Configuração
// (ConfigMonitoramento) consomem daqui.

export interface BlocoMonitoramento {
  id: string;
  rotulo: string;
  /** Aviso de que o bloco é condicional (só aparece às vezes). */
  nota?: string;
}

/** Os blocos que o Painel renderiza hoje, na ordem de sempre.
 *  O botão "+ Marcar lote" NÃO é bloco: é ação fixa no topo. */
export const BLOCOS_MONITORAMENTO: BlocoMonitoramento[] = [
  { id: "vencendo", rotulo: "Aviso de reservas vencendo", nota: "Só aparece quando tem reserva sua perto de vencer" },
  { id: "ranking", rotulo: "Ranking" },
  { id: "horarios", rotulo: "Horários das reservas" },
  { id: "precisa", rotulo: "Precisa de você", nota: "Só aparece quando tem pendência" },
  { id: "mapa", rotulo: "Mapa por corretor" },
  { id: "mapas", rotulo: "Mapas recebidos" },
  { id: "grupos", rotulo: "Grupos monitorados" },
];

export const ORDEM_PADRAO_BLOCOS: string[] = BLOCOS_MONITORAMENTO.map((b) => b.id);

/**
 * Junta a ordem salva com a padrão: valem os ids conhecidos, na
 * ordem salva (sem repetir); bloco que a ordem salva não conhece
 * (bloco novo) entra no fim, na posição da ordem padrão; id
 * desconhecido é descartado. Sem ordem salva → a padrão inteira.
 */
export function ordenarBlocos(salva?: readonly string[] | null): string[] {
  const conhecidos = new Set(ORDEM_PADRAO_BLOCOS);
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const id of salva || []) {
    if (conhecidos.has(id) && !vistos.has(id)) {
      vistos.add(id);
      saida.push(id);
    }
  }
  for (const id of ORDEM_PADRAO_BLOCOS) if (!vistos.has(id)) saida.push(id);
  return saida;
}

/** Duas ordens são a mesma? (mesmos ids, na mesma posição).
 *  É a conta que a Configuração usa pra saber se o rascunho que
 *  ele montou com as setas difere da ordem salva — sem diferir,
 *  não há o que gravar no OK. */
export function mesmaOrdem(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Sobe (dir = -1) ou desce (dir = +1) um bloco na ordem; nas
 *  pontas (ou com id fora da lista) devolve a ordem sem mudar. */
export function moverBloco(ordem: readonly string[], id: string, dir: -1 | 1): string[] {
  const lista = [...ordem];
  const i = lista.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= lista.length) return lista;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  return lista;
}
