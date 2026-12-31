import { apagarCopia } from "./lib/copiaMonitoramento";
import { apagarUltimoMapa } from "./monitoramento/ultimoMapa";
import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { LoginScreen, SetupScreen } from "./auth";
import { ContratosPublicRoutes } from "./contratos/ContratosApp";
import "./index.css";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
// Fix Vite/Webpack: ícones padrão do Leaflet não carregam sem isso
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});
import { initSyncListeners } from "./syncService";
import { guardarCodigoDoLink, temCodigoDoLinkGuardado } from "./components/ReservaNaVenda";
import { TelaPublicaContinuar } from "./components/TelaPublicaContinuar";
import { deveMostrarTelaPublica } from "./lib/continuarPublico";
import { EVENTO_SESSAO_EXPIRADA } from "./lib/authFetch";

// Inicializa listeners de sync offline/online ao carregar o app
initSyncListeners();

// ── Service Worker (offline de verdade) ──────────────────────────────────────
// Registra o /sw.js (casca do app + mapas em cache). Sem este registro o
// sw.js era código morto e o app não abria sem internet.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

// ── Trava de zoom do app (regra do Rafael, 21/12/2026) ───────────────────────
// Igual a um aplicativo nativo: pinça e toque duplo NÃO ampliam a
// interface. O zoom só existe dentro dos mapas (Leaflet), que cuidam do
// próprio gesto — eventos nascidos dentro de .leaflet-container ficam
// fora das guardas. (O iOS Safari ignora user-scalable=no da meta tag;
// quem trava de verdade são estas guardas + o touch-action no CSS.)
const nasceuNoMapa = (e: Event) =>
  !!(e.target as HTMLElement | null)?.closest?.(".leaflet-container");
document.addEventListener(
  "gesturestart",
  (e) => {
    if (!nasceuNoMapa(e)) e.preventDefault();
  },
  { passive: false }
);
let ultimoTouchEnd = 0;
document.addEventListener(
  "touchend",
  (e) => {
    const agora = Date.now();
    if (agora - ultimoTouchEnd < 300 && !nasceuNoMapa(e)) e.preventDefault();
    ultimoTouchEnd = agora;
  },
  { passive: false }
);

// Seções disponíveis no sistema
export const ALL_SECTIONS = [
  "dashboard",
  "vendas",
  "empreendimentos",
  "proprietarios",
  "contratos",
  "clientes",
  "aniversarios",
  "calculadora",
  "config",
  "usuarios",
] as const;

// Permissões padrão para usuários não-admin
export const DEFAULT_NON_ADMIN_PERMISSIONS: Record<string, boolean> = {
  dashboard: true,
  vendas: true,
  empreendimentos: true,
  proprietarios: true,
  contratos: true,
  clientes: true,
  aniversarios: true,
  calculadora: true,
  config: false,
  usuarios: false,
};

// ── JWT helpers ───────────────────────────────────────────────────────────────
const TOKEN_KEY = "rumo_auth_token";
const OFFLINE_USER_KEY = "rumo_offline_user";

function saveOfflineUser(user: { id: string; email: string; isAdmin: boolean; permissions: Record<string, boolean> }) {
  try { localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(user)); } catch {}
}

function getOfflineUser(): { id: string; email: string; isAdmin: boolean; permissions: Record<string, boolean> } | null {
  try {
    const raw = localStorage.getItem(OFFLINE_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine;
}

export function getAuthToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setAuthToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem('token', token);
  } catch {}
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('token');
  } catch {}
  apagarCopia();
  apagarUltimoMapa();
}

export { authFetch } from "./lib/authFetch";
// ─────────────────────────────────────────────────────────────────────────────

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 32, fontFamily: "monospace", background: "#fff1f1", minHeight: "100vh" }}>
          <h2 style={{ color: "#c00", marginBottom: 16 }}>Erro no app — copie e envie para suporte:</h2>
          <pre style={{ background: "#fff", border: "1px solid #fcc", padding: 16, borderRadius: 8, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
            {this.state.error.message}
            {"\n\n"}
            {this.state.error.stack}
          </pre>
          <button
            onClick={() => this.setState({ error: null })}
            style={{ marginTop: 16, padding: "8px 24px", background: "#c00", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer" }}
          >
            Tentar novamente
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type AuthState =
  | { status: "loading" }
  | { status: "setup" }
  | { status: "login" }
  | { status: "authenticated"; isAdmin: boolean; userId: string; email: string; permissions: Record<string, boolean> };

// E-mail lembrado neste aparelho (pro campo da área do corretor já vir
// preenchido): o do perfil offline salvo ou o do último login.
const EMAIL_LEMBRADO_KEY = "continuar_email";
function lerEmailSalvo(): string {
  const offline = getOfflineUser();
  if (offline?.email) return offline.email;
  try { return localStorage.getItem(EMAIL_LEMBRADO_KEY) || ""; } catch { return ""; }
}

function Root() {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  // Aviso "sessão expirada" na tela de login (correção do "Erro 401"
  // seco ao salvar, 28/12/2026): ligado quando a sessão cai por
  // expiração — na revalidação da abertura ou no evento do authFetch.
  const [avisoSessao, setAvisoSessao] = useState<boolean>(false);
  // A visita veio pelo link "Continuar a venda" da mensagem? (o código
  // foi guardado por guardarCodigoDoLink, antes do login)
  const [temCodigoContinuar] = useState<boolean>(() => temCodigoDoLinkGuardado());

  const checkAuth = async () => {
    const token = getAuthToken();
    const offlineUser = getOfflineUser();

    // ── ACESSO IMEDIATO COM SESSÃO SALVA (Stale-While-Revalidate) ────────────
    // Se o usuário já tiver token e perfil salvo, autentica no instante 0
    if (token && offlineUser) {
      setAuth({
        status: "authenticated",
        isAdmin: offlineUser.isAdmin,
        userId: offlineUser.id,
        email: offlineUser.email,
        permissions: offlineUser.permissions,
      });

      // Se estiver offline, já está resolvido
      if (isOffline()) return;

      // Em segundo plano (sem bloquear a tela), revalida a sessão com o servidor
      fetch("/api/auth/user", {
        credentials: "include",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      })
        .then(async (res) => {
          if (res.ok) {
            const user = await res.json();
            // Renovação deslizante: o servidor devolve um token novo
            // nesta resposta — adotar empurra o vencimento pra frente
            // a cada abertura do app.
            if (user?.token) setAuthToken(user.token);
            if (user?.id) {
              saveOfflineUser({ id: user.id, email: user.email ?? "", isAdmin: user.isAdmin ?? false, permissions: user.permissions ?? {} });
              setAuth({
                status: "authenticated",
                isAdmin: user.isAdmin ?? false,
                userId: user.id,
                email: user.email ?? "",
                permissions: user.permissions ?? {},
              });
            }
          } else if (res.status === 401) {
            clearAuthToken();
            setAvisoSessao(true);
            setAuth({ status: "login" });
          }
        })
        .catch(() => {});
      return;
    }

    if (isOffline()) {
      setAuth({ status: "login" });
      return;
    }

    try {
      // 1. Verificar se precisa de setup (com timeout curto)
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      let setupRes: Response | null = null;
      try {
        setupRes = await fetch("/api/auth/setup", { signal: controller.signal });
      } catch { /* rede lenta ou offline — ignorar setup check */ }
      clearTimeout(timeout);

      if (setupRes?.ok) {
        const { needsSetup } = await setupRes.json();
        if (needsSetup) {
          setAuth({ status: "setup" });
          return;
        }
      }

      // 2. Sem token → login
      if (!token) {
        setAuth({ status: "login" });
        return;
      }

      // 3. Validar token com o servidor
      const userRes = await fetch("/api/auth/user", {
        credentials: "include",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      if (userRes.ok) {
        const user = await userRes.json();
        if (user?.token) setAuthToken(user.token);
        if (user?.id) {
          // Salvar perfil para uso offline futuro
          saveOfflineUser({ id: user.id, email: user.email ?? "", isAdmin: user.isAdmin ?? false, permissions: user.permissions ?? {} });
          setAuth({
            status: "authenticated",
            isAdmin: user.isAdmin ?? false,
            userId: user.id,
            email: user.email ?? "",
            permissions: user.permissions ?? {},
          });
          return;
        }
      }

      // 401 explícito = token inválido → limpar e ir para login
      if (userRes.status === 401) {
        clearAuthToken();
        setAvisoSessao(true);
        setAuth({ status: "login" });
        return;
      }

      // 5xx ou erro de rede → se tem sessão offline salva, usar
      if (token && offlineUser) {
        console.log("[auth] Erro de servidor — usando sessão offline salva");
        setAuth({
          status: "authenticated",
          isAdmin: offlineUser.isAdmin,
          userId: offlineUser.id,
          email: offlineUser.email,
          permissions: offlineUser.permissions,
        });
        return;
      }

      setAuth({ status: "login" });
    } catch {
      // Erro de rede — usar sessão offline se disponível
      if (token && offlineUser) {
        console.log("[auth] Sem rede — usando sessão offline salva");
        setAuth({
          status: "authenticated",
          isAdmin: offlineUser.isAdmin,
          userId: offlineUser.id,
          email: offlineUser.email,
          permissions: offlineUser.permissions,
        });
        return;
      }
      setAuth({ status: "login" });
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  // Sessão expirada no meio do uso (evento do authFetch, disparado
  // no primeiro 401 com token): limpa o token morto e leva pro
  // login COM o aviso — em vez do "Erro 401" seco nas gravações.
  useEffect(() => {
    const aoExpirar = () => {
      setAvisoSessao(true);
      clearAuthToken();
      setAuth({ status: "login" });
    };
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, aoExpirar);
    return () => window.removeEventListener(EVENTO_SESSAO_EXPIRADA, aoExpirar);
  }, []);

  const handleLogin = async (loginData?: any) => {
    // Salva o token JWT retornado pelo servidor
    if (loginData?.token) {
      setAuthToken(loginData.token);
      setAvisoSessao(false);
    }
    if (loginData?.email) {
      try { localStorage.setItem(EMAIL_LEMBRADO_KEY, loginData.email); } catch {}
    }
    // Busca dados atualizados do usuário
    try {
      const res = await authFetch("/api/auth/user");
      if (res.ok) {
        const user = await res.json();
        // Salvar perfil para uso offline
        saveOfflineUser({ id: user.id, email: user.email ?? "", isAdmin: user.isAdmin ?? false, permissions: user.permissions ?? {} });
        setAuth({
          status: "authenticated",
          isAdmin: user.isAdmin ?? false,
          userId: user.id,
          email: user.email ?? "",
          permissions: user.permissions ?? {},
        });
        return;
      }
    } catch {}
    // Fallback: usa os dados que vieram do login diretamente
    if (loginData?.id) {
      saveOfflineUser({ id: loginData.id, email: loginData.email ?? "", isAdmin: loginData.isAdmin ?? false, permissions: loginData.permissions ?? {} });
      setAuth({
        status: "authenticated",
        isAdmin: loginData.isAdmin ?? false,
        userId: loginData.id,
        email: loginData.email ?? "",
        permissions: loginData.permissions ?? {},
      });
    } else {
      setAuth({ status: "login" });
    }
  };

  const handleLogout = async () => {
    try {
      await authFetch("/api/auth/logout", { method: "POST" });
    } catch {}
    clearAuthToken();
    try { localStorage.removeItem(OFFLINE_USER_KEY); } catch {}
    setAuth({ status: "login" });
  };

  if (auth.status === "loading") {
    // Manter tela verde enquanto verifica autenticação — sem piscar
    return (
      <div ref={(el) => { if (el) document.getElementById("root")?.classList.add("ready"); }}
        style={{ minHeight: "100vh", background: "#0d200d" }} />
    );
  }

  if (auth.status === "setup") {
    return <SetupScreen onSetupComplete={() => setAuth({ status: "login" })} />;
  }

  if (auth.status === "login") {
    // Link "Continuar a venda" aberto sem sessão: em vez da parede de
    // login, a tela pública do cliente (mensagem de encerramento +
    // portinha da área do corretor). Com sessão, nem se chega aqui:
    // o App consome o código e abre a continuação direto, como sempre.
    if (deveMostrarTelaPublica(temCodigoContinuar, false)) {
      return <TelaPublicaContinuar onLogin={handleLogin} emailInicial={lerEmailSalvo()} />;
    }
    return <LoginScreen onLogin={handleLogin} avisoSessao={avisoSessao} />;
  }

  // Permissões efetivas
  const effectivePermissions: Record<string, boolean> = auth.isAdmin
    ? Object.fromEntries(ALL_SECTIONS.map((s) => [s, true]))
    : { ...DEFAULT_NON_ADMIN_PERMISSIONS, ...auth.permissions };

  return (
    <App
      onLogout={handleLogout}
      isAdmin={auth.isAdmin}
      userId={auth.userId}
      userEmail={auth.email}
      userPermissions={effectivePermissions}
    />
  );
}

// ── Rotas públicas do módulo Contratos (junção, fase 1) ─────────────────────
// /assinar/:token, /cadastro, /cadastro/:id, /cadastro-cliente e /validar
// abrem SEM login — são links que vão para clientes. Elas são resolvidas
// aqui, antes de qualquer barreira de autenticação do Rumo.
function isContratosPublicPath(pathname: string): boolean {
  return (
    pathname === "/cadastro" ||
    pathname === "/cadastro-cliente" ||
    pathname.startsWith("/cadastro/") ||
    pathname.startsWith("/assinar/") ||
    pathname === "/validar"
  );
}

guardarCodigoDoLink();
ReactDOM.createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    {isContratosPublicPath(window.location.pathname) ? (
      <ContratosPublicRoutes />
    ) : (
      <Root />
    )}
  </ErrorBoundary>
);
