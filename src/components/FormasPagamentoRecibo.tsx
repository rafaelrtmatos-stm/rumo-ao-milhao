import React from 'react';
import { FormaPagaRecibo, OPCOES_FORMA_RECIBO, adicionarForma, diferencaFormasRecibo, formasReciboFecham, mudarValorForma, valorDigitado } from '../lib/formasPagamentoRecibo';

const brl = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const opcoes = (atual: string) => (OPCOES_FORMA_RECIBO.includes(atual) || !atual ? OPCOES_FORMA_RECIBO : [atual, ...OPCOES_FORMA_RECIBO]);

// Tocou, o número antigo fica selecionado: é só digitar "700" (ou "700,50") por cima.
function CampoValor({ rotulo, valor, onValor }: { rotulo: string; valor: number; onValor: (v: number) => void }) {
  const [texto, setTexto] = React.useState<string | null>(null);
  return (
    <input aria-label={rotulo} inputMode="decimal" className="input-field text-sm !bg-white !px-2.5 font-bold flex-1 min-w-0"
      value={texto ?? brl(valor)}
      onFocus={(e) => { const el = e.currentTarget; setTexto(valor ? String(valor).replace('.', ',') : ''); setTimeout(() => el.select(), 0); }}
      onChange={(e) => { const t = e.target.value.replace(/[^\d.,]/g, ''); setTexto(t); onValor(valorDigitado(t)); }}
      onBlur={() => setTexto(null)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

export function FormasPagamentoRecibo({ total, forma, formas, onForma, onFormas }: {
  total: number; forma: string; formas: FormaPagaRecibo[];
  onForma: (f: string) => void; onFormas: (l: FormaPagaRecibo[]) => void;
}) {
  const dif = diferencaFormasRecibo(formas, total), fechou = formasReciboFecham(formas, total);
  if (formas.length < 2) {
    return (
      <div>
        <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">Forma de pagamento</label>
        <select aria-label="Forma de pagamento" className="input-field text-sm" value={forma} onChange={(e) => onForma(e.target.value)}>
          {opcoes(forma).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <button type="button" onClick={() => onFormas(adicionarForma([], forma, total))}
          className="mt-1.5 w-full min-h-[40px] rounded-xl border-2 border-dashed !border-slate-400 text-xs font-bold text-slate-600 active:scale-[0.98]">
          + Outra forma
        </button>
      </div>
    );
  }
  return (
    <div className="col-span-2 sm:col-span-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Formas de pagamento</label>
      {formas.map((f, i) => (
        <div key={i} className="flex items-center gap-1.5 mb-2">
          <select aria-label={`Forma ${i + 1}`} className="input-field text-sm !bg-white !pl-2.5 !pr-5 flex-[1.2] min-w-0" value={f.forma}
            onChange={(e) => onFormas(formas.map((x, k) => (k === i ? { ...x, forma: e.target.value } : x)))}>
            {opcoes(f.forma).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <CampoValor rotulo={`Valor ${i + 1}`} valor={f.valor} onValor={(v) => onFormas(mudarValorForma(formas, i, v, total))} />
          <button type="button" aria-label={`Remover ${f.forma}`}
            onClick={() => { const r = formas.filter((_, k) => k !== i); if (r.length < 2) onForma(r[0].forma); else onFormas(r); }}
            className="h-11 w-9 shrink-0 rounded-xl bg-red-50 text-red-600 text-lg font-bold active:scale-95">×</button>
        </div>
      ))}
      <button type="button" onClick={() => onFormas(adicionarForma(formas, forma, total))}
        className="w-full min-h-[42px] rounded-xl border-2 border-dashed !border-slate-400 bg-white text-xs font-bold text-slate-600 mb-2 active:scale-[0.98]">
        + Adicionar outra forma
      </button>
      <p role="status" className={`rounded-xl px-3 py-2.5 text-xs font-bold ${fechou ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
        {fechou ? `✓ Fechou com o total: ${brl(total)}` : dif > 0 ? `Faltam ${brl(dif)} para fechar ${brl(total)}` : dif < 0 ? `Passou ${brl(-dif)} do total de ${brl(total)}` : 'Preencha o valor de cada forma'}
      </p>
    </div>
  );
}
