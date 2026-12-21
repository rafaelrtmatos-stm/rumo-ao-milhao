import React, { useMemo, useState } from 'react';
import { ContractData } from '../types/contract';
import { Empreendimento } from '../../types';
import { formatCurrency, formatDate } from '../utils/contractGenerators';
import { matchEmpreendimentoPorNome } from '../utils/vendaPrefill';
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  FileText,
  Folder,
  MapPin,
  Search,
  X,
} from 'lucide-react';

interface PastaContratosProps {
  contracts: ContractData[];
  developments: Empreendimento[];
  onSelectContract: (contract: ContractData) => void;
  onBack: () => void;
  canViewFinanceiro?: boolean;
}

/**
 * PASTA DE CONTRATOS (21/12/2026) — gerenciador de arquivos PRÓPRIO
 * do sistema, pedido pelo Rafael: nada de abrir o Google Drive por
 * fora; a pasta abre DENTRO do app, organizada por CIDADE →
 * EMPREENDIMENTO → CONTRATOS, como pastas de um gerenciador.
 *
 * Fonte dos dados: os contratos já registrados no módulo (a mesma
 * lista do Painel). A cidade de cada contrato é a do CADASTRO do
 * empreendimento (campo cidade do Empreendimento), casado pelo nome
 * gravado no contrato (matchEmpreendimentoPorNome — o mesmo casamento
 * do Contrato por Cadastro Colado, que entende "5 irmãos" =
 * "Cinco Irmãos"). Contrato sem empreendimento casado cai na cidade
 * gravada no próprio imóvel, e sem nada disso vai pra "Outros".
 *
 * Tocar num contrato abre a MESMA tela de visualização do Painel
 * (onSelectContract do ContratosApp) — ver/imprimir/baixar seguem
 * pelas ações que já existem lá, sem duplicar lógica.
 */

const chaveNorm = (s?: string | null): string =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const textoValido = (s?: string | null): string => {
  const t = String(s || '').trim();
  return t && t !== '-' ? t : '';
};

interface ContratoAgrupado {
  contract: ContractData;
  cidade: string;
  cidadeChave: string;
  uf: string;
  empreendimento: string;
  empreendimentoChave: string;
}

const ROTULO_TIPO: Record<ContractData['tipo'], string> = {
  venda_vista: 'À Vista',
  venda_parcelada: 'Parcelado',
  exclusividade: 'Exclusividade',
  locacao: 'Locação',
};

const CLASSE_ICONE_TIPO: Record<ContractData['tipo'], string> = {
  venda_vista: 'bg-amber-100 text-amber-700',
  venda_parcelada: 'bg-slate-900 text-yellow-400',
  exclusividade: 'bg-amber-500 text-white',
  locacao: 'bg-sky-100 text-sky-700',
};

export const PastaContratos: React.FC<PastaContratosProps> = ({
  contracts,
  developments,
  onSelectContract,
  onBack,
  canViewFinanceiro = true,
}) => {
  const [cidadeSel, setCidadeSel] = useState<string | null>(null);
  const [empSel, setEmpSel] = useState<string | null>(null);
  const [busca, setBusca] = useState('');

  const agrupados = useMemo<ContratoAgrupado[]>(
    () =>
      contracts.map((contract) => {
        const nomeEmpBruto = contract.imovel?.nomeEmpreendimento;
        const dev = matchEmpreendimentoPorNome(nomeEmpBruto, developments);
        let cidade =
          textoValido(dev?.cidade) ||
          textoValido(contract.imovel?.cidadeImovel) ||
          'Outros';
        let uf =
          textoValido(dev?.estado) || textoValido(contract.imovel?.ufImovel);
        // Contrato SEM empreendimento casado cuja cidade veio digitada
        // no próprio imóvel: se ela é o começo de uma cidade CADASTRADA
        // (ou vice-versa), agrupa na grafia do cadastro — contratos
        // antigos trazem "SANTARÉ" cortado, e a pasta mostraria duas
        // cidades quase iguais ("SANTARÉ" e "Santarém").
        if (!textoValido(dev?.cidade) && cidade !== 'Outros') {
          const chave = chaveNorm(cidade);
          const conhecida = developments.find((d) => {
            const dc = chaveNorm(d.cidade);
            return (
              dc.length >= 4 &&
              chave.length >= 4 &&
              (dc.startsWith(chave) || chave.startsWith(dc))
            );
          });
          if (conhecida) {
            cidade = textoValido(conhecida.cidade) || cidade;
            uf = textoValido(conhecida.estado) || uf;
          }
        }
        const empreendimento =
          textoValido(dev?.nome) ||
          textoValido(nomeEmpBruto) ||
          'Sem empreendimento';
        return {
          contract,
          cidade,
          cidadeChave: chaveNorm(cidade),
          uf,
          empreendimento,
          empreendimentoChave: chaveNorm(empreendimento),
        };
      }),
    [contracts, developments]
  );

  const cidades = useMemo(() => {
    const mapa = new Map<
      string,
      { chave: string; nome: string; uf: string; total: number; empreendimentos: Set<string> }
    >();
    for (const item of agrupados) {
      const atual =
        mapa.get(item.cidadeChave) ||
        {
          chave: item.cidadeChave,
          nome: item.cidade,
          uf: item.uf,
          total: 0,
          empreendimentos: new Set<string>(),
        };
      atual.total += 1;
      atual.empreendimentos.add(item.empreendimentoChave);
      if (!atual.uf && item.uf) atual.uf = item.uf;
      mapa.set(item.cidadeChave, atual);
    }
    return [...mapa.values()].sort((a, b) => {
      if (a.nome === 'Outros') return 1;
      if (b.nome === 'Outros') return -1;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
  }, [agrupados]);

  const empreendimentosDaCidade = useMemo(() => {
    if (!cidadeSel) return [];
    const mapa = new Map<string, { chave: string; nome: string; total: number }>();
    for (const item of agrupados) {
      if (item.cidadeChave !== cidadeSel) continue;
      const atual =
        mapa.get(item.empreendimentoChave) ||
        { chave: item.empreendimentoChave, nome: item.empreendimento, total: 0 };
      atual.total += 1;
      mapa.set(item.empreendimentoChave, atual);
    }
    return [...mapa.values()].sort((a, b) => {
      if (a.nome === 'Sem empreendimento') return 1;
      if (b.nome === 'Sem empreendimento') return -1;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
  }, [agrupados, cidadeSel]);

  const contratosDoEmpreendimento = useMemo(() => {
    if (!cidadeSel || !empSel) return [];
    return agrupados.filter(
      (item) => item.cidadeChave === cidadeSel && item.empreendimentoChave === empSel
    );
  }, [agrupados, cidadeSel, empSel]);

  const resultadosBusca = useMemo(() => {
    const termo = chaveNorm(busca);
    if (!termo) return [];
    return agrupados.filter((item) =>
      chaveNorm(item.contract.comprador?.nome).includes(termo)
    );
  }, [agrupados, busca]);

  const cidadeAtual = cidades.find((c) => c.chave === cidadeSel);
  const empAtual = empreendimentosDaCidade.find((e) => e.chave === empSel);
  const buscando = busca.trim().length > 0;

  const voltar = () => {
    if (buscando) {
      setBusca('');
      return;
    }
    if (empSel) {
      setEmpSel(null);
      return;
    }
    if (cidadeSel) {
      setCidadeSel(null);
      return;
    }
    onBack();
  };

  const rotuloContratos = (n: number) => (n === 1 ? '1 contrato' : `${n} contratos`);

  const renderContrato = (item: ContratoAgrupado, comContexto = false) => {
    const c = item.contract;
    const quadra = textoValido(c.imovel?.numeroQuadra);
    const lote = textoValido(c.imovel?.numeroLote);
    return (
      <button
        key={c.id}
        type="button"
        onClick={() => onSelectContract(c)}
        className="w-full text-left rounded-2xl border border-slate-200/90 bg-white shadow-xs hover:shadow-md active:scale-[0.99] transition-all cursor-pointer p-3.5 sm:p-4 flex items-center gap-3"
        title="Abrir o contrato"
      >
        <span
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${CLASSE_ICONE_TIPO[c.tipo] || 'bg-slate-100 text-slate-600'}`}
        >
          <FileText className="w-5 h-5" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-extrabold text-sm text-slate-950 leading-snug break-words">
            {c.comprador?.nome || c.titulo || 'Contrato'}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 flex-wrap text-[11px] font-medium text-slate-500">
            {c.numeroContrato && (
              <span className="font-mono bg-slate-900 text-white px-1.5 py-0.5 rounded-md font-bold text-[10px] tracking-tight">
                {c.numeroContrato}
              </span>
            )}
            {(quadra || lote) && (
              <span>
                {quadra ? `Quadra ${quadra}` : ''}
                {quadra && lote ? ' · ' : ''}
                {lote ? `Lote ${lote}` : ''}
              </span>
            )}
            {c.dataCriacao && <span>{formatDate(c.dataCriacao)}</span>}
          </span>
          {comContexto && (
            <span className="mt-0.5 block text-[11px] font-semibold text-slate-400">
              {item.empreendimento} — {item.cidade}
              {item.uf ? `/${item.uf}` : ''}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="block px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-extrabold uppercase tracking-tight">
            {ROTULO_TIPO[c.tipo] || c.tipo}
          </span>
          <span className="block mt-1 text-sm font-black text-slate-900 tracking-tight">
            {canViewFinanceiro ? formatCurrency(c.valorTotal || 0) : '••••••'}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-4 pb-28">
      {/* Cabeçalho da pasta: voltar + caminho */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={voltar}
          className="w-10 h-10 rounded-full bg-white border border-slate-200 shadow-xs flex items-center justify-center text-slate-700 hover:text-slate-950 active:scale-95 transition-all cursor-pointer shrink-0"
          title="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-950 leading-snug flex items-center gap-2">
            <Folder className="w-5 h-5 text-blue-700 shrink-0" />
            Pasta de Contratos
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-medium truncate">
            {buscando
              ? 'Resultado da busca'
              : empAtual
                ? `${cidadeAtual?.nome || ''} › ${empAtual.nome}`
                : cidadeAtual
                  ? cidadeAtual.nome
                  : `${rotuloContratos(contracts.length)} no total`}
          </p>
        </div>
      </div>

      {/* Busca por nome do cliente */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Buscar por nome do cliente..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="w-full pl-9 pr-8 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:ring-2 focus:ring-yellow-400 focus:border-yellow-400 outline-none transition-all"
        />
        {busca && (
          <button
            type="button"
            onClick={() => setBusca('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full cursor-pointer"
            title="Limpar busca"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* BUSCA: lista direta de contratos do cliente */}
      {buscando &&
        (resultadosBusca.length === 0 ? (
          <div className="text-center py-14 space-y-2">
            <Search className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="font-bold text-slate-800 text-sm">Nenhum contrato encontrado</h4>
            <p className="text-xs text-slate-500">
              Nenhum cliente com esse nome tem contrato na pasta.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              {rotuloContratos(resultadosBusca.length)} encontrado(s)
            </p>
            {resultadosBusca.map((item) => renderContrato(item, true))}
          </div>
        ))}

      {/* NÍVEL 1: cidades */}
      {!buscando && !cidadeSel && (
        <div className="space-y-2.5">
          {cidades.length === 0 ? (
            <div className="text-center py-14 space-y-2">
              <Folder className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="font-bold text-slate-800 text-sm">Pasta vazia</h4>
              <p className="text-xs text-slate-500">
                Ainda não há contratos gerados para organizar aqui.
              </p>
            </div>
          ) : (
            cidades.map((cidade) => (
              <button
                key={cidade.chave}
                type="button"
                onClick={() => {
                  setCidadeSel(cidade.chave);
                  setEmpSel(null);
                }}
                className="w-full text-left rounded-2xl border border-slate-200/90 bg-white shadow-xs hover:shadow-md active:scale-[0.99] transition-all cursor-pointer p-4 flex items-center gap-3"
                title={`Abrir a pasta de ${cidade.nome}`}
              >
                <span className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <MapPin className="w-5 h-5" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-extrabold text-sm sm:text-base text-slate-950 leading-snug">
                    {cidade.nome}
                    {cidade.uf ? (
                      <span className="text-slate-400 font-bold"> · {cidade.uf}</span>
                    ) : null}
                  </span>
                  <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                    {cidade.empreendimentos.size === 1
                      ? '1 empreendimento'
                      : `${cidade.empreendimentos.size} empreendimentos`}{' '}
                    · {rotuloContratos(cidade.total)}
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
            ))
          )}
        </div>
      )}

      {/* NÍVEL 2: empreendimentos da cidade */}
      {!buscando && cidadeSel && !empSel && (
        <div className="space-y-2.5">
          {empreendimentosDaCidade.map((emp) => (
            <button
              key={emp.chave}
              type="button"
              onClick={() => setEmpSel(emp.chave)}
              className="w-full text-left rounded-2xl border border-slate-200/90 bg-white shadow-xs hover:shadow-md active:scale-[0.99] transition-all cursor-pointer p-4 flex items-center gap-3"
              title={`Abrir a pasta de ${emp.nome}`}
            >
              <span className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-extrabold text-sm sm:text-base text-slate-950 leading-snug break-words">
                  {emp.nome}
                </span>
                <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                  {rotuloContratos(emp.total)}
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          ))}
        </div>
      )}

      {/* NÍVEL 3: contratos do empreendimento */}
      {!buscando && cidadeSel && empSel && (
        <div className="space-y-2.5">
          {contratosDoEmpreendimento.length === 0 ? (
            <div className="text-center py-14 space-y-2">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="font-bold text-slate-800 text-sm">Nenhum contrato aqui</h4>
              <p className="text-xs text-slate-500">
                Este empreendimento ainda não tem contratos nesta pasta.
              </p>
            </div>
          ) : (
            contratosDoEmpreendimento.map((item) => renderContrato(item))
          )}
        </div>
      )}
    </div>
  );
};
