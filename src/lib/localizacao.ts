// ─────────────────────────────────────────────────────────────────────────────
// Leitor ÚNICO de localização (25/12/2026). Antes havia várias cópias dessa
// leitura, e as que rodavam ao salvar e ao abrir o sistema não entendiam graus
// (2°29'33.2"S). Quando não liam, gravavam o CENTRO DA CIDADE sem avisar — foi
// assim que Mararu Ville, Mararu Ville 2 e Sol Nascente foram parar no centro
// de Santarém. Regra: ou o ponto sai do que foi colado, ou fica sem ponto.
// Usado pela tela e pelo servidor (/api/resolve-maps-url).
// ─────────────────────────────────────────────────────────────────────────────
export interface Ponto { lat: number; lng: number }

const NUM = "(-?\\d{1,3}\\.\\d+)";
const SEP = "(?:,|%2C)\\s*\\+?";

function ponto(lat: number, lng: number): Ponto | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

function decodificar(s: string): string {
  try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; }
}

/** Lê link longo do Google Maps, graus/minutos/segundos ou decimal. Não acessa a internet. */
export function lerLocalizacao(texto?: string | null): Ponto | null {
  const bruto = String(texto || "").trim();
  if (!bruto) return null;

  // 1. Pino exato do link (!3dLAT!4dLNG). O último é o do lugar aberto.
  const pinos = [...bruto.matchAll(new RegExp(`!3d${NUM}!4d${NUM}`, "g"))];
  if (pinos.length) {
    const p = pinos[pinos.length - 1];
    return ponto(parseFloat(p[1]), parseFloat(p[2]));
  }

  // 2. Graus: 2°29'33.2"S 54°41'06.3"W (também dentro de link e com aspas do iPhone)
  const dms = decodificar(bruto)
    .replace(/[‘’′´`]/g, "'").replace(/[“”″]|''/g, '"').replace(/º/g, "°")
    .match(/(\d{1,2})\s*°\s*(\d{1,2})\s*'\s*(\d{1,2}(?:[.,]\d+)?)\s*"?\s*([NS])[\s,;]*(\d{1,3})\s*°\s*(\d{1,2})\s*'\s*(\d{1,2}(?:[.,]\d+)?)\s*"?\s*([EWOL])/i);
  if (dms) {
    const graus = (g: string, m: string, s: string) => Number(g) + Number(m) / 60 + parseFloat(s.replace(",", ".")) / 3600;
    const lat = graus(dms[1], dms[2], dms[3]) * (/s/i.test(dms[4]) ? -1 : 1);
    const lng = graus(dms[5], dms[6], dms[7]) * (/[wo]/i.test(dms[8]) ? -1 : 1);
    return ponto(lat, lng);
  }

  // 3. Decimal puro: -2.447, -54.805
  const dec = bruto.match(/^\(?\s*(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)\s*\)?$/);
  if (dec) return ponto(parseFloat(dec[1]), parseFloat(dec[2]));

  // 4. Ponto pesquisado no link; por último o centro da tela (@lat,lng).
  for (const re of [
    new RegExp(`[?&](?:q|query|destination|daddr|ll|sll)=(?:loc:)?${NUM}${SEP}${NUM}`, "i"),
    new RegExp(`/maps/(?:search/|place/|dir/+)?${NUM}${SEP}${NUM}`, "i"),
    new RegExp(`@${NUM},${NUM}`),
  ]) {
    const m = bruto.match(re);
    if (m) return ponto(parseFloat(m[1]), parseFloat(m[2]));
  }
  return null;
}

/** Link do Google (curto ou longo) — só esses o servidor pode abrir. */
export function ehLinkGoogleMaps(texto?: string | null): boolean {
  try {
    const u = new URL(String(texto || "").trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    return /^(?:maps\.app\.goo\.gl|goo\.gl|g\.co|(?:[a-z0-9-]+\.)*google\.com(?:\.br)?)$/i.test(u.hostname);
  } catch { return false; }
}

/** Link que abre o ponto exato no Google Maps. */
export function linkDoPonto(p: Ponto): string {
  return `https://www.google.com/maps?q=${Number(p.lat.toFixed(7))},${Number(p.lng.toFixed(7))}`;
}

/** O que foi colado manda: acerta lat/lng e deixa o link clicável. Sem leitura, não inventa ponto. */
export function aplicarLocalizacao<T extends Record<string, any>>(dev: T): T {
  const texto = String(dev.mapaLocalizacaoUrl || dev.googleMapsUrl || dev.linkGoogleMaps || dev.localizacaoMapaUrl || dev.linkMapa || "").trim();
  const p = lerLocalizacao(texto);
  if (!p) return dev;
  const link = /^https?:/i.test(texto) ? texto : linkDoPonto(p);
  return { ...dev, lat: p.lat, lng: p.lng, mapaLocalizacaoUrl: link, googleMapsUrl: link, coordsResolvidas: true };
}
