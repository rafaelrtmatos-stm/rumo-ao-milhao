// Notificação de ligação com o sistema fechado (26/12/2026).
import { authFetch } from "../lib/authFetch";

export const avisosPossiveis = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const ehIphone = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);
export const naTelaDeInicio = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;

const bytes = (b64: string) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function api(corpo?: unknown) {
  const r = await authFetch("/api/whatsapp/avisos", corpo ? { method: "POST", body: JSON.stringify(corpo) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || "Não consegui agora. Tente de novo.");
  return j;
}
const inscricaoAtual = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
export const avisosLigados = async () => avisosPossiveis() && Notification.permission === "granted" && !!(await inscricaoAtual());

export async function ligarAvisos(): Promise<boolean> {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("O aparelho não deixou. Libere as notificações deste sistema nos ajustes do celular.");
  const { chave } = await api();
  const reg = await navigator.serviceWorker.ready;
  const i = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(chave) }));
  return (await api({ inscricao: i.toJSON() })).chegou === true;
}
export async function desligarAvisos() {
  const i = await inscricaoAtual();
  if (!i) return;
  await api({ inscricao: i.toJSON(), desligar: true });
  await i.unsubscribe();
}
