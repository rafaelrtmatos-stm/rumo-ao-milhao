// Painel de consumo: Supabase, VM do WhatsApp e Vercel (26/12/2026).
// Configurações → Integrações, só administrador.
import React, { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { authFetch } from "../lib/authFetch";

const GUARDADO = "rumo_consumo_painel_v1";
const USO_VERCEL = "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fusage&title=Usage";
const num = (n: number, casas = 0) => n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
export function tamanho(b: number): string {
  const mb = b / 1024 / 1024;
  if (mb < 1) return "menos de 1 MB";
  if (mb < 1000) return `${num(mb)} MB`;
  const gb = mb / 1024;
  return `${num(gb, Math.abs(gb - Math.round(gb)) < 0.05 ? 0 : 1)} GB`;
}
const quando = (iso: string) => {
  const d = new Date(iso);
  const h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `hoje, ${h}` : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${h}`;
};
const corDe = (p: number) => (p >= 90 ? "#c0392b" : p >= 70 ? "#b36b00" : "#4b8b2b");

function Barra({ nome, usado, limite, texto }: { nome: string; usado: number; limite: number; texto: string }) {
  const p = Math.round((usado / limite) * 100), cor = corDe(p);
  return (
    <div className="pt-3">
      <div className="flex justify-between text-[15px] text-slate-900"><span>{nome}</span><b style={{ color: cor }}>{p}%</b></div>
      <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden my-1.5" role="progressbar" aria-label={nome} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(p, 1.5))}%`, backgroundColor: cor }} />
      </div>
      <div className="text-[13.5px] text-slate-600">{texto}</div>
    </div>
  );
}
const Cartao = ({ titulo, lado, children }: { titulo: string; lado?: string; children: React.ReactNode }) => (
  <section className="card-premium">
    <div className="flex items-baseline justify-between gap-3"><h4 className="text-[17px] font-bold text-slate-900">{titulo}</h4>{lado && <span className="text-[13.5px] text-slate-600 text-right">{lado}</span>}</div>
    {children}
  </section>
);
const BOTAO = "w-full mt-3 rounded-full min-h-[48px] text-[15px] font-semibold flex items-center justify-center text-white disabled:opacity-60";

export default function ConsumoPainel() {
  const [d, setD] = useState<any>(() => { try { return JSON.parse(localStorage.getItem(GUARDADO) || "null"); } catch { return null; } });
  const [lendo, setLendo] = useState(false), [erro, setErro] = useState("");
  const [comando, setComando] = useState(""), [aviso, setAviso] = useState("");
  const [mudarDia, setMudarDia] = useState(false), [dia, setDia] = useState("21");

  const carregar = useCallback(async () => {
    setLendo(true);
    setErro("");
    const ler = async (rota: string) => { const r = await authFetch(rota); if (!r.ok) throw new Error(); return r.json(); };
    const [p, v] = await Promise.allSettled([ler("/api/consumo/painel"), ler("/api/vercel/consumo")]);
    if (p.status === "rejected" && v.status === "rejected") setErro("Não consegui ler agora. Confira a internet e toque em Atualizar.");
    else {
      setD((antes: any) => {
        const novo = { ...antes, ...(p.status === "fulfilled" ? p.value : {}), ...(v.status === "fulfilled" ? { vercel: v.value } : {}) };
        try { localStorage.setItem(GUARDADO, JSON.stringify(novo)); } catch { /* sem espaço */ }
        return novo;
      });
      if (v.status === "fulfilled") setDia(String(v.value?.ciclo?.diaInicio ?? 21));
      if (p.status === "rejected") setErro("Não consegui ler o Supabase e a VM agora.");
    }
    setLendo(false);
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  const ligarVm = async () => {
    setAviso("");
    try {
      const r = await authFetch("/api/consumo/vm/ligar", { method: "POST", body: "{}" });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error);
      setComando(j.comando);
    } catch (e: any) { setAviso(e?.message || "Não consegui agora. Tente de novo."); }
  };
  const copiar = () => navigator.clipboard.writeText(comando).then(() => setAviso("Copiado. Cole no terminal da VM e aperte Enter."), () => setAviso("Não consegui copiar. Segure o texto para copiar."));
  const salvarDia = async () => {
    const r = await authFetch("/api/vercel/consumo/ciclo", { method: "POST", body: JSON.stringify({ diaInicio: Number(dia) }) }).catch(() => null);
    if (!r?.ok) { setAviso("O dia precisa ser de 1 a 28."); return; }
    setAviso(""); setMudarDia(false); void carregar();
  };

  const s = d?.supabase, vm = d?.vm, v = d?.vercel;
  const metricas = (v?.metricas || []).filter((m: any) => m.valor !== null && m.valor !== undefined && m.limite);
  const valor = (m: any, x: number) => (m.unidade === "bytes" ? `${num(x / 1e9, x < 1e10 ? 1 : 0)} GB` : m.unidade === "horas" ? `${num(x, x < 10 ? 1 : 0)} h` : num(x));
  const cheios = [
    ...(s ? [["Os arquivos do Supabase estão", s.arquivos, "Quando encher, fotos e PDFs novos podem parar de salvar."], ["O banco do Supabase está", s.banco, "Quando encher, o sistema pode parar de salvar."]] : []),
    ...(vm ? [["O disco da VM está", { usado: vm.disco, limite: vm.discoTotal }, "Quando encher, o WhatsApp pode parar."], ["A memória da VM está", { usado: vm.mem, limite: vm.memTotal }, "Se passar disso, o WhatsApp pode travar."]] : []),
    ...metricas.map((m: any) => [`${m.rotulo}, na Vercel, está`, { usado: m.valor, limite: m.limite }, "Se passar do limite, a Vercel pode pausar o sistema."]),
  ].map(([t, x, f]: any) => ({ t, p: Math.round((x.usado / x.limite) * 100), f })).filter((x) => x.p >= 70);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[20px] font-bold text-slate-900">Consumo</h3>
          <p className="text-[13.5px] text-slate-600">{d?.lidoEm ? `Lido ${quando(d.lidoEm)}` : "Lendo…"}</p>
        </div>
        <button type="button" onClick={() => void carregar()} disabled={lendo} className="rounded-full border border-slate-300 bg-white min-h-[44px] px-4 text-[14px] font-semibold text-slate-900 flex items-center gap-2 disabled:opacity-60">
          <RefreshCw size={15} className={lendo ? "animate-spin" : ""} /> Atualizar
        </button>
      </div>
      {erro && <p className="text-[14.5px] text-red-700" role="alert">{erro}</p>}
      {cheios.map((x) => <p key={x.t} className="rounded-xl px-3.5 py-3 text-[14.5px] leading-snug" style={{ backgroundColor: "#fdf3e1", color: "#7a4a00" }}>{x.t} em {x.p}%. {x.f}</p>)}

      <Cartao titulo="Supabase" lado="Plano grátis">
        {s ? (
          <>
            <Barra nome="Arquivos" usado={s.arquivos.usado} limite={s.arquivos.limite} texto={`${tamanho(s.arquivos.usado)} de ${tamanho(s.arquivos.limite)}`} />
            <Barra nome="Banco de dados" usado={s.banco.usado} limite={s.banco.limite} texto={`${tamanho(s.banco.usado)} de ${tamanho(s.banco.limite)}`} />
            <div className="border-t border-slate-200 mt-3.5 pt-1.5">
              {s.partes.map((p: any) => <div key={p.nome} className="flex justify-between text-[14.5px] py-1.5 text-slate-900"><span>{p.nome}</span><b>{tamanho(p.bytes)}</b></div>)}
            </div>
          </>
        ) : <p className="text-[14.5px] text-slate-700 mt-2">{lendo ? <Loader2 className="animate-spin" size={20} aria-label="Carregando" /> : "Não consegui ler agora."}</p>}
      </Cartao>

      <Cartao titulo="VM do WhatsApp" lado={vm?.tipo ? `Google, ${vm.tipo}` : undefined}>
        {vm ? (
          <>
            {vm.parada && <p className="text-[14.5px] mt-2" style={{ color: "#7a4a00" }}>A VM não manda números desde {quando(vm.em)}.</p>}
            <Barra nome="Memória" usado={vm.mem} limite={vm.memTotal} texto={`${tamanho(vm.mem)} de ${tamanho(vm.memTotal)}`} />
            <Barra nome="Disco" usado={vm.disco} limite={vm.discoTotal} texto={`${tamanho(vm.disco)} de ${tamanho(vm.discoTotal)}`} />
            <Barra nome="Processador" usado={vm.cpu} limite={100} texto={vm.parada ? "Última leitura" : `Medido ${quando(vm.em)}`} />
          </>
        ) : !d && lendo ? <Loader2 className="animate-spin mt-3" size={20} aria-label="Carregando" /> : (
          <p className="text-[14.5px] text-slate-700 mt-2 leading-relaxed">Falta ligar. A VM precisa de um comando, colado uma vez no terminal dela, para mandar os números a cada 5 minutos.</p>
        )}
        {(!vm || vm.parada) && !comando && (d || !lendo) && <button type="button" onClick={() => void ligarVm()} className={BOTAO} style={{ backgroundColor: "#1f3010" }}>Mostrar o comando</button>}
        {comando && (
          <>
            <ol className="list-decimal pl-5 text-[14.5px] text-slate-800 mt-3 space-y-1">
              <li>Abra o Google Cloud, entre na VM e toque em SSH.</li>
              <li>Cole o comando e aperte Enter.</li>
              <li>Se aparecer {'{"ok":true}'}, deu certo. Volte aqui e toque em Atualizar.</li>
            </ol>
            <pre className="mt-3 max-h-36 overflow-auto rounded-xl bg-slate-900 text-slate-100 text-[12px] p-3 whitespace-pre select-all">{comando}</pre>
            <button type="button" onClick={() => void copiar()} className={BOTAO} style={{ backgroundColor: "#1f3010" }}>Copiar o comando</button>
            <p className="text-[13.5px] text-slate-600 mt-2">Não mande esse comando para ninguém: ele tem a chave da sua VM.</p>
          </>
        )}
        {aviso && !mudarDia && <p className="text-[14px] text-slate-800 mt-2" role="status">{aviso}</p>}
      </Cartao>

      <Cartao titulo="Vercel" lado={v?.ciclo?.rotulo ? `Ciclo ${v.ciclo.rotulo}` : undefined}>
        {metricas.map((m: any) => <React.Fragment key={m.chave}><Barra nome={m.rotulo} usado={m.valor} limite={m.limite} texto={`${valor(m, m.valor)} de ${valor(m, m.limite)}`} /></React.Fragment>)}
        {(v?.erro || v?.aviso || v?.mensagem) && <p className="text-[14.5px] text-slate-700 mt-2 leading-relaxed">{v.erro || v.aviso || v.mensagem}</p>}
        <a href={USO_VERCEL} target="_blank" rel="noopener noreferrer" className={BOTAO} style={{ backgroundColor: "#1f3010" }}>Abrir o consumo na Vercel</a>
        {mudarDia ? (
          <div className="flex items-center gap-2 mt-3">
            <label className="text-[14.5px] text-slate-800 flex-1" htmlFor="dia-ciclo">O ciclo começa no dia</label>
            <input id="dia-ciclo" type="number" min={1} max={28} value={dia} onChange={(e) => setDia(e.target.value)} className="w-20 min-h-[44px] rounded-lg border border-slate-300 px-3 text-[16px]" />
            <button type="button" onClick={() => void salvarDia()} className="min-h-[44px] px-3 text-[14.5px] font-semibold text-slate-900">Salvar</button>
          </div>
        ) : <button type="button" onClick={() => { setAviso(""); setMudarDia(true); }} className="block mx-auto mt-1 min-h-[44px] px-3 text-[14.5px] font-semibold text-slate-700">Mudar o dia do ciclo</button>}
        {aviso && mudarDia && <p className="text-[14px] text-red-700" role="alert">{aviso}</p>}
      </Cartao>
    </div>
  );
}
