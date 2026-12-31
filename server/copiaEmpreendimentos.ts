// CÓPIA DOS EMPREENDIMENTOS NO SERVIDOR (31/12/2026, pedido do Rafael).
// Cada tela e cada mensagem do grupo baixava os 52 empreendimentos inteiros
// (~3 MB). Agora o banco responde só "id e versão" e volta inteiro apenas o
// que mudou. A versão é do gatilho empreendimentos_trava_versao: qualquer
// alteração em `data`, venha de onde vier, sobe o número.
// A conferência é feita SEMPRE, então quem lê nunca vê situação velha.
type Linha = { id: string; data: any };
let copia = new Map<string, { v: string; data: any }>(), inteiraEm = 0;
const INTEIRA_MS = 15 * 60_000; // de tempos em tempos, tudo de novo, por garantia
const versao = (v: unknown) => String(v ?? "");

/** `paraMudar`: devolve objetos só de quem pediu, para poder alterar e gravar. */
export async function lerEmpreendimentosCopia(supabase: any, paraMudar = false): Promise<{ data: Linha[] | null; error: any }> {
  const tudo = async () => {
    const r = await supabase.from("empreendimentos").select("id, data");
    if (r.error || !Array.isArray(r.data)) return { data: null, error: r.error || new Error("cadastro indisponível") };
    copia = new Map(r.data.map((l: Linha) => [l.id, { v: versao(l.data?._versao), data: l.data }]));
    inteiraEm = Date.now();
    return devolver([...copia].map(([id, c]) => ({ id, data: c.data })));
  };
  const devolver = (l: Linha[]) => ({ data: paraMudar ? structuredClone(l) : l, error: null });
  if (!copia.size || Date.now() - inteiraEm > INTEIRA_MS) return tudo();
  const r = await supabase.from("empreendimentos").select("id, v:data->>_versao");
  if (r.error || !Array.isArray(r.data)) return { data: null, error: r.error || new Error("cadastro indisponível") };
  // Veio inteiro em vez de só a versão: usa o que veio.
  if (r.data.some((l: any) => l.data !== undefined)) return devolver(r.data as Linha[]);
  const mudou = r.data.filter((l: any) => { const c = copia.get(l.id); return !c || c.v !== versao(l.v); }).map((l: any) => l.id as string);
  if (mudou.length > r.data.length / 2) return tudo();
  // Mapa novo a cada mudança: quem está usando a lista antiga não é afetado.
  const nova = new Map(copia);
  if (mudou.length) {
    const n = await supabase.from("empreendimentos").select("id, data").in("id", mudou);
    if (n.error || !Array.isArray(n.data)) return { data: null, error: n.error || new Error("cadastro indisponível") };
    for (const l of n.data as Linha[]) nova.set(l.id, { v: versao(l.data?._versao), data: l.data });
  }
  const existe = new Set(r.data.map((l: any) => l.id));
  for (const id of nova.keys()) if (!existe.has(id)) nova.delete(id);
  copia = nova;
  return devolver([...nova].map(([id, c]) => ({ id, data: c.data })));
}
export const esquecerCopia = () => { copia = new Map(); inteiraEm = 0; };
