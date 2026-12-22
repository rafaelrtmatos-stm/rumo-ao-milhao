// ============================================================
// Conexão do WhatsApp do Monitoramento DENTRO do sistema
// (aba Monitor, SOMENTE admin) — pedido do Rafael em 21/12/2026:
// a conexão é feita no próprio Rumo, não por fora.
//
// ConexaoWhatsappLive: consulta o estado REAL da Evolution
// (GET /api/monitoramento/conexao) e, quando ela está acessível
// e desconectada, gera o QR Code (POST /api/monitoramento/conexao/qr)
// e mostra a imagem AQUI pra ele escanear com o celular — igual
// ao modal de conexão do CRM Rafa Arts. Depois de gerar o QR,
// confere o estado a cada poucos segundos até conectar.
//
// GruposWhatsappLive: lista os grupos REAIS da conta conectada
// (GET /api/monitoramento/grupos) com caixas de marcação; salvar
// (POST) grava a seleção no servidor e o webhook passa a ler
// SOMENTE os grupos marcados. Sem seleção salva, o servidor
// sugere pelo nome: REALIZA ALENQUER e Agenda & Cadastros já vêm
// marcados (Paes de Carvalho); os demais, desmarcados.
//
// HONESTIDADE: cada estado é mostrado como ele é — não
// configurado, servidor inacessível (com o motivo), desconectado
// ou conectado. Nenhum estado é fingido: a simulação continua
// sendo o Modo demonstração, com o selo dele.
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  QrCode,
  RefreshCw,
  Save,
  Smartphone,
  Wifi,
  WifiOff,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";

export interface SeloStatusConexao {
  rotulo: string;
  classe: string;
}

interface ConexaoPayload {
  ok: boolean;
  configurada: boolean;
  acessivel: boolean;
  conectado: boolean;
  estado: string;
  mensagem: string;
  numero?: string;
  erro?: string;
}

function seloDoEstado(d: ConexaoPayload | null): SeloStatusConexao | null {
  if (!d) return null;
  if (!d.configurada)
    return { rotulo: "Não configurado", classe: "bg-slate-50 text-slate-500 border-slate-200" };
  if (!d.acessivel)
    return { rotulo: "Servidor inacessível", classe: "bg-red-50 text-red-600 border-red-200" };
  if (d.conectado)
    return { rotulo: "Conectado", classe: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (d.estado === "conectando")
    return { rotulo: "Conectando…", classe: "bg-amber-50 text-amber-700 border-amber-200" };
  return { rotulo: "Não conectado", classe: "bg-amber-50 text-amber-700 border-amber-200" };
}

export function ConexaoWhatsappLive({
  onStatus,
}: {
  onStatus?: (s: SeloStatusConexao | null) => void;
}) {
  const [dados, setDados] = useState<ConexaoPayload | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [qr, setQr] = useState<{ base64?: string; pairingCode?: string } | null>(null);
  const [gerandoQr, setGerandoQr] = useState(false);
  const [erroQr, setErroQr] = useState("");
  const pollingRef = useRef<number | null>(null);

  const carregar = useCallback(async (): Promise<ConexaoPayload | null> => {
    try {
      const r = await authFetch("/api/monitoramento/conexao");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as ConexaoPayload;
      setDados(j);
      onStatus?.(seloDoEstado(j));
      return j;
    } catch {
      const falho: ConexaoPayload = {
        ok: false,
        configurada: false,
        acessivel: false,
        conectado: false,
        estado: "erro_rede",
        mensagem:
          "Não foi possível consultar o servidor do Rumo agora (sem conexão?). Toque em verificar de novo.",
      };
      setDados(falho);
      onStatus?.(null);
      return null;
    } finally {
      setCarregando(false);
    }
  }, [onStatus]);

  useEffect(() => {
    carregar();
    return () => {
      if (pollingRef.current) window.clearInterval(pollingRef.current);
    };
  }, [carregar]);

  const pararPolling = () => {
    if (pollingRef.current) {
      window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  };

  const gerarQr = async () => {
    setGerandoQr(true);
    setErroQr("");
    try {
      const r = await authFetch("/api/monitoramento/conexao/qr", { method: "POST" });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      if (j?.conectado) {
        setQr(null);
        await carregar();
        return;
      }
      setQr({ base64: j?.base64, pairingCode: j?.pairingCode });
      // Confere o estado até conectar (o QR vale por pouco tempo;
      // ~2 min de tentativas). Conectou → limpa o QR e mostra o verde.
      pararPolling();
      let tentativas = 0;
      pollingRef.current = window.setInterval(async () => {
        tentativas++;
        const atual = await carregar();
        if (atual?.conectado || tentativas >= 20) {
          pararPolling();
          if (atual?.conectado) setQr(null);
        }
      }, 6000);
    } catch (e: any) {
      setErroQr(e?.message || "Não foi possível gerar o QR Code agora.");
    }
    setGerandoQr(false);
  };

  if (carregando && !dados) {
    return (
      <p className="text-sm font-semibold text-slate-400">
        Verificando a conexão com o servidor do Monitoramento…
      </p>
    );
  }
  if (!dados) return null;

  if (!dados.configurada) {
    return (
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
        <p className="text-xs text-amber-800 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={14} className="shrink-0 mt-px" />
          O servidor do Monitoramento ainda não foi ligado a este sistema.
        </p>
        <p className="text-xs text-amber-700 font-medium leading-snug">{dados.mensagem}</p>
        <p className="text-xs text-amber-700 font-medium leading-snug">
          Nada está conectado por enquanto — quando as variáveis forem salvas no servidor, o
          botão de conectar com o QR Code aparece aqui mesmo.
        </p>
      </div>
    );
  }

  if (!dados.acessivel) {
    return (
      <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-2">
        <p className="text-xs text-red-700 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={14} className="shrink-0 mt-px" />
          O servidor do Monitoramento não está respondendo.
        </p>
        <p className="text-xs text-red-600 font-medium leading-snug">{dados.mensagem}</p>
        {dados.erro && (
          <p className="text-[11px] text-red-500 font-semibold">Detalhe: {dados.erro}</p>
        )}
        <button
          type="button"
          onClick={() => carregar()}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-red-200 text-red-600 text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all"
        >
          <RefreshCw size={13} /> Verificar de novo
        </button>
      </div>
    );
  }

  if (dados.conectado) {
    return (
      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2">
        <p className="flex items-center gap-2 text-emerald-800 font-black text-base">
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
          </span>
          <Wifi size={18} /> Conectado
        </p>
        {dados.numero && (
          <p className="text-sm text-slate-700">
            <span className="font-bold text-slate-500">Número conectado:</span>{" "}
            <span className="font-black text-slate-800">+{dados.numero}</span>
          </p>
        )}
        <p className="text-xs text-emerald-800/80 font-semibold leading-snug">
          Os grupos marcados na seção abaixo estão sendo lidos em modo somente leitura: o
          monitor não envia, não responde e não apaga nada.
        </p>
        <button
          type="button"
          onClick={() => carregar()}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-700 text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all"
        >
          <RefreshCw size={13} /> Verificar de novo
        </button>
      </div>
    );
  }

  // Acessível, mas desconectado: conectar por aqui.
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 leading-snug">
        O servidor do Monitoramento está no ar. Conecte o WhatsApp como{" "}
        <strong>aparelho conectado</strong> (igual ao WhatsApp Web), escaneando o QR Code com o
        seu celular — em modo <strong>somente leitura</strong>: o monitor não envia, não
        responde e não apaga nada.
      </p>
      {!qr && (
        <button
          type="button"
          onClick={gerarQr}
          disabled={gerandoQr}
          className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <QrCode size={16} /> {gerandoQr ? "Gerando o QR Code…" : "Conectar WhatsApp — mostrar QR Code"}
        </button>
      )}
      {erroQr && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3">
          <p className="text-xs text-red-700 font-bold leading-snug">{erroQr}</p>
        </div>
      )}
      {qr && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-center">
          {qr.base64 ? (
            <img
              src={qr.base64}
              alt="QR Code para conectar o WhatsApp do Monitoramento"
              className="mx-auto w-56 h-56 max-w-full rounded-xl border border-slate-100"
            />
          ) : (
            <p className="text-sm font-bold text-slate-600">
              A Evolution não devolveu a imagem do QR — use o código de pareamento abaixo.
            </p>
          )}
          {qr.pairingCode && (
            <p className="text-sm text-slate-600">
              Código de pareamento:{" "}
              <span className="font-black text-slate-900 tracking-widest">{qr.pairingCode}</span>
            </p>
          )}
          <div className="text-left space-y-1.5">
            {[
              "No seu WhatsApp: Aparelhos conectados → Conectar um aparelho.",
              "Escaneie o QR Code acima (ou digite o código de pareamento). Só você confirma — ninguém conecta por você.",
              "Conectou, esta tela vira “Conectado” sozinha e os grupos aparecem na seção abaixo.",
            ].map((texto, i) => (
              <p key={texto} className="text-xs text-slate-500 font-medium leading-snug flex gap-2">
                <span className="w-5 h-5 rounded-full bg-primary-main text-primary-contrast text-[11px] font-black flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                {texto}
              </p>
            ))}
          </div>
          <p className="text-[11px] text-amber-600 font-bold">
            O QR Code vale por pouco tempo — se vencer, gere outro.
          </p>
          <button
            type="button"
            onClick={gerarQr}
            disabled={gerandoQr}
            className="w-full py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all disabled:opacity-60"
          >
            {gerandoQr ? "Gerando…" : "Gerar outro QR Code"}
          </button>
        </div>
      )}
      <p className="text-[11px] text-slate-400 font-semibold flex items-center gap-1.5">
        <Smartphone size={12} /> Estado conferido no servidor agora há pouco — nada aqui é
        simulação (a simulação é o Modo demonstração, no topo desta aba).
      </p>
    </div>
  );
}

// ── Grupos reais + seleção ──────────────────────────────────

interface GrupoReal {
  jid: string;
  nome: string;
  participantes?: number;
  selecionado: boolean;
  empreendimento: string;
}

export function GruposWhatsappLive({
  opcoesEmpreendimento,
}: {
  opcoesEmpreendimento: string[];
}) {
  const [estado, setEstado] = useState<"carregando" | "ok" | "indisponivel">("carregando");
  const [mensagem, setMensagem] = useState("");
  const [grupos, setGrupos] = useState<GrupoReal[]>([]);
  const [selecaoSugerida, setSelecaoSugerida] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [retornoSalvar, setRetornoSalvar] = useState("");

  const carregar = useCallback(async () => {
    setEstado("carregando");
    try {
      const r = await authFetch("/api/monitoramento/grupos");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!j?.configurada || !j?.acessivel) {
        setMensagem(
          j?.mensagem ||
            "A lista real de grupos aparece quando o servidor do Monitoramento estiver ligado e acessível."
        );
        setEstado("indisponivel");
        return;
      }
      setGrupos(Array.isArray(j.grupos) ? j.grupos : []);
      setSelecaoSugerida(!!j.selecaoSugerida);
      setEstado("ok");
    } catch {
      setMensagem(
        "Não foi possível consultar os grupos agora (sem conexão com o servidor do Rumo?)."
      );
      setEstado("indisponivel");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const salvar = async () => {
    setSalvando(true);
    setRetornoSalvar("");
    try {
      const selecionados = grupos.filter((g) => g.selecionado);
      const nomes: Record<string, string> = {};
      grupos.forEach((g) => {
        nomes[g.jid] = g.nome;
      });
      const r = await authFetch("/api/monitoramento/grupos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grupos: selecionados.map((g) => ({
            jid: g.jid,
            empreendimento: g.empreendimento || undefined,
          })),
          todos: grupos.map((g) => g.jid),
          nomes,
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setRetornoSalvar(j?.mensagem || "Seleção salva.");
      setSelecaoSugerida(false);
    } catch (e: any) {
      setRetornoSalvar(`Não foi possível salvar agora (${e?.message || "sem conexão"}). Tente de novo.`);
    }
    setSalvando(false);
  };

  if (estado === "carregando") {
    return (
      <p className="text-sm font-semibold text-slate-400">Carregando os grupos da conta…</p>
    );
  }

  if (estado === "indisponivel") {
    return (
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
        <p className="text-xs text-slate-600 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={14} className="shrink-0 mt-px" />
          Grupos reais da conta: ainda não dá para listar.
        </p>
        <p className="text-xs text-slate-500 font-medium leading-snug">{mensagem}</p>
        <p className="text-xs text-slate-500 font-medium leading-snug">
          Enquanto isso, as intenções cadastradas abaixo continuam valendo — quando a conexão
          entrar, a lista real aparece aqui e é casada com elas pelo nome do grupo.
        </p>
      </div>
    );
  }

  const totalSel = grupos.filter((g) => g.selecionado).length;

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3 space-y-1">
        <p className="text-xs text-emerald-800 font-bold leading-snug flex items-start gap-1.5">
          <CheckCircle2 size={14} className="shrink-0 mt-px" />
          Grupos reais da conta conectada — marque os que o Monitoramento deve ler.
        </p>
        {selecaoSugerida && (
          <p className="text-xs text-emerald-700 font-medium leading-snug">
            Seleção inicial sugerida pelo nome dos grupos (Realiza Alenquer e Agenda &amp;
            Cadastros já marcados, pro Paes de Carvalho). Confira e toque em Salvar — só depois
            de salvar é que o filtro passa a valer.
          </p>
        )}
      </div>
      {grupos.length === 0 && (
        <p className="text-sm text-slate-400 font-semibold">
          A conta conectada não participa de nenhum grupo.
        </p>
      )}
      {grupos.map((g) => (
        <div
          key={g.jid}
          className={`rounded-xl border p-3 space-y-2.5 ${
            g.selecionado ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-800 break-words">{g.nome}</p>
              {typeof g.participantes === "number" && (
                <p className="text-[11px] text-slate-500 font-semibold">
                  {g.participantes} participantes
                </p>
              )}
            </div>
            <span
              className={`text-[11px] font-black uppercase tracking-wide border rounded-full px-2 py-0.5 shrink-0 ${
                g.selecionado
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-slate-50 text-slate-500 border-slate-200"
              }`}
            >
              {g.selecionado ? "Monitorando" : "Não monitorado"}
            </span>
          </div>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={g.selecionado}
              onChange={(e) =>
                setGrupos((lista) =>
                  lista.map((x) =>
                    x.jid === g.jid ? { ...x, selecionado: e.target.checked } : x
                  )
                )
              }
              className="w-5 h-5 accent-emerald-600 shrink-0"
            />
            <span className="text-xs font-bold text-slate-600">
              Monitorar este grupo (somente leitura)
            </span>
          </label>
          {g.selecionado && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 shrink-0">Empreendimento:</span>
              <select
                value={g.empreendimento}
                onChange={(e) =>
                  setGrupos((lista) =>
                    lista.map((x) =>
                      x.jid === g.jid ? { ...x, empreendimento: e.target.value } : x
                    )
                  )
                }
                className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="">A definir</option>
                {opcoesEmpreendimento.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome}
                  </option>
                ))}
                {g.empreendimento && !opcoesEmpreendimento.includes(g.empreendimento) && (
                  <option value={g.empreendimento}>{g.empreendimento}</option>
                )}
              </select>
            </div>
          )}
        </div>
      ))}
      {grupos.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={salvar}
            disabled={salvando}
            className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Save size={16} />{" "}
            {salvando ? "Salvando…" : `Salvar seleção (${totalSel} grupo${totalSel === 1 ? "" : "s"})`}
          </button>
          {retornoSalvar && (
            <p className="text-xs font-bold text-slate-600 leading-snug">{retornoSalvar}</p>
          )}
          <p className="text-[11px] text-slate-400 font-semibold leading-snug">
            Depois de salvar, o Monitoramento lê SOMENTE os grupos marcados — mensagem de grupo
            fora da seleção é ignorada.
          </p>
        </div>
      )}
    </div>
  );
}
