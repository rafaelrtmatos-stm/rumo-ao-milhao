import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ContractData, ContractType } from './types/contract';
import { EmbeddedNav } from './components/EmbeddedNav';
import { Dashboard } from './components/Dashboard';
import { PastaContratos } from './components/PastaContratos';
import { ContractForm } from './components/ContractForm';
import { ContractViewer } from './components/ContractViewer';
import { DigitalSignatureFlowModal } from './components/DigitalSignatureFlowModal';
import { AuditStamp } from './utils/signatureOtpUtils';

import { WordTemplateModal } from './components/WordTemplateModal';
import { TrashModal } from './components/TrashModal';
import { SettingsPanel } from './components/SettingsPanel';
import { RumoAuthProvider, useAuth, hasPermission, type RumoUserForContratos } from './utils/authContext';
import { fetchContracts, saveContract, deleteContract, saveSignature } from './utils/contractsRepository';
import { garantirParteSalva, parteParaCadastroAutomatico } from './utils/savedPartiesRepository';
import type { OrigemLoteContrato } from './utils/vendaPrefill';
import { SignatureLink } from './pages/SignatureLink';
import { ValidatePage } from './pages/ValidatePage';
import { ClientRegistrationPage } from './pages/ClientRegistrationPage';
import './contratos.css';

/**
 * JUNÇÃO NO RUMO AO MILHÃO (fase 1).
 *
 * - ContratosApp: o aplicativo Contratos completo, embutido na seção
 *   "contratos" do Rumo. Login ÚNICO = o do Rumo (RumoAuthProvider);
 *   a LoginScreen do Contratos NÃO é exibida aqui.
 * - ContratosPublicRoutes: rotas públicas do Contratos (/assinar/:token,
 *   /cadastro, /cadastro/:id, /cadastro-cliente, /validar), renderizadas
 *   pelo main.tsx do Rumo ANTES da barreira de login.
 */
/**
 * JUNÇÃO (fase 2) — ponte "Gerar contrato": o Rumo pode passar um
 * contrato PRÉ-PREENCHIDO a partir de uma venda (prefillContract,
 * montado por utils/vendaPrefill.ts). O MainApp abre o formulário
 * com esses dados; NADA é salvo até o usuário confirmar no
 * formulário. `prefillNonce` muda a cada clique para o mesmo
 * pré-preenchimento poder ser reaberto.
 */
export interface ContratosPrefillProps {
  prefillContract?: ContractData | null;
  prefillNonce?: number;
  onPrefillConsumed?: () => void;
  // UNIFICAÇÃO VENDA × CONTRATO (Etapa 3 mínima, 21/12/2026): quando
  // o prefill veio do cartão unificado da Nova Venda (modo contrato)
  // com um lote identificado, o Rumo informa a origem; ao SALVAR o
  // contrato vindo desse prefill, o MainApp avisa o Rumo pelo
  // callback pra ele anotar a linha "Contrato gerado" no histórico
  // do lote — SEM mudar o status do lote (ele fica 100% livre).
  prefillOrigemLote?: OrigemLoteContrato | null;
  onContratoGeradoParaLote?: (
    contrato: ContractData,
    origem: OrigemLoteContrato
  ) => void;
  // UNIFICAÇÃO (22/12/2026): vínculo e reserva.
  // - onContratoVinculadoVenda: contrato salvo que nasceu de
  //   uma venda (vendaId) → o Rumo grava contratoId na venda.
  // - onContratoCancelado: contrato excluído (soft-delete) →
  //   o Rumo derruba a reserva do lote dele, se houver.
  // - onContratoRestaurado: contrato restaurado da Lixeira →
  //   o Rumo volta a reservar o lote dele, se for o caso.
  onContratoVinculadoVenda?: (contrato: ContractData) => void;
  onContratoCancelado?: (contrato: ContractData) => void;
  onContratoRestaurado?: (contrato: ContractData) => void;
  // CONTRATO POR CADASTRO COLADO (21/12/2026): o Rumo passa a
  // lista de empreendimentos cadastrados e os proprietários pra
  // o modal resolver o empreendimento do cadastro colado pro
  // cadastrado correspondente (e o vendedor pro proprietário).
  developments?: import('../types').Empreendimento[];
  proprietarios?: import('../types').Proprietario[];
  // INICIAR CONTRATO UNIFICADO (22/12/2026): navegação pro
  // formulário unificado do Rumo já em MODO CONTRATO, usada pelo
  // cartão "Iniciar contrato" do Dashboard (o modo vem da origem;
  // o módulo só pede a navegação ao hospedeiro). Substitui o antigo
  // onIniciarVenda — o cartão "Iniciar Venda" saiu do Dashboard a
  // pedido do Rafael: venda se inicia só na aba Venda.
  onIniciarContratoUnificado?: () => void;
}

// CORREÇÃO (20/12/2026) — contratos legados (criados por versões
// antigas do app ou importados) podem vir do servidor sem campos que
// o módulo inteiro pressupõe. Um contrato sem `assinaturas` derrubava
// a tela de Contratos inteira na renderização do Dashboard
// ("Cannot read properties of undefined (reading 'length')") — e,
// como o efeito do pré-preenchimento roda DEPOIS dessa renderização,
// o "Gerar Contrato" vindo de uma venda nunca abria o formulário: o
// Rafael caía na tela de erro em vez da página de contratos.
// Normalizar na entrada garante o formato esperado por todas as
// telas, sem tocar no que está salvo no servidor.
function normalizarContrato(c: any): ContractData {
  const obj = (v: any) => (v && typeof v === 'object' ? v : {});
  return {
    ...c,
    assinaturas: Array.isArray(c?.assinaturas) ? c.assinaturas : [],
    vendedor: obj(c?.vendedor),
    comprador: obj(c?.comprador),
  } as ContractData;
}

export function ContratosApp(props: RumoUserForContratos & ContratosPrefillProps) {
  const { prefillContract, prefillNonce, onPrefillConsumed, prefillOrigemLote, onContratoGeradoParaLote, onContratoVinculadoVenda, onContratoCancelado, onContratoRestaurado, developments, proprietarios, onIniciarContratoUnificado, ...rumoUser } = props;
  return (
    <RumoAuthProvider rumoUser={rumoUser}>
      <MainApp
        prefillContract={prefillContract}
        prefillNonce={prefillNonce}
        onPrefillConsumed={onPrefillConsumed}
        prefillOrigemLote={prefillOrigemLote}
        onContratoGeradoParaLote={onContratoGeradoParaLote}
        onContratoVinculadoVenda={onContratoVinculadoVenda}
        onContratoCancelado={onContratoCancelado}
        onContratoRestaurado={onContratoRestaurado}
        developments={developments}
        proprietarios={proprietarios}
        onIniciarContratoUnificado={onIniciarContratoUnificado}
      />
    </RumoAuthProvider>
  );
}

// LEVANTAMENTO 21/12/2026: as regras de "comportamento de app" do
// contratos.css (padding de área segura no body, height 100dvh,
// overscroll) foram escopadas pra body.contratos-public — elas só
// fazem sentido nas páginas públicas standalone (assinar/cadastro/
// validar), que não têm o chrome do Rumo. Este efeito liga a classe
// enquanto as rotas públicas estão montadas (o main.tsx renderiza
// ContratosPublicRoutes NO LUGAR do app nessas rotas).
function PublicBodyClass() {
  useEffect(() => {
    document.body.classList.add('contratos-public');
    return () => document.body.classList.remove('contratos-public');
  }, []);
  return null;
}

export function ContratosPublicRoutes() {
  return (
    <BrowserRouter
      future={{
        v7_startTransition: true,
        v7_relativeSplatPath: true,
      }}
    >
      <PublicBodyClass />
      <Routes>
        {/* Rota pública: auto-cadastro do cliente e envio no WhatsApp */}
        <Route path="/cadastro-cliente" element={<ClientRegistrationPage />} />
        <Route path="/cadastro" element={<ClientRegistrationPage />} />
        <Route path="/cadastro/:id" element={<ClientRegistrationPage />} />
        {/* Rota pública: cliente assina o contrato sem precisar de login */}
        <Route path="/assinar/:token" element={<SignatureLink />} />
        {/* Rota pública: qualquer um valida um código de assinatura (QR/selo) */}
        <Route path="/validar" element={<ValidatePage />} />
      </Routes>
    </BrowserRouter>
  );
}

function MainApp({ prefillContract, prefillNonce, onPrefillConsumed, prefillOrigemLote, onContratoGeradoParaLote, onContratoVinculadoVenda, onContratoCancelado, onContratoRestaurado, developments, onIniciarContratoUnificado }: ContratosPrefillProps) {
  const { profile, signOut } = useAuth();
  const [contracts, setContracts] = useState<ContractData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentView, setCurrentView] = useState<'dashboard' | 'form' | 'viewer' | 'pasta'>('dashboard');
  const [selectedContract, setSelectedContract] = useState<ContractData | null>(null);
  const [formDefaultType, setFormDefaultType] = useState<ContractType>('venda_vista');
  // Unificação Etapa 1 (21/12/2026): true quando o formulário foi
  // aberto pelo botão "Iniciar contrato" (sem tipo pré-escolhido) —
  // o formulário abre na etapa Financeiro, onde o tipo é escolhido.
  const [formEscolherTipo, setFormEscolherTipo] = useState(false);
  
  // Modal de gestão de templates Word (.docx) e nuvem
  const [isWordTemplateModalOpen, setIsWordTemplateModalOpen] = useState(false);
  const [isTrashModalOpen, setIsTrashModalOpen] = useState(false);
  const [isSettingsPanelOpen, setIsSettingsPanelOpen] = useState(false);

  // UNIFICAÇÃO (Etapa 3 mínima): lote de origem do prefill vindo do
  // cartão unificado da Nova Venda (modo contrato). Fica pendente
  // enquanto o formulário daquele prefill está aberto; ao SALVAR,
  // o Rumo é avisado (onContratoGeradoParaLote) pra anotar a linha
  // "Contrato gerado" no histórico do lote. Qualquer outra abertura
  // de formulário/visualização limpa a pendência.
  const [origemLotePendente, setOrigemLotePendente] =
    useState<OrigemLoteContrato | null>(null);

  // Modal de assinatura rápida acionada diretamente pelo dashboard
  const [quickSignContract, setQuickSignContract] = useState<ContractData | null>(null);
  const [quickSignParte, setQuickSignParte] = useState<'usuario' | 'comprador'>('usuario');

  // Carregar contratos do Supabase ao iniciar
  useEffect(() => {
    (async () => {
      try {
        setIsLoading(true);
        const data = await fetchContracts();
        setContracts((Array.isArray(data) ? data : []).map(normalizarContrato));
        setLoadError(null);
      } catch (e: any) {
        console.error('Falha ao carregar contratos do Supabase', e);
        setLoadError(e.message || 'Falha ao carregar contratos.');
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  // PUXAR PARA ATUALIZAR (25/12/2026): relê a lista sem mostrar o
  // "carregando". Com o formulário aberto o gesto fica desligado
  // (classe no body), pra não mexer no que está sendo preenchido.
  useEffect(() => {
    const aoPuxar = (e: Event) => {
      (e as CustomEvent).detail?.esperar(
        fetchContracts().then((data) => {
          setContracts((Array.isArray(data) ? data : []).map(normalizarContrato));
          setLoadError(null);
        })
      );
    };
    window.addEventListener('ra1m-atualizar', aoPuxar);
    return () => window.removeEventListener('ra1m-atualizar', aoPuxar);
  }, []);
  useEffect(() => {
    document.body.classList.toggle('sem-puxar-atualizar', currentView === 'form');
    return () => document.body.classList.remove('sem-puxar-atualizar');
  }, [currentView]);

  // JUNÇÃO (fase 2) — consome o pré-preenchimento vindo de uma
  // venda do Rumo: abre o formulário com os dados da venda. O
  // contrato NÃO é criado aqui — só quando o usuário salvar no
  // formulário (handleSaveContractFromForm). Se a lista de
  // contratos falhou ao carregar, o erro é limpo para o formulário
  // poder abrir mesmo assim (o salvamento mostra o próprio erro).
  useEffect(() => {
    if (!prefillNonce || !prefillContract || isLoading) return;
    if (!hasPermission(profile, 'gerenciar_contratos')) {
      alert('Você não tem permissão para criar contratos. Fale com um administrador.');
      onPrefillConsumed?.();
      return;
    }
    setLoadError(null);
    setSelectedContract({ ...prefillContract, id: '', assinaturas: [] });
    setFormDefaultType(prefillContract.tipo);
    setFormEscolherTipo(false);
    // Origem do lote (só no fluxo unificado da Nova Venda em modo
    // contrato; nas demais pontes vem null e nada é anotado).
    setOrigemLotePendente(prefillOrigemLote || null);
    setCurrentView('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onPrefillConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillNonce, isLoading]);

  const handleCreateNewContract = (type?: ContractType) => {
    if (!hasPermission(profile, 'gerenciar_contratos')) {
      alert('Você não tem permissão para criar contratos. Fale com um administrador.');
      return;
    }
    setSelectedContract(null);
    setOrigemLotePendente(null);
    setFormDefaultType(type || 'venda_vista');
    // Sem tipo vindo do painel = botão "Iniciar contrato" (Etapa 1 da
    // unificação): o tipo é escolhido DENTRO do formulário, na etapa
    // Financeiro — o formulário já abre nela. Com tipo (os 4 cartões
    // de sempre), abre na primeira etapa como hoje.
    setFormEscolherTipo(!type);
    setCurrentView('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditContract = () => {
    if (!hasPermission(profile, 'gerenciar_contratos')) {
      alert('Você não tem permissão para editar contratos. Fale com um administrador.');
      return;
    }
    setOrigemLotePendente(null);
    // Regra de integridade: um contrato que já tem QUALQUER assinatura
    // (parcial ou total) nunca pode ser sobrescrito por uma edição - o
    // hash/selo gravado na assinatura foi calculado em cima do texto
    // como estava NAQUELE momento; editar o mesmo registro deixaria a
    // assinatura "pendurada" em um conteúdo que não é mais o que foi
    // de fato assinado. Em vez disso, "Editar" nesse caso cria uma
    // CÓPIA nova (id novo, sem assinaturas, status voltando a
    // rascunho) e o contrato assinado original permanece intocado.
    if (selectedContract && (selectedContract.assinaturas?.length || 0) > 0) {
      const confirmado = window.confirm(
        'Este contrato já tem assinatura registrada e não pode ser alterado diretamente.\n\n' +
          'Vou criar uma CÓPIA nova com os mesmos dados, sem nenhuma assinatura, para você editar. ' +
          'O contrato original assinado permanece salvo e inalterado.\n\nContinuar?'
      );
      if (!confirmado) return;

      const { id, numeroContrato, assinaturas, status, documentoUrl, documentoStoragePath, ...resto } = selectedContract;
      setSelectedContract({
        ...resto,
        id: '',
        numeroContrato: '',
        assinaturas: [],
        status: 'rascunho',
      } as ContractData);
    }

    setFormEscolherTipo(false);
    setCurrentView('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveContractFromForm = async (savedContract: ContractData) => {
    try {
      const persisted = await saveContract(savedContract);
      setContracts((prev) => {
        const existsIndex = prev.findIndex((c) => c.id === persisted.id);
        if (existsIndex >= 0) {
          const next = [...prev];
          next[existsIndex] = persisted;
          return next;
        }
        return [persisted, ...prev];
      });
      setSelectedContract(persisted);
      // UNIFICAÇÃO (22/12/2026) — VENDEDOR NOVO VIRA CADASTRO:
      // a parte vendedora (outra parte/locador/contratado) que
      // não está nos salvos é cadastrada automaticamente, em
      // segundo plano — falha aqui NUNCA bloqueia a geração.
      void garantirParteSalva(parteParaCadastroAutomatico(persisted));
      // UNIFICAÇÃO (22/12/2026) — VÍNCULO: contrato que nasceu
      // de uma venda avisa o Rumo pra gravar o contratoId nela.
      if ((persisted as any).vendaId && onContratoVinculadoVenda) {
        try {
          onContratoVinculadoVenda(persisted);
        } catch (e) {
          console.error('Falha ao vincular contrato à venda', e);
        }
      }
      // UNIFICAÇÃO (Etapa 3 mínima): contrato salvo a partir do
      // prefill do cartão unificado → avisa o Rumo pra anotar a
      // linha "Contrato gerado" no histórico do lote de origem
      // e (decisão 2) RESERVAR o lote se for terreno sem venda.
      if (origemLotePendente && onContratoGeradoParaLote) {
        try {
          onContratoGeradoParaLote(persisted, origemLotePendente);
        } catch (e) {
          console.error('Falha ao anotar contrato no histórico do lote', e);
        }
        setOrigemLotePendente(null);
      } else if (
        // Contrato de terreno criado DIRETO no módulo (sem
        // prefill do cartão): a origem sai do imóvel do próprio
        // contrato + a lista de empreendimentos do Rumo.
        onContratoGeradoParaLote &&
        !(persisted as any).vendaId &&
        (persisted.tipo === 'venda_vista' || persisted.tipo === 'venda_parcelada') &&
        persisted.imovel?.numeroQuadra &&
        persisted.imovel?.numeroLote
      ) {
        try {
          const im: any = persisted.imovel;
          const nomeNorm = (s: string) =>
            (s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const devOrigem =
            (im.empreendimentoId &&
              (developments || []).find((d) => d.id === im.empreendimentoId)) ||
            (developments || []).find(
              (d) => nomeNorm(d.nome) === nomeNorm(im.nomeEmpreendimento || '')
            );
          if (devOrigem) {
            onContratoGeradoParaLote(persisted, {
              empreendimentoId: devOrigem.id,
              quadra: im.numeroQuadra,
              numeroLote: im.numeroLote,
            });
          }
        } catch (e) {
          console.error('Falha ao processar origem do lote do contrato', e);
        }
      }
      setCurrentView('viewer');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e: any) {
      console.error('Falha ao salvar contrato no Supabase', e);
      alert(e.message || 'Falha ao salvar contrato.');
    }
  };

  // Salvar Rascunho: persiste no Supabase (mesma tabela/lógica de sempre),
  // mas NÃO navega pra outra tela - o usuário continua no formulário,
  // podendo terminar de preencher depois em outro dispositivo.
  const handleSaveDraftFromForm = async (savedContract: ContractData) => {
    try {
      const persisted = await saveContract(savedContract);
      setContracts((prev) => {
        const existsIndex = prev.findIndex((c) => c.id === persisted.id);
        if (existsIndex >= 0) {
          const next = [...prev];
          next[existsIndex] = persisted;
          return next;
        }
        return [persisted, ...prev];
      });
    } catch (e: any) {
      console.error('Falha ao salvar rascunho no Supabase', e);
      alert(e.message || 'Falha ao salvar rascunho.');
    }
  };

  const handleUpdateContractFromViewer = async (updatedContract: ContractData) => {
    try {
      const persisted = await saveContract(updatedContract);
      setContracts((prev) =>
        prev.map((c) => (c.id === persisted.id ? persisted : c))
      );
      setSelectedContract(persisted);
    } catch (e: any) {
      console.error('Falha ao atualizar contrato no Supabase', e);
      alert(e.message || 'Falha ao atualizar contrato.');
    }
  };

  const handleDeleteContract = async (contractId: string) => {
    try {
      // Agora é soft-delete (fica na Lixeira por 30 dias, restaurável) -
      // por isso os arquivos do Storage (docx/pdf) NÃO são apagados aqui.
      // Eles só são removidos de fato quando o contrato é excluído
      // definitivamente (na Lixeira) ou expurgado automaticamente.
      const contratoExcluido = contracts.find((c) => c.id === contractId) || null;
      await deleteContract(contractId);
      setContracts((prev) => prev.filter((c) => c.id !== contractId));
      if (selectedContract?.id === contractId) {
        setSelectedContract(null);
        setCurrentView('dashboard');
      }
      // UNIFICAÇÃO (22/12/2026): cancelar o contrato derruba a
      // reserva do lote dele (o Rumo libera pelo carimbo).
      if (contratoExcluido && onContratoCancelado) {
        try {
          onContratoCancelado(contratoExcluido);
        } catch (e) {
          console.error('Falha ao liberar reserva do contrato excluído', e);
        }
      }
    } catch (e: any) {
      console.error('Falha ao excluir contrato no Supabase', e);
      alert(e.message || 'Falha ao excluir contrato.');
    }
  };

  const handleContractRestored = (contract: ContractData) => {
    const normalizado = normalizarContrato(contract);
    setContracts((prev) => (prev.some((c) => c.id === normalizado.id) ? prev : [normalizado, ...prev]));
    // UNIFICAÇÃO (22/12/2026): contrato restaurado volta a
    // segurar a reserva do lote (o Rumo re-reserva, se for o caso).
    if (onContratoRestaurado) {
      try {
        onContratoRestaurado(normalizado);
      } catch (e) {
        console.error('Falha ao re-reservar lote do contrato restaurado', e);
      }
    }
  };

  const handleDeleteAllContracts = async () => {
    try {
      // Mesma lógica do delete individual: agora é soft-delete, então vai
      // tudo pra Lixeira (restaurável por 30 dias) em vez de apagar os
      // arquivos na hora.
      for (const contract of contracts) {
        await deleteContract(contract.id);
        // Excluir todos também derruba as reservas (decisão 2).
        if (onContratoCancelado) {
          try {
            onContratoCancelado(contract);
          } catch (e) {
            console.error('Falha ao liberar reserva do contrato excluído', e);
          }
        }
      }
      setContracts([]);
      setSelectedContract(null);
      
      // 🧹 Limpar cache do localStorage
      localStorage.removeItem('contracts_cache');
      localStorage.removeItem('contracts_last_updated');
      
      setCurrentView('dashboard');
    } catch (e: any) {
      console.error('Falha ao excluir contratos', e);
      throw new Error(e.message || 'Falha ao excluir contratos.');
    }
  };

  const handleSelectContractToView = (contract: ContractData) => {
    setOrigemLotePendente(null);
    setSelectedContract(contract);
    setCurrentView('viewer');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleQuickSignConfirm = async (auditStamp: AuditStamp) => {
    if (!quickSignContract) return;

    // Mesmo mapeamento usado em ContractViewer.tsx: em contratos de
    // EXCLUSIVIDADE os campos são invertidos (vendedor = Contratante/
    // proprietário, comprador = Contratado/corretor). Sem isso, o "quick
    // sign" gravava a assinatura do corretor com o nome/CPF do
    // Contratante (campo vendedor) e com role:'vendedor' - o que também
    // fazia o painel de detalhe (que já procura role:'comprador' nesse
    // tipo de contrato) nunca reconhecer que o corretor já tinha assinado.
    const isExclSig = quickSignContract.tipo === 'exclusividade';
    const dadosCorretorSig = isExclSig ? quickSignContract.comprador : quickSignContract.vendedor;
    const roleCorretorSig: 'vendedor' | 'comprador' = isExclSig ? 'comprador' : 'vendedor';

    const signature = {
      role: quickSignParte === 'usuario' ? roleCorretorSig : 'comprador',
      nomeSignatario: quickSignParte === 'usuario' ? dadosCorretorSig.nome : quickSignContract.comprador.nome,
      documentoSignatario: quickSignParte === 'usuario' ? dadosCorretorSig.cpfCnpj : quickSignContract.comprador.cpfCnpj,
      assinaturaDataUrl: auditStamp.signatureId,
      assinadoEm: auditStamp.dataAssinatura,
      hashAutenticacao: auditStamp.hashDocumento,
      ipAssinatura: auditStamp.ipAssinatura,
      metadadosNavegador: auditStamp.userAgent || navigator.userAgent,
      meioAutenticacao: 'Login e senha (revalidação via Supabase Auth)',
    };

    const filtered = quickSignContract.assinaturas.filter((a) => a.role !== signature.role);
    const updatedSignatures = [...filtered, signature];

    const isFullySigned = quickSignContract.modalidadeAssinatura === 'digital' && updatedSignatures.length >= 2;

    const updatedContract: ContractData = {
      ...quickSignContract,
      assinaturas: updatedSignatures,
      status: isFullySigned ? 'assinado_total' : 'assinado_parcial',
    };

    try {
      const assinadoEmServidor = await saveSignature(quickSignContract.id, signature);
      // Horário do dispositivo (auditStamp.dataAssinatura) é só um provisório
      // até aqui; o que vale para PDF/manifesto/log é o do servidor.
      signature.assinadoEm = assinadoEmServidor;
      const idx = updatedContract.assinaturas.findIndex((a) => a === signature);
      if (idx !== -1) updatedContract.assinaturas[idx] = { ...signature };
      await handleUpdateContractFromViewer(updatedContract);
      setQuickSignContract(null);
    } catch (e: any) {
      console.error('Falha ao registrar assinatura no Supabase', e);
      // Propaga o erro para o DigitalSignatureFlowModal: ele precisa saber
      // que a assinatura NÃO foi salva para não avançar para a tela de
      // "sucesso" (que libera o download do PDF com um selo inexistente
      // no banco). Mantém quickSignContract aberto para o usuário tentar de novo.
      throw e;
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans flex flex-col antialiased">
      {/* Conteúdo Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-1 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        {/* Navegação secundária do módulo no padrão do Rumo (chips claros).
            Substitui a antiga barra escura do app Contratos standalone:
            o Rumo já tem cabeçalho e menu próprios, então aqui dentro o
            módulo se comporta como uma aba nativa. */}
        <EmbeddedNav
          currentView={currentView === 'pasta' ? 'dashboard' : currentView}
          onNavigateDashboard={() => {
            setCurrentView('dashboard');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenSettings={() => setIsSettingsPanelOpen(true)}
          onOpenWordTemplates={() => setIsWordTemplateModalOpen(true)}
          onOpenTrash={() => setIsTrashModalOpen(true)}
          contractCount={contracts.length}
          onSignOut={signOut}
          userEmail={profile?.email}
          userName={profile?.nome}
          canManageTemplates={hasPermission(profile, 'gerenciar_templates')}
        />
        {isLoading && (
          <div className="text-center text-slate-500 py-20">Carregando contratos...</div>
        )}

        {!isLoading && loadError && (
          <div className="text-center text-red-600 py-20">{loadError}</div>
        )}

        {!isLoading && !loadError && currentView === 'dashboard' && (
          <Dashboard
            contracts={contracts}
            onSelectContract={handleSelectContractToView}
            onNewContract={handleCreateNewContract}
            onDeleteContract={handleDeleteContract}
            onSignContractDirect={(contract) => {
              // Mesmo ajuste de handleQuickSignConfirm: em EXCLUSIVIDADE o
              // corretor assina com role:'comprador', não 'vendedor'.
              const roleCorretorAtual = contract.tipo === 'exclusividade' ? 'comprador' : 'vendedor';
              const corretorAssinou = contract.assinaturas?.some((a) => a.role === roleCorretorAtual);
              const compradorAssinou = contract.assinaturas?.some((a) => a.role === 'comprador');
              setQuickSignParte(corretorAssinou && !compradorAssinou ? 'comprador' : 'usuario');
              setQuickSignContract(contract);
            }}
            onOpenWordTemplates={() => setIsWordTemplateModalOpen(true)}
            onOpenPasta={() => {
              setCurrentView('pasta');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            canDeleteContracts={hasPermission(profile, 'excluir_contratos')}
            canViewFinanceiro={hasPermission(profile, 'ver_financeiro')}
            onIniciarContratoUnificado={onIniciarContratoUnificado}
          />
        )}

        {/* PASTA DE CONTRATOS (21/12/2026): gerenciador interno por
            cidade → empreendimento → contratos. Tocar num contrato
            reusa o handleSelectContractToView (a mesma tela de
            visualização do Painel, com ver/imprimir/baixar). */}
        {!isLoading && !loadError && currentView === 'pasta' && (
          <PastaContratos
            contracts={contracts}
            developments={developments || []}
            onSelectContract={handleSelectContractToView}
            onBack={() => {
              setCurrentView('dashboard');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            canViewFinanceiro={hasPermission(profile, 'ver_financeiro')}
          />
        )}

        {!isLoading && !loadError && currentView === 'form' && (
          <ContractForm
            initialData={selectedContract}
            defaultType={formDefaultType}
            escolherTipoNoFormulario={formEscolherTipo}
            onSave={handleSaveContractFromForm}
            onSaveDraft={handleSaveDraftFromForm}
            onCancel={() => {
              setOrigemLotePendente(null);
              // selectedContract sem id acontece quando "Editar" criou uma
              // cópia (contrato original já assinado) e o usuário cancelou
              // antes de salvar - não há nada pra visualizar ainda, então
              // volta pro dashboard em vez de uma tela de viewer vazia.
              if (selectedContract?.id) {
                setCurrentView('viewer');
              } else {
                setCurrentView('dashboard');
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {!isLoading && !loadError && currentView === 'viewer' && selectedContract && (
          <ContractViewer
            contract={selectedContract}
            onBack={() => {
              setCurrentView('dashboard');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onEdit={handleEditContract}
            onUpdateContract={handleUpdateContractFromViewer}
            onDelete={handleDeleteContract}
          />
        )}
      </main>

      {/* AJUSTE 22/12/2026 (pedido do Rafael): o modal do "Contrato por
          Cadastro Colado" saiu daqui junto com o cartão do Dashboard —
          a entrada de colar/conversa fica só dentro do formulário
          unificado (Cadastro por Conversa), nos dois modos. */}

      {/* Modal Unificado de Modelos Contratuais Word (.docx) & Nuvem */}
      {isWordTemplateModalOpen && (
        <WordTemplateModal
          isOpen={isWordTemplateModalOpen}
          onClose={() => setIsWordTemplateModalOpen(false)}
        />
      )}

      {/* Lixeira - contratos excluídos, restauráveis por 30 dias */}
      {isTrashModalOpen && (
        <TrashModal
          isOpen={isTrashModalOpen}
          onClose={() => setIsTrashModalOpen(false)}
          onContractRestored={handleContractRestored}
        />
      )}

      {/* Painel de Configurações */}
      {isSettingsPanelOpen && (
        <SettingsPanel
          isOpen={isSettingsPanelOpen}
          onClose={() => setIsSettingsPanelOpen(false)}
          contracts={contracts}
          onDeleteAllContracts={handleDeleteAllContracts}
          isAdmin={hasPermission(profile, 'gerenciar_usuarios')}
        />
      )}

      {/* Modal de Assinatura Rápida Direta do Dashboard */}
      {quickSignContract && (
        <DigitalSignatureFlowModal
          contract={quickSignContract}
          parte={quickSignParte}
          onClose={() => setQuickSignContract(null)}
          onSignatureRegistered={handleQuickSignConfirm}
        />
      )}
    </div>
  );
}
