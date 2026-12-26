// Contas da aba Transmissão (26/12/2026): período, horários e texto.
export type Situacao = "interesse" | "parou" | "espera" | "conferir" | "comprou" | "fora" | "nao_quer" | "lendo";
export interface Pessoa {
  jid: string; nome: string; fone: string; chama: string; situacao: Situacao;
  corrigido: boolean; resumo: string; frase: string; em: string;
}
export type Periodo = "7" | "30" | "tudo" | "datas";

const DIA = 86_400_000;
export const INTERVALOS = [30, 60, 90, 120, 180, 300, 600, 900];
export const rotuloIntervalo = (s: number) => (s < 60 ? `${s} seg` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60}` : `${s / 60} min`);
/** Data local no formato do campo de data (AAAA-MM-DD). */
export const dataLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function noPeriodo(em: string, p: Periodo, de: string, ate: string, agora = new Date()): boolean {
  if (p === "tudo") return true;
  const dia = dataLocal(new Date(em));
  if (p === "datas") return (!de || dia >= de) && (!ate || dia <= ate);
  return dia >= dataLocal(new Date(agora.getTime() - Number(p) * DIA));
}

const minutos = (h: string) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
export const janelaValida = (i: string, f: string) => /^\d\d:\d\d/.test(i) && /^\d\d:\d\d/.test(f) && minutos(i) < minutos(f);

/** Horário de cada envio: intervalo fixo, só dentro do horário permitido. */
export function montarAgenda(quantos: number, intervalo: number, inicio: string, fim: string, desde: number): number[] {
  if (!janelaValida(inicio, fim)) return [];
  const i = minutos(inicio), f = minutos(fim);
  const encaixar = (t: number) => {
    const d = new Date(t), m = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    if (m >= i && m < f) return t;
    if (m >= f) d.setDate(d.getDate() + 1);
    d.setHours(Math.floor(i / 60), i % 60, 0, 0);
    return d.getTime();
  };
  const saida: number[] = [];
  for (let n = 0; n < quantos; n++) saida.push(encaixar(n ? saida[n - 1] + intervalo * 1000 : desde));
  return saida;
}

export function duracao(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(m / 60);
  return h ? `${h}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m} min`;
}

/** O cumprimento já entra sozinho: se ele escrever de novo, não repete. */
export const semCumprimento = (r: string) => {
  const t = r.trim().replace(/^(bom dia|boa tarde|boa noite|ol[áa]|oi)(?![\p{L}])[\s,!.]*/iu, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export function montarMensagem(p: Pick<Pessoa, "chama" | "frase">, recado: string, porPessoa: boolean, quando: number): string {
  const h = new Date(quando).getHours();
  const oi = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  return [`${oi}${p.chama ? `, ${p.chama}` : ""}!`, porPessoa ? p.frase : "", semCumprimento(recado)].filter(Boolean).join(" ");
}
