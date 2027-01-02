// Avisos do servidor para as telas abertas (01/01/2027, como no CRM Rafa):
// em vez de perguntar de tempo em tempo, a tela espera o aviso e busca só
// naquele momento, com o login de quem usa. O aviso não traz conteúdo.
export type TipoAviso = "mensagem" | "recibo" | "marcacao" | "mapa" | "mapa_lido" | "voltou";
type Ouvinte = (tipo: TipoAviso, emp?: string) => void;

const ouvintes = new Set<Ouvinte>();
let ligado = false, conectado = false, jaConectou = false;
const TIPOS: TipoAviso[] = ["mensagem", "recibo", "marcacao", "mapa", "mapa_lido"];
const contar = (t: TipoAviso, emp?: string) => ouvintes.forEach((f) => { try { f(t, emp); } catch { /* um ouvinte não derruba os outros */ } });

function ligar() {
  if (ligado) return;
  const url = import.meta.env?.VITE_SUPABASE_URL, chave = import.meta.env?.VITE_SUPABASE_ANON_KEY;
  if (!url || !chave) return;
  ligado = true;
  void import("@supabase/supabase-js").then(({ createClient }) => {
    const c = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false, storageKey: "wa-avisos-tela" } });
    let canal = c.channel("wa-avisos");
    for (const t of TIPOS) canal = canal.on("broadcast", { event: t }, (m: any) => contar(t, typeof m?.payload?.emp === "string" ? m.payload.emp : undefined));
    canal.subscribe((s: string) => {
      conectado = s === "SUBSCRIBED";
      if (!conectado) return;
      // Caiu e voltou: o que chegou no meio se perdeu.
      if (jaConectou) contar("voltou");
      jaConectou = true;
    });
  }).catch(() => { ligado = false; });
}
/** Sem conexão de avisos, quem usa cai numa conferência mais espaçada. */
export const avisosConectados = () => conectado;
export function ouvirAvisos(f: Ouvinte): () => void {
  ouvintes.add(f);
  ligar();
  return () => { ouvintes.delete(f); };
}

/** Junta avisos seguidos numa busca só e guarda os que chegam com a tela
 *  em segundo plano para quando ela voltar. Devolve [pedir, parar]. */
export function buscaPorAviso(buscar: () => void, intervaloMs = 3000): [() => void, () => void] {
  let t: ReturnType<typeof setTimeout> | null = null, ultima = 0, guardado = false;
  const pedir = () => {
    if (document.visibilityState !== "visible") { guardado = true; return; }
    if (t) return;
    t = setTimeout(() => { t = null; ultima = Date.now(); buscar(); }, Math.max(400, ultima + intervaloMs - Date.now()));
  };
  const voltou = () => { if (document.visibilityState === "visible" && guardado) { guardado = false; pedir(); } };
  document.addEventListener("visibilitychange", voltou);
  return [pedir, () => { if (t) clearTimeout(t); document.removeEventListener("visibilitychange", voltou); }];
}
