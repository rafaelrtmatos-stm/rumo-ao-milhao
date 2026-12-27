// Venda em cima da reserva do site (26/12/2026): contas puras.
import { parseFicha } from "./cadastroTexto";

export interface ReservaSite {
  codigo: string; empreendimento_id: string; lotes: string[]; nome: string; mensagem: string;
  situacao: "aberta" | "vendida" | "trocada"; criada_em: string;
}
export type DadosPessoa = Record<string, any>;
export interface Diferenca { campo: string; rotulo: string; reserva: string; novo: string }

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const simples = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Mesma chave do site: "09" e "9" são a mesma quadra. */
export const chaveDoLote = (q: unknown, l: unknown) => [q, l].map((v) => { const t = String(v ?? "").trim(); return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t; }).join("-");
export const chavesDosLotes = (quadra: unknown, lotes: unknown) =>
  String(quadra ?? "").trim() ? String(lotes ?? "").split(/[,;/]/).map((l) => l.trim()).filter(Boolean).map((l) => chaveDoLote(quadra, l)) : [];

/** Dados da reserva no formato da conversa de cadastro. O lote e o
 *  empreendimento valem os que ficaram mesmo reservados. */
export function dadosDaReserva(r: ReservaSite, nomeEmp?: string): DadosPessoa {
  const d: DadosPessoa = parseFicha(r.mensagem.replace(/^.*https?:\/\/.*$/gm, ""));
  if (!d.nome) d.nome = r.nome;
  if (nomeEmp) d.empreendimento = nomeEmp;
  delete d.vendedor;
  if (r.lotes.length) {
    const porQuadra = new Map<string, string[]>();
    for (const k of r.lotes) { const i = k.indexOf("-"), q = k.slice(0, i); porQuadra.set(q, [...(porQuadra.get(q) || []), k.slice(i + 1)]); }
    const [[quadra, lotes], ...outras] = [...porQuadra];
    d.quadra = quadra; d.lote = lotes[0];
    d.lotesExtras = lotes.slice(1);
    d.gruposQuadras = outras.map(([q, l]) => ({ quadra: q, lotes: l }));
  }
  return d;
}

export function mesmaPessoa(a: DadosPessoa, b: DadosPessoa): boolean {
  const x = digitos(a.cpf), y = digitos(b.cpf);
  if (x.length === 11 && y.length === 11) return x === y;
  return !!simples(a.nome) && simples(a.nome) === simples(b.nome);
}

const COMPARAR: Array<[string, string, (v: unknown) => string]> = [
  ["nome", "Nome", simples], ["rg", "RG", simples], ["nascimento", "Nascimento", digitos], ["estadoCivil", "Estado civil", (v) => simples(v).slice(0, 4)],
  ["telefone1", "Telefone", (v) => digitos(v).replace(/^55(?=\d{10,11}$)/, "")], ["telefone2", "Telefone 2", (v) => digitos(v).replace(/^55(?=\d{10,11}$)/, "")],
  ["cep", "CEP", digitos], ["endereco", "Endereço", simples], ["numero", "Número", simples], ["bairro", "Bairro", simples],
];
/** Só o que os dois têm e não bate. O que falta em um, o outro completa. */
export function diferencas(reserva: DadosPessoa, novo: DadosPessoa): Diferenca[] {
  return COMPARAR.flatMap(([campo, rotulo, f]) => {
    const a = f(reserva[campo]), b = f(novo[campo]);
    return a && b && a !== b ? [{ campo, rotulo, reserva: String(reserva[campo]), novo: String(novo[campo]) }] : [];
  });
}
/** Junta os dados da mesma pessoa: o novo, completado pela reserva, com
 *  as escolhas dele por cima. Preço e lote não entram aqui. */
export function juntarPessoa(reserva: DadosPessoa, novo: DadosPessoa, ficaDaReserva: string[]): DadosPessoa {
  const s: DadosPessoa = {};
  for (const [c] of COMPARAR.concat([["cpf", "", digitos]])) {
    const v = ficaDaReserva.includes(c) ? reserva[c] : novo[c] || reserva[c];
    if (v) s[c] = v;
  }
  return s;
}

/** "hoje às 09:12", "ontem às 18:40" ou "24/12 às 10:05". */
export function quandoReservou(iso: string, agora = new Date()): string {
  const d = new Date(iso), dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((dia(agora) - dia(d)) / 86_400_000), h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${n <= 0 ? "hoje" : n === 1 ? "ontem" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${h}`;
}
