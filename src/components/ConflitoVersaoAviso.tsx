/**
 * ConflitoVersaoAviso.tsx
 * Aviso de CONFLITO DE VERSÃO (Etapa 1 da auditoria — revisão,
 * 25/12/2026, item 6).
 *
 * Quando uma gravação é recusada porque o registro foi
 * alterado em outra tela (409 conflito_versao / 400
 * sem_versao), o dbService/syncService dispara o evento
 * 'rumo:conflito-versao'. Antes desta revisão, a alteração se
 * perdia EM SILÊNCIO na maioria dos caminhos (a fila offline
 * retentava com a mesma versão velha e desistia; a tela seguia
 * mostrando a edição como salva). Agora aparece este aviso —
 * e o botão RECARREGAR busca o registro fresco do servidor,
 * descartando a edição recusada À VISTA e adotando a versão
 * atual.
 *
 * Uso no App.tsx:
 *   import { ConflitoVersaoAviso } from './components/ConflitoVersaoAviso';
 *   <ConflitoVersaoAviso />
 */

import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { dbService } from '../dbService';
import { pullFromServer } from '../syncService';

interface ConflitoInfo {
  id: string | null;
  codigo: string;
  mensagem?: string;
}

export function ConflitoVersaoAviso() {
  const [conflito, setConflito] = useState<ConflitoInfo | null>(null);
  const [recarregando, setRecarregando] = useState(false);

  useEffect(() => {
    const h = (ev: Event) => {
      const detail = (ev as CustomEvent).detail || {};
      setConflito({
        id: typeof detail.id === 'string' ? detail.id : null,
        codigo: String(detail.codigo || 'conflito_versao'),
        mensagem: typeof detail.mensagem === 'string' ? detail.mensagem : undefined,
      });
    };
    window.addEventListener('rumo:conflito-versao', h);
    return () => window.removeEventListener('rumo:conflito-versao', h);
  }, []);

  if (!conflito) return null;

  const recarregar = async () => {
    setRecarregando(true);
    try {
      if (conflito.id) {
        await dbService.recarregarEmpreendimentoDoServidor(conflito.id);
      } else {
        await pullFromServer();
      }
    } catch {}
    setRecarregando(false);
    setConflito(null);
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
      role="alertdialog"
      aria-modal="true"
      aria-label="Conflito de versão"
    >
      <div className="w-full max-w-md rounded-2xl border border-yellow-700 bg-neutral-900 p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <AlertTriangle size={22} className="mt-0.5 shrink-0 text-yellow-400" />
          <div>
            <h2 className="text-base font-bold text-yellow-200">
              Este cadastro foi atualizado em outra tela
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-200">
              A sua alteração <strong>NÃO foi salva</strong> — o registro mudou
              depois que esta tela foi aberta, e salvar por cima apagaria o
              que foi feito na outra tela.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-neutral-400">
              Toque em <strong>Recarregar</strong> pra ver os dados
              atualizados (a sua alteração recusada é descartada) e faça a
              alteração de novo, se ainda precisar.
            </p>
          </div>
        </div>
        <div className="mt-5 flex gap-2">
          <button
            onClick={recarregar}
            disabled={recarregando}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-yellow-500 px-4 py-2.5 text-sm font-bold text-black transition-colors hover:bg-yellow-400 disabled:opacity-60"
          >
            <RefreshCw size={16} className={recarregando ? 'animate-spin' : ''} />
            {recarregando ? 'Recarregando...' : 'Recarregar'}
          </button>
          <button
            onClick={() => setConflito(null)}
            disabled={recarregando}
            className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold text-neutral-200 transition-colors hover:bg-white/20 disabled:opacity-60"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
