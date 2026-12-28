// Tela pública do link "Continuar a venda" (item 6 do pacote de
// 27/12/2026, desenho aprovado pelo Rafael na prévia): o cliente que
// toca no link da mensagem cai aqui — uma tela limpa com a marca
// Rafael Tavares Corretor, o aviso de que a parte dele acabou e
// NENHUM dado do cadastro. No rodapé, discreta, fica a portinha da
// área do corretor: com a senha do sistema (o login que já existe),
// o corretor entra e cai direto na continuação daquela venda.
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Eye, EyeOff, Lock, X } from "lucide-react";
import {
  lerBloqueioSenha,
  limparBloqueioSenha,
  minutosRestantesBloqueio,
  registrarFalhaSenha,
  type EstadoBloqueioSenha,
} from "../lib/continuarPublico";

function SeloCorretor({ tamanho = "grande" }: { tamanho?: "grande" | "pequeno" }) {
  const caixa = tamanho === "grande" ? "w-20 h-20 rounded-[26px]" : "w-11 h-11 rounded-[14px]";
  const letra = tamanho === "grande" ? "text-[28px]" : "text-[15px]";
  return (
    <div className={`${caixa} bg-black flex items-center justify-center shadow-2xl overflow-hidden border border-white/10 shrink-0`}>
      <div className={`flex items-baseline font-sans font-black tracking-tighter ${letra}`}>
        <span className="text-white">R</span>
        <span className="bg-gradient-to-br from-amber-200 via-amber-500 to-amber-700 bg-clip-text text-transparent">T</span>
      </div>
    </div>
  );
}

export function TelaPublicaContinuar({ onLogin, emailInicial = "" }: { onLogin: (data: any) => void; emailInicial?: string }) {
  const [folhaAberta, setFolhaAberta] = useState(false);
  const [email, setEmail] = useState(emailInicial);
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState("");
  const [entrando, setEntrando] = useState(false);
  const [bloqueio, setBloqueio] = useState<EstadoBloqueioSenha>(() => lerBloqueioSenha(localStorage, Date.now()));

  useEffect(() => {
    if (!folhaAberta) return;
    setBloqueio(lerBloqueioSenha(localStorage, Date.now()));
    const t = (e: KeyboardEvent) => e.key === "Escape" && setFolhaAberta(false);
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, [folhaAberta]);

  const minutosTravado = minutosRestantesBloqueio(bloqueio, Date.now());
  const travado = minutosTravado > 0;

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (travado || entrando) return;
    setEntrando(true);
    setErro("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: senha }),
        credentials: "include",
      });
      const texto = await res.text();
      let dados: any = {};
      try { dados = JSON.parse(texto); } catch { throw new Error("Servidor indisponível. Tente novamente mais tarde."); }
      if (!res.ok) throw new Error(dados.error || "E-mail ou senha incorretos.");
      limparBloqueioSenha(localStorage);
      onLogin(dados); // o Root autentica e o App consome o código: cai na continuação desta venda
    } catch (err: any) {
      const novo = registrarFalhaSenha(localStorage, Date.now());
      setBloqueio(novo);
      const min = minutosRestantesBloqueio(novo, Date.now());
      setErro(min > 0 ? `Muitas tentativas erradas. Aguarde ${min} min e tente de novo.` : (err?.message || "E-mail ou senha incorretos."));
    } finally {
      setEntrando(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#1c1c1e] flex flex-col items-center px-6 relative overflow-hidden" style={{ paddingTop: "calc(40px + env(safe-area-inset-top))", paddingBottom: "calc(20px + env(safe-area-inset-bottom))" }}>
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-white/3 rounded-full blur-3xl" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-white/3 rounded-full blur-3xl" />

      <div className="relative z-10 flex flex-col items-center w-full max-w-md">
        <SeloCorretor />
        <h1 className="text-4xl font-display font-bold text-white italic tracking-tight mt-5 text-center">Rafael Tavares</h1>
        <p className="text-[10px] uppercase font-bold text-white/40 mt-2 tracking-[0.35em]">Corretor</p>

        <div className="bg-white/95 backdrop-blur-xl rounded-[36px] shadow-2xl border border-white/10 w-full mt-9 px-7 py-9 text-center">
          <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto">
            <Check size={32} className="text-emerald-600" />
          </div>
          <h2 className="text-[23px] leading-tight font-bold text-slate-800 mt-4">Tudo certo por aqui!</h2>
          <p className="text-[16.5px] text-slate-600 mt-2">Agora o seu corretor irá finalizar.</p>
          <p className="text-[14px] text-slate-400 mt-1.5">Sua parte já foi feita.</p>
        </div>
      </div>

      <div className="relative z-10 mt-auto flex flex-col items-center">
        <button type="button" onClick={() => setFolhaAberta(true)} className="min-h-[44px] inline-flex items-center gap-1.5 text-white/40 text-[13.5px] font-semibold px-3">
          <Lock size={13} /> Área do corretor
        </button>
        <p className="text-[9px] font-bold text-white/30 uppercase tracking-[0.3em] mt-1">&copy; 2026 Rafael Tavares Corretor</p>
      </div>

      {folhaAberta && createPortal(
        <div className="fixed inset-0 z-[230] bg-slate-900/50 flex items-end sm:items-center justify-center">
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-area-corretor" className="bg-white w-full sm:max-w-lg rounded-t-[26px] sm:rounded-[26px] px-[18px] pt-[20px] max-h-[88dvh] overflow-y-auto text-slate-800" style={{ paddingBottom: "calc(16px + env(safe-area-inset-bottom))" }}>
            <div className="flex items-center gap-3">
              <SeloCorretor tamanho="pequeno" />
              <h2 id="titulo-area-corretor" className="text-[20px] leading-tight font-bold flex-1">Área do corretor</h2>
              <button type="button" onClick={() => setFolhaAberta(false)} aria-label="Fechar" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500">
                <X size={22} />
              </button>
            </div>
            <p className="text-[15px] text-slate-600 mt-2">Digite sua senha para continuar esta venda.</p>

            <form onSubmit={entrar} className="mt-4">
              <label className="block text-[13px] font-semibold text-slate-500" htmlFor="continuar-email">E-mail</label>
              <input
                id="continuar-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full min-h-[52px] rounded-xl border border-slate-300 px-3.5 mt-1 text-[16px] text-slate-800 bg-white"
              />
              <label className="block text-[13px] font-semibold text-slate-500 mt-4" htmlFor="continuar-senha">Senha</label>
              <div className="relative mt-1">
                <input
                  id="continuar-senha"
                  type={mostrarSenha ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[52px] rounded-xl border border-slate-300 pl-3.5 pr-12 text-[16px] text-slate-800 bg-white"
                />
                <button type="button" onClick={() => setMostrarSenha((v) => !v)} aria-label={mostrarSenha ? "Esconder a senha" : "Mostrar a senha"} className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500">
                  {mostrarSenha ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>

              {erro && <p className="bg-red-50 text-red-600 border border-red-100 rounded-xl px-3.5 py-3 text-[13.5px] font-semibold mt-4">{erro}</p>}
              {travado && !erro && <p className="bg-amber-50 text-amber-800 border border-amber-200 rounded-xl px-3.5 py-3 text-[13.5px] font-semibold mt-4">Acesso travado por muitas tentativas. Aguarde {minutosTravado} min e tente de novo.</p>}

              <button type="submit" disabled={entrando || travado} className="w-full min-h-[54px] rounded-2xl bg-primary-main text-primary-contrast text-[17px] font-semibold px-4 mt-5 disabled:opacity-50">
                {entrando ? "Entrando..." : "Entrar"}
              </button>
              <p className="text-[13px] text-slate-400 text-center mt-3.5">Sem a senha, nenhum dado do cadastro aparece.</p>
            </form>
          </div>
        </div>, document.body)}
    </div>
  );
}
