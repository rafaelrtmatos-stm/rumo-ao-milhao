// ─────────────────────────────────────────────────────────────
// PIX EM FONTE ÚNICA (regra do Rafael, 27/12/2026 23:18)
// Chave e beneficiário moram NUM LUGAR SÓ: a configuração do Rumo
// (app_config compartilhada — Configurações → Pix). Quem precisar
// do Pix (recibos, o cartão da /reserva/, o cartão-imagem do fim do
// cadastro, o compartilhar dentro do sistema) lê daqui. Trocar lá
// muda em tudo ao mesmo tempo. Nada de chave copiada em código.
// ─────────────────────────────────────────────────────────────
import { lerConfigCompartilhada } from "./configCompartilhada.js";
import { gerarPixPayload, normalizarChavePix } from "../src/lib/pix.js";

export interface PixFonte {
  /** Chave como está salva na configuração (ex.: CNPJ formatado). */
  chave: string;
  /** Nome que o banco mostra pra quem paga (payload). */
  nomeBeneficiario: string;
  /** Nome de exibição no cartão (nome fantasia). */
  nomeCartao: string;
  cidade: string;
}

/** Espelha a normalização do app (dbService.normalizarConfigPix):
 *  campo canônico primeiro, legado (pixChave, pixNome...) depois. */
export function pixDaConfig(cfg: Record<string, any> | null | undefined): PixFonte | null {
  if (!cfg || typeof cfg !== "object") return null;
  const chave = String(cfg.chavePix || cfg.pixChave || "").trim();
  if (!chave) return null;
  return {
    chave,
    nomeBeneficiario: String(
      cfg.nomeBeneficiario || cfg.pixNome || cfg.razaoSocial || cfg.bancoTitular || "RECEBEDOR"
    ).trim(),
    nomeCartao: String(
      cfg.nomeFantasia || cfg.bancoNomeFantasia || cfg.razaoSocial || cfg.bancoTitular ||
        cfg.nomeBeneficiario || cfg.pixNome || ""
    ).trim(),
    cidade: String(cfg.cidadeBeneficiario || cfg.pixCidade || "Santarém").trim() || "Santarém",
  };
}

/** Lê o Pix da fonte única (config compartilhada do Rumo). */
export async function lerPixFonteUnica(): Promise<PixFonte | null> {
  return pixDaConfig(await lerConfigCompartilhada());
}

/** Payload BR Code (copia e cola) da entrada, com o valor. */
export function payloadPix(pix: PixFonte, valor: number, descricao: string): string {
  return gerarPixPayload({
    chavePix: pix.chave,
    nomeBeneficiario: pix.nomeBeneficiario,
    cidadeBeneficiario: pix.cidade,
    valor,
    descricao,
  });
}

/** Chave formatada pra exibição: CNPJ e CPF com a máscara. */
export function formatarChavePix(chave: string): string {
  const d = String(chave || "").replace(/\D/g, "");
  if (d.length === 14 && !String(chave).includes("@")) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11 && !String(chave).includes("@") && !String(chave).includes("(")) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return String(chave || "").trim();
}

/** "PAES DE CARVALHO" → "Paes de Carvalho"; "IMOBILIÁRIA GEO
 *  FLORESTAL" → "Imobiliária Geo Florestal" (título em português,
 *  com de/da/do/das/dos/e minúsculos no meio). */
const MINUSCULAS_PT = new Set(["de", "da", "do", "das", "dos", "e"]);
export function nomeExibicao(nome: string): string {
  return String(nome || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((p, i) => (i > 0 && MINUSCULAS_PT.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

/** Valor em reais no formato do cartão: "R$ 500,00". */
export function formatarValorPix(valor: number): string {
  return `R$ ${Number(valor || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export { normalizarChavePix };
