// "Quem reservou?" / "Editar quem vendeu" num lote reservado: além da decisão
// do Monitoramento, o nome vai para a bolinha, que é o que o link lê.
import { chaveReserva, trocarDono } from "./mapaReservas.js";
import { lerEmpreendimentosCopia } from "./copiaEmpreendimentos.js";
import { criarExecutorSupabase, gravarComTrava, versaoDoRegistro } from "./empreendimentoVersao.js";

export async function donoNaBolinha(supabase: any, ids: string[], dono: string, por: string): Promise<boolean> {
  const porEmp = new Map<string, Set<string>>();
  for (const id of ids) {
    const m = /^dono:([^|]+)\|([^-]+)-(.+)$/.exec(id);
    if (m) porEmp.set(m[1], (porEmp.get(m[1]) || new Set()).add(chaveReserva(m[2], m[3])));
  }
  for (const [emp, chaves] of porEmp) {
    let salvo = false;
    for (let t = 0; t < 4 && !salvo; t++) {
      const { data, error } = await lerEmpreendimentosCopia(supabase, true);
      if (error) throw new Error(String(error.message || error));
      const l = (data || []).find((x: any) => x.id === emp);
      if (!l) { salvo = true; break; }
      const agora = new Date().toISOString();
      const mudou = ((l.data?.mapaPontos || []) as any[]).filter((p) => chaves.has(chaveReserva(p?.quadra, p?.lote)) && trocarDono(p, dono, por, agora));
      if (!mudou.length) { salvo = true; break; }
      salvo = (await gravarComTrava(criarExecutorSupabase(supabase), { id: l.id, userId: "shared", dados: l.data, versaoEsperada: versaoDoRegistro(l.data) })).ok;
    }
    if (!salvo) return false;
  }
  return true;
}
