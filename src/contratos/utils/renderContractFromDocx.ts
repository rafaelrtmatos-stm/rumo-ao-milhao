import { getTratamento } from './tratamento';
import * as mammoth from 'mammoth';
import { ContractData } from '../types/contract';
import { resolveTemplate } from './templateResolver';
import { downloadTemplateWithCache } from './supabaseTemplateStorage';
import { generateContractTags, substituirTagsNoDocx } from './dataTagsProcessor';
import { supabase } from './supabaseClient';
import {
  findSignatureTags,
  mapTagsToConfig,
  processSignatureTags,
  PartySignatureInfo,
} from './signatureTagProcessor';
import { appendAuditManifestPage } from './auditManifestPage';
import { generateContractPdfBlob, generateContractLegalText } from './contractGenerators';
import { processarBlocoTestemunhas } from './witnessBlockProcessor';
import {
  garantirDocxSemPlaceholders,
  garantirTextoSemPlaceholders,
  ehErroDePlaceholders,
} from './placeholderGuard';
import {
  garantirCamposObrigatorios,
  ehErroDeCamposObrigatorios,
} from './camposObrigatorios';
import { Document, Packer, Paragraph, TextRun, AlignmentType } from 'docx';

/**
 * Fonte única de verdade para qualquer exibição do contrato fora do
 * download em Word: tela de visualização (ContractViewer, SignatureLink)
 * e o PDF exportado.
 *
 * Em vez de manter um texto jurídico separado escrito à mão em JS
 * (que diverge do .docx real ao longo do tempo - foi o que causou o
 * bug do título/cláusulas diferentes), esta função pega o MESMO
 * template .docx que o botão "Word (.docx)" usa, processa os MESMOS
 * selos de assinatura e os MESMOS dados, e converte o resultado para
 * HTML com mammoth. Content-wise, é sempre idêntico ao Word.
 */
/**
 * Pega o template .docx real, processa selos de assinatura e dados do
 * contrato, e retorna o .docx final PREENCHIDO (buffer bruto) - sem
 * nenhuma conversão. É a base tanto do preview em HTML (mammoth) quanto
 * do PDF fiel (conversão externa via iLoveAPI, que preserva o layout
 * original do Word - fonte, espaçamento, indentação, tabelas), quanto
 * do próprio download em .docx (ver downloadDocxContract em
 * docxProcessor.ts) - um único caminho, sem depender de nenhum modelo
 * customizado que o usuário precisasse enviar à parte.
 */
/**
 * Localiza as assinaturas do corretor e do cliente de forma resiliente a diferentes
 * convenções de role ('usuario', 'vendedor', 'comprador', 'contratante', 'contratado' ou CPF/nome).
 */
export function resolvePartySignatures(contract: ContractData) {
  const isExcl = contract.tipo === 'exclusividade';
  const dadosCorretor = isExcl ? contract.comprador : contract.vendedor;
  const dadosCliente = isExcl ? contract.vendedor : contract.comprador;
  const roleCorretor: 'vendedor' | 'comprador' = isExcl ? 'comprador' : 'vendedor';
  const roleCliente: 'vendedor' | 'comprador' = isExcl ? 'vendedor' : 'comprador';

  const assinaturas = contract.assinaturas || [];
  const cleanCpfCorretor = (dadosCorretor?.cpfCnpj || '').replace(/\D/g, '');
  const nomeCorretor = (dadosCorretor?.nome || '').toLowerCase().trim();
  const cleanCpfCliente = (dadosCliente?.cpfCnpj || '').replace(/\D/g, '');
  const nomeCliente = (dadosCliente?.nome || '').toLowerCase().trim();

  // 1. Localizar assinatura do Corretor / Contratado
  let sigCorretor = assinaturas.find((a) => {
    if (a.role === roleCorretor) return true;
    if (a.role === 'usuario' || a.role === 'corretor' || a.role === 'contratado') return true;
    if (cleanCpfCorretor && (a.documentoSignatario || '').replace(/\D/g, '') === cleanCpfCorretor) return true;
    if (nomeCorretor && (a.nomeSignatario || '').toLowerCase().trim() === nomeCorretor) return true;
    return false;
  });

  // 2. Localizar assinatura do Cliente / Comprador / Contratante
  let sigCliente = assinaturas.find((a) => {
    if (a === sigCorretor) return false;
    if (a.role === roleCliente) return true;
    if (!isExcl && a.role === 'comprador') return true;
    if (isExcl && a.role === 'vendedor') return true;
    if (a.role === 'contratante' || a.role === 'cliente' || a.role === 'comprador_adicional') return true;
    if (cleanCpfCliente && (a.documentoSignatario || '').replace(/\D/g, '') === cleanCpfCliente) return true;
    if (nomeCliente && (a.nomeSignatario || '').toLowerCase().trim() === nomeCliente) return true;
    return false;
  });

  // 3. Fallback inteligente quando há assinaturas registradas
  if (!sigCorretor && assinaturas.length > 0 && !sigCliente) {
    sigCorretor = assinaturas[0];
  } else if (!sigCorretor && assinaturas.length > 1) {
    sigCorretor = assinaturas.find((a) => a !== sigCliente);
  }
  if (!sigCliente && assinaturas.length > 1) {
    sigCliente = assinaturas.find((a) => a !== sigCorretor);
  }

  return {
    dadosCorretor,
    dadosCliente,
    roleCorretor,
    roleCliente,
    sigCorretorAtual: sigCorretor,
    sigClienteAtual: sigCliente,
  };
}

/**
 * FALLBACK DE ENTREGA (correção 22/12/2026 — auditoria item 5):
 * quando o modelo .docx oficial não é encontrado no bucket (os 3
 * arquivos de LOCAÇÃO retornam 404), em vez de lançar erro e não
 * entregar documento nenhum, monta um .docx a partir do gerador
 * de texto embutido — o mesmo texto que o PDF client-side usa e
 * que a auditoria provou renderizar completo e correto. Se o
 * modelo oficial existir, o caminho principal segue preferido e
 * este fallback nunca roda. O documento gerado passa pelas
 * MESMAS travas (obrigatórios + placeholders) antes de sair.
 */
export async function buildDocxFromEmbeddedText(contract: ContractData): Promise<ArrayBuffer> {
  const legal = generateContractLegalText(contract);
  garantirTextoSemPlaceholders([
    legal.titulo,
    legal.preambulo,
    legal.foro,
    legal.dataLocal,
    ...legal.clausulas.map((c) => c.conteudo),
  ]);

  const paragrafoTexto = (texto: string, opts?: { bold?: boolean; center?: boolean; right?: boolean; size?: number }) =>
    new Paragraph({
      alignment: opts?.center
        ? AlignmentType.CENTER
        : opts?.right
          ? AlignmentType.RIGHT
          : AlignmentType.JUSTIFIED,
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: texto,
          bold: !!opts?.bold,
          size: opts?.size ?? 24,
          font: 'Times New Roman',
        }),
      ],
    });

  const filhos: Paragraph[] = [];
  filhos.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { after: 200 },
      children: [new TextRun({ text: `Ref: Contrato nº ${contract.numeroContrato}`, size: 20, font: 'Times New Roman', color: '555555' })],
    })
  );
  filhos.push(paragrafoTexto((legal.titulo || '').toUpperCase(), { bold: true, center: true, size: 26 }));
  for (const trecho of (legal.preambulo || '').split(/\n+/).filter((t) => t.trim())) {
    filhos.push(paragrafoTexto(trecho.trim()));
  }
  for (const clausula of legal.clausulas) {
    filhos.push(paragrafoTexto(`${clausula.numero} – ${clausula.titulo}`.toUpperCase(), { bold: true }));
    for (const trecho of (clausula.conteudo || '').split(/\n+/).filter((t) => t.trim())) {
      filhos.push(paragrafoTexto(trecho.trim()));
    }
  }
  if (legal.foro) filhos.push(paragrafoTexto(legal.foro));
  if (legal.dataLocal) filhos.push(paragrafoTexto(legal.dataLocal, { right: true, bold: true }));

  // Linhas de assinatura das duas partes (sem selos digitais —
  // no fluxo assinado, a página de manifesto de auditoria é
  // anexada ao PDF como nos demais contratos).
  const nomeA = contract.vendedor?.nome || '';
  const nomeB = contract.comprador?.nome || '';
  const linhaAssinatura = (nome: string) => [
    new Paragraph({ spacing: { before: 600 }, children: [new TextRun({ text: '________________________________________', size: 24, font: 'Times New Roman' })] }),
    new Paragraph({ children: [new TextRun({ text: nome, bold: true, size: 24, font: 'Times New Roman' })] }),
  ];
  if (nomeA) filhos.push(...linhaAssinatura(nomeA));
  if (nomeB) filhos.push(...linhaAssinatura(nomeB));
  filhos.push(new Paragraph({ spacing: { before: 600 }, children: [new TextRun({ text: 'TESTEMUNHAS:', bold: true, size: 24, font: 'Times New Roman' })] }));
  filhos.push(...linhaAssinatura(contract.testemunha1?.nome || ''));
  filhos.push(...linhaAssinatura(contract.testemunha2?.nome || ''));

  const doc = new Document({ sections: [{ children: filhos }] });
  const blob = await Packer.toBlob(doc);
  const buffer = await blob.arrayBuffer();
  await garantirDocxSemPlaceholders(buffer);
  return buffer;
}

export async function buildFilledDocx(contract: ContractData): Promise<ArrayBuffer> {
  // TRAVA DE OBRIGATÓRIOS (correção 22/12/2026 — item 8): campo
  // obrigatório vazio bloqueia a geração nomeando o campo, em
  // TODOS os canais que passam por aqui (prévia, PDF e Word) —
  // antes um CPF vazio, por exemplo, saía em branco no DOCX sem
  // ninguém perceber.
  garantirCamposObrigatorios(contract);

  const isExcl = contract.tipo === 'exclusividade';

  const {
    dadosCorretor,
    dadosCliente,
    sigCorretorAtual,
    sigClienteAtual,
  } = resolvePartySignatures(contract);

  // Modalidade por PESSOA, não por contrato: quem já tem uma assinatura
  // digital registrada é 'digital'; quem ainda não assinou é tratado como
  // 'manual' (pior caso - linha física + testemunhas), mesmo que o
  // contrato como um todo já tenha modalidadeAssinatura = 'digital' por
  // conta da assinatura da outra parte. Antes, as duas partes herdavam o
  // mesmo campo único do contrato, então assim que o corretor assinava
  // digital o cliente também virava "digital" - sumindo com a linha de
  // assinatura manual e as testemunhas do cliente que ainda não assinou.
  const usuarioModalidade: 'digital' | 'manual' = sigCorretorAtual ? 'digital' : 'manual';
  const compradorModalidade: 'digital' | 'manual' = sigClienteAtual ? 'digital' : 'manual';

  const estadoAssinatura = {
    usuarioAssinou: !!sigCorretorAtual,
    usuarioModalidade,
    compradorAssinou: !!sigClienteAtual,
    compradorModalidade,
    testemunhaprecisa: usuarioModalidade === 'manual' || compradorModalidade === 'manual',
  };

  const templateResolved = resolveTemplate(
    contract.tipo,
    'download_depois_assinar',
    estadoAssinatura,
    // Ver comentário em ContractViewer.tsx: varianteExclusividade nunca é
    // preenchido em lugar nenhum, então o default precisa ser 'sem_conjuge'
    // (não 'normal') até existir essa escolha na UI.
    isExcl ? (contract.varianteExclusividade || 'sem_conjuge') : undefined
  );

  const { sucesso, blob, erro } = await downloadTemplateWithCache(templateResolved.arquivo);
  if (!sucesso || !blob) {
    // Modelo oficial não encontrado no bucket (caso conhecido da
    // LOCAÇÃO: os 3 .docx retornam 404): cai pro gerador embutido
    // em vez de quebrar a entrega (correção 22/12/2026 — item 5).
    console.warn(
      `Template ${templateResolved.arquivo} não encontrado (${erro || 'sem detalhe'}). ` +
        'Gerando o documento pelo gerador embutido.'
    );
    return buildDocxFromEmbeddedText(contract);
  }

  let docxBuffer = await blob.arrayBuffer();

  // 0) Processar bloco de testemunhas ANTES de tudo: se o template mestre tiver
  // {{BLOCO_TESTEMUNHAS_INICIO}}...{{BLOCO_TESTEMUNHAS_FIM}}, mantém ou remove
  // esse trecho conforme estadoAssinatura.testemunhaprecisa (já calculado acima
  // a partir da modalidade real de cada parte). Precisa rodar antes da
  // substituição de tags porque os próprios marcadores são tags {{...}} - se
  // rodasse depois, a limpeza de tags desconhecidas já teria apagado só os
  // marcadores e deixado o conteúdo do bloco sempre visível.
  // Templates antigos sem esses marcadores não são afetados (função é no-op).
  docxBuffer = await processarBlocoTestemunhas(docxBuffer, estadoAssinatura.testemunhaprecisa);

  // 1) Processar selos de assinatura PRIMEIRO (mesma ordem do download real -
  // a substituição de dados abaixo apagaria qualquer {{TAG}} que não reconheça,
  // incluindo os selos).
  const tagsEncontradas = await findSignatureTags(docxBuffer);
  if (tagsEncontradas.length > 0) {
    const isLoc = contract.tipo === 'locacao';
    const usuarioInfo: PartySignatureInfo = {
      assinou: !!sigCorretorAtual,
      modalidade: usuarioModalidade,
      signature: sigCorretorAtual,
      nome: dadosCorretor?.nome || '',
      documento: dadosCorretor?.cpfCnpj || '',
      roleLabel: isExcl
        ? getTratamento('contratado', dadosCorretor?.genero)
        : isLoc
        ? getTratamento('locador', dadosCorretor?.genero)
        : getTratamento('vendedor', dadosCorretor?.genero),
    };
    const compradorInfo: PartySignatureInfo = {
      assinou: !!sigClienteAtual,
      modalidade: compradorModalidade,
      signature: sigClienteAtual,
      nome: dadosCliente?.nome || '',
      documento: dadosCliente?.cpfCnpj || '',
      roleLabel: isExcl
        ? getTratamento('contratante', dadosCliente?.genero)
        : isLoc
        ? getTratamento('locatario', dadosCliente?.genero)
        : getTratamento('comprador', dadosCliente?.genero),
    };

    const tagsConfig = mapTagsToConfig(tagsEncontradas, usuarioInfo, compradorInfo);
    docxBuffer = await processSignatureTags(docxBuffer, tagsConfig);
  }

  // 2) Substituir tags de DADOS do contrato (substituirTagsNoDocx já
  // bloqueia nomeando qualquer tag do modelo sem campo correspondente)
  const tagsContrato = generateContractTags(contract);
  const docxPreenchido = await substituirTagsNoDocx(docxBuffer, tagsContrato);

  // 3) TRAVA FINAL (regra do Rafael, 21/12/2026): relê o texto do .docx
  // pronto e bloqueia se sobrar QUALQUER {...} — pega o que a
  // substituição não alcança (selo de assinatura não processado, tag em
  // parte do arquivo fora da substituição, marcador de bloco etc.).
  // Nenhum contrato sai com placeholder cru ou faltando em silêncio.
  await garantirDocxSemPlaceholders(docxPreenchido);
  return docxPreenchido;
}

export async function renderContractDocumentHtml(contract: ContractData): Promise<string> {
  const docxFinal = await buildFilledDocx(contract);
  // Conversão simplificada, usada só para o preview em tela.
  const result = await mammoth.convertToHtml({ arrayBuffer: docxFinal });
  return result.value;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * Gera o PDF fiel ao template convertendo o .docx real (já preenchido)
 * através do serviço externo iLoveAPI, que preserva fonte, espaçamento,
 * indentação e layout de tabela - diferente da rota antiga
 * (mammoth -> HTML -> jsPDF), que descartava a maior parte da formatação.
 */
export async function renderContractDocumentPdf(contract: ContractData): Promise<Blob> {
  // 1) Tentativa primária: conversão via Edge Function (alta fidelidade Word) com retry para cold-start
  try {
    // Garante que a sessão do Supabase já terminou de "hidratar" (restaurar
    // do storage local) ANTES de chamar a Edge Function. Sem isso, um clique
    // logo após a página carregar podia sair sem token válido, a função
    // rejeitava na hora (401, quase instantâneo) e o código já caía pro
    // fallback local em seguida - dando a falsa impressão de que "não usou
    // a API", quando na verdade tentou e foi rejeitada rápido demais pra
    // perceber. Aguardar aqui elimina essa corrida.
    await supabase.auth.getSession();

    const docxFilled = await buildFilledDocx(contract);
    const temAssinaturaDigital = (contract.assinaturas?.length || 0) > 0;
    const docxFinal = temAssinaturaDigital
      ? await appendAuditManifestPage(docxFilled, contract)
      : docxFilled;
    const docxBase64 = arrayBufferToBase64(docxFinal);

    let lastError: any = null;
    // 2 tentativas (não 3): cada chamada já demora ~7-8s por natureza (o
    // serviço externo de conversão faz 5 passos sequenciais), então 3
    // tentativas em série podia esticar o tempo total de espera muito além
    // do razoável quando a primeira falhava. Pausa curta entre tentativas.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { data, error } = await supabase.functions.invoke('convert-docx-to-pdf', {
          body: { docxBase64, filename: 'contrato.docx' },
        });

        if (!error && data?.pdfBase64) {
          return base64ToBlob(data.pdfBase64, 'application/pdf');
        }

        lastError = error || data?.error;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 800));
        }
      } catch (invokeErr) {
        lastError = invokeErr;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }

    let detailedError = lastError?.message || lastError || 'Edge Function falhou após 2 tentativas';
    console.warn(
      'Edge Function convert-docx-to-pdf não respondeu a tempo:',
      detailedError,
      'Acionando gerador client-side jsPDF integrado...'
    );
  } catch (edgeErr) {
    // As TRAVAS (placeholders e campos obrigatórios) NÃO podem cair
    // no fallback: se o documento principal foi bloqueado por campo
    // sem preencher, gerar o PDF pelo gerador alternativo entregaria
    // um contrato por outro caminho e a regra (nenhum contrato sai
    // sem preencher o que é obrigatório) seria furada.
    if (ehErroDePlaceholders(edgeErr) || ehErroDeCamposObrigatorios(edgeErr)) {
      throw edgeErr;
    }
    console.warn(
      'Erro ao executar Edge Function convert-docx-to-pdf:',
      edgeErr,
      'Acionando gerador client-side jsPDF integrado...'
    );
  }

  // 2) Fallback garantido 100% offline/client-side: gera PDF completo com selos, cláusulas e auditoria via jsPDF
  return generateContractPdfBlob(contract);
}


/**
 * Extrai texto puro (sem HTML) do contrato renderizado - usado pelo
 * botão "Copiar" do ContractViewer.
 */
export async function renderContractDocumentPlainText(contract: ContractData): Promise<string> {
  const html = await renderContractDocumentHtml(contract);
  // Conversão simples: parágrafos/quebras de linha viram \n, resto some
  return html
    .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
