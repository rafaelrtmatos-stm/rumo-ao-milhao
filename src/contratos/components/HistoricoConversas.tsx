import React, { useState } from 'react';
import { ArrowLeft, Repeat } from 'lucide-react';
import { diaDaConversa, filtrarConversas, type ConversaSalva } from '../utils/historicoConversas';

const horaDe = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Uma linha por conversa: nome (toca e relê) + ícone de reaproveitar. */
export const ListaConversas: React.FC<{
  lista: ConversaSalva[];
  onReaproveitar: (c: ConversaSalva) => void;
}> = ({ lista, onReaproveitar }) => {
  const [aberta, setAberta] = useState<string | null>(null);
  let dia = '';
  return (
    <>
      {lista.map((c) => {
        const d = diaDaConversa(c.salvaEm);
        const mostraDia = d !== dia;
        dia = d;
        const nome = c.nome || 'Sem nome';
        const lote = c.quadra || c.lote ? `Q${c.quadra || '?'} L${c.lote || '?'}` : '';
        return (
          <React.Fragment key={c.id}>
            {mostraDia && (
              <div className="self-center bg-white rounded-lg px-3 py-0.5 text-[12.5px] text-[#54656f] shadow-sm shrink-0">
                {d}
              </div>
            )}
            <div className="bg-white rounded-xl shadow-sm pl-3 pr-2 py-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAberta(aberta === c.id ? null : c.id)}
                  aria-expanded={aberta === c.id}
                  className="flex-1 min-w-0 text-left min-h-[44px] cursor-pointer"
                >
                  <span className="block font-semibold text-[15px] text-[#111] truncate">{nome}</span>
                  <span className="block text-[12.5px] text-[#54656f] truncate">
                    {[c.concluida ? '' : 'Não concluída', lote, horaDe(c.salvaEm)].filter(Boolean).join(' · ')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onReaproveitar(c)}
                  aria-label={`Reaproveitar a mensagem de ${nome}`}
                  title="Reaproveitar"
                  className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                  style={{ backgroundColor: '#e3f3ee', color: '#075e54' }}
                >
                  <Repeat className="w-5 h-5" />
                </button>
              </div>
              {aberta === c.id && (
                <div className="mt-2 pt-2 border-t border-[#e6e0d6] flex flex-col gap-1.5">
                  {c.mensagens.map((m, i) => (
                    <div
                      key={i}
                      className={`max-w-[88%] px-2.5 py-1.5 rounded-lg text-[13.5px] text-[#111] whitespace-pre-wrap break-words ${m.de === 'eu' ? 'self-end' : 'self-start'}`}
                      style={{ backgroundColor: m.de === 'eu' ? '#d9fdd3' : '#f3f1ec' }}
                    >
                      {m.texto.replace(/\*\*/g, '')}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </React.Fragment>
        );
      })}
    </>
  );
};

const TITULO = {
  venda: 'Histórico das vendas',
  contrato: 'Histórico dos contratos',
  recibo: 'Histórico dos recibos',
};

export const TelaHistoricoConversas: React.FC<{
  tipo: keyof typeof TITULO;
  lista: ConversaSalva[];
  falhou: boolean;
  onVoltar: () => void;
  onReaproveitar: (c: ConversaSalva) => void;
}> = ({ tipo, lista, falhou, onVoltar, onReaproveitar }) => {
  const [busca, setBusca] = useState('');
  const achadas = filtrarConversas(lista, busca);
  return (
    <div
      className="absolute inset-0 z-20 flex flex-col"
      style={{ backgroundColor: '#ece5dd' }}
      role="dialog"
      aria-label={TITULO[tipo]}
    >
      <div style={{ backgroundColor: '#075e54', paddingTop: 'calc(env(safe-area-inset-top) + 12px)' }}>
        <div className="flex items-center gap-2.5 px-3 py-3 text-white">
          <button type="button" onClick={onVoltar} aria-label="Voltar à conversa" className="p-1.5 -ml-1 rounded-full cursor-pointer">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div className="font-semibold text-[16px]">{TITULO[tipo]}</div>
        </div>
      </div>
      <input
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        aria-label="Buscar no histórico"
        placeholder="Buscar cliente, quadra ou lote"
        className="mx-3 mt-3 h-11 px-4 rounded-full bg-white border border-[#cfc8bb] outline-none text-[16px] text-[#111] shrink-0"
      />
      <div
        className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-2"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        {falhou && (
          <div className="bg-[#fdf3c6] text-[#54451a] text-[13px] px-3 py-2 rounded-lg shrink-0">
            Não consegui carregar o histórico. Confira a internet e abra de novo.
          </div>
        )}
        <ListaConversas lista={achadas} onReaproveitar={onReaproveitar} />
        {!achadas.length && !falhou && (
          <div className="self-center bg-white rounded-lg px-3 py-1.5 text-[13.5px] text-[#54656f] mt-4">
            {busca ? 'Nada encontrado' : 'Nenhuma conversa guardada ainda'}
          </div>
        )}
      </div>
    </div>
  );
};
