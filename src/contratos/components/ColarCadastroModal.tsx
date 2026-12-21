import React, { useRef, useState } from 'react';
import {
  X,
  ClipboardPaste,
  Camera,
  Mic,
  Square,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import type { ContractData } from '../types/contract';
import type { Empreendimento, Proprietario } from '../../types';
import { parseFicha, normalizarDadosChat } from '../../lib/cadastroTexto';
import { geminiService } from '../../geminiService';
import {
  analisarDivergenciaParcelas,
  buildContratoPrefillFromCadastro,
  sugerirEmpreendimentoDetalhado,
} from '../utils/vendaPrefill';
import { fetchAddressByCEP } from '../utils/validators';

// ============================================================
// CADASTRO COLADO (21/12/2026) — UM painel só, dois destinos
// (pedido do Rafael: "o mesmo painel onde eu colo seja lá na
// venda também, pra ficar só um padrão"):
//
// - modo "contrato" (módulo de Contratos): gerar CONTRATO sem
//   gerar venda — o resultado é só um PRÉ-PREENCHIMENTO do
//   formulário de contrato (buildContratoPrefillFromCadastro):
//   NENHUMA venda é criada, o lote NÃO é marcado no mapa e
//   nenhum contador muda.
// - modo "venda" (Nova Venda): o botão final é "Registrar
//   venda" e entrega os dados lidos pra Nova Venda registrar
//   pelo MESMO submit do formulário/Cadastro por Conversa
//   (preço salvo do lote, marcação do lote, confirmação de lote
//   já vendido e cópia do resumo — comportamento idêntico).
//
// - Texto colado: lido pelo parseFicha — o MESMO parser da
//   Nova Venda (src/lib/cadastroTexto.ts), sem duplicar lógica.
// - Foto: mesmo extrator do chat (geminiService.extractFromFiles
//   + normalizarDadosChat).
// - Áudio: mesma transcrição do chat (geminiService.
//   transcribeAudio); o texto transcrito cai na caixa e é lido
//   pelo parseFicha, como se tivesse sido colado/digitado.
// ============================================================

interface ColarCadastroModalProps {
  isOpen: boolean;
  onClose: () => void;
  developments: Empreendimento[];
  // Só o modo "contrato" usa (prefill do formulário de contrato).
  proprietarios?: Proprietario[];
  // "contrato" (padrão) = contrato avulso; "venda" = Nova Venda.
  modo?: 'contrato' | 'venda';
  onGerar?: (prefill: ContractData) => void;
  // Modo "venda": recebe os dados lidos (com o nome OFICIAL do
  // empreendimento já resolvido) e registra a venda. Retorna uma
  // mensagem de erro pra mostrar no painel (ex.: campo faltando)
  // ou null quando o registro foi disparado (aí o pai fecha).
  onRegistrarVenda?: (parsed: Record<string, any>) => string | null;
}

const brl = (v: any) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);

export const ColarCadastroModal: React.FC<ColarCadastroModalProps> = ({
  isOpen,
  onClose,
  developments,
  proprietarios,
  modo = 'contrato',
  onGerar,
  onRegistrarVenda,
}) => {
  const ehVenda = modo === 'venda';
  const [texto, setTexto] = useState('');
  const [parsed, setParsed] = useState<Record<string, any> | null>(null);
  // Empreendimento escolhido pelo usuário quando a sugestão é
  // ambígua (dois candidatos parecidos) — o sistema não decide
  // sozinho; a escolha dele é que vale no "Abrir formulário".
  const [devEscolhidoId, setDevEscolhidoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [processando, setProcessando] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  if (!isOpen) return null;

  const temAlgoUtil = (p: Record<string, any>) =>
    !!(p.nome || p.cpf || p.empreendimento || Number(p.valorTotal) > 0 || p.lote || p.quadra);

  const aplicarParsed = (p: Record<string, any>, origem: string) => {
    if (!temAlgoUtil(p)) {
      setParsed(null);
      setErro(
        `Não consegui identificar dados de cadastro ${origem}. Confira se está no formato do cadastro (NOME:, CPF:, EMPREENDIMENTO:, LOTE:, QUADRA:, VALOR TOTAL:...).`
      );
      return;
    }
    setErro(null);
    setDevEscolhidoId(null);
    setParsed(p);

    // Cadastro com CEP mas sem cidade/UF (o formato fixo não traz
    // esses campos): resolve pelo CEP (ViaCEP) pra prévia e pro
    // formulário do contrato já abrirem com cidade/UF do comprador
    // preenchidos (pedido do Rafael, 21/12/2026). CEP inválido ou
    // sem internet: silêncio — nada muda e nada trava.
    const cepDigitos = String(p.cep || '').replace(/\D/g, '');
    if (cepDigitos.length === 8 && (!p.cidade || !p.estado)) {
      fetchAddressByCEP(cepDigitos)
        .then((addr) => {
          if (!addr) return;
          setParsed((prev) => {
            if (!prev) return prev;
            if (String(prev.cep || '').replace(/\D/g, '') !== cepDigitos) return prev;
            return {
              ...prev,
              cidade: prev.cidade || addr.localidade || '',
              estado: prev.estado || addr.uf || '',
            };
          });
        })
        .catch(() => {});
    }
  };

  const lerTexto = () => {
    const t = texto.trim();
    if (!t) {
      setErro('Cole o texto do cadastro na caixa acima (ou envie uma foto/áudio).');
      return;
    }
    aplicarParsed(parseFicha(t), 'no texto colado');
  };

  const processarFotos = async (files: FileList | null) => {
    const lista = Array.from(files || []).slice(0, 2);
    if (fileRef.current) fileRef.current.value = '';
    if (!lista.length || processando) return;
    setProcessando('Lendo a foto...');
    setErro(null);
    try {
      const data = await geminiService.extractFromFiles(lista);
      aplicarParsed(normalizarDadosChat(data || {}), 'na foto');
    } catch (err: any) {
      setErro(`Não consegui ler a foto (${err?.message || 'erro na leitura'}). Você pode colar o texto do cadastro.`);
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
      // Mesmos tipos preferidos do Cadastro por Conversa.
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
        setProcessando('Transcrevendo o áudio...');
        setErro(null);
        try {
          const transcrito = (await geminiService.transcribeAudio(blob)).trim();
          setTexto(transcrito);
          aplicarParsed(parseFicha(transcrito), 'no áudio');
        } catch (err: any) {
          setErro(`Não consegui transcrever o áudio (${err?.message || 'serviço indisponível'}). Você pode colar o texto do cadastro.`);
        } finally {
          setProcessando(null);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setGravando(true);
    } catch {
      setErro('Não consegui acessar o microfone. Verifique a permissão do navegador ou cole o texto do cadastro.');
    }
  };

  // Sugestão detalhada do empreendimento: além do casamento,
  // traz a VIA (exato/contem/tokens/fuzzy/ambiguo) pra prévia
  // MOSTRAR quando o nome casou por semelhança ("identificado
  // como:") e os candidatos quando há empate (ele escolhe).
  const sugestaoEmp = parsed
    ? sugerirEmpreendimentoDetalhado(parsed.empreendimento, developments)
    : null;
  const devEscolhido =
    sugestaoEmp?.candidatos.find((d) => d.id === devEscolhidoId) || null;
  const devMatch = devEscolhido || sugestaoEmp?.match || null;

  const gerar = () => {
    if (!parsed) return;
    // Com empreendimento resolvido (sugerido ou escolhido por
    // ele), o destino recebe o nome OFICIAL cadastrado — o
    // casamento resolve exato, sem nova adivinhação.
    const parsedFinal =
      devMatch && devMatch.nome !== parsed.empreendimento
        ? { ...parsed, empreendimento: devMatch.nome }
        : parsed;
    if (ehVenda) {
      // Nova Venda: registra pelo submit que já existe. Se faltar
      // campo obrigatório, o pai devolve a mensagem e o painel
      // segue aberto mostrando o que falta; se disparou, o pai
      // fecha o painel (quem confirma é o fluxo da venda).
      const erroRegistro = onRegistrarVenda ? onRegistrarVenda(parsedFinal) : null;
      if (erroRegistro) setErro(erroRegistro);
      return;
    }
    if (onGerar) {
      onGerar(buildContratoPrefillFromCadastro(parsedFinal, developments, proprietarios || []));
    }
  };
  const divergencia = parsed ? analisarDivergenciaParcelas(parsed) : null;

  const linhas: [string, string][] = [];
  if (parsed) {
    const add = (rotulo: string, valor: any) => {
      if (valor !== undefined && valor !== null && String(valor).trim() !== '') {
        linhas.push([rotulo, String(valor)]);
      }
    };
    add('Nome', parsed.nome);
    add('RG', parsed.rg);
    add('CPF', parsed.cpf);
    add('Estado Civil', parsed.estadoCivil);
    add('Nascimento', parsed.nascimento);
    add('Endereço', parsed.endereco);
    add('Nº', parsed.numero);
    add('Bairro', parsed.bairro);
    add('CEP', parsed.cep);
    add('Cidade', parsed.cidade);
    add('Estado', parsed.estado);
    add('Telefone', parsed.telefone1);
    add('Telefone 2', parsed.telefone2);
    add('Quadra', parsed.quadra);
    add('Lote', parsed.lote);
    if (Number(parsed.valorTotal) > 0) add('Valor Total', brl(parsed.valorTotal));
    if (Number(parsed.entrada) > 0 || parsed.entrada === 0) add('Entrada', brl(parsed.entrada));
    if (Number(parsed.numeroParcelas) > 0) {
      add(
        'Parcelas',
        `${parsed.numeroParcelas}x de ${brl(parsed.valorParcela)}`
      );
    }
    add('Vencimento', parsed.dataVencimento || (parsed.diaVencimento ? `dia ${parsed.diaVencimento}` : ''));
    add('Vendedor', parsed.vendedor);
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <ClipboardPaste className="w-5 h-5 text-emerald-700" />
            <h2 className="font-bold text-slate-900">
              {ehVenda ? 'Venda por Cadastro Colado' : 'Contrato por Cadastro Colado'}
            </h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Fechar">
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        {ehVenda ? (
          <div className="px-5 py-3 bg-emerald-50 border-b border-emerald-100 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-emerald-900 font-medium">
              A venda <strong>será registrada</strong>: o lote é marcado como vendido no
              mapa, o preço salvo do lote é aplicado quando faltar valor e o resumo é
              copiado no formato do cadastro — igual ao Cadastro por Conversa.
            </p>
          </div>
        ) : (
          <div className="px-5 py-3 bg-amber-50 border-b border-amber-100 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-amber-900 font-medium">
              Contrato <strong>avulso</strong>: nenhuma venda será registrada, o lote{' '}
              <strong>não</strong> será marcado como vendido no mapa e nenhum contador muda.
              Os dados abrem no formulário pra você revisar e editar antes de gerar.
            </p>
          </div>
        )}

        <div className="px-5 py-4 overflow-y-auto space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
              Cole o cadastro do comprador
            </label>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={9}
              placeholder={
                'CADASTRO DO COMPRADOR\nNOME: ...\nRG: ...\nCPF: ...\nESTADO CIVIL: ...\nDATA DE ANIVERSÁRIO: ...\nENDEREÇO: ...\nNº: ...\nBAIRRO: ...\nCEP: ...\nCONTATO: ...\nLOTE: ...\nQUADRA: ...\nEMPREENDIMENTO: ...\nVALOR TOTAL: ...\nENTRADA: ...\nQUANTIDADE DE PARCELAS: ...\nDATA DE VENCIMENTO: ...\nVENDEDOR: ...'
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={lerTexto}
              disabled={!!processando}
              className="px-4 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer"
            >
              Ler cadastro
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={!!processando}
              className="px-4 h-11 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-sm font-bold transition-colors cursor-pointer flex items-center gap-2"
            >
              <Camera className="w-4 h-4" /> Foto do documento
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => processarFotos(e.target.files)}
            />
            <button
              type="button"
              onClick={alternarGravacao}
              disabled={!!processando}
              className={`px-4 h-11 rounded-xl border text-sm font-bold transition-colors cursor-pointer flex items-center gap-2 ${
                gravando
                  ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-700'
              }`}
            >
              {gravando ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {gravando ? 'Parar e transcrever' : 'Gravar áudio'}
            </button>
            {processando && (
              <span className="flex items-center gap-2 text-sm text-slate-500 font-medium">
                <Loader2 className="w-4 h-4 animate-spin" /> {processando}
              </span>
            )}
          </div>

          {erro && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700 font-medium">
              {erro}
            </div>
          )}

          {parsed && (linhas.length > 0 || parsed.empreendimento) && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span className="text-sm font-bold text-emerald-900">
                  {ehVenda
                    ? 'Dados identificados — confira e registre a venda:'
                    : 'Dados identificados — confira e abra o formulário:'}
                </span>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                {linhas.map(([rotulo, valor]) => (
                  <div key={rotulo} className="flex gap-2">
                    <dt className="font-bold text-slate-500 shrink-0">{rotulo}:</dt>
                    <dd className="text-slate-800 break-words min-w-0">{valor}</dd>
                  </div>
                ))}
              </dl>

              {/* Empreendimento: resolve pro CADASTRADO (com os dados
                  que o contrato puxa dele) ou sinaliza a falta de
                  casamento — nunca inventa (refino do Rafael). */}
              <div className="mt-3 pt-3 border-t border-emerald-200/70 text-sm">
                {!parsed.empreendimento ? (
                  <p className="text-slate-600">
                    <span className="font-bold text-slate-500">Empreendimento:</span>{' '}
                    não informado no cadastro — escolha no formulário.
                  </p>
                ) : sugestaoEmp?.via === 'ambiguo' ? (
                  <div className="rounded-lg bg-amber-100 border border-amber-300 px-3 py-2">
                    <p className="text-amber-900 font-medium flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        Encontrei <strong>mais de um</strong> empreendimento parecido com{' '}
                        <strong>"{parsed.empreendimento}"</strong> — toque no certo:
                      </span>
                    </p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {sugestaoEmp.candidatos.map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => setDevEscolhidoId(cand.id)}
                          className={`px-3 py-2 rounded-lg border text-sm font-bold transition-colors cursor-pointer ${
                            devEscolhidoId === cand.id
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-amber-400 text-amber-900 hover:bg-amber-50'
                          }`}
                        >
                          {cand.nome}
                          {cand.cidade ? ` — ${cand.cidade}${cand.estado ? `/${cand.estado}` : ''}` : ''}
                        </button>
                      ))}
                    </div>
                    {!devEscolhido && (
                      <p className="text-amber-900 text-xs mt-2 font-medium">
                        Sem escolher, nenhum dado de empreendimento é puxado — o nome
                        vai como texto pro formulário.
                      </p>
                    )}
                    {devEscolhido && (
                      <p className="text-emerald-800 text-xs mt-2 font-bold">
                        ✓ {devEscolhido.nome} selecionado — os dados dele serão puxados.
                      </p>
                    )}
                  </div>
                ) : devMatch ? (
                  <div className="space-y-0.5">
                    {sugestaoEmp?.via === 'fuzzy' ? (
                      <p className="text-slate-800">
                        <span className="font-bold text-slate-500">
                          Empreendimento identificado como:
                        </span>{' '}
                        <strong>{devMatch.nome}</strong>{' '}
                        <span className="text-emerald-700 font-bold">✓ cadastrado</span>
                        <span className="block text-slate-600 text-[13px] mt-0.5">
                          O nome do cadastro, "{parsed.empreendimento}", é parecido com
                          este cadastrado — confira; se não for ele, corrija no formulário.
                        </span>
                      </p>
                    ) : (
                      <p className="text-slate-800">
                        <span className="font-bold text-slate-500">Empreendimento:</span>{' '}
                        <strong>{devMatch.nome}</strong>{' '}
                        <span className="text-emerald-700 font-bold">✓ cadastrado</span>
                      </p>
                    )}
                    {(devMatch.cidade || devMatch.estado) && (
                      <p className="text-slate-600">
                        Cidade/UF do imóvel (do cadastro): {devMatch.cidade || '—'}
                        {devMatch.estado ? `/${devMatch.estado}` : ''}
                      </p>
                    )}
                    {(devMatch.endereco || devMatch.comunidade) && (
                      <p className="text-slate-600">
                        Localização (do cadastro): {devMatch.endereco || devMatch.comunidade}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg bg-amber-100 border border-amber-300 px-3 py-2 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <p className="text-amber-900 font-medium">
                      Empreendimento <strong>"{parsed.empreendimento}"</strong> NÃO foi
                      encontrado nos empreendimentos cadastrados. Nenhum dado foi puxado
                      dele — confira o nome e corrija no formulário.
                    </p>
                  </div>
                )}
              </div>

              {/* Divergência de parcelas da ficha: a conta tem que
                  aparecer pro usuário decidir — nada de ajustar em
                  silêncio (teste do Rafael, 21/12/2026). */}
              {divergencia && (
                <div className="mt-3 rounded-lg bg-amber-100 border border-amber-300 px-3 py-2 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="text-sm text-amber-900 font-medium">
                    A conta das parcelas <strong>não fecha</strong>: entrada de{' '}
                    {brl(divergencia.valorEntrada)} + {divergencia.numeroParcelas}× de{' '}
                    {brl(divergencia.valorParcela)} = {brl(divergencia.somaFicha)}, mas o
                    VALOR TOTAL da ficha é {brl(divergencia.valorTotal)} (diferença de{' '}
                    {brl(Math.abs(divergencia.diferenca))}
                    {divergencia.diferenca > 0 ? ' a mais' : ' a menos'}). Pela regra
                    (total = entrada + parcelas), a <strong>última parcela sai por{' '}
                    {brl(divergencia.ultimaParcelaAjustada)}</strong> na lista de parcelas.
                    Se preferir outro arranjo, ajuste o valor da parcela no formulário.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-11 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-bold transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          {ehVenda ? (
            <button
              type="button"
              onClick={gerar}
              disabled={!parsed}
              className="px-4 h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-sm font-bold transition-colors cursor-pointer flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" /> Registrar venda
            </button>
          ) : (
            <button
              type="button"
              onClick={gerar}
              disabled={!parsed}
              className="px-4 h-11 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-bold transition-colors cursor-pointer flex items-center gap-2"
            >
              <FileText className="w-4 h-4" /> Abrir formulário do contrato
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
