import React from 'react';
import {
  LayoutGrid,
  ArrowLeft,
  FileText,
  Trash2,
  Settings2,
  LogOut,
} from 'lucide-react';

interface EmbeddedNavProps {
  currentView: 'dashboard' | 'form' | 'viewer';
  onNavigateDashboard: () => void;
  onOpenSettings?: () => void;
  onOpenWordTemplates?: () => void;
  onOpenTrash?: () => void;
  contractCount: number;
  onSignOut?: () => void;
  userEmail?: string;
  userName?: string;
  canManageTemplates?: boolean;
}

/**
 * Navegação secundária do módulo Contratos no modo EMBUTIDO (dentro do
 * Rumo ao Milhão, via ContratosApp).
 *
 * Substitui a antiga Navbar do app Contratos standalone — aquela barra
 * azul-marinho escura com logo (/icon-512.png, que nem existe nos
 * arquivos públicos do Rumo e aparecia quebrada), título próprio e
 * botão "MENU". Dentro do Rumo aquilo parecia "um aplicativo dentro
 * da aba": o Rumo já tem cabeçalho ("Contratos e Documentação") e
 * menu próprios.
 *
 * Aqui a navegação interna do módulo (Painel, Modelos Word, Lixeira,
 * Configurações e Sair — os mesmos itens do menu antigo) vira uma
 * fileira de chips horizontais roláveis no padrão visual do Rumo:
 * fundo claro, texto escuro e destaque no verde do tema
 * (bg-primary-main / text-primary-contrast, as mesmas classes dos
 * menus e do seletor de modos do App.tsx).
 *
 * O Navbar.tsx original NÃO é mais renderizado pelo ContratosApp;
 * ele permanece no projeto só como referência do app standalone.
 * As rotas públicas (/assinar, /cadastro, /validar) nunca usaram
 * nenhum dos dois — elas são renderizadas à parte, no main.tsx.
 */
export const EmbeddedNav: React.FC<EmbeddedNavProps> = ({
  currentView,
  onNavigateDashboard,
  onOpenSettings,
  onOpenWordTemplates,
  onOpenTrash,
  contractCount,
  onSignOut,
  canManageTemplates = true,
}) => {
  const chipBase =
    'flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-all cursor-pointer shrink-0 active:scale-95 select-none';
  const chipActive =
    'bg-primary-main text-primary-contrast border-primary-main shadow-md shadow-primary-main/25';
  const chipIdle =
    'bg-white text-slate-600 border-slate-200 hover:text-primary-main hover:border-primary-main';

  return (
    <nav aria-label="Navegação dos Contratos" className="mb-4">
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 py-0.5">
        {/* Painel / voltar ao Painel */}
        <button
          type="button"
          onClick={onNavigateDashboard}
          className={`${chipBase} ${currentView === 'dashboard' ? chipActive : chipIdle}`}
          title="Ir para o Painel de Contratos"
        >
          {currentView === 'dashboard' ? (
            <LayoutGrid className="w-4 h-4" />
          ) : (
            <ArrowLeft className="w-4 h-4" />
          )}
          <span>Painel</span>
          {contractCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                currentView === 'dashboard'
                  ? 'bg-white/20 text-white'
                  : 'bg-primary-main/10 text-primary-main'
              }`}
            >
              {contractCount}
            </span>
          )}
        </button>

        {/* Modelos Word (.docx) */}
        {onOpenWordTemplates && canManageTemplates && (
          <button
            type="button"
            onClick={onOpenWordTemplates}
            className={`${chipBase} ${chipIdle}`}
            title="Modelos Word (.docx)"
          >
            <FileText className="w-4 h-4" />
            <span>Modelos</span>
          </button>
        )}

        {/* Lixeira */}
        {onOpenTrash && (
          <button
            type="button"
            onClick={onOpenTrash}
            className={`${chipBase} ${chipIdle}`}
            title="Lixeira de Contratos"
          >
            <Trash2 className="w-4 h-4" />
            <span>Lixeira</span>
          </button>
        )}

        {/* Configurações (Ajustes & Backups) */}
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className={`${chipBase} ${chipIdle}`}
            title="Ajustes e backups dos Contratos"
          >
            <Settings2 className="w-4 h-4" />
            <span>Configurações</span>
          </button>
        )}

        {/* Sair (mesma sessão do Rumo) */}
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className={`${chipBase} ${chipIdle} ml-auto hover:!text-rose-600 hover:!border-rose-300`}
            title="Encerrar sessão"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </button>
        )}
      </div>
    </nav>
  );
};
