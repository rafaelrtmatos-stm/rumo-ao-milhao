import React, { useEffect, useRef, useState } from 'react';
import {
  avisoTelefone, camposDoNumeroCurto, campoNaResposta, cepDoPara, dadosDoCampo, escolherCepDaRua,
  NOME_CAMPO, nomeDaRuaParaBusca, normalizarRua, opcaoDeCep, pareceRgSolto, rotuloEndereco,
  telefonesComNumeroAMais, type EnderecoCorreios, type OpcaoConversa,
} from '../../lib/numerosConversa';
import {
  avisoLoteInexistente, contaNaoFecha, doisValoresSoltos, emReais, empreendimentoNaLinha, enderecoCompletoDaLinha,
  entradaJuntoDoPlano, linhasNaoEntendidas, loteExisteNoMapa, prepararTexto, resolverEtapa, totalPelaConta,
} from '../../lib/complementosConversa';
import {
  ArrowLeft,
  Paperclip,
  ClipboardPaste,
  Camera,
  Image as ImageIcon,
  Mic,
  Send,
  Square,
  Loader2,
  CheckCheck,
  History,
  Plus,
} from 'lucide-react';
import type { Empreendimento } from '../../types';
import { parseFicha, normalizarDadosChat, limparCargoDoNome, mesclarEnderecoViaCep, extrairParesLoteQuadra } from '../../lib/cadastroTexto';
import {
  avisoLoteOcupado,
  carregarConversas,
  guardarConversa,
  montarConversaSalva,
  novoIdConversa,
  textoParaReaproveitar,
  type ConversaSalva,
} from '../utils/historicoConversas';
import { ListaConversas, TelaHistoricoConversas } from './HistoricoConversas';
import { validateCPF } from '../../lib/masks';
import { formasDoTexto } from '../../lib/formasPagamentoRecibo';
import {
  aplicarRegraEspecial,
  ehEmpreendimentoEspecial,
  PLANOS_ESPECIAIS,
} from '../utils/especiaisCadastro';
import { geminiService } from '../../geminiService';
import {
  analisarDivergenciaParcelas,
  sugerirEmpreendimentoDetalhado,
} from '../utils/vendaPrefill';
import { fetchAddressByCEP, fetchAddressByStreet } from '../utils/validators';
import {
  extrairPlanosCompletosDoRegistro,
  planoPorEntradaEParcelas,
  planoPorNumeroParcelas,
  planoPorValorParcela,
  resolverPlanosEmpreendimento,
  temPlanosMultiplosComTotaisDistintos,
  type PlanoCondicao,
} from '../utils/planosEmpreendimento';
import {
  detectarCorrecaoGenero,
  rotuloGenero,
  sugerirGeneroPorNome,
} from '../utils/generoNome';

// ============================================================
// CADASTRO POR CONVERSA (22/12/2026) — substitui o modal do
// Cadastro Colado, no desenho aprovado pelo Rafael prévia a
// prévia nesta conversa:
//
// - NÃO abre sozinho: abrir a Nova Venda ou o formulário de
//   contrato mostra o formulário; a conversa só abre quando ele
//   toca na entrada "Cadastro Colado" do formulário unificado
//   (a mesma nos dois modos — venda e contrato).
// - TELA CHEIA estilo WhatsApp dentro do app: cabeçalho verde
//   com seta de voltar (volta ao formulário sem perder o que já
//   foi coletado), avatar de ATENDENTE DE HEADSET (sem foto),
//   bolhas dele à direita (verde) e do sistema à esquerda
//   (branca), barra de digitação com clipe + câmera e botão
//   redondo que é MICROFONE com o campo vazio e vira ENVIAR
//   quando há texto. ENTER NÃO ENVIA (correção 22/12: ele
//   cola fichas de muitas linhas e quer quebrar linha sem
//   disparar) — Enter é quebra de linha normal e enviar é
//   SÓ pelo botão redondo.
// - Ele manda os dados EM PEDAÇOS, como conversa (texto colado
//   no formato da ficha, texto livre, foto do documento ou
//   áudio); o sistema ACUMULA o que entendeu e responde
//   listando TUDO QUE FALTA (a lista completa, nunca um dado
//   só), sem empurrar foto de documento — foto é entrada
//   opcional dele, não pedido do sistema.
// - Extração é a MESMA do Cadastro Colado: parseFicha (texto),
//   geminiService.extractFromFiles + normalizarDadosChat
//   (foto) e geminiService.transcribeAudio (áudio). O texto
//   livre curto ("quadra 07 lote 12", "total 25.500 entrada
//   500", "180") passa pela mesma interpretação de frases do
//   antigo Cadastro por Conversa (regras nomeadas + fragmento
//   contextual pelo que falta).
// - EMPREENDIMENTO: nome do jeito que ele escrever, com a
//   busca tolerante que já existe (sugerirEmpreendimento
//   Detalhado). Empate entre dois (ex.: etapa 1ª/2ª) NÃO é
//   chute: fica pendente na lista e ele toca no certo.
// - PAGAMENTO: ele informa valor total, entrada e o PLANO
//   (nº de parcelas); o VALOR DA PARCELA é CALCULADO pelo
//   sistema ((total − entrada) ÷ parcelas, última ajustada —
//   a regra do cadastro) e NUNCA entra na lista do que falta.
// - VENDEDOR: é o usuário logado (nome do perfil) — nunca é
//   pedido na conversa.
// - Quando NÃO falta nada: cartão de conclusão com o cadastro
//   no PADRÃO DE TEXTO dele (CAIXA ALTA, ordem exata da ficha,
//   sem linhas em branco; a parcela calculada vai como
//   observação FORA do bloco) e o botão PREENCHER O
//   FORMULÁRIO, que aplica os dados no formulário de origem
//   (venda ou contrato) e volta pra ele.
// ============================================================

interface CadastroConversaProps {
  isOpen: boolean;
  onClose: () => void;
  developments: Empreendimento[];
  // Só muda o contexto exibido no cabeçalho: o formulário de
  // origem é o mesmo (o unificado), nos dois modos.
  // 'recibo' (rodada 22/12/2026): a mesma conversa servindo o
  // Recibo (avulso e o modal da venda) — campos do recibo e
  // conclusão própria, ver o bloco MODO RECIBO mais abaixo.
  modo: 'venda' | 'contrato' | 'recibo';
  // Nome do usuário logado — é o VENDEDOR do cadastro.
  vendedorNome: string;
  // Botão "Preencher o formulário": entrega os dados finais
  // (empreendimento já resolvido pro nome oficial quando casa;
  // valorParcela já calculado quando a ficha só trouxe o
  // plano) pra aplicar no formulário de origem e voltar.
  onPreencher: (parsed: Record<string, any>) => void;
  // Identidade do rascunho persistente desta instância (ver o
  // bloco RASCUNHO logo abaixo): cada montagem do App passa o
  // seu (venda / recibo / recibo-avulso) pra uma conversa não
  // vazar pra outra. Sem a prop, usa o próprio `modo`.
  rascunhoId?: string;
  /** Lote que já veio escolhido (mapa/reserva): a conversa não pergunta nem troca. */
  loteFixo?: { empreendimento: string; quadra: string; lote: string } | null;
}

type MsgConversa =
  | { id: number; autor: 'eu'; tipo: 'texto'; texto: string; hora: string }
  | { id: number; autor: 'eu'; tipo: 'foto'; imagens: string[]; hora: string }
  | {
      id: number;
      autor: 'sistema';
      tipo: 'texto';
      texto: string;
      hora: string;
      candidatos?: Empreendimento[];
      // Escolhas para tocar (25/12/2026): CEPs da rua, ou a qual
      // campo pertence um número solto.
      opcoes?: OpcaoConversa[];
      // Ajuste 22/12: sem NENHUM telefone, a resposta oferece
      // o botão "Enviar mesmo assim" — concluir sem o contato
      // é decisão dele, o sistema não bloqueia.
      oferecerSemContato?: boolean;
    }
  | {
      id: number;
      autor: 'sistema';
      tipo: 'conclusao';
      hora: string;
      obs: string;
      bloco: string;
      parsedFinal: Record<string, any>;
    };

// ─────────────────────────────────────────────────────────────
// RASCUNHO DA CONVERSA (pedido do Rafael, 24/12/2026): se ele
// NÃO finalizar, a conversa fica salva neste aparelho
// (localStorage — mesmo padrão dos outros rascunhos do app,
// ex.: venda_rascunho). Fechar o app, trocar de tela, ficar
// offline ou atualizar o app NÃO apaga: ao entrar de novo, a
// conversa reaparece exatamente onde parou (mensagens + dados
// já coletados). O rascunho só some em dois casos: a venda é
// FINALIZADA (botão "Preencher o formulário") ou ele aperta
// "+" (25/12/2026: guarda no histórico e começa outra).
// ─────────────────────────────────────────────────────────────
export interface RascunhoConversa {
  versao: 1;
  salvoEm: number;
  msgs: MsgConversa[];
  dados: Record<string, any>;
  devEscolhidoId: string | null;
  contatoDispensado: boolean;
  valorPendente: { valor: number; valorTexto: string; campos: string[] } | null;
  generoAnunciado: boolean;
  generoManual: boolean;
  proximoId: number;
}

export const chaveRascunhoConversa = (id: string) =>
  `cadastro_conversa_rascunho_${id}`;

// Conversa "de verdade" = passou da saudação inicial ou já
// coletou algum dado. Sem conteúdo não há o que guardar — e
// um rascunho existente deve ser removido (é o estado logo
// depois de finalizar ou de limpar).
export function rascunhoConversaTemConteudo(
  msgs: MsgConversa[],
  dados: Record<string, any>,
): boolean {
  return msgs.length > 1 || Object.keys(dados || {}).length > 0;
}

export function montarRascunhoConversa(
  partes: Omit<RascunhoConversa, 'versao' | 'salvoEm'>,
): RascunhoConversa {
  return { versao: 1, salvoEm: Date.now(), ...partes };
}

export function serializarRascunhoConversa(r: RascunhoConversa): string {
  return JSON.stringify(r);
}

// Leitura defensiva: qualquer coisa fora do formato (versão
// desconhecida, mensagens vazias, dados que não são objeto)
// volta null — a conversa abre do zero em vez de quebrar.
export function lerRascunhoConversa(raw: string | null): RascunhoConversa | null {
  if (!raw) return null;
  try {
    const r: any = JSON.parse(raw);
    if (!r || r.versao !== 1) return null;
    if (!Array.isArray(r.msgs) || r.msgs.length === 0) return null;
    if (!r.dados || typeof r.dados !== 'object' || Array.isArray(r.dados)) return null;
    const maiorId = r.msgs.reduce(
      (m: number, x: any) => Math.max(m, typeof x?.id === 'number' ? x.id : 0),
      0,
    );
    return {
      versao: 1,
      salvoEm: typeof r.salvoEm === 'number' ? r.salvoEm : 0,
      msgs: r.msgs,
      dados: r.dados,
      devEscolhidoId: typeof r.devEscolhidoId === 'string' ? r.devEscolhidoId : null,
      contatoDispensado: !!r.contatoDispensado,
      valorPendente:
        r.valorPendente &&
        typeof r.valorPendente === 'object' &&
        typeof r.valorPendente.valor === 'number'
          ? {
              valor: r.valorPendente.valor,
              valorTexto: String(r.valorPendente.valorTexto || ''),
              campos: Array.isArray(r.valorPendente.campos) ? r.valorPendente.campos : [],
            }
          : null,
      generoAnunciado: !!r.generoAnunciado,
      generoManual: !!r.generoManual,
      // Nunca reutilizar id de mensagem já existente.
      proximoId: Math.max(typeof r.proximoId === 'number' ? r.proximoId : 0, maiorId),
    };
  } catch {
    return null;
  }
}

const carregarRascunhoConversa = (chave: string): RascunhoConversa | null => {
  try {
    return lerRascunhoConversa(localStorage.getItem(chave));
  } catch {
    return null;
  }
};

const gravarRascunhoConversa = (chave: string, r: RascunhoConversa) => {
  try {
    localStorage.setItem(chave, serializarRascunhoConversa(r));
  } catch {
    // Sem espaço (fotos grandes estouram a cota) ou
    // armazenamento negado: a conversa segue em memória —
    // só não persiste este estado.
  }
};

const apagarRascunhoConversa = (chave: string) => {
  try {
    localStorage.removeItem(chave);
  } catch {}
};

const horaAgora = () =>
  new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// Número no padrão do cadastro (25.500 · 500 · 138,89), sem R$.
const fmtValor = (v: number) =>
  new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(v || 0);

// Valor em reais do BLOCO GERADO (padrão definido pelo Rafael
// em 24/12/2026): "R$ 500,00" / "R$ 30.500,00" — sempre com
// R$, milhar e 2 casas. O Intl usa espaço inquebrável (U+00A0)
// depois do R$; o bloco dele usa espaço comum, então normaliza.
const fmtBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
    .format(v || 0)
    .replace(/\u00A0/g, ' ');

const fmtDataBR = (v: any): string => {
  const s = String(v || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
};

const round2 = (v: number) => Math.round(v * 100) / 100;

// Campos da conversa, na ordem da lista do que falta (a mesma
// da prévia aprovada). "valorParcela" e "vendedor" NÃO estão
// aqui de propósito: a parcela é calculada e o vendedor é o
// usuário logado.
const CAMPOS_FALTA: { chave: string; rotulo: string; rotuloRecebido?: string }[] = [
  { chave: 'nome', rotulo: 'nome' },
  { chave: 'rg', rotulo: 'RG' },
  { chave: 'cpf', rotulo: 'CPF' },
  { chave: 'estadoCivil', rotulo: 'estado civil' },
  { chave: 'nascimento', rotulo: 'data de aniversário' },
  { chave: 'endereco', rotulo: 'endereço' },
  { chave: 'numero', rotulo: 'nº' },
  { chave: 'bairro', rotulo: 'bairro' },
  { chave: 'cep', rotulo: 'CEP' },
  { chave: 'contato', rotulo: 'contato (telefone)', rotuloRecebido: 'telefone' },
  { chave: 'quadra', rotulo: 'quadra' },
  { chave: 'lote', rotulo: 'lote' },
  { chave: 'empreendimento', rotulo: 'empreendimento' },
  { chave: 'valorTotal', rotulo: 'valor total' },
  { chave: 'entrada', rotulo: 'entrada' },
  { chave: 'plano', rotulo: 'plano (nº de parcelas)' },
  { chave: 'vencimento', rotulo: 'data de vencimento' },
];

type StatusEmpreendimento = 'vazio' | 'resolvido' | 'ambiguo' | 'naoEncontrado';

const textoPreenchido = (v: any) => !!String(v ?? '').trim();

// O plano está satisfeito quando: é à vista, tem a quantidade
// de parcelas, ou a entrada cobre o total (à vista implícito).
const planoSatisfeito = (d: Record<string, any>) =>
  !!d.avista ||
  Number(d.numeroParcelas) > 0 ||
  (Number(d.valorTotal) > 0 &&
    d.entrada !== undefined &&
    d.entrada !== null &&
    Number(d.entrada) >= Number(d.valorTotal));

function campoPreenchido(
  d: Record<string, any>,
  chave: string,
  statusEmp: StatusEmpreendimento,
  especial = false
): boolean {
  switch (chave) {
    case 'contato':
      return textoPreenchido(d.telefone1);
    case 'empreendimento':
      // Ambíguo (duas etapas parecidas) fica PENDENTE — ele
      // escolhe; nome não encontrado conta como informado (vai
      // como ele escreveu, igual ao painel antigo), com aviso.
      return statusEmp === 'resolvido' || statusEmp === 'naoEncontrado';
    case 'valorTotal':
      // ESPECIAL (Mararu/Bela Vista): o total fica EM BRANCO
      // por regra — nunca é exigido de quem cadastra.
      if (especial) return true;
      return Number(d.valorTotal) > 0;
    case 'entrada':
      if (d.avista) return true;
      // ESPECIAL: a entrada é a regra (600 × lotes) quem
      // preenche — não é cobrada dele; o lote, que é o que
      // falta pra conta nascer, é cobrado no campo próprio.
      if (especial) return true;
      return d.entrada !== undefined && d.entrada !== null && String(d.entrada) !== '';
    case 'plano':
      // ESPECIAL: só fecha com um dos planos da regra
      // (36/120/180) — outro nº não satisfaz (a regra tira
      // ele dos dados e a pergunta volta com a lista).
      if (especial && !d.avista) {
        return PLANOS_ESPECIAIS.includes(Number(d.numeroParcelas) || 0);
      }
      return planoSatisfeito(d);
    case 'vencimento':
      return textoPreenchido(d.dataVencimento) || textoPreenchido(d.diaVencimento);
    default:
      return textoPreenchido(d[chave]);
  }
}

// semContato (ajuste 22/12): ele tocou em "Enviar mesmo
// assim" — o contato sai da lista do que falta e o cadastro
// conclui sem ele (o campo fica vazio no formulário). Com 1
// telefone válido o contato já conta como coletado: o "(3)"
// da ficha é teto, nunca exigência de 2º/3º número.
export const calcularFaltantes = (
  d: Record<string, any>,
  statusEmp: StatusEmpreendimento,
  semContato = false,
  especial = false
) =>
  CAMPOS_FALTA.filter(
    (c) =>
      !(semContato && c.chave === 'contato') &&
      !campoPreenchido(d, c.chave, statusEmp, especial)
  );

// ============================================================
// CPF CONFERIDO (lacuna 4 do plugin, 24/12/2026): o
// validateCPF (dígitos verificadores) existia em lib/masks
// sem NENHUMA chamada — CPF com dígito errado entrava calado
// na conversa e só estourava no Finalizar do formulário. A
// conversa agora sinaliza na hora em que o CPF chega e de
// novo na conclusão: nunca aceito em silêncio, mas também
// não trava — quem confere e corrige é ele.
// ============================================================
export const notaCpfInvalido = (cpf: any): string | null => {
  const bruto = String(cpf ?? '').trim();
  if (!bruto) return null;
  if (validateCPF(bruto)) return null;
  return `⚠️ O CPF **${bruto}** não passou na conferência dos dígitos — confere se está certo? Se estiver errado, me manda o CPF correto que eu troco.`;
};

// Mescla o que chegou de novo no acumulado: texto novo
// sobrescreve, número só entra se for > 0 (uma linha ilegível
// não apaga o que já estava certo), entrada aceita 0 (linha
// presente na ficha é informação, mesmo zerada).
export function mesclarDados(
  base: Record<string, any>,
  novo: Record<string, any>
): Record<string, any> {
  const out = { ...base };
  for (const [k, v] of Object.entries(novo || {})) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    if (k === 'valorTotal' || k === 'numeroParcelas' || k === 'valorParcela') {
      if (Number(v) > 0) out[k] = v;
      continue;
    }
    if (k === 'gruposQuadras' && Array.isArray(v)) {
      // Grupos de OUTRAS quadras ACUMULAM por quadra (uma
      // mensagem traz a Q13, outra a Q14 — nenhuma apaga a
      // outra); lote repetido na mesma quadra entra uma vez.
      const chaveQ = (q: any) => {
        const s = String(q ?? '').trim().toUpperCase();
        return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
      };
      const grupos: { quadra: string; lotes: string[] }[] = Array.isArray(out.gruposQuadras)
        ? out.gruposQuadras.map((g: any) => ({
            quadra: String(g?.quadra ?? ''),
            lotes: [...(Array.isArray(g?.lotes) ? g.lotes.map((l: any) => String(l)) : [])],
          }))
        : [];
      for (const g of v) {
        const quadra = String((g as any)?.quadra ?? '').trim();
        const lotes = Array.isArray((g as any)?.lotes)
          ? (g as any).lotes.map((l: any) => String(l))
          : [];
        if (!quadra || !lotes.length) continue;
        const existente = grupos.find((x) => chaveQ(x.quadra) === chaveQ(quadra));
        if (existente) {
          for (const l of lotes) if (!existente.lotes.includes(l)) existente.lotes.push(l);
        } else {
          grupos.push({ quadra, lotes: [...lotes] });
        }
      }
      out.gruposQuadras = grupos;
      continue;
    }
    out[k] = v;
  }
  return out;
}

// ── ENDEREÇO SOLTO (correção 23/12/2026) ────────────────────
// Rua escrita de forma solta numa mensagem só: com a palavra
// "Endereço" antes ("Endereço joana darc 354"), com tipo de
// logradouro — inclusive abreviado ("Tv Joana Darc", "Av.
// Central") — com ou sem número. O número, quando vem no fim
// (ou depois da vírgula), é o Nº; sem número, coleta o endereço
// e o nº segue faltando. Endereço completo com bairro na mesma
// linha ("Rua X, 123, Bairro") NÃO entra aqui: quem lê é a
// regra da linha completa (mEnd), mais abaixo.
const RE_TIPO_LOGRADOURO =
  /^(?:avenida|av\.?|rua|travessa|trav\.?|tv\.?|alameda|al\.?|rodovia|rod\.?|estrada|beco|pra[çc]a|largo|via)\s+.+$/i;

export function extrairEnderecoSolto(
  texto: string
): { endereco: string; numero?: string } | null {
  let t = (texto || '').trim();
  if (!t || /\n/.test(t)) return null;
  const rotulo = t.match(/^endere[cç]o\s*:?\s*(.+)$/i);
  if (rotulo) {
    t = rotulo[1].trim();
  } else if (!RE_TIPO_LOGRADOURO.test(t)) {
    return null;
  }
  if (!/[A-Za-zÀ-Ú]/.test(t)) return null;
  const partes = t.split(',').map((p) => p.trim()).filter(Boolean);
  // "Nome, 123, Bairro" (3+ segmentos) = linha completa com
  // bairro — fora daqui.
  if (partes.length > 2) return null;
  if (partes.length === 2 && !/^\d{1,6}$|^s\/n$/i.test(partes[1])) return null;
  const corpo = partes.join(', ');
  const mNum = corpo.match(/^(.+?)\s*,?\s*(\d{1,6}|s\/n)$/i);
  if (mNum) {
    const nome = mNum[1].replace(/[,\s]+$/, '').trim();
    if (!nome || !/[A-Za-zÀ-Ú]/.test(nome)) return null;
    return { endereco: nome, numero: mNum[2] };
  }
  return { endereco: corpo };
}

// "Cara de endereço" pra NÃO virar empreendimento (correção
// 23/12/2026): tipo de logradouro/rótulo (extrairEnderecoSolto)
// OU nome + número de 2+ dígitos no fim ("Joana darc 536").
// Número de UM dígito no fim é cara de ETAPA de empreendimento
// ("Mararu Ville 2", "Céu Azul 2", "Pomar 3") — NÃO é endereço.
export function pareceEnderecoSolto(texto: string): boolean {
  const t = (texto || '').trim();
  if (!t || /\n/.test(t)) return false;
  if (extrairEnderecoSolto(t)) return true;
  return /^[A-Za-zÀ-Ú][A-Za-zÀ-Ú ]+?\s+\d{2,6}$/.test(t);
}

// ── VÁRIOS DADOS NUMA MENSAGEM SÓ (correção 25/12/2026) ──────
// Print do Rafael: "Casado, / Dia 25 / 68038300 / Número 287"
// só coletava o estado civil. Cada pedaço (linha, ou trecho
// entre vírgulas) é lido sozinho e só preenche o que AINDA
// falta — nunca sobrescreve o que a leitura da mensagem inteira
// já trouxe. Só entram pedaços inequívocos: pedaço que não casa
// com nenhum padrão é ignorado, nada é chutado.
export function lerPedacosSoltos(
  texto: string,
  jaLido: Record<string, any>,
  faltantesChaves: string[]
): Record<string, any> {
  const out: Record<string, any> = {};
  const quer = (chave: string, ...campos: string[]) =>
    faltantesChaves.includes(chave) &&
    campos.every((c) => !String(jaLido[c] ?? '').trim() && !String(out[c] ?? '').trim());
  // Linha inteira primeiro (rua com vírgula), depois os trechos.
  const linhas = String(texto || '').split(/\r?\n/).map((l) => l.trim().replace(/[,;.]+$/, '').trim()).filter(Boolean);
  const pedacos = linhas.flatMap((l) => l.split(/[,;]/).map((x) => x.trim()).filter(Boolean));
  if (linhas.length > 1) {
    for (const l of linhas) {
      if (l.includes(':')) continue;
      const completo = enderecoCompletoDaLinha(l);
      if (completo) {
        if (quer('endereco', 'endereco')) out.endereco = completo.endereco;
        if (quer('numero', 'numero')) out.numero = completo.numero;
        if (quer('bairro', 'bairro')) out.bairro = completo.bairro;
        continue;
      }
      if (!quer('endereco', 'endereco')) continue;
      const solto = extrairEnderecoSolto(l);
      if (!solto) continue;
      out.endereco = solto.endereco;
      if (solto.numero && quer('numero', 'numero')) out.numero = solto.numero;
    }
  }
  // O pedaço anterior diz do que se trata um número curto ("287"
  // logo depois do CEP ou da rua é o nº da casa).
  let anterior = '';
  for (const p of pedacos) {
    let m: RegExpMatchArray | null;
    const antes = anterior;
    anterior = p;
    const depoisDeEndereco = /^\d{2}\.?\d{3}-?\d{3}$/.test(antes) || RE_TIPO_LOGRADOURO.test(antes);
    const depoisDeValor = /[A-Za-z]/.test(antes) && !/\d/.test(antes) && /valor|total|entrada|parcela|pix|cnpj|contrato|telefone|contato|cpf|cep/i.test(antes);
    const jaEhValor = [jaLido.valorTotal, jaLido.entrada, jaLido.valorParcela].some((v) => Number(v) > 0 && Number(v) === Number(p));
    const celular = /^(?:\+?55\s?)?\(?[1-9]\d\)?\s?9\d{4}[-\s]?\d{4}$/.test(p) && !validateCPF(p);
    const primeiro = String(jaLido.telefone1 || out.telefone1 || '').replace(/\D/g, '');
    if (celular && primeiro && primeiro !== p.replace(/\D/g, '') && !jaLido.telefone2 && !out.telefone2) {
      out.telefone2 = p;
    } else if (/^\d{1,2}[\/-]\d{1,2}[\/-]\d{4}$/.test(p) && Number(p.slice(-4)) <= new Date().getFullYear() - 10 && quer('nascimento', 'nascimento')) {
      Object.assign(out, parseFicha(`DATA DE ANIVERSARIO: ${p}`));
    } else if ((m = p.match(/^(?:venc(?:e|imento)?\s*:?\s*)?(?:todo\s+)?dia\s+(\d{1,2})$/i)) && quer('vencimento', 'diaVencimento', 'dataVencimento')) {
      const dia = parseInt(m[1], 10);
      if (dia >= 1 && dia <= 31) out.diaVencimento = String(dia);
    } else if ((m = p.match(/^(?:n[úu]mero|num\.?|n[º°o]\.?|n\.)\s*:?\s*(\d{1,6}|s\/n)$/i)) && quer('numero', 'numero')) {
      out.numero = m[1];
    } else if (/^\d{2}\.?\d{3}-\d{3}$/.test(p) && quer('cep', 'cep')) {
      out.cep = p;
    } else if (/^\d{8}$/.test(p) && quer('cep', 'cep') && !quer('rg', 'rg')) {
      out.cep = p;
    } else if (/^\d{8}$/.test(p) && quer('cep', 'cep') && !out.__cepOuRg && !depoisDeValor && !jaEhValor) {
      // 8 dígitos com CEP e RG faltando: quem decide é a consulta
      // aos Correios, em enviarTexto (resolverCepOuRg).
      out.__cepOuRg = p;
    } else if (/^\d{1,5}$/.test(p) && depoisDeEndereco && quer('numero', 'numero')) {
      out.numero = p;
      if (antes === out.__cepOuRg) out.__numeroAposCep = true;
    } else if ((pareceRgSolto(p) || (/^\d{8}$/.test(p) && !faltantesChaves.includes('cep'))) && !depoisDeValor && !jaEhValor && quer('rg', 'rg')) {
      out.rg = p;
      out.__notas = [`Anotei **${p}** como **RG** — se for outro dado, me diz qual.`];
    } else if (/^\d{11}$/.test(p) && validateCPF(p) && p[2] !== '9' && quer('cpf', 'cpf')) {
      out.cpf = p;
    } else if (/^[1-9]\d9\d{8}$/.test(p) && !validateCPF(p) && quer('contato', 'telefone1')) {
      // 11 números que não fecham como CPF e têm DDD + 9: celular.
      out.telefone1 = p;
    } else if (/^[1-9]\d9\d{7}$/.test(p) && quer('contato', 'telefone1')) {
      out.telefone1 = p;
      out.__avisos = [avisoTelefone(p)];
    } else if (/^(solteir[oa]|casad[oa]|divorciad[oa]|vi[uú]v[oa]|uni[aã]o est[aá]vel)$/i.test(p) && quer('estadoCivil', 'estadoCivil')) {
      out.estadoCivil = p;
    } else if (/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(p) && (/[.-]/.test(p) || !faltantesChaves.includes('contato')) && quer('cpf', 'cpf')) {
      out.cpf = p;
    } else if (/^(?:\+?55\s?)?\(?\d{2}\)?\s?9\d{4}[-\s]?\d{4}$/.test(p) && (/[()\s+-]/.test(p) || !faltantesChaves.includes('cpf')) && quer('contato', 'telefone1')) {
      out.telefone1 = p;
    }
  }
  // "68038300 / 6741509": com o RG já achado, os 8 são o CEP.
  if (out.__cepOuRg && out.rg) {
    out.cep = out.__cepOuRg;
    delete out.__cepOuRg;
    delete out.__numeroAposCep;
  }
  return out;
}

// Telefone com número a mais não entra cortado e não some calado.
function conferirTelefones(texto: string, out: Record<string, any>, faltantesChaves: string[]) {
  if (!faltantesChaves.includes('contato')) return out;
  const ruins = telefonesComNumeroAMais(texto);
  if (!ruins.length) return out;
  const cortado = (v: any) => {
    const d = String(v ?? '').replace(/\D/g, '');
    return !!d && ruins.some((r) => r.includes(d));
  };
  if (cortado(out.telefone2)) delete out.telefone2;
  if (cortado(out.telefone1)) {
    delete out.telefone1;
    if (out.telefone2) {
      out.telefone1 = out.telefone2;
      delete out.telefone2;
    }
  }
  out.__avisos = [...(out.__avisos || []), ...ruins.map(avisoTelefone)];
  return out;
}

// Interpretação do texto livre curto — as MESMAS regras
// nomeadas do antigo Cadastro por Conversa (interpretarTexto
// Chat), adaptadas: em vez de responder ao "campo atual", o
// fragmento é lido pelo que AINDA FALTA (ex.: "180" sozinho =
// o plano, quando só falta ele).
export function interpretarMensagemLivre(
  texto: string,
  faltantesChaves: string[]
): Record<string, any> {
  const t = prepararTexto(texto).trim();
  const falta = (c: string) => faltantesChaves.includes(c);

  // Ficha rotulada (várias linhas CHAVE: valor ou o título).
  const linhasChave = t
    .split(/\r?\n/)
    .filter((l) => /^[A-Za-zÀ-Ú][^:\n]{1,30}:/.test(l.trim())).length;
  if (linhasChave >= 2 || /cadastro do comprador/i.test(t)) {
    const ficha = parseFicha(t);
    return conferirTelefones(t, { ...ficha, ...lerPedacosSoltos(t, ficha, faltantesChaves) }, faltantesChaves);
  }

  const out: Record<string, any> = {};
  if (/à\s*vista|a\s*vista/i.test(t)) out.avista = true;

  const sintetico: string[] = [];
  const regras: [RegExp, string][] = [
    [/\bvalor\s+total\s*(?:é|eh|:|para|de)?\s*(?:R\$\s*)?([\d.,]+)/i, 'VALOR TOTAL'],
    [/\btotal\s*(?:é|eh|:)?\s*(?:R\$\s*)?([\d.,]+)/i, 'VALOR TOTAL'],
    [/^(?:R\$\s*)?([\d.,]+)\s*(?:é|eh)?\s*(?:o\s+)?(?:valor\s+)?total$/im, 'VALOR TOTAL'],
    [/^(?:R\$\s*)?([\d.,]+)\s*(?:é|eh)\s*(?:a\s+)?entrada$/im, 'ENTRADA'],
    [/\blote\s*(?::|\s)\s*(?:é|eh|para|pra|por)?\s*([0-9A-Za-z]+)/i, 'LOTE'],
    [/\bquadra\s*(?::|\s)\s*(?:é|eh|para|pra|por)?\s*([0-9A-Za-z]+)/i, 'QUADRA'],
    [/\bcpf\s*(?:é|eh|:)?\s*([\d.\-\s]{11,16})/i, 'CPF'],
    [/\brg\s*(?:é|eh|:)?\s*([\d.\-]{5,15})/i, 'RG'],
    [/\bcep\s*(?:é|eh|:)?\s*(\d{5}-?\d{3})/i, 'CEP'],
    [/\bentrada\s*(?:é|eh|:|de)?\s*(?:R\$\s*)?([\d.,]+)/i, 'ENTRADA'],
    // Entrada INVERTIDA da frase ditada: "500 reais de entrada"
    // (o valor vem ANTES da palavra) — FRENTE 5, 22/12/2026.
    [/(?:R\$\s*)?([\d.,]+)\s*(?:reais\s+)?de\s+entrada\b/i, 'ENTRADA'],
    // Telefone nomeado na frase: "telefone 939-921-2108" (o
    // formato 3-3-4 incluso) — FRENTE 5, 22/12/2026. Com o
    // código do país na frente ("telefone +5593992112108") a
    // alternativa internacional vem PRIMEIRO (correção
    // 23/12/2026 — colar o número do WhatsApp perdia o contato).
    [/\b(?:telefone|contato|celular|fone)\s*(?:é|eh|:)?\s*(\+?55\s?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}|\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}|\d{3}[-\s]\d{3}[-\s]\d{4}|9?\d{4}[-\s]?\d{4})/i, 'CONTATO'],
    [/\bvencimento\s*(?:é|eh|:)?\s*(?:dia\s*)?(\d{1,2})\b/i, 'DATA DE VENCIMENTO'],
    [/\b(?:nascimento|anivers[aá]rio)\s*(?:é|eh|:)?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i, 'DATA DE ANIVERSARIO'],
    [/\bbairro\b\s*(?:é|eh|:)?\s*([A-Za-zÀ-Ú][A-Za-zÀ-Ú0-9 ]{1,40})/i, 'BAIRRO'],
    [/\bnome\b\s*(?:é|eh|:)?\s*([A-Za-zÀ-Ú][A-Za-zÀ-Ú ]{2,60})/i, 'NOME'],
    [/\bempreendimento\b\s*(?:é|eh|:)?\s*([A-Za-zÀ-Ú0-9][A-Za-zÀ-Ú0-9 ]{1,60})/i, 'EMPREENDIMENTO'],
  ];
  for (const [re, chave] of regras) {
    const m = t.match(re);
    if (m) sintetico.push(`${chave}: ${m[1].trim()}`);
  }

  // FRENTE 5 (22/12/2026) — a frase CORRIDA ditada (não é ficha
  // rotulada): estado civil solto, endereço com número e plano
  // por extenso também são extraídos da mesma frase.
  const mCivil = t.match(
    /\b(solteir[oa]|casad[oa]|divorciad[oa]|viuv[oa]|viúv[oa]|união estável|uniao estavel)\b/i
  );
  if (mCivil) sintetico.push(`ESTADO CIVIL: ${mCivil[1]}`);
  // "Avenida Maracanã, número 287" → endereço + nº (bairro/CEP
  // seguem de fora — não são chutados). Um 3º segmento depois
  // do número só vira bairro se não for palavra de outro campo
  // ("..., 287, telefone ..." não é bairro).
  const mEndNum =
    t.match(
      /\b(avenida|av\.?|rua|travessa|alameda|rodovia|estrada|beco|praça|praca)\s+([^,;]+?)\s*,\s*(?:número|numero|nº|n\.?|num\.?)?\s*(\d+|s\/n)(?:\s*,\s*([A-Za-zÀ-Ú][A-Za-zÀ-Ú ]{1,40}?))?(?=\s*(?:,|;|\.|$))/i
    ) ||
    // Sem vírgula, mas com a palavra "número": "Avenida
    // Maracanã número 287".
    t.match(
      /\b(avenida|av\.?|rua|travessa|alameda|rodovia|estrada|beco|praça|praca)\s+([^,;]+?)\s+(?:número|numero|nº|num)\s*(\d+|s\/n)\b/i
    );
  if (mEndNum) {
    sintetico.push(`ENDERECO: ${mEndNum[1]} ${mEndNum[2].trim()}`);
    sintetico.push(`NUMERO: ${mEndNum[3]}`);
    const seg = (mEndNum[4] || '').trim();
    if (
      seg &&
      !/^(quadra|lote|empreendimento|telefone|contato|celular|fone|entrada|vencimento|parcelas?|cep|cpf|rg|nome)\b/i.test(seg)
    ) {
      sintetico.push(`BAIRRO: ${seg}`);
    }
  }
  // ENDEREÇO SOLTO (correção 23/12/2026): sem vírgula e sem a
  // palavra "número", o mEndNum não lia — "Endereço joana darc
  // 354" e "Tv Joana Darc" caíam no vazio (ou viravam
  // empreendimento no fragmento contextual). Rua solta com
  // rótulo ou tipo de logradouro é endereço; o número do fim
  // é o Nº.
  if (!mEndNum) {
    const solto = extrairEnderecoSolto(t);
    if (solto) {
      sintetico.push(`ENDERECO: ${solto.endereco}`);
      if (solto.numero) sintetico.push(`NUMERO: ${solto.numero}`);
    }
  }
  // "100 parcelas de 300" (e "100 parcelas" sozinho).
  const mPlano = t.match(/(\d+)\s*parcelas?\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)/i);
  if (mPlano) {
    sintetico.push(`PARCELAS: ${mPlano[1]} de ${mPlano[2]}`);
  } else {
    const mPlanoSo = t.match(/(\d+)\s*parcelas?\b/i);
    if (mPlanoSo) sintetico.push(`PARCELAS: ${mPlanoSo[1]}`);
  }

  if (sintetico.length) {
    Object.assign(out, parseFicha(sintetico.join('\n')));
  }

  // ABREVIAÇÃO "500 e 100x300" (lacuna 7 do plugin,
  // 24/12/2026): o 1º valor é a ENTRADA e "NxVALOR" é o
  // plano (N parcelas de VALOR) — atribuição determinística
  // do par na mesma frase, sem depender do que falta. Sem o
  // valor da parcela ("500 e 100x"), entram entrada + nº de
  // parcelas e o restante é perguntado pelo fluxo normal.
  const valorDe = (s: string) =>
    parseFloat(s.replace(/\./g, '').replace(',', '.')) || undefined;
  const mPar = t.match(
    /^(?:R\$\s*)?([\d.,]+)\s+e\s+(\d+)\s*[xX]\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)$/i
  );
  const mParSemValor = !mPar
    ? t.match(/^(?:R\$\s*)?([\d.,]+)\s+e\s+(\d+)\s*[xX]$/i)
    : null;
  if (mPar) {
    out.entrada = valorDe(mPar[1]);
    out.numeroParcelas = parseInt(mPar[2]);
    out.valorParcela = valorDe(mPar[3]);
  } else if (mParSemValor) {
    out.entrada = valorDe(mParSemValor[1]);
    out.numeroParcelas = parseInt(mParSemValor[2]);
  }

  // "180x de 350" — quantidade e valor da parcela juntos.
  const mComplex = t.match(/(\d+)\s*[xX]\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)/);
  if (mComplex && !mPar) {
    out.numeroParcelas = parseInt(mComplex[1]);
    out.valorParcela =
      parseFloat(mComplex[2].replace(/\./g, '').replace(',', '.')) || undefined;
  }

  // LOTES AMARRADOS À QUADRA (lacuna 3 do plugin,
  // 24/12/2026): "quadra 12 lote 10 e quadra 13 lote 5",
  // "Q12 L10 e Q13 L5" — o par (quadra, lotes) manda sobre
  // as regras soltas de LOTE/QUADRA, que só capturam a 1ª
  // menção. Só sobrescreve quando os pares ACRESCENTAM
  // (outra quadra, mais de um lote, ou nada coletado ainda):
  // o caso simples de 1 lote já coletado pelas regras —
  // inclusive lote alfanumérico ("10A") — fica como está.
  const pares = extrairParesLoteQuadra(t);
  if (pares.length) {
    const [principal, ...demais] = pares;
    if (demais.length > 0 || principal.lotes.length > 1 || !out.lote) {
      out.quadra = principal.quadra;
      out.lote = principal.lotes[0];
      if (principal.lotes.length > 1) out.lotesExtras = principal.lotes.slice(1);
      if (demais.length) out.gruposQuadras = demais;
    }
  }

  // Endereço completo numa linha: "Rua das Flores, 123, Maracanã"
  // (o CEP, se estiver na linha, já saiu pela regra nomeada).
  if (!out.endereco) {
    const semCep = t.replace(/\bcep\s*:?\s*\d{5}-?\d{3}/i, '').trim();
    const mEnd = semCep.match(/^(.+?),\s*(\d+|s\/n)\s*,\s*(.+)$/i);
    if (mEnd && !sintetico.length) {
      out.endereco = mEnd[1].trim();
      out.numero = mEnd[2].trim();
      out.bairro = mEnd[3].replace(/[,\s]+$/, '').trim();
    }
  }

  // "500 / 100x300": o valor sozinho ao lado do plano é a entrada.
  if (!(Number(out.entrada) > 0)) {
    const entrada = entradaJuntoDoPlano(t);
    if (entrada) out.entrada = entrada;
  }

  Object.assign(out, lerPedacosSoltos(t, out, faltantesChaves));
  conferirTelefones(t, out, faltantesChaves);

  const temAlgo = Object.keys(out).some(
    (k) => k !== 'avista' && out[k] !== undefined && out[k] !== ''
  );

  if (!temAlgo && falta('valorTotal') && falta('entrada')) {
    const dois = doisValoresSoltos(t, texto);
    if (dois) {
      return { ...out, ...(dois.dados || {}), __notas: [dois.nota], ...(dois.opcoes ? { __opcoes: dois.opcoes } : {}) };
    }
  }

  // Fragmentos contextuais — só quando mais nada casou.
  if (!temAlgo) {
    const soNumero = t.match(/^\d{1,4}$/);
    // VALOR SOLTO PELO QUE FALTA (ajuste 22/12): dinheiro
    // formatado ("25.500", "600,00", "R$ 1.234,56") e inteiro
    // solto são lidos contra os campos de dinheiro que AINDA
    // faltam: um só candidato → atribui; dois (valor total E
    // entrada) → NÃO chuta: devolve __ambiguo e a conversa
    // pergunta a qual campo pertence, nomeando as opções.
    const ehDinheiro = /^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{1,2})$/.test(t);
    const ehInteiro = /^\d{1,9}$/.test(t);
    const valorNumerico =
      parseFloat(t.replace(/R\$\s*/gi, '').replace(/\./g, '').replace(',', '.')) || 0;
    const faltaDinheiro = (['valorTotal', 'entrada'] as const).filter((c) => falta(c));
    if (/^(solteir[oa]|casad[oa]|divorciad[oa]|viuv[oa]|viúv[oa]|união estável|uniao estavel)$/i.test(t) && falta('estadoCivil')) {
      out.estadoCivil = t;
    } else if (/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(t) && falta('cpf')) {
      out.cpf = t;
    } else if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(t) && falta('nascimento')) {
      Object.assign(out, parseFicha(`DATA DE ANIVERSARIO: ${t}`));
    } else if (
      /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(t) &&
      falta('vencimento') &&
      !falta('nascimento')
    ) {
      // Data solta e só falta o vencimento: é a data dele.
      Object.assign(out, parseFicha(`DATA DE VENCIMENTO: ${t}`));
    } else if (/^\(?\d{2}\)?\s?\d{4,5}-?\d{4}$/.test(t) && falta('contato')) {
      out.telefone1 = t;
    } else if (
      /^\+?55\s?\(?\d{2}\)?\s?9?\d{4}-?\d{4}$/.test(t) &&
      falta('contato')
    ) {
      // Telefone com código do país colado do WhatsApp
      // ("+5593992112108", com ou sem "+" e espaços): é
      // contato — antes não casava com nenhum padrão e a
      // conversa dizia que não tinha identificado nada
      // (correção 23/12/2026).
      out.telefone1 = t;
    } else if (ehDinheiro && faltaDinheiro.length === 1) {
      out[faltaDinheiro[0]] = valorNumerico;
    } else if (ehDinheiro && faltaDinheiro.length >= 2) {
      out.__ambiguo = { valor: valorNumerico, valorTexto: t, campos: [...faltaDinheiro] };
    } else if (ehDinheiro) {
      // Dinheiro solto sem campo de dinheiro faltando: não
      // atribui a nada (e não vira nome de empreendimento).
    } else if (soNumero && falta('numero') && !falta('endereco')) {
      // Rua já coletada e só o número: é o nº da casa. Se também
      // puder ser o plano ou o dia, pergunta em vez de chutar.
      const campos = camposDoNumeroCurto(parseInt(t), faltantesChaves);
      if (campos.length === 1) out.numero = t;
      else out.__ambiguo = { valor: parseInt(t), valorTexto: t, campos };
    } else if (soNumero && falta('plano')) {
      // "180" sozinho, faltando o plano = quantidade de parcelas.
      out.numeroParcelas = parseInt(t);
    } else if (soNumero && falta('vencimento') && parseInt(t) <= 31) {
      out.diaVencimento = t;
    } else if (/^\d{5}$/.test(t) && falta('rg')) {
      // 5 números tanto podem ser RG antigo quanto valor (25500).
      if (faltaDinheiro.length) out.__ambiguo = { valor: valorNumerico, valorTexto: t, campos: ['rg', ...faltaDinheiro] };
      else out.rg = t;
    } else if (ehInteiro && faltaDinheiro.length === 1) {
      out[faltaDinheiro[0]] = valorNumerico;
    } else if (ehInteiro && faltaDinheiro.length >= 2) {
      out.__ambiguo = { valor: valorNumerico, valorTexto: t, campos: [...faltaDinheiro] };
    } else if (pareceEnderecoSolto(t)) {
      // CARA DE ENDEREÇO NÃO VIRA EMPREENDIMENTO (correção
      // 23/12/2026): na pergunta do empreendimento ele escreveu
      // "Joana darc 536" e o sistema aceitou como
      // empreendimento ("vai como você escreveu"). Endereço
      // faltando → coleta como endereço (e o empreendimento
      // segue na lista do que falta: a pergunta se repete).
      // Endereço já coletado → NÃO atribui nada: o caminho do
      // "não cadastrado" não engole entrada com cara de rua.
      if (falta('endereco')) {
        const solto = extrairEnderecoSolto(t);
        if (solto) {
          out.endereco = solto.endereco;
          if (solto.numero) out.numero = solto.numero;
        } else {
          const m = t.match(/^(.+?)\s+(\d{2,6})$/);
          if (m) {
            out.endereco = m[1].trim();
            out.numero = m[2];
          }
        }
      }
    } else if (falta('empreendimento') && t.length <= 60 && !/\d{4,}/.test(t)) {
      // Só o nome do empreendimento, do jeito que ele escreve.
      out.empreendimento = t;
    }
  }
  return out;
}

// Rótulos do que UMA mensagem trouxe, pra resposta "Recebi ✓
// ...". REGRA (correção 23/12/2026): a frase "Não consegui
// identificar dados de cadastro nessa mensagem" só pode sair
// quando NADA foi coletado daquela mensagem — ele colou o
// telefone com código do país, o contato FOI coletado (saiu
// da lista do que falta) e a resposta abriu com o "não
// consegui identificar", se contradizendo. Por isso esta
// lista cobre TODO campo que o parsed pode trazer (inclusive
// os que NÃO estão na lista do que falta, como telefone2):
// coletou qualquer um, a resposta confirma o que recebeu.
const ORDEM_ROTULOS_RECEBIDOS: { chaves: string[]; rotulo: string }[] = [
  { chaves: ['nome'], rotulo: 'nome' },
  { chaves: ['rg'], rotulo: 'RG' },
  { chaves: ['cpf'], rotulo: 'CPF' },
  { chaves: ['estadoCivil'], rotulo: 'estado civil' },
  { chaves: ['nascimento'], rotulo: 'data de aniversário' },
  { chaves: ['endereco'], rotulo: 'endereço' },
  { chaves: ['numero'], rotulo: 'nº' },
  { chaves: ['bairro'], rotulo: 'bairro' },
  { chaves: ['cep'], rotulo: 'CEP' },
  { chaves: ['telefone1', 'telefone2', 'telefone', 'contato'], rotulo: 'contato' },
  { chaves: ['quadra'], rotulo: 'quadra' },
  { chaves: ['lote', 'gruposQuadras'], rotulo: 'lote' },
  { chaves: ['empreendimento'], rotulo: 'empreendimento' },
  { chaves: ['valorTotal'], rotulo: 'valor total' },
  { chaves: ['entrada'], rotulo: 'entrada' },
  { chaves: ['numeroParcelas', 'avista', 'valorParcela'], rotulo: 'plano (nº de parcelas)' },
  { chaves: ['dataVencimento', 'diaVencimento'], rotulo: 'data de vencimento' },
  { chaves: ['genero'], rotulo: 'gênero' },
];

export function rotulosRecebidos(
  novoParsed: Record<string, any>,
  matchEmpreendimento?: { nome: string } | null
): string[] {
  const tem = (k: string) =>
    novoParsed[k] !== undefined &&
    novoParsed[k] !== null &&
    String(novoParsed[k]).trim() !== '' &&
    novoParsed[k] !== false;
  const rotulos: string[] = [];
  for (const item of ORDEM_ROTULOS_RECEBIDOS) {
    if (item.rotulo === 'empreendimento') {
      if (tem('empreendimento')) {
        rotulos.push(
          matchEmpreendimento
            ? `empreendimento (${matchEmpreendimento.nome})`
            : 'empreendimento'
        );
      }
      continue;
    }
    if (item.rotulo === 'plano (nº de parcelas)') {
      if (Number(novoParsed.numeroParcelas) > 0 || novoParsed.avista || tem('valorParcela')) {
        rotulos.push(item.rotulo);
      }
      continue;
    }
    if (item.chaves.some(tem)) rotulos.push(item.rotulo);
  }
  return rotulos;
}

// Bloco do cadastro no PADRÃO CANÔNICO definido pelo Rafael
// em 24/12/2026 (fixture do Ezequias — referência completa em
// ~/workspace/proactivity/padrao-cadastro-gerado-24dez.md):
// CAIXA ALTA, linha em branco após o título e antes do
// VENDEDOR, rótulo DATA DE NASCIMENTO, vencimento em DD/MM e
// a linha ÚNICA "ENTRADA: R$ X + Nx DE R$ Y" (entrada e
// parcelas juntas, ANTES do valor total). PROIBIDO neste
// bloco: detalhamento por lote ("LOTE 9 (QUADRA 36): ..."),
// linha "ENTRADA TOTAL" e linha separada de QUANTIDADE DE
// PARCELAS — foi o erro que ele apontou no exemplo errado.
export function montarBlocoCadastro(
  d: Record<string, any>,
  nomeEmpreendimentoFinal: string,
  vendedorNome: string
): string {
  const up = (v: any) => String(v ?? '').toUpperCase();
  const contato = [d.telefone1, d.telefone2].filter(Boolean).join(' / ');
  // Vencimento em DD/MM a partir da data cheia; sem a data,
  // sai só o dia (o mês nunca é inventado).
  let venc = '';
  if (d.dataVencimento) {
    const dt = new Date(`${d.dataVencimento}T12:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      venc = `${String(dt.getDate()).padStart(2, '0')}/${String(
        dt.getMonth() + 1
      ).padStart(2, '0')}`;
    }
  }
  if (!venc && d.diaVencimento) {
    venc = String(d.diaVencimento).replace(/\D/g, '').padStart(2, '0');
  }
  // Linha única de entrada + parcelas, com os valores da
  // venda (multi-lote entra já combinado em d). Sem o valor
  // da parcela nos dados, deriva do total − entrada ÷ nº de
  // parcelas — é a conta da própria venda, não chute.
  const nParcelas = Number(d.numeroParcelas) || 0;
  let valorParcela = Number(d.valorParcela) || 0;
  if (!d.avista && nParcelas > 0 && !(valorParcela > 0)) {
    const total = Number(d.valorTotal) || 0;
    const entrada = Number(d.entrada) || 0;
    if (total > entrada) valorParcela = round2((total - entrada) / nParcelas);
  }
  const linhaEntrada =
    !d.avista && nParcelas > 0 && valorParcela > 0
      ? `ENTRADA: ${fmtBRL(Number(d.entrada) || 0)} + ${nParcelas}x DE ${fmtBRL(valorParcela)}`
      : `ENTRADA: ${fmtBRL(Number(d.entrada) || 0)}`;
  return [
    'CADASTRO DO COMPRADOR',
    '',
    `NOME: ${up(d.nome)}`,
    `RG: ${d.rg || ''}`,
    `CPF: ${d.cpf || ''}`,
    `DATA DE NASCIMENTO: ${fmtDataBR(d.nascimento)}`,
    `ESTADO CIVIL: ${up(d.estadoCivil)}`,
    `ENDEREÇO: ${up(d.endereco)}`,
    `N°: ${d.numero || ''}`,
    `BAIRRO: ${up(d.bairro)}`,
    `CEP: ${d.cep || ''}`,
    // Sem nenhum telefone (ele enviou mesmo assim), a linha
    // CONTATO some do bloco — nunca sai número inventado.
    ...(contato ? [`CONTATO: ${contato}`] : []),
    // Venda de 2+ lotes: a linha LOTE traz TODOS (o 1º + os
    // extras), no mesmo formato que o parser aceita de volta
    // ("LOTE: 10, 11") — o resumo copiado não esconde lote.
    `LOTE: ${[d.lote, ...((d.lotesExtras as any[]) || [])].filter(Boolean).join(', ')}`,
    `QUADRA: ${d.quadra || ''}`,
    `EMPREENDIMENTO: ${up(nomeEmpreendimentoFinal)}`,
    linhaEntrada,
    `VALOR TOTAL: ${fmtBRL(Number(d.valorTotal) || 0)}`,
    `DATA DE VENCIMENTO: ${venc}`,
    '',
    `VENDEDOR: ${up(limparCargoDoNome(vendedorNome))}`,
  ].join('\n');
}

// ============================================================
// MODO RECIBO (rodada 22/12/2026 — pedido do Rafael: "o estilo
// WhatsApp que tem é o botão de colar, assim como tem na Nova
// Venda e em Contrato; em Recibo deve ter também"): a MESMA
// conversa e os MESMOS extratores (parseFicha + regras de
// frase do interpretarMensagemLivre), com o conjunto de
// campos do recibo: nome de quem pagou, valor, referente
// (empreendimento/quadra/lote ou texto livre) e forma de
// pagamento QUANDO citada (nunca cobrada — sem ela, vale a
// que já está selecionada no recibo). A conclusão mostra o
// resumo do recibo pra conferência e entrega __recibo no
// onPreencher; quem chamou aplica nos campos do recibo
// (formulário do avulso ou ReciboModalPadrao). A conversa
// não salva venda nenhuma — o avulso segue temporário.
// ============================================================

const CAMPOS_FALTA_RECIBO: { chave: string; rotulo: string }[] = [
  { chave: 'nome', rotulo: 'nome de quem pagou' },
  { chave: 'valor', rotulo: 'valor' },
  { chave: 'referente', rotulo: 'referente (empreendimento/quadra/lote ou o que é o pagamento)' },
];

// Referente exibido do recibo: o estruturado (empreendimento
// — quadra/lote) quando existe; o texto livre entra junto
// quando ele trouxe os dois.
export const referenteRecibo = (d: Record<string, any>): string => {
  const partes: string[] = [];
  if (String(d.empreendimento || '').trim()) partes.push(String(d.empreendimento).trim());
  const ql: string[] = [];
  if (String(d.quadra || '').trim()) ql.push(`Quadra ${String(d.quadra).trim()}`);
  if (String(d.lote || '').trim()) {
    // Lotes extras da mesma quadra entram no referente
    // ("Lote 10, 11") — a venda de 2 lotes aparece inteira
    // na conferência e na observação do recibo.
    const extras = Array.isArray(d.lotesExtras)
      ? d.lotesExtras.map((l: any) => String(l).trim()).filter(Boolean)
      : [];
    ql.push(`Lote ${[String(d.lote).trim(), ...extras].join(', ')}`);
  }
  if (ql.length) partes.push(ql.join(', '));
  if (String(d.referenteLivre || '').trim()) partes.push(String(d.referenteLivre).trim());
  return partes.join(' — ');
};

export const calcularFaltantesRecibo = (d: Record<string, any>) =>
  CAMPOS_FALTA_RECIBO.filter((c) => {
    if (c.chave === 'nome') return !String(d.nome || '').trim();
    if (c.chave === 'valor') return !(Number(d.valor) > 0);
    return !referenteRecibo(d);
  });

// Forma de pagamento citada no texto: só entra quando ele
// diz. "Cartão" sozinho NÃO chuta crédito × débito.
const FORMAS_PAGAMENTO_RECIBO: [RegExp, string][] = [
  [/\bcart[ãa]o\s+de\s+cr[ée]dito\b/i, 'Cartão de crédito'],
  [/\bcart[ãa]o\s+de\s+d[ée]bito\b/i, 'Cartão de débito'],
  [/\btransfer[êe]ncia\b/i, 'Transferência'],
  [/\bpix\b/i, 'Pix'],
  [/\b(?:dinheiro|esp[ée]cie)(?![A-Za-zÀ-ú])/i, 'Dinheiro'],
  [/\bboleto\b/i, 'Boleto'],
];

const moedaDeTexto = (s: string) =>
  parseFloat(String(s).replace(/R\$\s*/gi, '').replace(/\./g, '').replace(',', '.')) || 0;

export function interpretarMensagemRecibo(
  texto: string,
  developments: Empreendimento[]
): Record<string, any> {
  const t = (texto || '').trim();
  const out: Record<string, any> = {};
  if (!t) return out;

  // 1) Ficha rotulada (≥2 linhas "CHAVE: valor") passa pelo
  // parseFicha — o mesmo extrator do cadastro.
  const linhasChave = t
    .split(/\r?\n/)
    .filter((l) => /^[A-Za-zÀ-Ú][^:\n]{1,30}:/.test(l.trim())).length;
  const ficha =
    linhasChave >= 2 || /cadastro do comprador/i.test(t) ? parseFicha(t) : {};

  // 2) Regras nomeadas da frase corrida (as do cadastro):
  // nome, quadra, lote, empreendimento, valor total, entrada.
  const livre = interpretarMensagemLivre(t, [
    'nome',
    'quadra',
    'lote',
    'empreendimento',
    'valorTotal',
    'entrada',
  ]);

  // NOME de quem pagou: ficha/regra nomeada, ou as formas
  // ditadas "recebi de FULANO" / "quem pagou foi FULANO"
  // (a captura para na vírgula, no valor ou na palavra de
  // outro campo — nunca engole o resto da frase).
  const capturaNome = (m: RegExpMatchArray | null) => {
    if (!m) return '';
    return m[1]
      .replace(/\s+(?:no|na|via|pelo|pela|por|em)\s+(?:pix|dinheiro|esp[ée]cie|cart[ãa]o|boleto|transfer[êe]ncia).*$/i, '')
      .trim();
  };
  const nome =
    ficha.nome ||
    livre.nome ||
    capturaNome(t.match(/\brecebi(?:do)?\s+de\s+([A-Za-zÀ-Ú][A-Za-zÀ-Ú ]{2,60}?)(?=\s*(?:,|R\$|\d|referente|quadra|lote|empreendimento|valor|entrada|$))/i)) ||
    capturaNome(t.match(/\bquem\s+pagou\s*(?:foi|:)?\s*([A-Za-zÀ-Ú][A-Za-zÀ-Ú ]{2,60}?)(?=\s*(?:,|R\$|\d|referente|quadra|lote|empreendimento|valor|entrada|$))/i));
  if (nome) out.nome = nome;

  // CPF (correção 24/12/2026 — defeito do print das 20:22):
  // a ficha TRAZ o CPF (parseFicha extrai), mas o modo recibo
  // nunca copiava pro resultado — o campo CPF do Recibo
  // Avulso abria vazio. Vale o da ficha, o da regra nomeada
  // ou o "cpf ..." solto na frase.
  const cpf =
    ficha.cpf ||
    livre.cpf ||
    (t.match(/\bcpf\s*(?:é|eh|:)?\s*([\d.\-\s]{11,16})/i)?.[1] || '').trim();
  if (cpf) out.cpf = cpf;

  // VALOR: no recibo vale o RECEBIDO — a ENTRADA da ficha
  // manda; o valor total (preço cheio do lote) só entra
  // quando o texto NÃO traz entrada. Correção 24/12/2026:
  // a ordem antiga (total primeiro) fazia o "Valor Recebido"
  // abrir com o preço cheio do lote (R$ 30.500 no caso do
  // Mario) em vez da entrada colada (R$ 1.000). Depois da
  // ficha: R$ explícito, "X reais" ou o valor solto quando a
  // mensagem é só ele.
  let valor =
    Number(ficha.entrada) || Number(livre.entrada) ||
    Number(ficha.valorTotal) || Number(livre.valorTotal) || 0;
  if (!valor) {
    const mRs = t.match(/R\$\s*([\d.,]+)/i);
    if (mRs) valor = moedaDeTexto(mRs[1]);
  }
  if (!valor) {
    const mReais = t.match(/([\d.,]+)\s*reais\b/i);
    if (mReais) valor = moedaDeTexto(mReais[1]);
  }
  if (!valor && /^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{1,2}|\d+)$/.test(t)) {
    valor = moedaDeTexto(t);
  }
  // DUAS OU MAIS FORMAS ("700 no pix e 300 em espécie",
  // 25/12/2026): o recebido é a SOMA delas. Só um valor
  // recebido dito À PARTE ("recebi R$ 1.000: 700 no pix...")
  // manda — se não bater, a tela do recibo avisa a diferença.
  // O preço cheio do lote (valor total) nunca entra aqui.
  const { formas, resto } = formasDoTexto(t);
  if (formas.length) {
    const totalLote = Number(ficha.valorTotal) || Number(livre.valorTotal) || 0;
    const avulsos = [...resto.matchAll(/R\$\s*(\d[\d.,]*)|(\d[\d.,]*)\s*reais\b/gi)]
      .map((m) => moedaDeTexto(m[1] || m[2]))
      .filter((v) => v > 0 && v !== totalLote);
    const soma = formas.reduce((s, f) => s + Math.round(f.valor * 100), 0) / 100;
    valor = !totalLote && avulsos.length === 1 ? avulsos[0] : soma;
  }
  if (valor > 0) out.valor = valor;

  // QUADRA/LOTE: ficha ou regra nomeada.
  const quadra = ficha.quadra || livre.quadra;
  const lote = ficha.lote || livre.lote;
  if (quadra) out.quadra = String(quadra);
  if (lote) out.lote = String(lote);

  // LOTES EXTRAS da mesma quadra (correção 24/12/2026): o
  // parseFicha já extrai lotesExtras da linha LOTE ("10 e
  // 11", "10, 11", "10 a 12"), mas o modo recibo descartava
  // — o segundo lote da venda (Q12 L11, caso do Mario) não
  // chegava aos "Quadras/Lotes adicionais" do avulso.
  const extras =
    ficha.lotesExtras && ficha.lotesExtras.length
      ? ficha.lotesExtras
      : livre.lotesExtras;
  if (Array.isArray(extras) && extras.length) {
    out.lotesExtras = extras.map((l: any) => String(l));
  }

  // EMPREENDIMENTO: o nome citado (ficha ou "empreendimento
  // X") resolvido pela busca tolerante de sempre; sem citação
  // rotulada, o nome oficial que aparece no meio da frase
  // (contenção do nome cadastrado) também resolve. Ambíguo
  // ou não encontrado: fica o texto como ele escreveu (o
  // referente do recibo é texto — não trava).
  let candidatoEmp = ficha.empreendimento || '';
  if (!candidatoEmp && livre.empreendimento) {
    // O interpretarMensagemLivre usa o texto inteiro como
    // empreendimento quando nada mais casa — pro recibo isso
    // só vale se o nome resolver de verdade.
    const s = sugerirEmpreendimentoDetalhado(String(livre.empreendimento), developments);
    if (s?.match || /\bempreendimento\b/i.test(t)) candidatoEmp = String(livre.empreendimento);
  }
  if (!candidatoEmp) {
    const norm = (s: string) =>
      s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const tNorm = norm(t);
    let melhor: Empreendimento | null = null;
    for (const dev of developments) {
      const nomeNorm = norm(dev.nome || '');
      if (nomeNorm.length >= 6 && tNorm.includes(nomeNorm)) {
        if (!melhor || (dev.nome || '').length > (melhor.nome || '').length) melhor = dev;
      }
    }
    if (melhor) {
      out.empreendimento = melhor.nome;
      out.empreendimentoId = melhor.id;
    }
  }
  if (candidatoEmp && !out.empreendimento) {
    const s = sugerirEmpreendimentoDetalhado(candidatoEmp, developments);
    if (s?.match) {
      out.empreendimento = s.match.nome;
      out.empreendimentoId = s.match.id;
    } else {
      out.empreendimento = candidatoEmp;
    }
  }

  // FORMA DE PAGAMENTO: só a citada.
  for (const [re, forma] of FORMAS_PAGAMENTO_RECIBO) {
    if (re.test(t)) {
      out.formaPagamento = forma;
      // Forma nova sem divisão desfaz a divisão anterior.
      out.formasPagamento = [];
      break;
    }
  }
  if (formas.length) {
    out.formaPagamento = formas[0].forma;
    out.formasPagamento = formas;
  }

  // REFERENTE LIVRE: o "referente/obs:" explícito; ou a
  // mensagem inteira quando ela não trouxe nenhum outro dado
  // (é o "o que é o pagamento" em texto corrido). Se o livre
  // só repete quadra/lote já estruturados, não duplica.
  const mRef = t.match(/(?:referente|refer[êe]ncia|observa[çc][ãa]o|obs)\s*(?::|a|ao|à)?\s*([^\n]+)/i);
  if (mRef && mRef[1].trim()) {
    out.referenteLivre = mRef[1].trim();
  } else if (
    !out.nome && !out.valor && !out.quadra && !out.lote && !out.empreendimento &&
    !out.formaPagamento && t.length >= 3
  ) {
    out.referenteLivre = t;
  }
  return out;
}

// Resumo do recibo no cartão de conclusão (conferência dele
// antes de preencher — NÃO é a ficha do cadastro).
function montarBlocoRecibo(d: Record<string, any>): string {
  const valorFmt = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(d.valor) || 0);
  return [
    'RECIBO',
    `NOME: ${String(d.nome || '').toUpperCase()}`,
    ...(d.cpf ? [`CPF: ${String(d.cpf).toUpperCase()}`] : []),
    `VALOR: ${valorFmt}`,
    `REFERENTE: ${referenteRecibo(d).toUpperCase()}`,
    ...(d.formasPagamento?.length > 1
      ? [
          'FORMAS DE PAGAMENTO:',
          ...d.formasPagamento.map(
            (f: any) =>
              `• ${String(f.forma).toUpperCase()}: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(f.valor)}`
          ),
        ]
      : d.formaPagamento
      ? [`FORMA DE PAGAMENTO: ${String(d.formaPagamento).toUpperCase()}`]
      : []),
  ].join('\n');
}

const textoSaudacaoRecibo = () =>
  `Olá, **${saudacaoPorHorario().toLowerCase()}**! Pode colar os dados do recibo ou ir mandando em pedaços — por texto ou áudio. Eu junto tudo aqui: **nome de quem pagou**, **valor** e o **referente** (empreendimento, quadra e lote, ou o que é o pagamento). A **forma de pagamento** eu pego quando você citar (Pix, dinheiro...).`;

// ============================================================
// REAJUSTE PELO PLANO (esclarecimento do Rafael, 22/12/2026
// 10:41): empreendimento cujas condições cadastradas têm
// VÁRIOS planos com totais DIFERENTES (ex.: 36/120/180
// parcelas, cada plano com seu total) funciona PELO PLANO:
// o valor total NÃO é exigido de quem cadastra — entrada +
// nº de parcelas identificam o plano e o total (e a parcela)
// vêm dele. A regra dispara pelo FORMATO DOS DADOS (planos
// múltiplos com totais distintos), NUNCA por nome de
// empreendimento. Total digitado explicitamente e diferente
// do plano MANDA (não sobrescreve). Nº de parcelas sem plano
// correspondente → a conversa esclarece, não chuta.
// ============================================================
export function derivarDoPlano(
  d: Record<string, any>,
  dev: { id?: string; nome?: string } | null | undefined
): { dados: Record<string, any>; nota: string | null } {
  if (!dev || d?.avista) return { dados: d, nota: null };
  const planos = resolverPlanosEmpreendimento(dev as any);
  if (temPlanosMultiplosComTotaisDistintos(planos)) {
    const r = derivarPlanosMultiplos(d, planos);
    if (r.nota || (r.dados as any).__planoCadastrado) return r;
    // Total já informado por ele manda — nada mais a derivar.
    if (Number(r.dados.valorTotal) > 0) return r;
    // Sem derivação pelos planos múltiplos: o estágio B ainda
    // pode casar pela entrada (cai pro código abaixo).
  }
  // ── ESTÁGIO B: casamento por ENTRADA + PARCELAS (+ parcela)
  // (FRENTE 5, 22/12/2026). Empreendimento cuja tabela é de
  // plano único por entrada (ex.: Paes de Carvalho — entrada
  // R$ 500 + 100 × R$ 300 = R$ 30.500, tudo na regra de preço
  // do cadastro) NÃO dispara a regra dos planos múltiplos, mas
  // o total mora no cadastro: dados entrada + nº de parcelas
  // (+ valor da parcela) que casam com UM plano gravado, o
  // total vem dele e NÃO é pedido — e a nota MOSTRA o total
  // assumido pra conferência. Sem casamento, ou casamento
  // ambíguo com totais diferentes, nada é chutado: o total
  // continua sendo perguntado. Total digitado manda sempre.
  const totalAtual = Number(d.valorTotal) || 0;
  if (totalAtual <= 0) {
    const entrada = Number(d.entrada) || 0;
    const n = Number(d.numeroParcelas) || 0;
    if (entrada > 0 && n > 0) {
      const casamento = planoPorEntradaEParcelas(
        extrairPlanosCompletosDoRegistro(dev as any),
        entrada,
        n,
        Number(d.valorParcela) || 0
      );
      if (casamento.plano) {
        const plano = casamento.plano;
        return {
          dados: {
            ...d,
            valorTotal: plano.total,
            valorParcela: plano.valorParcela || d.valorParcela,
            __planoCadastrado: true,
            __parcelaDoPlano: true,
          },
          nota: `Pelo plano cadastrado desse empreendimento (entrada de **${fmtValor(plano.entrada)}** e **${plano.parcelas} parcelas de ${fmtValor(plano.valorParcela)}**), o valor total é **${fmtValor(plano.total)}** — não precisa me passar o total. ✔`,
        };
      }
      if (casamento.ambiguo) {
        return {
          dados: d,
          nota: `A entrada de **${fmtValor(entrada)}** com **${n} parcelas** aparece em mais de uma faixa desse empreendimento, com totais diferentes — me confirma o valor da parcela (ou o valor total) pra eu fechar no plano certo.`,
        };
      }
    }
  }
  return { dados: d, nota: null };
}

function derivarPlanosMultiplos(
  d: Record<string, any>,
  planos: PlanoCondicao[]
): { dados: Record<string, any>; nota: string | null } {
  const n = Number(d.numeroParcelas) || 0;
  if (n <= 0) {
    // SEGUNDA VIA (refino do Rafael, 22/12/2026 13:43): sem o nº
    // de parcelas, mas COM o valor da parcela, o plano é
    // identificado pelo valor (tolerância de centavos) e o nº +
    // o total vêm dele. Valor em mais de um plano → ambíguo:
    // NÃO deriva e a nota pede o nº — nunca chuta. Total
    // digitado diferente do plano identificado manda (não mexe).
    const vp = Number(d.valorParcela) || 0;
    if (vp > 0) {
      const porValor = planoPorValorParcela(planos, vp);
      if (porValor.plano) {
        const plano = porValor.plano;
        const totalAtual = Number(d.valorTotal) || 0;
        if (totalAtual > 0 && totalAtual !== plano.total) {
          return { dados: d, nota: null };
        }
        return {
          dados: {
            ...d,
            numeroParcelas: plano.parcelas,
            valorTotal: plano.total,
            valorParcela: plano.valorParcela,
            __planoCadastrado: true,
            __parcelaDoPlano: true,
          },
          nota: `Pelo valor da parcela (**${fmtValor(plano.valorParcela)}**), identifiquei o plano de **${plano.parcelas} parcelas** desse empreendimento: valor total **${fmtValor(plano.total)}** (é o total do plano, já com o reajuste dele). ✔`,
        };
      }
      if (porValor.ambiguo) {
        const lista = porValor.candidatos.map((p) => `${p.parcelas} parcelas`).join(' e ');
        return {
          dados: d,
          nota: `O valor da parcela (**${fmtValor(vp)}**) aparece em mais de um plano desse empreendimento (${lista}) — me confirma o nº de parcelas pra eu pegar o total certo.`,
        };
      }
    }
    return { dados: d, nota: null };
  }
  const plano = planoPorNumeroParcelas(planos, n);
  if (!plano) return { dados: d, nota: null };
  const totalAtual = Number(d.valorTotal) || 0;
  const jaDerivado = !!d.__planoCadastrado;
  // Total digitado por ele (e diferente do plano) manda: não mexe.
  if (totalAtual > 0 && !jaDerivado && totalAtual !== plano.total) {
    return { dados: d, nota: null };
  }
  const novo: Record<string, any> = { ...d, __planoCadastrado: true };
  const partes: string[] = [];
  if (totalAtual !== plano.total) {
    novo.valorTotal = plano.total;
    partes.push(`valor total **${fmtValor(plano.total)}**`);
  }
  const parcelaAtual = Number(d.valorParcela) || 0;
  if (
    !(parcelaAtual > 0) ||
    (d.__parcelaDoPlano && parcelaAtual !== plano.valorParcela)
  ) {
    if (parcelaAtual !== plano.valorParcela) {
      partes.push(`parcela de **${fmtValor(plano.valorParcela)}**`);
    }
    novo.valorParcela = plano.valorParcela;
    novo.__parcelaDoPlano = true;
  }
  return {
    dados: novo,
    nota: partes.length
      ? `Pelo plano de ${n} parcelas cadastrado nesse empreendimento: ${partes.join(' e ')} (é o total do plano, já com o reajuste dele). ✔`
      : null,
  };
}

// Nº de parcelas informado, empreendimento de planos múltiplos,
// mas NENHUM plano com aquele nº (e sem valor total): a
// conversa esclarece com a lista dos planos em vez de chutar.
export function notaPlanoSemCorrespondencia(
  d: Record<string, any>,
  dev: { id?: string; nome?: string } | null | undefined
): string | null {
  if (!dev || d?.avista) return null;
  const planos = resolverPlanosEmpreendimento(dev as any);
  if (!temPlanosMultiplosComTotaisDistintos(planos)) return null;
  const n = Number(d.numeroParcelas) || 0;
  if (n <= 0 || planoPorNumeroParcelas(planos, n)) return null;
  if (Number(d.valorTotal) > 0) return null;
  const lista = planos
    .map((p) => `${p.parcelas} parcelas (total ${fmtValor(p.total)})`)
    .join(', ');
  return `Esse empreendimento trabalha com planos fechados: ${lista}. O nº de parcelas que você passou (${n}) não bate com nenhum deles — me confirma qual é o plano, ou me passa o valor total.`;
}

// Observação do plano (FORA do bloco) + valor da parcela final:
// a da ficha quando ela fecha; a CALCULADA quando a ficha só
// trouxe o plano; divergência da ficha aparece com os números,
// como no painel antigo — nada é ajustado em silêncio.
export function calcularPlano(d: Record<string, any>): { obs: string; valorParcela: number } {
  if (d.avista) return { obs: 'Pagamento à vista — sem parcelas.', valorParcela: 0 };
  const n = Number(d.numeroParcelas) || 0;
  const total = Number(d.valorTotal) || 0;
  const entrada = Number(d.entrada) || 0;
  const vpFicha = Number(d.valorParcela) || 0;
  if (n <= 0) return { obs: '', valorParcela: vpFicha };
  // Total vindo do PLANO cadastrado (reajuste): a "divergência"
  // contra entrada + n × parcela é o próprio desenho do plano
  // (o reajuste mora no total) — não é erro de ficha.
  if (d.__planoCadastrado && total > 0) {
    const vp = vpFicha > 0 ? vpFicha : round2((total - entrada) / n);
    return {
      obs: `Plano do empreendimento: ${n}x de ${fmtValor(vp)} — valor total do plano: ${fmtValor(total)}.`,
      valorParcela: vp,
    };
  }
  const divergencia = analisarDivergenciaParcelas(d);
  if (vpFicha > 0 && !divergencia) {
    return { obs: `Plano da ficha: ${n}x de ${fmtValor(vpFicha)}.`, valorParcela: vpFicha };
  }
  if (vpFicha > 0 && divergencia) {
    return {
      obs:
        `A conta da ficha não fecha: entrada de ${fmtValor(divergencia.valorEntrada)} + ` +
        `${n}x de ${fmtValor(vpFicha)} = ${fmtValor(divergencia.somaFicha)}, mas o total é ` +
        `${fmtValor(total)}. Pela regra (total = entrada + parcelas), a última parcela sai por ` +
        `${fmtValor(divergencia.ultimaParcelaAjustada)}.`,
      valorParcela: vpFicha,
    };
  }
  if (total > entrada) {
    const vp = round2((total - entrada) / n);
    const ultima = round2(total - entrada - vp * (n - 1));
    return {
      obs:
        `Plano calculado pelo sistema: ${n}x de ${fmtValor(vp)}` +
        (ultima !== vp ? ' (última ajustada)' : '') +
        '.',
      valorParcela: vp,
    };
  }
  return { obs: '', valorParcela: vpFicha };
}

// Texto com **negrito** simples (as respostas do sistema).
const renderTexto = (texto: string) =>
  texto.split(/(\*\*[^*]+\*\*)/g).map((parte, i) =>
    parte.startsWith('**') ? (
      <strong key={i}>{parte.slice(2, -2)}</strong>
    ) : (
      <React.Fragment key={i}>{parte}</React.Fragment>
    )
  );

const juntarLista = (itens: string[]) =>
  itens.length <= 1
    ? itens.join('')
    : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;

// Apresentação da conversa (ajuste 11 — 22/12/2026): a primeira
// bolha do sistema saúda pelo horário de America/Santarem —
// Bom dia (05:00–11:59), Boa tarde (12:00–17:59), Boa noite
// (18:00–04:59) — e convida a colar os dados. É a mensagem
// INICIAL padrão: nasce com a conversa nova e NÃO se repete na
// reabertura (a memória da conversa, ajuste 8, guarda as
// mensagens como estão).
function saudacaoPorHorario(): string {
  let hora = new Date().getHours();
  try {
    const parte = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Santarem',
      hour: 'numeric',
      hour12: false,
    }).formatToParts(new Date()).find((p) => p.type === 'hour');
    const h = parte ? parseInt(parte.value, 10) : NaN;
    if (!isNaN(h)) hora = h % 24;
  } catch {
    // Sem Intl/timezone, usa a hora local do aparelho.
  }
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

const textoSaudacao = () =>
  `Olá, **${saudacaoPorHorario().toLowerCase()}**! Pode colar o cadastro completo ou ir mandando os dados em pedaços — por texto, foto do documento ou áudio. Eu junto tudo aqui e te digo **tudo que falta**. O **valor da parcela** eu calculo do total, da entrada e do plano.`;

export const CadastroConversa: React.FC<CadastroConversaProps> = ({
  isOpen,
  onClose,
  developments,
  modo,
  vendedorNome,
  onPreencher,
  rascunhoId,
  loteFixo,
}) => {
  const ehRecibo = modo === 'recibo';
  const saudacaoInicial = () =>
    ehRecibo
      ? textoSaudacaoRecibo()
      : loteFixo
        ? `${textoSaudacao()}\n\nO lote eu já sei: **Quadra ${loteFixo.quadra}, Lote ${loteFixo.lote}, ${loteFixo.empreendimento}**. Não precisa mandar.`
        : textoSaudacao();
  const dadosDoLoteFixo = () => (loteFixo ? { ...loteFixo, __etapaConfirmada: true } : {});
  // Rascunho persistente (24/12/2026): se houver conversa
  // salva neste aparelho, ela abre restaurada — mensagens e
  // dados de onde pararam, mesmo depois de fechar o app.
  const chaveRascunho = chaveRascunhoConversa(rascunhoId ?? modo);
  const [rascunhoInicial] = useState<RascunhoConversa | null>(() =>
    carregarRascunhoConversa(chaveRascunho),
  );
  const [msgs, setMsgs] = useState<MsgConversa[]>(
    () =>
      rascunhoInicial?.msgs ?? [
        { id: 1, autor: 'sistema', tipo: 'texto', texto: saudacaoInicial(), hora: horaAgora() },
      ],
  );
  const [dados, setDados] = useState<Record<string, any>>(() => rascunhoInicial?.dados ?? dadosDoLoteFixo());
  const [devEscolhidoId, setDevEscolhidoId] = useState<string | null>(
    () => rascunhoInicial?.devEscolhidoId ?? null,
  );
  const [input, setInput] = useState('');
  const [processando, setProcessando] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  // Efeito de conversa de verdade (pedido do Rafael, 22/12): a
  // resposta do sistema NUNCA aparece na hora — mostra o
  // indicador "digitando…" e segura no mínimo 1s desde o envio
  // dele. `digitando` é o indicador visível; `envioRef` guarda
  // o instante do envio dele (texto, foto ou áudio) pra medir
  // esse 1s — se uma extração (foto/áudio) já consumiu parte
  // da espera processando, só completa o que falta.
  const [digitando, setDigitando] = useState(false);
  const envioRef = useRef(0);
  // "Enviar mesmo assim": ele dispensou o contato — o campo
  // não é mais cobrado e o cadastro conclui sem ele.
  const [contatoDispensado, setContatoDispensado] = useState(
    () => rascunhoInicial?.contatoDispensado ?? false,
  );
  // Valor solto ambíguo aguardando ele dizer o campo (ajuste
  // 22/12: faltam entrada E valor total e ele manda "600" —
  // o sistema pergunta em vez de chutar; a resposta dele com
  // o nome do campo resolve usando este valor guardado).
  const ultimaBuscaCepRef = useRef('');
  const valorPendenteRef = useRef<{ valor: number; valorTexto: string; campos: string[] } | null>(
    rascunhoInicial?.valorPendente ?? null,
  );
  // Gênero (FRENTE 6, só modo contrato): já avisou a sugestão
  // nesta conversa? / ele corrigiu manualmente?
  const generoAnunciadoRef = useRef(rascunhoInicial?.generoAnunciado ?? false);
  const generoManualRef = useRef(rascunhoInicial?.generoManual ?? false);
  // Botão COLAR (pedido do Rafael, 22/12 13:38): no iPhone o
  // toque longo no campo web falha pra colar — o botão lê a
  // área de transferência com um toque. Se o navegador negar
  // a leitura, aparece esta dica temporária sobre a barra e o
  // campo ganha foco pro toque longo.
  const [dicaColar, setDicaColar] = useState<string | null>(null);
  const dicaColarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Folha inferior da câmera: "Tirar foto" × "Escolher da
  // galeria" (o input com capture força só a câmera e a
  // galeria nunca aparecia — defeito achado por ele no iPhone).
  const [escolhaFoto, setEscolhaFoto] = useState(false);
  const idRef = useRef(rascunhoInicial?.proximoId ?? 1);
  const chatRef = useRef<HTMLDivElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const novoId = () => ++idRef.current;

  // Zera a conversa (ajuste 22/12 — memória): acontece SÓ ao
  // concluir pelo "Preencher o formulário" (aquele cadastro
  // acabou) ou ao apertar "Limpar conversa" no cabeçalho —
  // fechar pela seta NÃO passa por aqui. Desde 24/12/2026 a
  // conversa também vive no rascunho persistente deste
  // aparelho: limpar aqui apaga o rascunho junto.
  const limparConversa = () => {
    apagarRascunhoConversa(chaveRascunho);
    idRef.current = 1;
    setMsgs([
      { id: 1, autor: 'sistema', tipo: 'texto', texto: saudacaoInicial(), hora: horaAgora() },
    ]);
    setDados(dadosDoLoteFixo());
    setDevEscolhidoId(null);
    setInput('');
    setContatoDispensado(false);
    setEscolhaFoto(false);
    valorPendenteRef.current = null;
    ultimaBuscaCepRef.current = '';
    generoAnunciadoRef.current = false;
    generoManualRef.current = false;
  };

  // HISTÓRICO (pedido do Rafael, 25/12/2026): a conversa que acaba
  // — concluída, trocada pelo "+" ou por um reaproveitar — vai para
  // o histórico DESTA tela e a próxima começa separada, vazia.
  const [historico, setHistorico] = useState<ConversaSalva[]>([]);
  const [historicoFalhou, setHistoricoFalhou] = useState(false);
  const [verHistorico, setVerHistorico] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    let vivo = true;
    carregarConversas(modo).then(({ lista, falhou }) => {
      if (!vivo) return;
      setHistoricoFalhou(falhou);
      // Junta com o que acabou de ser guardado nesta tela.
      setHistorico((atual) => {
        const ids = new Set(lista.map((c) => c.id));
        return [...atual.filter((c) => !ids.has(c.id)), ...lista].sort((a, b) =>
          b.salvaEm.localeCompare(a.salvaEm),
        );
      });
    });
    return () => {
      vivo = false;
    };
  }, [isOpen, modo]);

  const encerrarConversa = (concluida: boolean) => {
    const c = montarConversaSalva({
      id: novoIdConversa(),
      tipo: modo,
      msgs,
      dados,
      concluida,
      salvaEm: new Date().toISOString(),
    });
    if (c) {
      setHistorico((atual) => [c, ...atual]);
      void guardarConversa(c);
    }
    limparConversa();
  };

  // A mensagem que ele tinha enviado volta para a caixa de texto. O
  // que estava em andamento vai para o histórico: não se mistura.
  const reaproveitar = (c: ConversaSalva) => {
    if (processando || digitando || gravando) return;
    encerrarConversa(false);
    setVerHistorico(false);
    setInput(textoParaReaproveitar(c));
    window.setTimeout(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(0, 0);
      ta.scrollTop = 0;
    }, 50);
  };

  // Grava o rascunho a cada mudança da conversa: fechar o
  // app e voltar encontra tudo como estava. Conversa sem
  // conteúdo (logo depois de finalizar ou de limpar) remove
  // o rascunho — são os dois únicos jeitos de ele sumir.
  useEffect(() => {
    if (!rascunhoConversaTemConteudo(msgs, dados)) {
      apagarRascunhoConversa(chaveRascunho);
      return;
    }
    gravarRascunhoConversa(
      chaveRascunho,
      montarRascunhoConversa({
        msgs,
        dados,
        devEscolhidoId,
        contatoDispensado,
        valorPendente: valorPendenteRef.current,
        generoAnunciado: generoAnunciadoRef.current,
        generoManual: generoManualRef.current,
        proximoId: idRef.current,
      }),
    );
  }, [msgs, dados, devEscolhidoId, contatoDispensado]);

  // Aplica uma resposta do sistema respeitando a demora
  // mínima de 1s desde o envio dele: o que faltar de espera é
  // coberto pelo indicador "digitando…". Só apresentação — a
  // lógica de acumulação/extração é a mesma, só roda na hora
  // de exibir.
  const responderSistema = (aplicar: () => void) => {
    const restante = Math.max(0, 1000 - (Date.now() - (envioRef.current || 0)));
    if (restante > 0) setDigitando(true);
    window.setTimeout(() => {
      setDigitando(false);
      aplicar();
    }, restante);
  };

  // Resolução do empreendimento a partir do acumulado (mesma
  // régua do painel antigo: sugerirEmpreendimentoDetalhado).
  const sugestaoEmp = dados.empreendimento
    ? sugerirEmpreendimentoDetalhado(dados.empreendimento, developments)
    : null;
  const devEscolhido =
    sugestaoEmp?.candidatos.find((d) => d.id === devEscolhidoId) || null;
  const etapaPendente =
    !dados.__etapaConfirmada && !!sugestaoEmp?.match &&
    'perguntar' in (resolverEtapa(sugestaoEmp.match, developments, dados.empreendimento, dados.quadra, dados.lote) || {});
  const devMatch = etapaPendente ? null : devEscolhido || sugestaoEmp?.match || null;
  const statusEmp: StatusEmpreendimento = !String(dados.empreendimento || '').trim()
    ? 'vazio'
    : devMatch
      ? 'resolvido'
      : etapaPendente || sugestaoEmp?.via === 'ambiguo'
        ? 'ambiguo'
        : 'naoEncontrado';
  const nomeEmpFinal = devMatch?.nome || String(dados.empreendimento || '');

  const faltantes = calcularFaltantes(
    dados,
    statusEmp,
    contatoDispensado,
    ehEmpreendimentoEspecial(nomeEmpFinal)
  );
  // Modo recibo: o progresso conta os campos do recibo.
  const faltantesRec = ehRecibo ? calcularFaltantesRecibo(dados) : [];
  const completo = ehRecibo ? faltantesRec.length === 0 : faltantes.length === 0;
  const totalCampos = ehRecibo ? CAMPOS_FALTA_RECIBO.length : CAMPOS_FALTA.length;
  const coletados = totalCampos - (ehRecibo ? faltantesRec.length : faltantes.length);

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [msgs, processando, digitando, historico, isOpen]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 210)}px`;
    }
  }, [input]);

  if (!isOpen) return null;

  // CEP PELO ENDEREÇO (ajuste 22/12): CEP faltando mas rua e
  // bairro já coletados → PESQUISA o CEP pelo endereço no
  // ViaCEP (fetchAddressByStreet, a busca por UF/cidade/rua
  // que já existia) em vez de só pedir. Exatamente 1 resultado
  // → entra no cadastro com o marcador __cepViaEndereco (a
  // resposta avisa "CEP localizado pela rua: X ✔"); vários ou
  // nenhum → devolve o parsed intacto e o CEP segue na lista
  // do que falta. Cidade/UF padrão do contexto: Santarém/PA.
  const precisaCepPeloEndereco = (d: Record<string, any>) =>
    !String(d.cep || '').trim() &&
    !!String(d.endereco || '').trim() &&
    !!String(d.bairro || '').trim();

  // 25/12/2026: a busca vai sem "rua/avenida" (a Maracanã dele é
  // avenida), confere o bairro, e o que não for certeza vira opção
  // para tocar. CEP geral da cidade nunca entra como CEP da rua.
  const comCepPesquisado = async (
    parsed: Record<string, any>,
    base: Record<string, any>
  ): Promise<Record<string, any>> => {
    const merged = mesclarDados(base, parsed);
    if (!precisaCepPeloEndereco(merged) || parsed.__cepOuRg) return parsed;
    const endereco = String(merged.endereco);
    const bairro = String(merged.bairro);
    const cidade = String(merged.cidade || 'Santarém');
    // A mesma pergunta não se repete a cada mensagem.
    const chave = [endereco, bairro, cidade].join('|').toLowerCase();
    if (ultimaBuscaCepRef.current === chave) return parsed;
    const rua = nomeDaRuaParaBusca(endereco);
    if (rua.length < 3) return parsed;
    try {
      const resultados = await fetchAddressByStreet(rua, cidade, String(merged.estado || 'PA'));
      ultimaBuscaCepRef.current = chave;
      const { certo, opcoes } = escolherCepDaRua(resultados, endereco, bairro);
      if (certo) {
        return {
          ...parsed,
          cep: certo.cep,
          __cepViaEndereco: certo.cep,
        };
      }
      let lista = opcoes;
      let nota = 'Achei a rua nos Correios. **Toque no endereço certo** que eu anoto o CEP:';
      const geral = resultados.find((r) => r?.cep && !String(r.logradouro || '').trim());
      if (!lista.length && geral) {
        const emSantarem = normalizarRua(cidade) !== 'santarem'
          ? await fetchAddressByStreet(rua, 'Santarém', 'PA').catch(() => [])
          : [];
        const outras = escolherCepDaRua(emSantarem, endereco, bairro);
        lista = [...(outras.certo ? [outras.certo] : outras.opcoes), geral];
        nota = `A cidade desta conversa está como **${geral.localidade}**, que tem um CEP só para a cidade toda. **Toque no endereço certo:**`;
      }
      if (lista.length) {
        return { ...parsed, __notasFim: [nota], __opcoes: lista.map(opcaoDeCep) };
      }
    } catch {
      // ViaCEP indisponível: segue pedindo o CEP normalmente.
    }
    return parsed;
  };

  // Consulta o CEP que ele mandou, com teto de 4s. "naoExiste" só
  // quando os Correios responderam que não existe.
  const consultarCep = async (cep: string): Promise<EnderecoCorreios | 'naoExiste' | null> => {
    try {
      const corte = new AbortController();
      const relogio = window.setTimeout(() => corte.abort(), 4000);
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: corte.signal });
      window.clearTimeout(relogio);
      if (!r.ok) return null;
      const d = await r.json();
      return d?.erro ? 'naoExiste' : d;
    } catch {
      return null;
    }
  };

  const empEnriquecerCep = (d: Record<string, any>) => {
    // CEP sem cidade/UF/bairro: resolve pelo ViaCEP (mesma
    // cortesia do painel antigo) — a consulta preenche o que
    // faltar (cidade, UF, bairro e logradouro), NUNCA o que o
    // cadastro já trouxe (regra única: mesclarEnderecoViaCep,
    // em lib/cadastroTexto). Silêncio se falhar, nada trava.
    const cepDigitos = String(d.cep || '').replace(/\D/g, '');
    if (cepDigitos.length === 8 && (!d.cidade || !d.estado || !d.bairro)) {
      fetchAddressByCEP(cepDigitos)
        .then((addr) => {
          if (!addr) return;
          setDados((prev) => {
            if (String(prev.cep || '').replace(/\D/g, '') !== cepDigitos) return prev;
            return mesclarEnderecoViaCep(prev, addr);
          });
        })
        .catch(() => {});
    }
  };

  // Núcleo da conversa no MODO RECIBO: junta o que chegou,
  // responde o que falta (nome/valor/referente) ou conclui
  // com o cartão-resumo do recibo. Sem plano, sem CEP, sem
  // gênero — o recibo não tem nada disso.
  const processarNovosDadosRecibo = (novoParsed: Record<string, any>) => {
    const merged = mesclarDados(dados, novoParsed);
    setDados(merged);
    const faltam = calcularFaltantesRecibo(merged);
    const recebidos: string[] = [];
    if (novoParsed.nome) recebidos.push('nome');
    if (novoParsed.cpf) recebidos.push('cpf');
    if (Number(novoParsed.valor) > 0) recebidos.push('valor');
    if (
      novoParsed.empreendimento ||
      novoParsed.quadra ||
      novoParsed.lote ||
      novoParsed.referenteLivre
    ) {
      recebidos.push('referente');
    }
    if (novoParsed.formaPagamento) recebidos.push('forma de pagamento');

    if (faltam.length === 0) {
      const parsedFinal: Record<string, any> = {
        __recibo: true,
        clienteNome: String(merged.nome || ''),
        // CPF e lotes extras viajam na conclusão (correção
        // 24/12/2026): sem eles o aplicar do avulso não tinha
        // o que preencher — campo CPF vazio e o segundo lote
        // fora dos adicionais.
        clienteCpf: merged.cpf || '',
        lotesExtras: Array.isArray(merged.lotesExtras)
          ? merged.lotesExtras.map((l: any) => String(l))
          : [],
        valor: Number(merged.valor) || 0,
        formaPagamento: merged.formaPagamento || '',
        formasPagamento: merged.formasPagamento || [],
        empreendimento: merged.empreendimento || '',
        empreendimentoId: merged.empreendimentoId || '',
        quadra: merged.quadra ? String(merged.quadra) : '',
        lote: merged.lote ? String(merged.lote) : '',
        referente: referenteRecibo(merged),
        referenteLivre: merged.referenteLivre || '',
      };
      setMsgs((prev) => [
        ...prev,
        {
          id: novoId(),
          autor: 'sistema',
          tipo: 'conclusao',
          hora: horaAgora(),
          // CPF inválido não passa calado nem na conclusão
          // do recibo (ele sai impresso na folha).
          obs: notaCpfInvalido(merged.cpf) || '',
          bloco: montarBlocoRecibo(merged),
          parsedFinal,
        },
      ]);
      return;
    }
    const partes: string[] = [];
    if (recebidos.length) {
      partes.push(`Recebi ✓ ${juntarLista(recebidos)}.`);
    }
    const avisoCpfRecibo = novoParsed.cpf ? notaCpfInvalido(merged.cpf) : null;
    if (avisoCpfRecibo) {
      partes.push(avisoCpfRecibo);
    }
    if (!recebidos.length && !avisoCpfRecibo) {
      partes.push(
        'Não consegui identificar os dados do recibo nessa mensagem. Pode mandar assim: **"Recebi de NOME, R$ VALOR, referente ao EMPREENDIMENTO quadra X lote Y, via Pix"** — ou em pedaços, que eu junto.'
      );
    }
    if (faltam.length === 1) {
      partes.push(`**Falta só 1 dado:** ${faltam[0].rotulo}.`);
    } else {
      partes.push(`**Falta tudo isto:**\n${faltam.map((f) => f.rotulo).join(' · ')}`);
    }
    setMsgs((prev) => [
      ...prev,
      {
        id: novoId(),
        autor: 'sistema',
        tipo: 'texto',
        texto: partes.join('\n\n'),
        hora: horaAgora(),
      },
    ]);
  };

  // Núcleo da conversa: junta o que chegou, recalcula o que
  // falta e responde (lista completa) ou conclui (cartão).
  const processarNovosDados = (
    novoParsed: Record<string, any>,
    dadosAnteriores: Record<string, any>,
    escolhaDevId: string | null,
    textoBruto?: string
  ) => {
    // Valor solto ambíguo (ajuste 22/12): NÃO atribui nada —
    // guarda o valor e pergunta a qual campo ele pertence,
    // nomeando as opções; a lista do que falta segue a atual.
    const amb = (novoParsed as any)?.__ambiguo;
    if (amb) {
      valorPendenteRef.current = amb;
      const faltamAmb = calcularFaltantes(
        dadosAnteriores,
        statusEmp,
        contatoDispensado,
        ehEmpreendimentoEspecial(nomeEmpFinal)
      );
      const nomes = amb.campos.map((c: string) => NOME_CAMPO[c] || c);
      const soDinheiro = amb.campos.every((c: string) => c === 'valorTotal' || c === 'entrada');
      const partes = [
        soDinheiro
          ? `Esse valor — **${amb.valorTexto}** — é do **${nomes.join('** ou da **')}**? Me diz o nome do campo que eu anoto.`
          : `Esse número — **${amb.valorTexto}** — é de qual campo? Toque no certo.`,
      ];
      if (faltamAmb.length === 1) {
        partes.push(`**Falta só 1 dado:** ${faltamAmb[0].rotulo}.`);
      } else if (faltamAmb.length > 1) {
        partes.push(`**Falta tudo isto:**\n${faltamAmb.map((f) => f.rotulo).join(' · ')}`);
      }
      setMsgs((prev) => [
        ...prev,
        {
          id: novoId(),
          autor: 'sistema',
          tipo: 'texto',
          texto: partes.join('\n\n'),
          hora: horaAgora(),
          opcoes: amb.campos.map((c: string) => ({
            rotulo: `${amb.valorTexto} é ${NOME_CAMPO[c] || c}`,
            dados: dadosDoCampo(c, amb.valor, amb.valorTexto),
          })),
          oferecerSemContato: faltamAmb.some((f) => f.chave === 'contato') || undefined,
        },
      ]);
      return;
    }
    valorPendenteRef.current = null;
    const cepViaEndereco = (novoParsed as any)?.__cepViaEndereco;
    const parsedLimpo = { ...novoParsed };
    const avisos: string[] = [...(parsedLimpo.__avisos || [])];
    const notas: string[] = [...(parsedLimpo.__notas || [])];
    const notasFim: string[] = [...(parsedLimpo.__notasFim || [])];
    let opcoes: OpcaoConversa[] | undefined = parsedLimpo.__opcoes;
    for (const k of ['__cepViaEndereco', '__avisos', '__notas', '__notasFim', '__opcoes', '__cepOuRg', '__numeroAposCep']) delete parsedLimpo[k];
    const lidoDaMensagem = { ...parsedLimpo };
    if (loteFixo) {
      const outro =
        (parsedLimpo.quadra && String(parsedLimpo.quadra) !== loteFixo.quadra) ||
        (parsedLimpo.lote && !loteFixo.lote.split(/,\s*/).includes(String(parsedLimpo.lote)));
      if (outro) avisos.push(`Mantive o lote que você escolheu: **Quadra ${loteFixo.quadra}, Lote ${loteFixo.lote}**.`);
      for (const k of ['quadra', 'lote', 'lotesExtras', 'gruposQuadras', 'empreendimento']) delete parsedLimpo[k];
    }
    const merged = mesclarDados(dadosAnteriores, parsedLimpo);
    // Total que saiu da conta é refeito a cada mensagem; o digitado manda.
    const totalAnterior = Number(dadosAnteriores.valorTotal) || 0;
    if (merged.__totalCalculado) {
      if (!(Number(parsedLimpo.valorTotal) > 0)) delete merged.valorTotal;
      delete merged.__totalCalculado;
    }
    if (Number(parsedLimpo.valorTotal) > 0) delete merged.__planoCadastrado;
    if (parsedLimpo.empreendimento && !parsedLimpo.__etapaConfirmada) delete merged.__etapaConfirmada;
    if (parsedLimpo.empreendimento && !parsedLimpo.__etapaConfirmada && parsedLimpo.empreendimento !== dadosAnteriores.empreendimento) {
      escolhaDevId = null;
      setDevEscolhidoId(null);
    }
    const sugestao = merged.empreendimento
      ? sugerirEmpreendimentoDetalhado(merged.empreendimento, developments)
      : null;
    const escolhido =
      sugestao?.candidatos.find((d) => d.id === escolhaDevId) || null;
    let match = escolhido || sugestao?.match || null;
    let etapas: Empreendimento[] = [];
    if (match && !merged.__etapaConfirmada) {
      const etapa = resolverEtapa(match, developments, merged.empreendimento, merged.quadra, merged.lote);
      if (etapa && 'dev' in etapa) {
        match = etapa.dev;
        merged.empreendimento = etapa.dev.nome;
        merged.__etapaConfirmada = true;
        notas.push(`Pela quadra e o lote, é o **${etapa.dev.nome}**.`);
      } else if (etapa && 'perguntar' in etapa) {
        etapas = etapa.perguntar;
        match = null;
      }
    }
    const status: StatusEmpreendimento = !String(merged.empreendimento || '').trim()
      ? 'vazio'
      : match
        ? 'resolvido'
        : etapas.length || sugestao?.via === 'ambiguo'
          ? 'ambiguo'
          : 'naoEncontrado';
    const nomeFinal = match?.nome || String(merged.empreendimento || '');
    // REAJUSTE PELO PLANO: com o empreendimento resolvido, o
    // total/parcela podem vir do plano cadastrado — o acumulado
    // guardado já é o derivado, então progresso, "o que falta"
    // e conclusão enxergam o total como resolvido.
    const derivPlano = derivarDoPlano(merged, match);
    // REGRA ESPECIAL (Mararu Ville / Bela Vista, 24/12/2026):
    // aplicada DEPOIS da derivação — desfaz o total que o
    // plano traria (lá o total fica em branco), impõe a
    // entrada de R$ 600 por lote e o plano fechado 36/120/180.
    const especial = ehEmpreendimentoEspecial(nomeFinal);
    const regraEsp = aplicarRegraEspecial(derivPlano.dados, nomeFinal);
    let dadosFinais = regraEsp.dados;
    if (!especial) {
      const total = totalPelaConta(dadosFinais);
      if (total) {
        dadosFinais = { ...dadosFinais, valorTotal: total, __totalCalculado: true };
        if (total !== totalAnterior) {
          notas.push(
            `Valor total pela conta: ${emReais(Number(dadosFinais.entrada) || 0)} + ${dadosFinais.numeroParcelas}x de ${emReais(Number(dadosFinais.valorParcela))} = **${emReais(total)}** ✔`,
          );
        }
      }
    }
    const conta = especial ? null : contaNaoFecha(dadosFinais);
    if (conta && !opcoes) opcoes = conta.opcoes;
    const loteInexistente = match
      ? avisoLoteInexistente(match, dadosFinais)
      : etapas.length && etapas.every((d) => loteExisteNoMapa(d, dadosFinais.quadra, dadosFinais.lote) === false)
        ? avisoLoteInexistente(etapas.reduce((a, b) => (((b as any).mapaPontos?.length || 0) > ((a as any).mapaPontos?.length || 0) ? b : a)), dadosFinais)
        : null;
    if (textoBruto) {
      const sobrou = linhasNaoEntendidas(textoBruto, lidoDaMensagem);
      if (sobrou.length) avisos.push(`Não entendi esta parte: **${sobrou.join(' / ')}**`);
    }
    // ── GÊNERO (FRENTE 6 — SOMENTE modo contrato; na venda
    // não existe campo de gênero e este bloco não roda) ──
    // Sugere pelo nome quando o nome chega; a correção dele
    // ("é masculino") ajusta na hora e MANDA sobre a sugestão.
    let notaGenero: string | null = null;
    if (modo === 'contrato') {
      const correcao = textoBruto ? detectarCorrecaoGenero(textoBruto) : null;
      if (correcao) {
        if (dadosFinais.genero !== correcao) {
          dadosFinais = { ...dadosFinais, genero: correcao };
          notaGenero = `Corrigido: gênero **${rotuloGenero(correcao)}** ✔`;
        }
        generoManualRef.current = true;
        generoAnunciadoRef.current = true;
      } else if (!dadosFinais.genero && dadosFinais.nome) {
        const sugestaoGenero = sugerirGeneroPorNome(String(dadosFinais.nome));
        if (sugestaoGenero) {
          dadosFinais = { ...dadosFinais, genero: sugestaoGenero };
          if (!generoAnunciadoRef.current) {
            generoAnunciadoRef.current = true;
            notaGenero = `Gênero: **${rotuloGenero(sugestaoGenero)}** (pelo nome) — se estiver errado, é só me dizer "${sugestaoGenero === 'F' ? 'é masculino' : 'é feminino'}" que eu corrijo.`;
          }
        }
      }
    }
    setDados(dadosFinais);
    empEnriquecerCep(dadosFinais);
    const faltam = calcularFaltantes(dadosFinais, status, contatoDispensado, especial);
    // CPF que CHEGOU nesta mensagem e não confere: sinaliza
    // na hora (e de novo na conclusão, via obs).
    const avisoCpf =
      novoParsed.cpf && String(novoParsed.cpf) !== String(dadosAnteriores.cpf || '')
        ? notaCpfInvalido(dadosFinais.cpf)
        : null;

    // Rótulos do que ESTA mensagem trouxe (pro "Recebi ✓ ..."):
    // TODOS os campos coletados, não só os da lista do que
    // falta — é o que garante a regra da correção 23/12/2026
    // (a frase "Não consegui identificar" só sai quando esta
    // lista vem vazia, isto é, nada foi coletado).
    const recebidos = rotulosRecebidos(parsedLimpo, match);

    const novas: MsgConversa[] = [];
    if (faltam.length === 0 && !conta) {
      const plano = calcularPlano(dadosFinais);
      const parsedFinal: Record<string, any> = {
        ...dadosFinais,
        empreendimento: nomeFinal,
      };
      // Marcadores internos da derivação pelo plano não vazam
      // pros builders do formulário.
      delete parsedFinal.__planoCadastrado;
      delete parsedFinal.__parcelaDoPlano;
      delete parsedFinal.__totalCalculado;
      delete parsedFinal.__etapaConfirmada;
      if (plano.valorParcela > 0) parsedFinal.valorParcela = plano.valorParcela;
      // Gênero no cartão de conclusão (só contrato): mostra o
      // que foi assumido e de onde veio — ele confere e pode
      // corrigir antes de preencher o formulário.
      const obsGenero =
        modo === 'contrato' && dadosFinais.genero
          ? `Gênero: ${rotuloGenero(dadosFinais.genero)} (${generoManualRef.current ? 'definido por você' : 'sugerido pelo nome'}).`
          : '';
      const obsBase = cepViaEndereco
        ? `${plano.obs}${plano.obs ? ' ' : ''}CEP localizado pela rua: ${cepViaEndereco} ✔`
        : plano.obs;
      // Lotes de OUTRAS quadras: o bloco (formato fechado)
      // mostra a quadra principal — os demais grupos são
      // nomeados AQUI, na observação fora do bloco, e vão
      // inteiros pro formulário no parsedFinal.
      const obsOutrasQuadras = Array.isArray(dadosFinais.gruposQuadras) && dadosFinais.gruposQuadras.length
        ? `Também: ${dadosFinais.gruposQuadras
            .map((g: any) => `quadra ${g.quadra} — lote(s) ${(g.lotes || []).join(', ')}`)
            .join('; ')}.`
        : '';
      novas.push({
        id: novoId(),
        autor: 'sistema',
        tipo: 'conclusao',
        hora: horaAgora(),
        obs: [obsBase, ...notas, ...avisos, notaCpfInvalido(dadosFinais.cpf), loteInexistente, obsOutrasQuadras, notaGenero, obsGenero].filter(Boolean).join(' '),
        bloco: montarBlocoCadastro(dadosFinais, nomeFinal, vendedorNome),
        parsedFinal,
      });
    } else {
      const partes: string[] = [];
      if (recebidos.length) {
        partes.push(`Recebi ✓ ${juntarLista(recebidos)}.`);
      } else if (!avisos.length && !notas.length) {
        partes.push(
          'Não consegui identificar dados de cadastro nessa mensagem. Pode mandar no formato da ficha (NOME:, CPF:, ...) ou os dados soltos que tiver.'
        );
      }
      if (cepViaEndereco) {
        partes.push(`CEP localizado pela rua: **${cepViaEndereco}** ✔`);
      }
      partes.push(...notas, ...avisos);
      // No especial, a nota da derivação (que anuncia o
      // total do plano) não vale — quem fala é a regra.
      if (derivPlano.nota && !especial) {
        partes.push(derivPlano.nota);
      }
      if (regraEsp.nota) {
        partes.push(regraEsp.nota);
      }
      if (avisoCpf) {
        partes.push(avisoCpf);
      }
      if (loteInexistente && (parsedLimpo.quadra || parsedLimpo.lote || parsedLimpo.empreendimento)) {
        partes.push(loteInexistente);
      }
      if (notaGenero) {
        partes.push(notaGenero);
      }
      const notaSemPlano = especial
        ? null
        : notaPlanoSemCorrespondencia(dadosFinais, match);
      if (notaSemPlano) {
        partes.push(notaSemPlano);
      }
      if (especial && faltam.some((f) => f.chave === 'plano')) {
        partes.push(
          'Nesse empreendimento a entrada é **R$ 600 por lote** e o **valor total fica em branco** — me diz só o plano: **36, 120 ou 180** parcelas.'
        );
      }
      if (sugestao?.via === 'fuzzy' && match) {
        partes.push(
          `O nome "${merged.empreendimento}" é parecido com o cadastrado **${match.nome}** — confira; se não for ele, me corrija.`
        );
      }
      if (status === 'naoEncontrado') {
        partes.push(
          `⚠️ Não encontrei **"${merged.empreendimento}"** nos empreendimentos cadastrados — vai como você escreveu; confira no formulário.`
        );
      }
      if (etapas.length) {
        partes.push('É de **qual etapa**? Toque na certa:');
      } else if (status === 'ambiguo' && sugestao) {
        partes.push(
          `Encontrei **mais de um** empreendimento parecido com "${merged.empreendimento}" — toque no certo:`
        );
      }
      if (conta) partes.push(conta.nota);
      if (faltam.length === 1) {
        partes.push(`**Falta só 1 dado:** ${faltam[0].rotulo}.`);
      } else if (faltam.length) {
        partes.push(`**Falta tudo isto:**\n${faltam.map((f) => f.rotulo).join(' · ')}`);
      }
      if (faltam.some((f) => f.chave === 'plano') && !especial) {
        partes.push('O **valor da parcela não precisa**: eu calculo do total, da entrada e do plano.');
      }
      if (match && faltam.some((f) => f.chave === 'valorTotal')) {
        const planosDev = resolverPlanosEmpreendimento(match as any);
        if (temPlanosMultiplosComTotaisDistintos(planosDev)) {
          partes.push(
            `Nesse empreendimento o **valor total sai do plano**: me diz o nº de parcelas (${planosDev.map((p) => p.parcelas).join(', ')}) ou o **valor da parcela** que eu identifico o plano e pego o total cadastrado.`
          );
        }
      }
      partes.push(...notasFim);
      novas.push({
        id: novoId(),
        autor: 'sistema',
        tipo: 'texto',
        texto: partes.join('\n\n'),
        hora: horaAgora(),
        candidatos: etapas.length ? etapas : status === 'ambiguo' ? sugestao?.candidatos : undefined,
        opcoes,
        oferecerSemContato: faltam.some((f) => f.chave === 'contato') || undefined,
      });
    }
    setMsgs((prev) => [...prev, ...novas]);
  };

  // Botão COLAR da barra: um toque lê o texto da área de
  // transferência e o processa como envio de texto — o MESMO
  // caminho do colar manual + enviar de hoje (a ficha colada
  // entra como mensagem dele e o sistema responde o que
  // falta). Negou a leitura (permissão/contexto do navegador)
  // ou área vazia → dica temporária + foco no campo, sem travar.
  const colarDaAreaDeTransferencia = async () => {
    const mostrarDica = (texto: string) => {
      setDicaColar(texto);
      if (dicaColarTimerRef.current) clearTimeout(dicaColarTimerRef.current);
      dicaColarTimerRef.current = setTimeout(() => setDicaColar(null), 5000);
      textareaRef.current?.focus();
    };
    try {
      const texto = await navigator.clipboard.readText();
      if (texto && texto.trim()) {
        setDicaColar(null);
        enviarTexto(texto);
        return;
      }
      mostrarDica('A área de transferência está vazia: copie a ficha e toque em Colar de novo.');
    } catch {
      mostrarDica('Não consegui ler a área de transferência. Toque e segure no campo de texto e escolha Colar.');
    }
  };

  const enviarTexto = (textoBruto?: string) => {
    const texto = (textoBruto ?? input).trim();
    if (!texto || processando || digitando) return;
    if (textoBruto === undefined) setInput('');
    envioRef.current = Date.now();
    setMsgs((prev) => [
      ...prev,
      { id: novoId(), autor: 'eu', tipo: 'texto', texto, hora: horaAgora() },
    ]);
    // MODO RECIBO: interpretação própria (nome/valor/
    // referente/forma), sem valor ambíguo, CEP ou plano.
    // A interpretação roda DENTRO do responderSistema (fora
    // do caminho crítico do toque): a mensagem dele e o
    // "digitando…" pintam na hora e o trabalho síncrono de
    // ler a ficha acontece depois, no tick da resposta —
    // correção 24/12/2026 da "travada no início" ao colar
    // (a leitura em si é rápida, ~0,2ms medida na ficha do
    // Mario; o que travava era ela disputar o toque com a
    // pintura da tela no mesmo instante).
    if (ehRecibo) {
      responderSistema(() =>
        processarNovosDadosRecibo(interpretarMensagemRecibo(texto, developments))
      );
      return;
    }
    // Resposta ao valor ambíguo (ajuste 22/12): ele nomeou o
    // campo ("entrada", "valor total") → o valor guardado vai
    // pra aquele campo.
    const pend = valorPendenteRef.current;
    if (pend) {
      const campo = campoNaResposta(texto, pend.campos);
      if (campo) {
        valorPendenteRef.current = null;
        responderSistema(() =>
          processarNovosDados(dadosDoCampo(campo, pend.valor, pend.valorTexto), dados, devEscolhidoId)
        );
        return;
      }
    }

    const faltamChaves = calcularFaltantes(
      dados,
      statusEmp,
      contatoDispensado,
      ehEmpreendimentoEspecial(nomeEmpFinal)
    ).map((f) => f.chave);
    const parsed = interpretarMensagemLivre(texto, faltamChaves);
    if (!parsed.empreendimento && faltamChaves.includes('empreendimento')) {
      const nome = empreendimentoNaLinha(texto, developments);
      if (nome) parsed.empreendimento = nome;
    }
    if ((parsed as any).__ambiguo) {
      responderSistema(() => processarNovosDados(parsed, dados, devEscolhidoId, texto));
      return;
    }
    // CEP recém-informado: consulta os Correios ANTES de responder
    // e preenche rua, bairro e cidade. 8 números que tanto podem ser
    // CEP quanto RG: se existem como CEP no Pará, é CEP; senão, RG.
    const duvida = String(parsed.__cepOuRg || '');
    const cepNovo = duvida || String(parsed.cep || '').replace(/\D/g, '');
    if (cepNovo.length === 8) {
      setDigitando(true);
      consultarCep(cepNovo).then((r) => {
        const final: Record<string, any> = { ...parsed, __notas: [...(parsed.__notas || [])] };
        const addr = r && r !== 'naoExiste' ? r : null;
        if (duvida && !(addr ? addr.uf === 'PA' : r === null && cepDoPara(duvida))) {
          final.rg = duvida;
          if (final.__numeroAposCep) delete final.numero;
          final.__notas.push(`Anotei **${duvida}** como **RG** — se for outro dado, me diz qual.`);
        } else {
          final.cep = `${cepNovo.slice(0, 5)}-${cepNovo.slice(5)}`;
          if (addr) {
            const atual = mesclarDados(dados, parsed);
            const m = mesclarEnderecoViaCep(atual, addr);
            for (const k of ['endereco', 'bairro', 'cidade', 'estado']) {
              if (!atual[k] && m[k]) final[k] = m[k];
            }
            final.__notas.push(`CEP **${final.cep}** ✔ ${rotuloEndereco(addr)}`);
            // O CEP define a cidade: a que veio de outro lugar (foto
            // do documento, por exemplo) dá a vez, e ele é avisado.
            if (atual.cidade && !parsed.cidade && addr.localidade && normalizarRua(atual.cidade) !== normalizarRua(addr.localidade)) {
              final.cidade = addr.localidade;
              final.estado = addr.uf;
              final.__notas.push(`A cidade estava **${atual.cidade}**; pelo CEP é **${addr.localidade}**, troquei.`);
            }
          } else if (r === 'naoExiste') {
            final.__avisos = [...(final.__avisos || []), `⚠️ Não achei o CEP **${final.cep}** nos Correios — confere se está certo?`];
          }
        }
        responderSistema(() => processarNovosDados(final, dados, devEscolhidoId, texto));
      });
      return;
    }
    // CEP pelo endereço: a pesquisa entra antes da resposta
    // (o "digitando…" cobre a espera, dentro do mínimo de 1s).
    if (precisaCepPeloEndereco(mesclarDados(dados, parsed))) {
      setDigitando(true);
      comCepPesquisado(parsed, dados).then((final) =>
        responderSistema(() => processarNovosDados(final, dados, devEscolhidoId, texto))
      );
      return;
    }
    responderSistema(() => processarNovosDados(parsed, dados, devEscolhidoId, texto));
  };

  // Toque numa opção: vira mensagem dele e entra no cadastro.
  const escolherOpcao = (op: OpcaoConversa) => {
    if (digitando || processando) return;
    valorPendenteRef.current = null;
    envioRef.current = Date.now();
    setMsgs((prev) => [
      ...prev,
      { id: novoId(), autor: 'eu', tipo: 'texto', texto: op.rotulo, hora: horaAgora() },
    ]);
    responderSistema(() => processarNovosDados(op.dados, dados, devEscolhidoId));
  };

  const escolherDev = (dev: Empreendimento) => {
    if (digitando || processando) return;
    setDevEscolhidoId(dev.id);
    envioRef.current = Date.now();
    responderSistema(() =>
      processarNovosDados({ empreendimento: dev.nome, __etapaConfirmada: true }, dados, dev.id),
    );
  };

  // "Enviar mesmo assim" (ajuste 22/12): dispensa o contato e
  // recalcula — se era só ele, conclui na hora (bloco sem a
  // linha CONTATO, campo vazio no formulário); se ainda falta
  // outra coisa, responde com a lista já sem o contato.
  const enviarSemContato = () => {
    if (digitando || processando) return;
    setContatoDispensado(true);
    envioRef.current = Date.now();
    responderSistema(() => {
      const especialAtual = ehEmpreendimentoEspecial(nomeEmpFinal);
      const faltam = calcularFaltantes(dados, statusEmp, true, especialAtual);
      if (faltam.length === 0) {
        const plano = calcularPlano(dados);
        const parsedFinal: Record<string, any> = {
          ...dados,
          empreendimento: nomeEmpFinal,
        };
        delete parsedFinal.__planoCadastrado;
        delete parsedFinal.__parcelaDoPlano;
      delete parsedFinal.__totalCalculado;
      delete parsedFinal.__etapaConfirmada;
        if (plano.valorParcela > 0) parsedFinal.valorParcela = plano.valorParcela;
        setMsgs((prev) => [
          ...prev,
          {
            id: novoId(),
            autor: 'sistema',
            tipo: 'conclusao',
            hora: horaAgora(),
            obs: [plano.obs, notaCpfInvalido(dados.cpf)].filter(Boolean).join(' '),
            bloco: montarBlocoCadastro(dados, nomeEmpFinal, vendedorNome),
            parsedFinal,
          },
        ]);
      } else {
        const partes = ['Tudo bem — seguimos **sem o contato**; ele fica em branco no formulário pra preencher depois.'];
        if (faltam.length === 1) {
          partes.push(`**Falta só 1 dado:** ${faltam[0].rotulo}.`);
        } else {
          partes.push(`**Falta tudo isto:**\n${faltam.map((f) => f.rotulo).join(' · ')}`);
        }
        if (faltam.some((f) => f.chave === 'plano') && !especialAtual) {
          partes.push('O **valor da parcela não precisa**: eu calculo do total, da entrada e do plano.');
        }
        setMsgs((prev) => [
          ...prev,
          {
            id: novoId(),
            autor: 'sistema',
            tipo: 'texto',
            texto: partes.join('\n\n'),
            hora: horaAgora(),
          },
        ]);
      }
    });
  };

  const processarFotos = async (files: FileList | null) => {
    const lista = Array.from(files || []).slice(0, 2);
    if (galeriaRef.current) galeriaRef.current.value = '';
    if (cameraRef.current) cameraRef.current.value = '';
    if (!lista.length || processando || digitando) return;
    const imagens = lista.map((f) => URL.createObjectURL(f));
    envioRef.current = Date.now();
    setMsgs((prev) => [
      ...prev,
      { id: novoId(), autor: 'eu', tipo: 'foto', imagens, hora: horaAgora() },
    ]);
    setProcessando('Lendo a foto...');
    try {
      const data = await geminiService.extractFromFiles(lista);
      // MODO RECIBO: da foto do documento só o NOME de quem
      // pagou interessa ao recibo.
      if (ehRecibo) {
        const norm = normalizarDadosChat(data || {});
        responderSistema(() =>
          processarNovosDadosRecibo(norm.nome ? { nome: String(norm.nome) } : {})
        );
        return;
      }
      // O "Lendo a foto..." cobre a espera do processamento; o
      // responderSistema só completa o que faltar pro mínimo
      // de 1s desde que a foto entrou. A foto também passa
      // pela pesquisa de CEP pelo endereço, se for o caso.
      const finalFoto = await comCepPesquisado(normalizarDadosChat(data || {}), dados);
      responderSistema(() => processarNovosDados(finalFoto, dados, devEscolhidoId));
    } catch (err: any) {
      responderSistema(() =>
        setMsgs((prev) => [
          ...prev,
          {
            id: novoId(),
            autor: 'sistema',
            tipo: 'texto',
            texto: `Não consegui ler a foto (${err?.message || 'erro na leitura'}). Você pode colar o texto do cadastro ou mandar os dados aqui.`,
            hora: horaAgora(),
          },
        ])
      );
    } finally {
      setProcessando(null);
    }
  };

  const alternarGravacao = async () => {
    if (gravando) {
      recorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipos = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
      const mime =
        tipos.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setGravando(false);
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || mime || 'audio/webm' });
        if (blob.size === 0) return;
        envioRef.current = Date.now();
        setProcessando('Transcrevendo o áudio...');
        try {
          const transcrito = (await geminiService.transcribeAudio(blob)).trim();
          if (transcrito) enviarTexto(transcrito);
        } catch (err: any) {
          responderSistema(() =>
            setMsgs((prev) => [
              ...prev,
              {
                id: novoId(),
                autor: 'sistema',
                tipo: 'texto',
                texto: `Não consegui transcrever o áudio (${err?.message || 'serviço indisponível'}). Você pode digitar ou colar os dados aqui.`,
                hora: horaAgora(),
              },
            ])
          );
        } finally {
          setProcessando(null);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setGravando(true);
    } catch {
      envioRef.current = Date.now();
      responderSistema(() =>
        setMsgs((prev) => [
          ...prev,
          {
            id: novoId(),
            autor: 'sistema',
            tipo: 'texto',
            texto: 'Não consegui acessar o microfone. Verifique a permissão do navegador ou digite os dados aqui.',
            hora: horaAgora(),
          },
        ])
      );
    }
  };

  const ultimaMsgId = msgs.length ? msgs[msgs.length - 1].id : 0;

  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col"
      style={{ height: '100dvh', backgroundColor: '#ece5dd' }}
      role="dialog"
      aria-label="Cadastro por conversa"
    >
      {/* Cabeçalho (verde WhatsApp, com a área segura no topo +
          respiro extra: a seta ficava colada no topo, na área
          do entalhe, atrapalhando o toque — correção 22/12) */}
      <div
        style={{
          backgroundColor: '#075e54',
          paddingTop: 'calc(env(safe-area-inset-top) + 12px)',
        }}
      >
        <div className="flex items-center gap-2.5 px-3 py-3 text-white">
          <button
            type="button"
            onClick={onClose}
            aria-label="Voltar ao formulário"
            className="p-1.5 -ml-1 rounded-full hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
            style={{ backgroundColor: '#25d366' }}
            aria-hidden
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#075e54" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
              <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
              <path d="M19.5 21.5c-.6 1-1.9 1.6-3.5 1.6h-2.5" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-[16px] leading-tight">
              {ehRecibo ? 'Recibo por conversa' : 'Cadastro por conversa'}
            </div>
            <div className="text-[12px] text-white/85 truncate">
              {ehRecibo
                ? 'Recibo · voltar leva ao recibo'
                : `${modo === 'venda' ? 'Nova Venda' : 'Contrato'} · voltar leva ao formulário`}
            </div>
          </div>
          {/* Histórico desta tela + começar outra (25/12/2026):
              o "+" entrou no lugar da lixeira — em vez de
              apagar, guarda a conversa no histórico. */}
          <button
            type="button"
            onClick={() => setVerHistorico(true)}
            aria-label="Histórico"
            title="Histórico"
            className="w-10 h-10 -mr-1 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <History className="w-[22px] h-[22px]" />
          </button>
          <button
            type="button"
            onClick={() => encerrarConversa(false)}
            disabled={!!processando || digitando || gravando}
            aria-label="Começar outra conversa"
            title="Começar outra"
            className="w-10 h-10 -mr-1.5 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40"
          >
            <Plus className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Faixa de progresso */}
      <div
        className="text-center text-[12.5px] px-3 py-1.5 shrink-0"
        style={{ backgroundColor: '#dcf8c6', color: '#075e54', borderBottom: '1px solid #cfe3bb' }}
      >
        {completo ? (
          <strong>{ehRecibo ? 'Recibo completo ✓' : 'Cadastro completo ✓'}</strong>
        ) : ehRecibo ? (
          <>
            Dados do recibo: <strong>{coletados} de {totalCampos}</strong> — nome de quem pagou,
            valor e referente
          </>
        ) : (
          <>
            Dados coletados: <strong>{coletados} de {CAMPOS_FALTA.length}</strong> — o valor da
            parcela eu calculo do plano
          </>
        )}
      </div>

      {/* Área da conversa */}
      <div
        ref={chatRef}
        className="flex-1 overflow-y-auto px-3 py-3.5 flex flex-col gap-2"
        style={{
          backgroundImage: 'radial-gradient(#d8cfc0 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      >
        {/* As últimas conversas desta tela, acima da atual. O
            histórico inteiro fica no relógio do cabeçalho. */}
        {historico.length > 0 && (
          <>
            <ListaConversas lista={historico.slice(0, 5).reverse()} onReaproveitar={reaproveitar} />
            <div className="flex items-center gap-2.5 my-1 text-[13.5px] font-bold shrink-0" style={{ color: '#075e54' }}>
              <span className="flex-1 border-t-2" style={{ borderColor: '#00a884' }} />
              {modo === 'venda' ? 'Nova venda' : ehRecibo ? 'Novo recibo' : 'Novo contrato'}
              <span className="flex-1 border-t-2" style={{ borderColor: '#00a884' }} />
            </div>
          </>
        )}
        {msgs.map((m) => {
          if (m.autor === 'eu' && m.tipo === 'texto') {
            return (
              <div key={m.id} className="flex justify-end">
                <div
                  className="max-w-[84%] px-2.5 pt-2 pb-1.5 shadow-sm text-[14.5px] leading-[1.45] text-[#111] whitespace-pre-wrap break-words"
                  style={{ backgroundColor: '#d9fdd3', borderRadius: '10px', borderTopRightRadius: '2px' }}
                >
                  {m.texto}
                  <span className="flex items-center justify-end gap-1 text-[11px] text-[#667781] mt-0.5">
                    {m.hora}
                    <CheckCheck className="w-4 h-4" style={{ color: '#53bdeb' }} />
                  </span>
                </div>
              </div>
            );
          }
          if (m.autor === 'eu' && m.tipo === 'foto') {
            return (
              <div key={m.id} className="flex justify-end">
                <div
                  className="max-w-[62%] p-1.5 shadow-sm"
                  style={{ backgroundColor: '#d9fdd3', borderRadius: '10px', borderTopRightRadius: '2px' }}
                >
                  <div className="flex flex-col gap-1.5">
                    {m.imagens.map((src, i) => (
                      <img
                        key={i}
                        src={src}
                        alt="Foto do documento"
                        className="rounded-lg w-full max-h-56 object-cover"
                      />
                    ))}
                  </div>
                  <span className="flex items-center justify-end gap-1 text-[11px] text-[#667781] mt-1 px-0.5">
                    {m.hora}
                    <CheckCheck className="w-4 h-4" style={{ color: '#53bdeb' }} />
                  </span>
                </div>
              </div>
            );
          }
          if (m.tipo === 'conclusao') {
            return (
              <div key={m.id} className="flex">
                <div
                  className="max-w-[92%] bg-white shadow-sm px-3 py-3 w-full"
                  style={{ borderRadius: '10px', borderTopLeftRadius: '2px' }}
                >
                  <h4 className="text-[14.5px] font-bold mb-1.5" style={{ color: '#075e54' }}>
                    {ehRecibo
                      ? '✓ Recibo pronto — confira os dados'
                      : '✓ Cadastro completo — não falta nada'}
                  </h4>
                  {m.obs && <div className="text-[13px] text-[#444] mb-2">{m.obs}</div>}
                  {!ehRecibo && m.id === ultimaMsgId && avisoLoteOcupado(devMatch, m.parsedFinal) &&
                    !(loteFixo && !/vendido/i.test(avisoLoteOcupado(devMatch, m.parsedFinal))) && (
                    <div className="text-[13px] font-semibold rounded-md px-2.5 py-2 mb-2" style={{ backgroundColor: '#fde6e3', color: '#8c1d14' }}>
                      {avisoLoteOcupado(devMatch, m.parsedFinal)}
                    </div>
                  )}
                  <pre
                    className="font-mono text-[12px] leading-[1.5] text-[#111] rounded-md px-2.5 py-2 whitespace-pre-wrap break-words"
                    style={{ backgroundColor: '#f6f6f0', border: '1px solid #e3ddc8' }}
                  >
                    {m.bloco}
                  </pre>
                  {m.id === ultimaMsgId && (
                    <button
                      type="button"
                      onClick={() => {
                        encerrarConversa(true);
                        onPreencher(m.parsedFinal);
                      }}
                      className="mt-2.5 w-full text-white text-center font-semibold text-[15px] py-3 rounded-lg transition-colors cursor-pointer"
                      style={{ backgroundColor: '#00a884' }}
                    >
                      {ehRecibo ? 'Preencher o recibo' : 'Preencher o formulário'}
                    </button>
                  )}
                  <span className="block text-right text-[11px] text-[#667781] mt-1">{m.hora}</span>
                </div>
              </div>
            );
          }
          // Mensagem do sistema (texto)
          return (
            <div key={m.id} className="flex">
              <div className="max-w-[84%]">
                <div
                  className="bg-white px-2.5 pt-2 pb-1.5 shadow-sm text-[14.5px] leading-[1.45] text-[#111] whitespace-pre-wrap break-words"
                  style={{ borderRadius: '10px', borderTopLeftRadius: '2px' }}
                >
                  {renderTexto(m.texto)}
                  <span className="block text-right text-[11px] text-[#667781] mt-0.5">{m.hora}</span>
                </div>
                {m.candidatos && m.candidatos.length > 0 && (
                  <div className="flex flex-col gap-1.5 mt-1.5">
                    {m.candidatos.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => escolherDev(cand)}
                        className="bg-white border font-semibold text-[14px] py-2.5 px-3 rounded-lg text-left shadow-sm transition-colors cursor-pointer"
                        style={{ borderColor: '#00a884', color: '#075e54' }}
                      >
                        {cand.nome}
                        {cand.cidade ? ` — ${cand.cidade}${cand.estado ? `/${cand.estado}` : ''}` : ''}
                      </button>
                    ))}
                  </div>
                )}
                {m.opcoes && m.opcoes.length > 0 && m.id === ultimaMsgId && (
                  <div className="flex flex-col gap-1.5 mt-1.5">
                    {m.opcoes.map((op) => (
                      <button
                        key={op.rotulo}
                        type="button"
                        onClick={() => escolherOpcao(op)}
                        className="bg-white border font-semibold text-[14px] py-2.5 px-3 rounded-lg text-left shadow-sm transition-colors cursor-pointer"
                        style={{ borderColor: '#00a884', color: '#075e54' }}
                      >
                        {op.rotulo}
                      </button>
                    ))}
                  </div>
                )}
                {m.oferecerSemContato && m.id === ultimaMsgId && (
                  <button
                    type="button"
                    onClick={enviarSemContato}
                    className="mt-1.5 w-full bg-white border font-semibold text-[14px] py-2.5 px-3 rounded-lg text-center shadow-sm transition-colors cursor-pointer"
                    style={{ borderColor: '#00a884', color: '#075e54' }}
                  >
                    Enviar mesmo assim (sem o contato)
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {digitando && (
          <div className="flex">
            <div
              className="bg-white px-3 py-2.5 shadow-sm flex items-center gap-1"
              style={{ borderRadius: '10px', borderTopLeftRadius: '2px' }}
              role="status"
              aria-label="digitando"
            >
              <span
                className="w-2 h-2 rounded-full animate-bounce"
                style={{ backgroundColor: '#8696a0', animationDelay: '0ms' }}
              />
              <span
                className="w-2 h-2 rounded-full animate-bounce"
                style={{ backgroundColor: '#8696a0', animationDelay: '150ms' }}
              />
              <span
                className="w-2 h-2 rounded-full animate-bounce"
                style={{ backgroundColor: '#8696a0', animationDelay: '300ms' }}
              />
              <span className="text-[12px] text-[#667781] ml-1.5">digitando…</span>
            </div>
          </div>
        )}

        {processando && (
          <div className="flex">
            <div
              className="bg-white px-3 py-2.5 shadow-sm text-[13.5px] text-[#54656f] flex items-center gap-2"
              style={{ borderRadius: '10px', borderTopLeftRadius: '2px' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" /> {processando}
            </div>
          </div>
        )}
      </div>

      {/* Dica do botão Colar (leitura negada/vazia): faixa
          temporária sobre a barra, some sozinha em 5s. */}
      {dicaColar && (
        <div className="px-2 pt-2 shrink-0" style={{ backgroundColor: '#f0f0f0' }}>
          <div className="bg-[#fdf3c6] text-[#54656f] text-[12.5px] px-3 py-2 rounded-lg shadow-sm">
            {dicaColar}
          </div>
        </div>
      )}

      {/* Barra de digitação (igual à do WhatsApp) */}
      <div
        className="px-2 pt-2 flex items-end gap-2 shrink-0"
        style={{
          backgroundColor: '#f0f0f0',
          paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex-1 bg-white rounded-[22px] flex items-end pl-4 pr-1.5 py-1.5 gap-0.5 shadow-sm min-w-0">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={gravando ? 'Gravando áudio...' : 'Digite ou cole...'}
            disabled={gravando || !!processando || digitando}
            className="flex-1 resize-none outline-none text-[15px] max-h-[210px] py-1.5 bg-transparent text-[#111] placeholder:text-[#667781] min-w-0"
            aria-label="Digite ou cole os dados do cadastro"
          />
          {/* Com texto na caixa, os botões saem para a mensagem
              usar a largura toda; vazia, voltam. */}
          {!input && (<>
          <button
            type="button"
            onClick={colarDaAreaDeTransferencia}
            disabled={!!processando || gravando || digitando}
            aria-label="Colar da área de transferência"
            className="flex items-center gap-1 pl-1.5 pr-2 py-1.5 rounded-full text-[12.5px] font-medium text-[#54656f] hover:text-[#075e54] transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <ClipboardPaste className="w-[20px] h-[20px]" />
            Colar
          </button>
          <button
            type="button"
            onClick={() => galeriaRef.current?.click()}
            disabled={!!processando || gravando || digitando}
            aria-label="Anexar foto ou documento"
            className="p-2 text-[#54656f] hover:text-[#075e54] transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <Paperclip className="w-[22px] h-[22px]" />
          </button>
          <button
            type="button"
            onClick={() => setEscolhaFoto(true)}
            disabled={!!processando || gravando || digitando}
            aria-label="Enviar foto: tirar foto ou escolher da galeria"
            className="p-2 text-[#54656f] hover:text-[#075e54] transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <Camera className="w-[23px] h-[23px]" />
          </button>
          </>)}
        </div>
        <input
          ref={galeriaRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => processarFotos(e.target.files)}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => processarFotos(e.target.files)}
        />
        {gravando ? (
          <button
            type="button"
            onClick={alternarGravacao}
            aria-label="Parar e enviar o áudio"
            className="w-[46px] h-[46px] rounded-full bg-red-600 text-white flex items-center justify-center shrink-0 shadow-md cursor-pointer animate-pulse"
          >
            <Square className="w-5 h-5" />
          </button>
        ) : input.trim() ? (
          <button
            type="button"
            onClick={() => enviarTexto()}
            disabled={!!processando || digitando}
            aria-label="Enviar"
            className="w-[46px] h-[46px] rounded-full text-white flex items-center justify-center shrink-0 shadow-md transition-colors cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: '#00a884' }}
          >
            <Send className="w-5 h-5 translate-x-[1px]" />
          </button>
        ) : (
          <button
            type="button"
            onClick={alternarGravacao}
            disabled={!!processando || digitando}
            aria-label="Gravar áudio"
            className="w-[46px] h-[46px] rounded-full text-white flex items-center justify-center shrink-0 shadow-md transition-colors cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: '#00a884' }}
          >
            <Mic className="w-[22px] h-[22px]" />
          </button>
        )}
      </div>

      {/* Folha inferior da câmera (estilo WhatsApp): o input
          com capture força abrir SÓ a câmera e a galeria nunca
          aparecia; agora o toque na câmera abre esta escolha e
          cada opção chama o input certo — os dois caem no
          mesmo processarFotos. O clipe segue direto, como era. */}
      {escolhaFoto && (
        <div className="absolute inset-0 z-10 flex flex-col justify-end" role="dialog" aria-label="Escolher foto">
          <button
            type="button"
            aria-label="Fechar escolha de foto"
            onClick={() => setEscolhaFoto(false)}
            className="absolute inset-0 bg-black/40 cursor-pointer"
          />
          <div
            className="relative bg-white rounded-t-2xl px-2 pt-2 shadow-xl"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={() => {
                setEscolhaFoto(false);
                cameraRef.current?.click();
              }}
              className="w-full flex items-center gap-3 px-3 py-3.5 text-[15.5px] text-[#111] rounded-xl hover:bg-black/5 transition-colors cursor-pointer"
            >
              <Camera className="w-6 h-6 text-[#54656f]" /> Tirar foto
            </button>
            <button
              type="button"
              onClick={() => {
                setEscolhaFoto(false);
                galeriaRef.current?.click();
              }}
              className="w-full flex items-center gap-3 px-3 py-3.5 text-[15.5px] text-[#111] rounded-xl hover:bg-black/5 transition-colors cursor-pointer"
            >
              <ImageIcon className="w-6 h-6 text-[#54656f]" /> Escolher da galeria
            </button>
            <button
              type="button"
              onClick={() => setEscolhaFoto(false)}
              className="w-full text-center py-3 text-[15px] font-semibold text-[#075e54] rounded-xl hover:bg-black/5 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {verHistorico && (
        <TelaHistoricoConversas
          tipo={modo}
          lista={historico}
          falhou={historicoFalhou}
          onVoltar={() => setVerHistorico(false)}
          onReaproveitar={reaproveitar}
        />
      )}
    </div>
  );
};
