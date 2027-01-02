// Tela do Monitoramento (aprovada pelo Rafael em 25/12/2026): ranking,
// horários das reservas, precisa de você, mapa por corretor, mapas
// recebidos e grupos. Sem abas e sem botão "Marcar lote" (ordem dele,
// 30/12/2026): a seção abre direto no Painel e as Configurações do
// Monitoramento abrem pela engrenagem do topo da seção.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Filter, History, Loader2, Maximize2, Minimize2, RefreshCw, X } from "lucide-react";
import { buscaPorAviso, ouvirAvisos } from "../lib/avisosTela";
import { EVENTO_ATUALIZAR, type DetalheAtualizar } from "../lib/atualizarApp";
import { authFetch, getAuthToken } from "../lib/authFetch";
import { guardarCopia, pegarCopia, usuarioDoToken } from "../lib/copiaMonitoramento";
import { porNome } from "../lib/porNome";
import { baixarMapa, type FormaMapa } from "./baixarMapa";
import {
  FILTRO_INICIAL, PERIODOS, alternarItemDaSecao, aplicarDonosPendentes, type DonoPendente, alternarTodosDaSecao, bolaDoPonto, canceladasDoMapa, classificacaoDoMapa, contarPontos, diaDe, dividirSelecaoQuemVendeu, eventoDoLote, faixaDoPeriodo, horaDoEvento, noPeriodo, ordenarHorarios, pontoVisivelNoFiltro, pontosPorCorretor, pontosNoPeriodo, porQuadra, ranking, secaoTodaMarcada, statusDaBolinha,
  type CentralTela, type Filtro, type GrupoTela, type HorarioTela, type LoteTela, type Ordem, type PendenciaTela, type PontoCorretor, type StatusBolinha,
} from "./centralTela";
import { CampoPeriodo, PER_TUDO, nomeDoPeriodo, tituloDoDia, type Per } from "./CampoPeriodo";
import { ordenarBlocos } from "./ordemBlocos";
import { ConfigMonitoramento } from "./ConfigMonitoramento";
import { FolhaImportar } from "./FolhaImportar";
import { BarraCarregando, FolhaAtualizacaoMapa } from "./FolhaAtualizacaoMapa";
import { textoDaAtualizacao } from "./atualizacaoMapa";
import { IndicadorImportacao } from "./IndicadorImportacao";
import { MapaToque, pontosDoMapa, type Bola, type MapaToqueRef, type PontoMapa } from "./MapaToque";
import { type StatusBarraSelecao } from "../components/BarraSelecaoLotes";
import { HistoricoDoPainel, PainelSelecaoLotes, type EscolhaReserva } from "./PainelSelecaoLotes";
import { bloqueioDoReservar, contarSelecao, dadosDoLote, nomeNaBolinha } from "./painelSelecao";
import { montarHistoricoLote } from "./historicoLote";
import { configDoLink, useMapasReserva } from "../components/MapaReservas";
import { pontoCancelado, pontoComTipo, pontoReservado, situacaoDoLote, type TipoReserva } from "../../server/mapaReservas";
import { agruparPorQuadra, alternarSelecao, bloqueioParaVenda, dividirSelecaoParaVenda, grupoPrincipal, motivoBloqueioReserva, type BloqueioReserva, type BloqueioVenda } from "../lib/selecaoLotes";
import { COR_DO_DONO, corDeExibicaoDoCorretor } from "./coresCorretor";
import { quandoCurto } from "./marcarTexto";
import { Abas, BotaoFiltro, Cartao, Chave, EscolhaPeriodo, ListaEscolhas, MiniBola, Opcao, Pilula, Selecao, VerTodos } from "./pecasCentral";
import { relogioRegressivo } from "./resumoSimples";
import { consumirOrigemVolta, gravarOrigemVolta, type OrigemVolta } from "./origemVolta";
import { gravarUltimoMapa, pegarUltimoMapa } from "./ultimoMapa";

/** Reservar, trocar o tipo e cancelar levam a conta pronta da bolinha. */
export type OpcoesMarcar = { mudar?: (p: any, por: string, agora: string) => any; soPonto?: boolean };
export type Mandar = (rota: string, corpo: any) => Promise<void>;
const parteDaChave = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
type Conversa = { jid: string; mensagemId: string } | null;
/** Origem de retorno de uma abertura de conversa (origemVolta.ts):
 *  de qual área do painel a conversa foi aberta — é ela que faz o
 *  voltar da conversa retornar pra mesma área, aba e rolagem. */
type OrigemAbrir = { area: string; aba?: string };
type AbrirConversa = (c: Conversa, origem?: OrigemAbrir) => void;
/** Resultado estruturado da rota POST /monitoramento/reservar-grupo. */
type ResultadoPostagemReserva = {
  postado: boolean;
  motivo?: string;
  /** Veredito da conferência (rota reservar-grupo/verificar) quando
   *  a resposta do post se perdeu: "postado" (está no grupo),
   *  "nao_postado" (conferido: não saiu) ou "incerto" (não deu pra
   *  confirmar — a tela NÃO declara falha nesse caso). */
  verificado?: "postado" | "nao_postado" | "incerto";
  grupos: string[];
  /** jaPostado: o servidor reconheceu a repetição da MESMA reserva
   *  e devolveu o post que já estava no grupo, sem postar de novo
   *  (idempotência da rota, bug da mensagem duplicada de 29/12). */
  envios: { grupo: string; jid: string; ok: boolean; erro?: string; jaPostado?: boolean }[];
};

export function CentralMonitoramento({ developments, onAbrirWhatsapp, onCadastrarVenda, onMarcarStatusLotes }: {
  developments: any[];
  onAbrirWhatsapp?: () => void;
  /** Iniciar venda da seleção: quadra principal + os lotes dela;
   *  as outras quadras vão em `extras` (lotes adicionais da Nova
   *  Venda) — correção 29/12/2026, igual ao Ver Mapa. */
  onCadastrarVenda?: (devId: string, quadra: string, lotes: string[], extras?: { quadra: string; lotes: string }[]) => void;
  /** Opções da seleção múltipla no mapa: grava o status no cadastro
   *  pelo maquinário de sempre (quem chama é o App). */
  onMarcarStatusLotes?: (devId: string, lotes: { quadra: string; lote: string }[], status: StatusBarraSelecao, opcoes?: OpcoesMarcar) => Promise<void>;
}) {
  const usuario = usuarioDoToken(getAuthToken());
  // O que veio do servidor; `d` é isso com as escolhas de vendedor
  // que ainda estão sendo gravadas por cima (31/12/2026).
  const [doServidor, setD] = useState<CentralTela | null>(() => pegarCopia<CentralTela>(usuario));
  const [donos, setDonos] = useState<EnvioDono[]>([]);
  const d = useMemo(() => (doServidor && donos.length ? { ...doServidor, lotes: aplicarDonosPendentes(doServidor.lotes, donos.filter((x) => !x.erro).flatMap((x) => x.lotes)) } : doServidor), [doServidor, donos]);
  // Mostrando a última tela guardada, até o servidor responder.
  const [antiga, setAntiga] = useState(!!d);
  useEffect(() => { if (doServidor) guardarCopia(usuario, doServidor); }, [doServidor, usuario]);
  const [erro, setErro] = useState("");
  // Sem abas (30/12/2026): a seção abre no Painel; a Configuração
  // do Monitoramento é uma vista que a engrenagem abre e o botão
  // "Voltar ao painel" dela fecha.
  const [configAberta, setConfigAberta] = useState(false);
  const ocupado = useRef(0), mostrado = useRef(0);
  // Gravados antes de a leitura começar: a leitura já traz a escolha.
  const gravados = useRef(new Set<number>()), filaDonos = useRef<Promise<unknown>>(Promise.resolve()), nDono = useRef(0);

  // O que chegou nos grupos depois da última carga.
  const [novidade, setNovidade] = useState<{ marcacao: boolean; mapas: string[] }>({ marcacao: false, mapas: [] });
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    const vez = ++ocupado.current, prontos = new Set(gravados.current);
    try {
      const resp = await authFetch("/api/monitoramento/central");
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok || !j?.ok) throw new Error(j?.error || `Erro ${resp.status}`);
      if (vez > mostrado.current) { mostrado.current = vez; setD(j as CentralTela); if (prontos.size) { prontos.forEach((n) => gravados.current.delete(n)); setDonos((l) => l.filter((x) => !prontos.has(x.n))); } setAntiga(false); setErro(""); setNovidade({ marcacao: false, mapas: [] }); }
    } catch (e: any) {
      if (vez === ocupado.current) setErro(e?.message || "Não consegui carregar.");
    } finally {
      if (vez === ocupado.current) setCarregando(false);
    }
  }, []);
  useEffect(() => {
    void carregar();
    // Não recarrega mais sozinho de minuto em minuto (01/01/2027): cada
    // carga relia todos os mapas. Carrega ao abrir, quando ele toca em
    // atualizar e quando um mapa é lido no horário ou na automática. Nos
    // outros casos o servidor avisa e a tela só diz que tem novidade.
    const [pedir, parar] = buscaPorAviso(() => void carregar());
    const sairAvisos = ouvirAvisos((t, emp) => {
      if (t === "mapa_lido") pedir();
      else if (t === "marcacao") setNovidade((n) => ({ ...n, marcacao: true }));
      else if (t === "mapa" && emp) setNovidade((n) => (n.mapas.includes(emp) ? n : { ...n, mapas: [...n.mapas, emp] }));
    });
    // Voltar depois de 10 minutos fora conta como abrir de novo.
    let saiuEm = 0;
    const voltar = () => {
      if (document.visibilityState !== "visible") { saiuEm = Date.now(); return; }
      if (saiuEm && Date.now() - saiuEm > 10 * 60_000) void carregar();
      saiuEm = 0;
    };
    document.addEventListener("visibilitychange", voltar);
    const puxou = (e: Event) => (e as CustomEvent<DetalheAtualizar>).detail?.esperar(carregar());
    window.addEventListener(EVENTO_ATUALIZAR, puxou);
    return () => { parar(); sairAvisos(); document.removeEventListener("visibilitychange", voltar); window.removeEventListener(EVENTO_ATUALIZAR, puxou); };
  }, [carregar]);

  const mandar: Mandar = useCallback(async (rota, corpo) => {
    const resp = await authFetch(`/api/monitoramento/${rota}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok || j?.ok === false || j?.persistido === false) throw new Error(j?.error || "Não consegui salvar.");
    await carregar();
  }, [carregar]);

  // QUEM VENDEU SEM TRAVAR (31/12/2026): antes a folha ficava presa em
  // "Salvando…" até o Monitoramento inteiro recarregar. Agora a bolinha
  // muda na hora e a gravação vai por trás, uma de cada vez e na ordem
  // (o servidor lê e regrava a lista de decisões: duas juntas se
  // apagariam). Falhou: a bolinha volta e o aviso oferece tentar de novo.
  const enviarDono = useCallback((e: EnvioDono): Promise<void> => {
    setDonos((l) => [...l.filter((x) => x.n !== e.n), { ...e, erro: "" }]);
    const vai = filaDonos.current.then(async () => {
      try {
        const resp = await authFetch("/api/monitoramento/central/decidir", { method: "POST", body: JSON.stringify(e.corpo), keepalive: true, signal: AbortSignal.timeout(40_000) });
        const j = await resp.json().catch(() => ({}));
        if (!resp.ok || j?.ok === false || j?.persistido === false) throw new Error(j?.error || "Não consegui salvar.");
        gravados.current.add(e.n);
        void carregar();
      } catch (x: any) {
        const erro = /Timeout|Abort|Failed to fetch|Load failed|NetworkError/i.test(`${x?.name} ${x?.message}`) ? "A internet falhou." : x?.message || "Não consegui salvar.";
        setDonos((l) => l.map((y) => (y.n === e.n ? { ...y, erro } : y)));
        throw new Error(erro);
      }
    });
    filaDonos.current = vai.catch(() => undefined);
    return vai;
  }, [carregar]);
  const atribuir: Atribuir = useCallback((lotes, corpo) => {
    // Escolha nova no mesmo lote vence a falha antiga: o "Tentar de novo"
    // não pode trazer de volta o corretor anterior.
    const novos = new Set(lotes.map((l) => `${l.emp}|${l.k}`));
    setDonos((l) => l.flatMap((x) => {
      if (!x.erro) return [x];
      const ls = x.lotes.filter((y) => !novos.has(`${y.emp}|${y.k}`));
      return ls.length ? [{ ...x, lotes: ls, corpo: { ...x.corpo, ids: ls.map((y) => `dono:${y.emp}|${y.k}`) } }] : [];
    }));
    return enviarDono({ n: ++nDono.current, lotes, corpo: { ...corpo, ids: lotes.map((l) => `dono:${l.emp}|${l.k}`), r: lotes[0]?.r ?? "" }, erro: "" });
  }, [enviarDono]);

  // Reservar pelo Monitoramento: o passo (b) do fluxo, que só roda
  // com a caixinha "Enviar no grupo" marcada — posta a marcação
  // (com a palavra "Vendido", regra dele) no(s) grupo(s) do
  // empreendimento pela rota do servidor (que reaproveita o canal
  // do Reservar automático e persiste a mensagem, pra marcação
  // voltar pelo feed e fundir com a reserva). Refinamento dele de
  // 29/12/2026 10:36: a ordem da madrugada desligou TODA postagem
  // automática (segue proibida — a reserva automática do site não
  // posta nunca); esta caixinha é a ÚNICA postagem que existe, e é
  // ato manual dele, marcado a cada reserva.
  // Devolve o resultado estruturado pra tela distinguir postado de
  // falha parcial; erro de rede/HTTP vira exceção.
  //
  // FALSO FRACASSO (bug dele, 31/12/2026 16:22): a reserva de
  // Q46 L1–6 POSTOU no grupo, mas a resposta desta chamada se
  // perdeu no 4G (o fetch morreu com "Load failed") e a tela
  // mostrou "a mensagem do grupo falhou" — mentira que convida a
  // duplicar no "Tentar postar de novo". Regra nova: se a
  // RESPOSTA se perde (fetch rejeita, sem resposta do servidor),
  // NINGUÉM declara falha sem verificar — a rota
  // reservar-grupo/verificar confere a mensagem no grupo e o
  // registro da postagem, com algumas tentativas (o feed e o
  // assento podem demorar segundos). Erro que VEIO numa resposta
  // do servidor (400/404/503 com o motivo) é veredito de verdade
  // e segue como exceção, sem verificar.
  const verificarPostagemReserva = useCallback(async (devId: string, lotes: { quadra: string; lote: string }[], soJids?: string[]): Promise<ResultadoPostagemReserva | null> => {
    const corpo = JSON.stringify({ empreendimentoId: devId, lotes, ...(soJids?.length ? { soJids } : {}) });
    let ultimo: ResultadoPostagemReserva | null = null;
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      if (tentativa > 0) await new Promise((r) => setTimeout(r, 3000));
      try {
        const resp = await authFetch("/api/monitoramento/reservar-grupo/verificar", { method: "POST", headers: { "Content-Type": "application/json" }, body: corpo });
        const j = await resp.json().catch(() => ({}));
        if (!resp.ok) continue;
        ultimo = j as ResultadoPostagemReserva;
        // "incerto" = outra chamada ainda pode estar postando:
        // espera e confere de novo; os demais vereditos fecham.
        if (ultimo.verificado !== "incerto") break;
      } catch { /* rede ainda caída: tenta de novo até acabar */ }
    }
    return ultimo;
  }, []);

  const postarReservaNoGrupo = useCallback(async (devId: string, lotes: { quadra: string; lote: string }[], soJids?: string[]): Promise<ResultadoPostagemReserva> => {
    let erroDoServidor: Error | null = null;
    try {
      const resp = await authFetch("/api/monitoramento/reservar-grupo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empreendimentoId: devId, lotes, ...(soJids?.length ? { soJids } : {}) }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) { erroDoServidor = new Error(j?.error || "Não consegui postar no grupo."); throw erroDoServidor; }
      void carregar();
      return j as ResultadoPostagemReserva;
    } catch (e) {
      if (erroDoServidor) throw erroDoServidor;
      // Sem resposta do servidor: a postagem pode ter saído (foi
      // o que aconteceu em 31/12) ou não — verificar antes de
      // declarar qualquer coisa.
      const v = await verificarPostagemReserva(devId, lotes, soJids);
      if (v?.verificado === "postado") {
        void carregar();
        return { postado: true, verificado: "postado", grupos: v.grupos, envios: v.envios };
      }
      if (v && v.verificado === "nao_postado") throw e;
      // Nem a verificação respondeu (ou segue incerto): a tela
      // mostra o cartão de NÃO CONFIRMADO — nunca o de falhou —
      // e o "tentar de novo" é seguro (a rota confere antes e
      // não posta a segunda vez).
      return { postado: false, motivo: "inconfirmado", verificado: "incerto", grupos: v?.grupos || [], envios: [] };
    }
  }, [carregar, verificarPostagemReserva]);

  // A aba WhatsApp lê "rumo_wa_abrir", abre a conversa e destaca a mensagem.
  // Com origem (área de reservas e demais listas do painel), grava
  // também a MEMÓRIA DE ORIGEM: o voltar da conversa retorna pra
  // esta tela, na mesma aba do cartão e na mesma rolagem.
  const abrirConversa = useCallback<AbrirConversa>((c, origem) => {
    if (!c) return;
    try { sessionStorage.setItem("rumo_wa_abrir", JSON.stringify(c)); } catch { /* abre sem destacar */ }
    if (origem) gravarOrigemVolta({ ...origem, jid: c.jid, rolagem: window.scrollY, em: Date.now() });
    onAbrirWhatsapp?.();
  }, [onAbrirWhatsapp]);

  // MEMÓRIA DE ORIGEM (28/12/2026): voltando de uma conversa aberta
  // daqui, o painel reabre na mesma área — consome a origem (uso
  // único) na montagem e devolve a rolagem salva; a aba do cartão
  // Horários entra pelo abaInicial, abaixo.
  const [origemVolta] = useState<OrigemVolta | null>(() => consumirOrigemVolta());
  useEffect(() => {
    if (!origemVolta?.rolagem) return;
    const alvo = origemVolta.rolagem;
    const t1 = setTimeout(() => window.scrollTo(0, alvo), 80);
    const t2 = setTimeout(() => window.scrollTo(0, alvo), 450);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [origemVolta]);

  // Engrenagem da página (ordem dele, 29/12/2026): estando no
  // Monitoramento, a engrenagem do topo abre as configurações
  // DESTA seção — o App dispara "monitoramento-config" em vez de ir
  // pras Configurações gerais do Rumo. Desde 30/12/2026 é o ÚNICO
  // caminho pra Configuração daqui (as abas saíram); nas outras
  // seções, nada muda.
  useEffect(() => {
    const abrir = () => setConfigAberta(true);
    window.addEventListener("monitoramento-config", abrir);
    return () => window.removeEventListener("monitoramento-config", abrir);
  }, []);

  if (!d) return <p className="text-sm font-semibold text-slate-500 py-10 text-center">{erro || "Carregando…"}</p>;
  // Blocos do Painel na ordem que ELE salvou no servidor
  // (d.ordemBlocos, por usuário); sem ordem salva, a de sempre
  // (ordenarBlocos junta com a padrão). Só a ORDEM muda: cada
  // bloco mantém conteúdo, comportamento e as condições de sempre
  // (Vencendo/Precisa de você só do admin e só quando têm o que
  // mostrar — eles mesmos devolvem null quando não há nada).
  const blocos: Record<string, React.ReactNode> = {
    vencendo: d.admin ? <Vencendo d={d} abrir={abrirConversa} /> : null,
    ranking: <Ranking d={d} carregando={carregando} onAtualizar={() => void carregar()} />,
    horarios: <Horarios d={d} abrir={abrirConversa} aoZerar={carregar} abaInicial={origemVolta?.area === "horarios" ? origemVolta.aba : undefined} />,
    precisa: d.admin ? <Precisa d={d} mandar={mandar} abrir={abrirConversa} /> : null,
    mapa: <MapaCorretor d={d} developments={developments} atribuir={atribuir} usuario={usuario} onCadastrarVenda={onCadastrarVenda} onRecarregar={() => void carregar()} mapasNovos={novidade.mapas}
      onMarcarStatusLotes={onMarcarStatusLotes ? async (devId, lotes, status, opcoes) => { await onMarcarStatusLotes(devId, lotes, status, opcoes); void carregar(); } : undefined}
      onPostarReserva={postarReservaNoGrupo} />,
    mapas: <Mapas d={d} aoErrar={setErro} />,
    grupos: <Grupos d={d} mandar={mandar} abrir={abrirConversa} />,
  };
  const falhou = donos.filter((x) => x.erro);
  return (
    <div className="space-y-3">
      {falhou.length > 0 && (
        <div role="alert" className="fixed inset-x-3 z-[100001] rounded-2xl border border-red-300 bg-white p-3 shadow-xl" style={{ top: "calc(0.75rem + env(safe-area-inset-top, 0px))" }}>
          <p className="text-sm font-bold text-red-700">Não gravei quem vendeu{falhou.length > 1 ? ` em ${falhou.length} vezes` : ""}: {falhou.flatMap((x) => x.lotes.map((l) => `Q${l.q} L${l.l}`)).slice(0, 6).join(", ")}{falhou.flatMap((x) => x.lotes).length > 6 ? ` e mais ${falhou.flatMap((x) => x.lotes).length - 6}` : ""}.</p>
          <p className="text-[13px] text-slate-600">{falhou[0].erro} {falhou.flatMap((x) => x.lotes).length > 1 ? "As bolinhas voltaram" : "A bolinha voltou"} como antes.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setDonos((l) => l.filter((x) => !x.erro))} className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900">Deixar assim</button>
            <button type="button" onClick={() => falhou.forEach((x) => void enviarDono(x).catch(() => undefined))} className="flex-1 min-h-[44px] rounded-xl bg-[#1f3010] text-sm font-bold text-white">Tentar de novo</button>
          </div>
        </div>
      )}
      {antiga && <p role="status" className="text-center text-xs text-slate-600">{erro ? "Não consegui atualizar." : "Atualizando…"} Dados de {quandoCurto(d.agora)}.</p>}
      {novidade.marcacao && !configAberta && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2">
          <p className="min-w-0 flex-1 text-sm font-semibold text-amber-900">Tem marcação nova nos grupos.</p>
          <button type="button" disabled={carregando} onClick={() => void carregar()} className="shrink-0 min-h-[44px] rounded-xl border border-amber-400 bg-white px-4 text-sm font-bold text-amber-900 disabled:opacity-60">{carregando ? "Atualizando…" : "Atualizar"}</button>
        </div>
      )}
      {erro && !antiga && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
      {configAberta && d.admin ? (
        <>
          <button type="button" onClick={() => setConfigAberta(false)} className="min-h-[44px] px-2 -ml-2 text-left text-sm font-bold text-slate-600 active:opacity-70">← Voltar ao painel</button>
          <ConfigMonitoramento d={d} mandar={mandar} onImportar={() => void carregar()} />
        </>
      ) : (
        ordenarBlocos(d.ordemBlocos).map((id) => (
          <React.Fragment key={id}>{blocos[id]}</React.Fragment>
        ))
      )}
    </div>
  );
}

interface EnvioDono { n: number; lotes: DonoPendente[]; corpo: Record<string, unknown>; erro: string }
/** Resolve quando o servidor gravou (não espera a tela recarregar). */
type Atribuir = (lotes: DonoPendente[], corpo: { titulo: string; mapa: string; rotulo: string; dono?: string }) => Promise<void>;
const nomeMapaDe = (d: CentralTela, id: string) => d.empreendimentos.find((e) => e.id === id)?.nome || "";
const semEtapa = (n: string) => n.replace(/,\s*\d+ª etapa$/, "");
const nomeC = (d: CentralTela, id: string) => d.corretores.find((c) => c.id === id)?.nome || "Sem nome";
function useAgora(ms: number) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

// ── Aviso antes de vencer (só na tela dele) ─────────────────────
function Vencendo({ d, abrir }: { d: CentralTela; abrir: AbrirConversa }) {
  const agora = useAgora(20_000);
  const meus = new Set(d.corretores.filter((c) => c.dono).map((c) => c.id));
  const perto = d.horarios.filter((h) => h.s === "contando" && meus.has(h.c) && +new Date(h.fim) > agora && +new Date(h.fim) - agora <= d.avisoMin * 60_000);
  if (!perto.length) return null;
  return (
    <section role="status" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2">
      {perto.map((h) => (
        <button key={h.id} type="button" onClick={() => abrir(h.msg ? { jid: h.grupo, mensagemId: h.msg } : null, { area: "vencendo" })} className="w-full min-h-[40px] text-left text-sm font-semibold text-amber-900">
          Sua reserva Q{h.q}, LT{h.l}, {semEtapa(nomeMapaDe(d, h.emp))}, vence em {Math.max(1, Math.ceil((+new Date(h.fim) - agora) / 60_000))} min.
        </button>
      ))}
    </section>
  );
}

// ── Ranking ─────────────────────────────────────────────────────
function Ranking({ d, carregando, onAtualizar }: { d: CentralTela; carregando: boolean; onAtualizar: () => void }) {
  const [f, setF] = useState<Filtro>(FILTRO_INICIAL);
  const [aberto, setAberto] = useState("");
  const [vendo, setVendo] = useState("");
  // Folha de filtros (02/01/2027): os 4 filtros moram na folha,
  // editados num rascunho — Aplicar confirma, fechar sem aplicar
  // descarta. Com a folha aberta, a página de trás fica travada.
  const [folha, setFolha] = useState(false);
  const [rasc, setRasc] = useState<Filtro>(FILTRO_INICIAL);
  useEffect(() => {
    if (!folha) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = antes; };
  }, [folha]);
  const agora = +new Date(d.agora);
  const linhas = useMemo(() => ranking(d, f, agora), [d, f, agora]);
  const vendidosDe = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of d.lotes) if (l.s === "vendido") m[l.emp] = (m[l.emp] || 0) + 1;
    return m;
  }, [d.lotes]);
  const mapas = d.empreendimentos.filter((e) => d.lotes.some((l) => l.emp === e.id)).sort((a, b) => (vendidosDe[b.id] || 0) - (vendidosDe[a.id] || 0));
  const rot = (l: string[], nome: (x: string) => string, s: string) => (!l.length ? "Todos" : l.length === 1 ? nome(l[0]) : `${l.length} ${s}`);
  const br = (x: string) => (x ? `${x.slice(8)}/${x.slice(5, 7)}` : "…");
  const botoesDe = (fx: Filtro): [string, string, string, boolean][] => [
    ["mapas", "Mapas", rot(fx.mapas, (x) => nomeMapaDe(d, x), "mapas"), fx.mapas.length > 0],
    ["periodo", "Período", fx.periodo === "Personalizado" ? `${br(fx.de)} a ${br(fx.ate)}` : fx.periodo, fx.periodo !== "Tudo"],
    ["corretores", "Corretores", rot(fx.corretores, (x) => nomeC(d, x), "corretores"), fx.corretores.length > 0],
    ["grupos", "Grupos", rot(fx.grupos, (x) => d.grupos.find((g) => g.jid === x)?.nome || "", "grupos"), fx.grupos.length > 0],
  ];
  const botoes = botoesDe(f);
  const botoesRasc = botoesDe(rasc);
  const ativos = botoes.filter((b) => b[3]).length;
  const opcoes = aberto === "mapas" ? mapas.map((e) => ({ v: e.id, t: e.nome, n: vendidosDe[e.id] || 0 }))
    : aberto === "corretores" ? d.corretores.map((c) => ({ v: c.id, t: c.nome, cor: c.cor }))
    : d.grupos.map((g) => ({ v: g.jid, t: g.nome }));
  const lotesPorMapa = (t: string, ls: LoteTela[], classe = "text-slate-900") => {
    if (!ls.length) return null;
    const m = new Map<string, LoteTela[]>();
    for (const l of ls) m.set(l.emp, [...(m.get(l.emp) || []), l]);
    return (
      <div className="mt-2">
        <p className={`text-xs font-bold ${classe}`}>{t}</p>
        {[...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([e, l]) => (
          <p key={e} className="text-[13px] text-slate-700 leading-relaxed"><b>{nomeMapaDe(d, e) || "Outro mapa"} · {l.length}</b>: {porQuadra(l).map(([q, x]) => `${q} lt ${x}`).join("; ")}</p>
        ))}
      </div>
    );
  };
  return (
    <Cartao chave="ranking" titulo={<>Ranking <span className="font-medium text-slate-500">· vendidos</span></>}
      resumo={linhas[0]?.total ? `1º ${linhas[0].c.nome}, ${linhas[0].total} ${linhas[0].total > 1 ? "vendidos" : "vendido"}${f.periodo === "Tudo" ? "" : ` (${botoes[1][2].toLowerCase()})`}` : "Nenhum vendido"}>
      <div className="mb-2 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-xs text-slate-500">Atualizado {quandoCurto(d.agora)}</p>
        <button type="button" disabled={carregando} onClick={onAtualizar} aria-label="Atualizar ranking" className="shrink-0 w-[44px] h-[44px] rounded-xl border border-slate-300 bg-white flex items-center justify-center disabled:opacity-60">
          <RefreshCw size={17} aria-hidden="true" className={`text-[#4d7c2a] ${carregando ? "animate-spin" : ""}`} />
        </button>
        <button type="button" onClick={() => { setRasc(f); setAberto(""); setFolha(true); }} className="shrink-0 min-h-[44px] rounded-xl bg-[#223d14] px-3.5 flex items-center gap-2 text-sm font-bold text-white">
          <Filter size={16} aria-hidden="true" />Filtros
          {ativos > 0 && <span className="rounded-full bg-[#e8b93c] px-1.5 text-[11px] font-extrabold text-[#223d14]">{ativos}</span>}
        </button>
      </div>
      {carregando && <BarraCarregando passos={["Lendo as marcações dos grupos…", "Conferindo as vendas…", "Montando o ranking…"]} />}
      <p className="text-xs text-slate-500">Mostrando: Mapas <b className="text-slate-700">{botoes[0][2]}</b> · Período <b className="text-slate-700">{botoes[1][2]}</b> · Corretores <b className="text-slate-700">{botoes[2][2]}</b> · Grupos <b className="text-slate-700">{botoes[3][2]}</b></p>
      <ol className="mt-2 divide-y divide-slate-100">
        {linhas.map((x, i) => (
          <li key={x.c.id}>
            <button type="button" aria-expanded={vendo === x.c.id} onClick={() => setVendo(vendo === x.c.id ? "" : x.c.id)} className="w-full py-2.5 flex items-center gap-2.5 text-left">
              <span className="w-6 text-sm font-semibold text-slate-500">{x.total ? `${i + 1}º` : "–"}</span>
              <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" style={{ background: x.c.cor }} />
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-bold text-slate-900 truncate">{x.c.nome}</span>
                <span className="block text-xs text-slate-500">
                  {x.possiveis.length > 0 && `${x.possiveis.length} ${x.possiveis.length > 1 ? "possíveis" : "possível"}`}
                  {x.possiveis.length > 0 && x.perdeu.length > 0 && " · "}
                  {x.perdeu.length > 0 && <span className="text-red-700">perdeu {x.perdeu.length}</span>}
                  {!x.possiveis.length && !x.perdeu.length && "Toque para ver os lotes"}
                </span>
              </span>
              <span className="text-xl font-extrabold text-slate-900 tabular-nums">{x.total}</span>
            </button>
            {vendo === x.c.id && (
              <div className="pb-3 pl-8">
                {lotesPorMapa("Vendidos", x.vendidos)}
                {lotesPorMapa("Possível venda", x.possiveis)}
                {lotesPorMapa("Venceu e não saiu no mapa", x.perdeu, "text-red-700")}
              </div>
            )}
          </li>
        ))}
      </ol>
      {!linhas.length && <p className="text-sm text-slate-500 py-3">Nada nesse filtro.</p>}
      {folha && (
        <div className="fixed inset-0 z-[99999]">
          <div className="absolute inset-0 bg-slate-900/45" onClick={() => setFolha(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[84dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-white px-4 pt-4 shadow-[0_-6px_18px_rgba(15,23,42,0.18)]" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom, 0px))" }}>
            <div className="mb-3 flex items-center gap-2">
              <p className="flex-1 text-base font-extrabold text-slate-900">Filtros do ranking</p>
              <button type="button" aria-label="Fechar" onClick={() => setFolha(false)} className="w-[40px] h-[40px] shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-700"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {botoesRasc.map(([k, t, v, a]) => <BotaoFiltro key={k} nome={t} valor={v} aberto={aberto === k} ativo={a} onClick={() => setAberto(aberto === k ? "" : k)} />)}
            </div>
            {aberto === "periodo" && <EscolhaPeriodo periodos={PERIODOS} valor={rasc.periodo} de={rasc.de} ate={rasc.ate} onMudar={(p) => setRasc({ ...rasc, ...p })} />}
            {aberto && aberto !== "periodo" && <ListaEscolhas opcoes={opcoes} escolhidos={(rasc as any)[aberto]} onMudar={(v) => setRasc({ ...rasc, [aberto]: v })} onPronto={() => setAberto("")} />}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => { setF(FILTRO_INICIAL); setFolha(false); }} className="flex-1 min-h-[48px] rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900">Limpar</button>
              <button type="button" onClick={() => { setF(rasc); setFolha(false); }} className="flex-[2] min-h-[48px] rounded-xl bg-[#223d14] text-sm font-extrabold text-white">Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </Cartao>
  );
}

// ── Horários das reservas ───────────────────────────────────────
const SITUACAO: Record<HorarioTela["s"], [string, string]> = {
  contando: ["Contando", "text-amber-700"], vendido: ["Vendido", "text-red-700"], possivel: ["Possível venda", "text-violet-700"],
  vencida: ["Vencida", "text-slate-600"], outro: ["Ficou com outro", "text-slate-600"],
};
function Relogio({ fim, aviso }: { fim: string; aviso: number }) {
  const agora = useAgora(1000);
  const perto = +new Date(fim) - agora <= aviso * 60_000;
  return <span role="timer" aria-label={`Vale até ${quandoCurto(fim)}`} className={`shrink-0 text-[13px] font-bold tabular-nums ${perto ? "text-red-700" : "text-amber-700"}`}>{relogioRegressivo(fim, agora)}</span>;
}
const CHAVE_ORDEM = "monitoramento-ordem-horarios";
const ORDEM_INICIAL: Record<string, Ordem> = { contando: "crescente", historico: "decrescente", vencidas: "decrescente" };
function Horarios({ d, abrir, aoZerar, abaInicial }: { d: CentralTela; abrir: AbrirConversa; aoZerar: () => void; abaInicial?: string }) {
  // Voltando de uma conversa aberta daqui, a aba é a que ele
  // estava (memória de origem); na abertura normal, "contando".
  const [qual, setQual] = useState(() => abaInicial || "contando");
  const [grupo, setGrupo] = useState("");
  const [emp, setEmp] = useState("");
  const [p, setP] = useState({ periodo: "Tudo", de: "", ate: "" });
  const [abrePer, setAbrePer] = useState(false);
  // Uma ordem para cada aba, lembrada neste aparelho.
  const [ordens, setOrdens] = useState<Record<string, Ordem>>(() => { try { return { ...ORDEM_INICIAL, ...JSON.parse(localStorage.getItem(CHAVE_ORDEM) || "{}") }; } catch { return ORDEM_INICIAL; } });
  const cresce = ordens[qual] === "crescente";
  const virar = () => { const n = { ...ordens, [qual]: (cresce ? "decrescente" : "crescente") as Ordem }; setOrdens(n); try { localStorage.setItem(CHAVE_ORDEM, JSON.stringify(n)); } catch { /* sem espaço */ } };
  const agora = +new Date(d.agora), fx = faixaDoPeriodo(p, agora);
  const base = d.horarios.filter((h) => (!grupo || h.grupo === grupo) && (!emp || h.emp === emp) && noPeriodo(h.em, fx));
  const contando = ordenarHorarios(base.filter((h) => h.s === "contando"), (h) => h.fim, ordens.contando);
  const todasContando = d.horarios.filter((h) => h.s === "contando").length;
  // Um prazo que acaba atualiza a tela mesmo com a reserva escondida.
  const zerados = useRef(new Set<string>());
  useEffect(() => {
    const falta = d.horarios.filter((h) => h.s === "contando" && !zerados.current.has(`${h.id}|${h.fim}`));
    if (!falta.length) return;
    const primeiro = Math.min(...falta.map((h) => +new Date(h.fim)));
    const t = setTimeout(() => {
      for (const h of falta) if (+new Date(h.fim) <= Date.now() + 500) zerados.current.add(`${h.id}|${h.fim}`);
      aoZerar();
    }, Math.min(Math.max(0, primeiro - Date.now()), 2_000_000_000));
    return () => clearTimeout(t);
  }, [d.horarios, aoZerar]);
  // Histórico e Reservas vencidas: os lotes da mesma mensagem ficam
  // numa linha só, com o mesmo agrupamento nas duas abas.
  const agrupar = (lista: HorarioTela[]) => {
    const m = new Map<string, { h: HorarioTela; l: string[] }>();
    for (const h of lista) {
      const k = `${h.msg || h.id}|${h.emp}|${h.q}|${h.s}|${h.c}`;
      const o = m.get(k) || { h, l: [] };
      o.l.push(h.l); m.set(k, o);
    }
    return [...m.values()];
  };
  const historico = useMemo(() => ordenarHorarios(agrupar(base.filter((h) => h.s !== "contando")), (x) => x.h.em, ordens.historico), [base, ordens.historico]);
  // Só as vencidas sem destino: o lote não vendeu nem foi reservado
  // de novo depois que o prazo acabou (o servidor marca semDestino).
  const vencidas = useMemo(() => ordenarHorarios(agrupar(base.filter((h) => h.semDestino)), (x) => x.h.em, ordens.vencidas), [base, ordens.vencidas]);
  const texto = (h: HorarioTela, l: string) => `${nomeC(d, h.c)}: Q${h.q}, LT${l}-${semEtapa(nomeMapaDe(d, h.emp)) || "outro mapa"}`;
  // A MESMA linha nas três abas: corretor, quadra/lotes, mapa, a
  // situação à direita, quando marcou, o prazo e a mensagem original.
  // Com trilha (28/12/2026, prévia aprovada pelo Rafael): a APAGADA
  // continua na lista, OPACA, com o selo e a hora em que apagou (a
  // marcação foi desfeita e o lote liberado — o fundo não muda); a
  // EDITADA mostra a versão que vale com o selo e a hora da edição
  // e as versões anteriores logo abaixo dela. Na aba Contando a
  // linha segue a de sempre (o relógio manda); a trilha aparece no
  // Histórico e nas Reservas vencidas.
  const linha = (h: HorarioTela, l: string, direita: React.ReactNode) => (
    <button key={h.id} type="button" disabled={!h.msg} onClick={() => abrir({ jid: h.grupo, mensagemId: h.msg }, { area: "horarios", aba: qual })}
      className="w-full py-2.5 border-t border-slate-100 first:border-t-0 text-left enabled:active:bg-slate-50">
      {h.apagadaEm ? (
        <span className="block rounded-xl bg-red-50 px-2 py-2">
          <span className="flex items-start justify-between gap-2">
            <span className="min-w-0 text-[13px] text-slate-900 opacity-60">{texto(h, l)}</span>
            <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">APAGADA</span>
          </span>
          <span className="block text-xs text-slate-500">Marcou {quandoCurto(h.em)} · apagada no grupo <b className="text-red-700">{quandoCurto(h.apagadaEm)}</b></span>
          {h.texto && <span className="block text-xs text-slate-500 truncate opacity-60">“{h.texto.replace(/\s+/g, " ")}”</span>}
          <span className="block text-xs text-slate-500 opacity-60">{h.tipoMarcacao === "venda" ? "a venda foi desfeita" : "a reserva foi desfeita"} e o lote liberado</span>
        </span>
      ) : h.editadaEm && qual !== "contando" ? (
        <>
          <span className="block rounded-xl bg-amber-50 px-2 py-2">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 text-[13px] text-slate-900">{texto(h, l)}</span>
              <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-900">EDITADA</span>
            </span>
            <span className="block text-xs text-slate-500">Marcou {quandoCurto(h.em)} · editada <b className="text-amber-800">{quandoCurto(h.editadaEm)}</b></span>
            {h.texto && <span className="block text-xs text-slate-500 truncate">“{h.texto.replace(/\s+/g, " ")}”</span>}
          </span>
          {(h.anteriores || []).map((a, i) => (
            <span key={i} className="mt-1.5 ml-2 block border-l-2 border-amber-400 pl-2 opacity-60">
              <span className="inline-block rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">VERSÃO ANTERIOR</span>
              <span className="block text-[13px] text-slate-900">{nomeC(d, h.c)}: {porQuadra(a.lotes).map(([q, ls]) => `${q}, LT${ls}`).join(" · ")}-{semEtapa(nomeMapaDe(d, h.emp)) || "outro mapa"} · marcou {quandoCurto(h.em)}</span>
              {a.texto && <span className="block text-xs text-slate-500 truncate">“{a.texto.replace(/\s+/g, " ")}”</span>}
            </span>
          ))}
        </>
      ) : (
        <>
          <span className="flex items-start justify-between gap-2"><span className="min-w-0 text-[13px] text-slate-900">{texto(h, l)}</span>{direita}</span>
          <span className="block text-xs text-slate-500">Marcou {quandoCurto(h.em)} · prazo até {quandoCurto(h.fim)}</span>
          {h.texto && <span className="block text-xs text-slate-500 truncate">“{h.texto.replace(/\s+/g, " ")}”</span>}
        </>
      )}
    </button>
  );
  return (
    <Cartao chave="horarios" titulo="Horários das reservas" resumo={`${todasContando} contando`}>
      <Abas valor={qual} onMudar={setQual} itens={[{ v: "contando", t: `Contando ${contando.length}` }, { v: "historico", t: `Histórico ${historico.length}` }, { v: "vencidas", t: `Reservas vencidas ${vencidas.length}` }]} />
      <div className="grid grid-cols-2 gap-2 mt-3 mb-1">
        <Selecao nome="Grupo" valor={grupo} onMudar={setGrupo} opcoes={[{ v: "", t: "Todos" }, ...d.grupos.map((g) => ({ v: g.jid, t: g.nome }))]} />
        <Selecao nome="Empreendimento" valor={emp} onMudar={setEmp} opcoes={[{ v: "", t: "Todos" }, ...porNome(d.empreendimentos.filter((e) => d.horarios.some((h) => h.emp === e.id))).map((e) => ({ v: e.id, t: e.nome }))]} />
      </div>
      {qual !== "contando" && (
        <div className="mb-1">
          <BotaoFiltro nome="Período" valor={p.periodo} aberto={abrePer} ativo={p.periodo !== "Tudo"} onClick={() => setAbrePer((v) => !v)} />
          {abrePer && <EscolhaPeriodo periodos={PERIODOS} valor={p.periodo} de={p.de} ate={p.ate} onMudar={(x) => setP({ ...p, ...x })} />}
        </div>
      )}
      <button type="button" onClick={virar} className="w-full min-h-[44px] flex items-center gap-2 text-left text-sm text-slate-600 active:bg-slate-50 rounded-lg">
        {cresce ? <ArrowUp size={18} className="text-slate-900" /> : <ArrowDown size={18} className="text-slate-900" />}
        <span><b className="text-slate-900">{cresce ? "Crescente" : "Decrescente"}</b>: {qual === "contando" ? (cresce ? "acaba primeiro" : "acaba por último") : cresce ? "mais antigas primeiro" : "mais novas primeiro"}</span>
      </button>
      {qual === "contando" ? (contando.length ? <VerTodos key="contando" itens={contando} primeiros={6} render={(h) => linha(h, h.l, <Relogio fim={h.fim} aviso={d.avisoMin} />)} /> : <p className="text-sm text-slate-500 py-3">Nenhuma reserva contando.</p>)
        : qual === "vencidas" ? (vencidas.length ? (
          <VerTodos key="vencidas" itens={vencidas} primeiros={6} render={({ h, l }) => linha(h, porQuadra(l.map((x) => ({ q: h.q, l: x })))[0][1],
            <span className={`shrink-0 text-xs font-bold ${SITUACAO.vencida[1]}`}>{SITUACAO.vencida[0]}</span>)} />
        ) : <p className="text-sm text-slate-500 py-3">Nenhuma reserva vencida.</p>)
        : historico.length ? (
          <VerTodos key="historico" itens={historico} primeiros={6} render={({ h, l }) => linha(h, porQuadra(l.map((x) => ({ q: h.q, l: x })))[0][1],
            <span className={`shrink-0 text-xs font-bold ${SITUACAO[h.s][1]}`}>{SITUACAO[h.s][0]}</span>)} />
        ) : <p className="text-sm text-slate-500 py-3">Nada nesse filtro.</p>}
    </Cartao>
  );
}

// ── Precisa de você ─────────────────────────────────────────────
const ETIQUETA = { dup: ["Duplicidade", "bg-red-100 text-red-800"], pos: ["Possível venda", "bg-violet-100 text-violet-800"], msg: ["Mensagem", "bg-amber-100 text-amber-900"] } as const;
function Precisa({ d, mandar, abrir }: { d: CentralTela; mandar: Mandar; abrir: AbrirConversa }) {
  const [hist, setHist] = useState(false);
  const [salvando, setSalvando] = useState("");
  const [erro, setErro] = useState<{ id: string; t: string } | null>(null);
  const [feito, setFeito] = useState<{ ids: string[]; t: string } | null>(null);
  useEffect(() => { if (!feito) return; const t = setTimeout(() => setFeito(null), 10_000); return () => clearTimeout(t); }, [feito]);
  const decidir = async (p: Pick<PendenciaTela, "ids" | "titulo" | "mapa">, r: string | null, rotulo: string) => {
    setSalvando(p.ids[0]); setErro(null);
    try {
      await mandar("central/decidir", { ids: p.ids, r, titulo: p.titulo, mapa: p.mapa, rotulo });
      setFeito(r === null ? null : { ids: p.ids, t: rotulo });
    } catch (e: any) { setErro({ id: p.ids[0], t: e?.message || "Não consegui salvar." }); }
    setSalvando("");
  };
  const pdf = async (p: PendenciaTela, emp: string) => {
    setSalvando(p.ids[0]); setErro(null);
    try { await mandar(`pdfs/${encodeURIComponent(p.ids[0].slice(4))}/identificar`, { empreendimento: emp }); }
    catch (e: any) { setErro({ id: p.ids[0], t: e?.message || "Não consegui salvar." }); }
    setSalvando("");
  };
  const grupos = useMemo(() => {
    const m = new Map<string, { ids: string[]; h: CentralTela["historico"][number] }>();
    for (const h of d.historico) { const o = m.get(h.lote) || { ids: [], h }; o.ids.push(h.id); m.set(h.lote, o); }
    return [...m.values()];
  }, [d.historico]);
  if (!d.pendencias.length && !grupos.length && !feito) return null;
  const selo = d.pendencias.length > 0 && <span className="ml-1 rounded-full bg-red-600 text-white text-xs px-2 py-0.5">{d.pendencias.length}</span>;
  return (
    <Cartao chave="precisa" resumo={d.pendencias.length ? `${d.pendencias.length} ${d.pendencias.length > 1 ? "pendências" : "pendência"}` : "Tudo resolvido"}
      tituloFechado={<>Precisa de você {selo}</>}
      titulo={hist ? "Histórico" : <>Precisa de você {selo}</>}
      extra={<button type="button" aria-label={hist ? "Voltar para a lista" : "Ver histórico"} aria-pressed={hist} onClick={() => setHist((v) => !v)} className="w-11 h-11 shrink-0 rounded-xl border border-slate-300 bg-white flex items-center justify-center text-slate-700">{hist ? <X size={18} /> : <History size={18} />}</button>}>
      {feito && (
        <p role="status" className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-1.5 mb-2 text-sm font-semibold text-emerald-900">
          <span>✓ Salvo: {feito.t}</span>
          <button type="button" onClick={() => void decidir({ ids: feito.ids, titulo: "", mapa: "" }, null, "").then(() => setFeito(null))} className="min-h-[40px] px-2 font-bold underline">Desfazer</button>
        </p>
      )}
      {hist ? (
        grupos.length ? <VerTodos itens={grupos} primeiros={8} render={({ ids, h }) => (
          <div key={h.lote} className="py-2.5 border-t border-slate-100 first:border-t-0 flex items-center justify-between gap-3">
            <div className="min-w-0"><p className="text-sm font-semibold text-slate-900 break-words">{h.titulo || h.lote}</p><p className="text-xs text-slate-500">{[h.mapa, h.rotulo, quandoCurto(h.em)].filter(Boolean).join(" · ")}</p>{erro?.id === ids[0] && <p role="alert" className="text-xs font-semibold text-red-700">{erro.t}</p>}</div>
            {!h.fixo && <Pilula disabled={!!salvando} onClick={() => void decidir({ ids, titulo: "", mapa: "" }, null, "")}>Desfazer</Pilula>}
          </div>)} /> : <p className="text-sm text-slate-500">Nada no histórico ainda.</p>
      ) : d.pendencias.length ? <VerTodos itens={d.pendencias} primeiros={3} render={(p) => (
        <ItemPendencia key={p.id} p={p} d={d} ocupado={salvando === p.ids[0]} erro={erro?.id === p.ids[0] ? erro.t : ""} decidir={decidir} pdf={pdf} abrir={abrir} />)} />
        : <p className="text-sm text-slate-500">Tudo resolvido.</p>}
    </Cartao>
  );
}
function ItemPendencia({ p, d, ocupado, erro, decidir, pdf, abrir }: {
  p: PendenciaTela; d: CentralTela; ocupado: boolean; erro: string;
  decidir: (p: PendenciaTela, r: string | null, rotulo: string) => Promise<void>; pdf: (p: PendenciaTela, emp: string) => Promise<void>; abrir: AbrirConversa;
}) {
  const [outro, setOutro] = useState(false);
  const ehPdf = p.id.startsWith("pdf:");
  const doGrupo = d.grupos.find((g) => g.jid === p.conversa?.jid)?.emps || [];
  const [emp, setEmp] = useState(doGrupo[0] || d.empreendimentos[0]?.id || "");
  const [q, setQ] = useState(p.partes?.quadras || ""), [l, setL] = useState(p.partes?.lotes || "");
  const campo = "mt-0.5 block w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900";
  return (
    <div className="py-3 border-t border-slate-100 first:border-t-0">
      <span className={`inline-block rounded-md px-1.5 py-0.5 text-[11px] font-bold ${ETIQUETA[p.t][1]}`}>{ehPdf ? "PDF" : p.id.startsWith("mapa:") ? "Mapa mudou" : ETIQUETA[p.t][0]}</span>
      <p className="mt-1 text-sm text-slate-900 break-words"><b>{p.titulo}</b>{p.mapa && ` · ${p.mapa}`}</p>
      <p className="text-xs text-slate-500 break-words">{p.detalhe}{p.t === "msg" && `${p.detalhe ? " · " : ""}${quandoCurto(p.em)}`}</p>
      <div className="mt-2 flex flex-wrap gap-2 items-center">
        {p.opcoes.map((o, i) => <Pilula key={o.r + i} on={i === 0} disabled={ocupado} onClick={() => void decidir(p, o.r, o.rotulo)}>{o.rotulo}</Pilula>)}
        {p.t === "msg" && !p.soVer && <Pilula on={!p.opcoes.length && !outro} disabled={ocupado} onClick={() => setOutro((v) => !v)}>{p.opcoes.length ? "Outro mapa" : ehPdf ? "Escolher mapa" : "Dizer o lote"}</Pilula>}
        {p.t === "msg" && <Pilula disabled={ocupado} onClick={() => void decidir(p, "ignorar", p.soVer ? "Já vi" : ehPdf ? "Não é mapa" : "Não é marcação")}>{p.soVer ? "Já vi" : ehPdf ? "Não é mapa" : "Não é marcação"}</Pilula>}
        {p.conversa && <Pilula onClick={() => abrir(p.conversa, { area: "precisa" })}>Ver conversa</Pilula>}
        {ocupado && <Loader2 size={18} className="animate-spin text-slate-500" />}
      </div>
      {outro && (
        <div className="mt-2 rounded-2xl bg-slate-50 p-3 space-y-2">
          <Selecao nome="Mapa" valor={emp} onMudar={setEmp} opcoes={porNome(d.empreendimentos).map((e) => ({ v: e.id, t: e.nome }))} />
          {!ehPdf && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-500">Quadra<input value={q} onChange={(e) => setQ(e.target.value)} className={campo} /></label>
              <label className="text-xs text-slate-500">Lotes<input value={l} onChange={(e) => setL(e.target.value)} placeholder="3, 4, 5" className={campo} /></label>
            </div>
          )}
          <Pilula on disabled={ocupado || !emp || (!ehPdf && (!q.trim() || !l.trim()))} onClick={() => void (ehPdf ? pdf(p, emp) : decidir(p, JSON.stringify({ emp, quadras: q, lotes: l }), `Q${q}, LT${l}, ${nomeMapaDe(d, emp)}`))}>Salvar</Pilula>
        </div>
      )}
      {erro && <p role="alert" className="mt-1.5 text-sm font-semibold text-red-700">{erro}</p>}
    </div>
  );
}

// ── Mapa por corretor ───────────────────────────────────────────
function MapaCorretor({ d, developments, atribuir, usuario, onCadastrarVenda, onMarcarStatusLotes, onPostarReserva, onRecarregar, mapasNovos = [] }: {
  d: CentralTela; developments: any[]; atribuir: Atribuir; usuario: string;
  /** Recarrega a Central (depois de importar um mapa na mão). */
  onRecarregar?: () => void;
  /** Mapas com PDF novo avisado depois da última carga. */
  mapasNovos?: string[];
  onCadastrarVenda?: (devId: string, quadra: string, lotes: string[], extras?: { quadra: string; lotes: string }[]) => void;
  onMarcarStatusLotes?: (devId: string, lotes: { quadra: string; lote: string }[], status: StatusBarraSelecao, opcoes?: OpcoesMarcar) => Promise<void>;
  /** Reservar pelo Monitoramento: posta a marcação no(s) grupo(s)
   *  do empreendimento (passo b do fluxo, rota do servidor) — só
   *  quando a caixinha "Enviar no grupo" está marcada. */
  onPostarReserva?: (devId: string, lotes: { quadra: string; lote: string }[], soJids?: string[]) => Promise<ResultadoPostagemReserva>;
}) {
  const devs = useMemo(() => d.empreendimentos.flatMap((e) => {
    const x = developments.find((y) => y?.id === e.id);
    return x && (x.mapaImagemUrl || x.mapaImagemBase64) ? [{ ...e, dev: x }] : [];
  }).sort((a, b) => d.lotes.filter((l) => l.emp === b.id).length - d.lotes.filter((l) => l.emp === a.id).length), [d, developments]);
  // Abre no ÚLTIMO mapa que ele olhou (pedido dele, 31/12/2026;
  // ultimoMapa.ts): o estado nasce com o mapa lembrado deste
  // usuário e o `atual` resolve com o find || devs[0] de sempre —
  // sem memória (ou com o mapa fora da lista), abre no primeiro,
  // exatamente como era.
  const [id, setId] = useState(() => pegarUltimoMapa(usuario));
  // Regra dele (02/01/2027): a aba abre no último mapa que ELE viu.
  // Se na montagem o usuário/dados ainda não tinham chegado (a
  // leitura da memória volta vazia), aplica o lembrado assim que
  // der — sem atropelar uma troca que ele já fez nesta abertura.
  const escolheuRef = useRef(false);
  useEffect(() => {
    if (escolheuRef.current) return;
    const lembrado = pegarUltimoMapa(usuario);
    if (lembrado && lembrado !== id && devs.some((x) => x.id === lembrado)) setId(lembrado);
  }, [usuario, devs, id]);
  const [vencidas, setVencidas] = useState(true);
  // Filtro de corretores (28/12/2026, desenho C aprovado): lista
  // suspensa de múltipla escolha no lugar da fileira de chips que
  // rolava pro lado. null = todos visíveis, como sempre foi.
  const [marcados, setMarcados] = useState<string[] | null>(null);
  const [listaC, setListaC] = useState(false);
  // Funil único (28/12/2026, tela simplificada aprovada): o MESMO
  // filtro ganha a seção de status das bolinhas (vendidos, contando,
  // vencidas, canceladas, livres) — o cartão separado de vencidas e
  // o bloco de classificação saíram; os números da classificação
  // moram ao lado de cada status. null = a seção não restringe
  // (mostra tudo), igual aos corretores.
  const [statusMarcados, setStatusMarcados] = useState<StatusBolinha[] | null>(null);
  const [toque, setToque] = useState<PontoMapa | null>(null);
  // Seleção múltipla (27/12/2026): tocar vai marcando várias bolinhas
  // e a barra embaixo traz chips, Iniciar venda e Opções.
  const [sel, setSel] = useState<string[]>([]);
  const [salvandoSel, setSalvandoSel] = useState(false);
  const { mapas: mapasDoLink } = useMapasReserva(d.admin);
  const [erroSel, setErroSel] = useState("");
  // Reservar pelo Monitoramento (28/12/2026): cartão de confirmação,
  // aviso de sucesso e o cartão persistente de falha parcial (reserva
  // gravada, post no grupo falhou) com a nova tentativa só do post.
  const [avisoReserva, setAvisoReserva] = useState("");
  // "Editar quem vendeu" em lote (30/12/2026): folha de corretores
  // da barra da seleção, salvamento e o aviso de sucesso.
  const [quemAberto, setQuemAberto] = useState(false);
  // Importar mapa na mão (01/01/2027): tocar no cartãozinho do
  // "Último PDF" — o cartão que SEMPRE existiu no canto do mapa,
  // sem selo nem ícone novo (correção dele, 01/01) — abre a
  // folha de importar (só admin). O manual é a reserva do
  // automático: sem mapa automático recente, na prática, é o
  // WhatsApp desconectado — aí ele puxa o mapa por esse cartão.
  const [importarAberto, setImportarAberto] = useState(false);
  // Atualização do mapa (01/01/2027): o mesmo cartãozinho abre a
  // folha com atualizar agora, horários e automática; o importar
  // continua dentro dela.
  const [atualizacaoAberta, setAtualizacaoAberta] = useState(false);
  const [atualizandoMapa, setAtualizandoMapa] = useState("");
  const [avisoMapa, setAvisoMapa] = useState<{ texto: string; erro: boolean } | null>(null);
  const atualizarMapa = async (emp: string, nome: string) => {
    if (atualizandoMapa) return;
    setAtualizacaoAberta(false); setAvisoMapa(null); setAtualizandoMapa(emp);
    try {
      const resp = await authFetch("/api/monitoramento/mapa/atualizar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emp }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok || !j?.ok) throw new Error(j?.error || "O servidor demorou para responder. Espere um minuto e confira o mapa.");
      setAvisoMapa({ texto: textoDaAtualizacao(nome, j), erro: !["atualizado", "sem_novidade"].includes(j.estado) });
      if (j.estado !== "sem_pdf") onRecarregar?.();
    } catch (e: any) {
      setAvisoMapa({ texto: /Failed to fetch|Load failed|NetworkError/i.test(e?.message || "") ? "A internet falhou. Confira o mapa e tente de novo." : e?.message || "Não consegui atualizar.", erro: true });
    }
    setAtualizandoMapa("");
  };
  const [avisoQuem, setAvisoQuem] = useState("");
  // Some sozinho: parado, ele cobria as bolinhas da vez seguinte.
  useEffect(() => { if (!avisoQuem) return; const t = setTimeout(() => setAvisoQuem(""), 2500); return () => clearTimeout(t); }, [avisoQuem]);
  // Escolher o corretor AO MARCAR (30/12/2026, extensão pedida
  // pelo Rafael horas depois do "Editar quem vendeu"): a MESMA
  // folha entra nas ações de marcar da barra — Opções → "Marcar
  // como vendido" pergunta "Quem vendeu?" antes de gravar, e o
  // botão Reservar pergunta "Quem reservou?" antes do cartão de
  // confirmação. O escolhido vira o autor pela decisão dono:
  // ("Sem corretor" = r vazio, sem atribuição).
  const [quemMarcarAberto, setQuemMarcarAberto] = useState(false);
  const [salvandoMarcar, setSalvandoMarcar] = useState(false);
  const [erroMarcar, setErroMarcar] = useState("");
  // A venda é marcada UMA vez: se a atribuição falhar, tocar no
  // corretor de novo só grava a atribuição — nunca remarca.
  const vendaMarcadaRef = useRef(false);
  const [postPendente, setPostPendente] = useState<{ devId: string; lotes: { quadra: string; lote: string }[]; gruposFalha: string[]; soJids: string[]; motivo: string; nomeReserva: string; inconformado?: boolean } | null>(null);
  const [repostando, setRepostando] = useState(false);
  const [baixar, setBaixar] = useState(false);
  // Tela cheia do mapa (pedido do Rafael, 28/12/2026): botão de
  // expandir no mapa abre a camada ocupando a tela inteira do
  // aparelho, com a seleção e a linha de informação junto.
  // Reforço de 29/12/2026 (ele, vendo a prévia aprovada): a camada
  // GIRA 90° por CSS enquanto o aparelho estiver em retrato — a
  // vista fica deitada sem ele precisar virar o celular; se ele
  // virar pra paisagem, o giro sai e a vista acompanha normal (sem
  // dupla rotação). Os gestos do mapa sabem do giro (prop
  // girado → lib/rotacaoMapa).
  // CORREÇÃO de 29/12/2026 13:23 (bug no Android dele): a tela
  // cheia daqui NÃO usa mais a Fullscreen API nem a trava nativa
  // de orientação (lib/telaCheia) — os dois mecanismos
  // DISPUTAVAM: a trava nativa gira a JANELA (no Android ora
  // engata, ora falha — Chrome, WebView e PWA se comportam
  // diferente — sem o app saber qual ficou ativo) e o giro CSS
  // gira a CAMADA pela variável `girar`; quando o mecanismo que
  // ficava ativo divergia do estado `girado`, o mapa abria "por
  // dentro, sem girar" e o arrasto/pinça obedeciam à conversão
  // errada (só o toque simples respondia). Agora é UM MECANISMO
  // SÓ: a camada própria (fixed) + o giro CSS, e o mesmo
  // booleano `girar` manda no transform da camada e na prop
  // `girado` do mapa — impossível divergir. Fica em paisagem
  // virando ou não o aparelho: com o giro automático desligado, a
  // camada segura a paisagem; virando pra horizontal, o CSS sai
  // e a vista acompanha. Ao sair, tudo volta ao normal (retrato,
  // sem giro residual). A lib/telaCheia segue valendo pros
  // outros mapas (Ver Mapa, Chegar), que não têm o giro CSS.
  const [telaCheia, setTelaCheia] = useState(false);
  const mapaRef = useRef<MapaToqueRef | null>(null);
  const pilhaRef = useRef<HTMLDivElement>(null);
  const [retrato, setRetrato] = useState<boolean>(() => typeof window !== "undefined" && window.innerHeight >= window.innerWidth);
  useEffect(() => {
    const conferir = () => setRetrato(window.innerHeight >= window.innerWidth);
    conferir();
    window.addEventListener("resize", conferir);
    window.addEventListener("orientationchange", conferir);
    return () => { window.removeEventListener("resize", conferir); window.removeEventListener("orientationchange", conferir); };
  }, []);
  const girar = telaCheia && retrato;
  // EDITANDO (prévia aprovada, 31/12/2026): no celular, com bolinha
  // escolhida ficam na tela só o mapa e as opções dela — o painel vai
  // embaixo do mapa, nunca por cima. No computador há espaço de sobra e
  // o painel segue flutuando no rodapé do mapa.
  const [estreito, setEstreito] = useState<boolean>(() => typeof window !== "undefined" && window.innerWidth < 1024);
  useEffect(() => {
    const ver = () => setEstreito(window.innerWidth < 1024);
    window.addEventListener("resize", ver);
    return () => window.removeEventListener("resize", ver);
  }, []);
  const editando = estreito && !telaCheia && sel.length > 0;
  // Ao entrar em tela cheia, ENQUADRA O MAPA INTEIRO (ordem dele,
  // 29/12/2026 11:43): antes abria no zoom anterior, cortado, "sem
  // aproveitar o mapa tudinho". O fit roda depois que a camada fixa
  // (e o giro, quando há) assenta — duplo rAF — e de novo se o giro
  // ligar/desligar já em tela cheia. Daí em diante o zoom/pinça são
  // livres, como sempre.
  useEffect(() => {
    if (!telaCheia) return;
    let vivo = true, r1 = 0, r2 = 0;
    r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => { if (vivo) mapaRef.current?.enquadrar(); }); });
    return () => { vivo = false; cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, [telaCheia, girar]);
  // Enquadramento da SELEÇÃO (ordem dele, 29/12/2026 13:21): ao
  // selecionar, o cartão flutuante cobre o rodapé do mapa e o
  // lote some atrás dele. Quando a seleção muda (ou o cartão de
  // confirmação do Reservar abre, mais alto que a barra), a vista
  // se ajusta pra seleção caber na ÁREA LIVRE — a altura da pilha
  // flutuante é medida no DOM (pilhaRef) e passada pro mapa, que
  // resolve a conta em lib/enquadrarSelecao (até 5 lotes: só
  // desloca; mais de 5 ou se não couber: afasta o zoom). Em tela
  // cheia não há cartão: a área livre é a tela toda (reserva 0) —
  // mas a TROCA de tela cheia/giro não passa por aqui, porque a
  // entrada na tela cheia já enquadra o mapa inteiro (efeito
  // acima); aqui só vale a mudança de seleção em si.
  const fsAntRef = useRef({ telaCheia, girar });
  const selChave = sel.join(",");
  const editAntRef = useRef(false), selAntRef = useRef<string[]>([]);
  useEffect(() => {
    const mudouFs = fsAntRef.current.telaCheia !== telaCheia || fsAntRef.current.girar !== girar;
    fsAntRef.current = { telaCheia, girar };
    const abriu = editando && !editAntRef.current, fechou = !editando && editAntRef.current && !telaCheia;
    const alvo = sel.length ? sel : fechou ? selAntRef.current.slice(-1) : [];
    editAntRef.current = editando; selAntRef.current = sel;
    if (mudouFs || !alvo.length) return;
    let vivo = true, r1 = 0, r2 = 0;
    r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => {
      if (!vivo) return;
      const reserva = telaCheia ? 0 : editando ? 20 : (pilhaRef.current ? pilhaRef.current.offsetHeight + 8 : 0);
      // Abriu: lote no meio do mapa grande. Fechou: o último lote mexido
      // continua à vista no mapa pequeno.
      if (abriu && alvo.length === 1) mapaRef.current?.centrarLote(alvo[0], reserva);
      else mapaRef.current?.enquadrarSelecao(alvo, reserva);
    }); });
    return () => { vivo = false; cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selChave, telaCheia, girar, editando]);
  const [per, setPer] = useState<Per>(PER_TUDO);
  const atual = devs.find((x) => x.id === id) || devs[0];
  const todos = useMemo(() => (atual ? pontosPorCorretor(atual.dev, d.lotes, vencidas, d.ajustes.mostrarDuvida) : {}), [atual?.dev, d.lotes, vencidas, d.ajustes.mostrarDuvida]);
  const agora = +new Date(d.agora), fx = faixaDoPeriodo(per, agora), chaveFx = fx?.join();
  // Dias que têm marcação ou venda neste mapa, do mais novo ao mais antigo.
  const dias = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of Object.values(todos)) { const x = p.lote?.em ? diaDe(p.lote.em) : ""; if (x) m.set(x, (m.get(x) || 0) + 1); }
    return [...m].sort((a, b) => b[0].localeCompare(a[0]));
  }, [todos]);
  const pontos = useMemo(() => pontosNoPeriodo(todos, fx), [todos, chaveFx]);
  const semData = fx ? Object.values(todos).filter((p) => (p.tipo === "vendido" || p.tipo === "semCorretor") && !p.lote?.em).length : 0;
  // Primeira pessoa (regra dele, 27/12/2026): a cor de exibição de
  // quem marcou — a dele é PRETA pra ele; a dos outros, a de cada um.
  const cor = useCallback((c: string) => corDeExibicaoDoCorretor(d.corretores.find((x) => x.id === c)?.cor) || "#64748b", [d.corretores]);
  const marcadosSet = useMemo(() => (marcados ? new Set(marcados) : null), [marcados]);
  const statusSet = useMemo(() => (statusMarcados ? new Set<StatusBolinha>(statusMarcados) : null), [statusMarcados]);
  const bolas = useMemo(() => {
    const canc = atual ? canceladasDoMapa(d, atual.id) : new Set<string>();
    const o: Record<string, Bola> = {};
    for (const [k, p] of Object.entries(todos)) o[k] = !pontos[k] || !pontoVisivelNoFiltro(p, marcadosSet, statusSet, statusDaBolinha(k, p, canc)) ? { cor: "#e2e8f0" } : bolaDoPonto(p, cor, d.ajustes.mostrarDuvida);
    return o;
  }, [todos, pontos, marcadosSet, statusSet, cor, atual, d]);
  const pontoDeSel = useMemo(() => new Map(pontosDoMapa(atual?.dev).map((p) => [p.k, p])), [atual?.dev]);
  if (!atual) return null;
  const n = contarPontos(pontos);
  // O horário do cartãozinho do canto é o da última importação
  // AUTOMÁTICA deste empreendimento (mapasAuto, montado no
  // servidor): a importação manual não move esse relógio —
  // correção dele, 01/01/2027.
  const pdfAuto = (d.mapasAuto || []).find((m) => m.emp === atual.id);
  const temNovo = !!pdfAuto?.novo || mapasNovos.includes(atual.id);
  const quando = d.atualizacaoMapas?.[atual.id];
  // Corretores com marcação neste mapa (os mesmos da antiga fileira
  // de chips) e as contagens de cada um, no formato de sempre.
  const listaCorretores = d.corretores.filter((c) => n.porC.has(c.id));
  const contagemC = (c: (typeof listaCorretores)[number]) => {
    const o = n.porC.get(c.id)!;
    return [o.vendido || "", o.possivel ? `${o.possivel} ?` : "", o.vencida ? `${o.vencida} venc.` : "", o.contando ? `${o.contando} cont.` : ""].filter(Boolean).join(" · ");
  };
  const alternarCorretor = (cid: string) => setMarcados((m) => alternarItemDaSecao(m, cid));
  // Classificação (mapa inteiro, não o período): as linhas fecham
  // no total de lotes — é o retrato do mapa, não do recorte de datas.
  // Desde a tela simplificada (28/12/2026) ela não é mais um bloco na
  // tela: os números aparecem ao lado de cada status DENTRO do funil.
  const cancSet = canceladasDoMapa(d, atual.id);
  const classif = useMemo(() => classificacaoDoMapa(todos, cancSet), [todos, d, atual.id]);
  const linhasStatus: { v: StatusBolinha; rotulo: string; n: number; bola: Bola | "x" }[] = [
    { v: "vendidos", rotulo: "Vendidos", n: classif.vendidos, bola: { cor: "#e02020" } },
    { v: "contando", rotulo: "Reservados (contando)", n: classif.contando, bola: { cor: "#ffc400" } },
    { v: "vencidas", rotulo: "Reservas vencidas", n: classif.vencidas, bola: { cor: "#ffc400", marca: "vencida" } },
    { v: "canceladas", rotulo: "Reservas canceladas", n: classif.canceladas, bola: "x" },
    { v: "livres", rotulo: "Livres", n: classif.livres, bola: { cor: "#1f5ee9" } },
  ];
  const alternarStatus = (v: StatusBolinha) => setStatusMarcados((m) => alternarItemDaSecao(m, v));
  // "Selecionar todos / Desmarcar todos" em CADA seção do funil
  // (pedido do Rafael, 30/12/2026): a opção mora no cabeçalho da
  // seção, ao lado do contador de marcados; o rótulo e a ação são
  // da PRÓPRIA seção (conta pura em centralTela, sobre as marcas
  // dela) — mexer numa não toca na outra. Algum item fora das
  // marcas (seção limpa ou parcial) → "Selecionar todos" marca a
  // lista cheia da seção; toda marcada → "Desmarcar todos" limpa
  // a seção pro null (nada marcado = o mapa mostra tudo).
  const idsStatus = linhasStatus.map((l) => l.v);
  const idsCorretores = listaCorretores.map((c) => c.id);
  const marcarTodosStatus = () => setStatusMarcados((s) => alternarTodosDaSecao(s, idsStatus));
  const marcarTodosCorretores = () => setMarcados((m) => alternarTodosDaSecao(m, idsCorretores));
  // Selo do botão Filtros: nº de marcas ativas nas duas seções;
  // sem filtro, o total de corretores do mapa, como era no desenho C.
  const marcasAtivas = (marcados?.length ?? 0) + (statusMarcados?.length ?? 0);
  // Bloqueio pro "Iniciar venda" da seleção (regra do Rafael,
  // 28/12/2026, a mesma do Ver Mapa — conta pura em lib/selecaoLotes):
  // vendido não entra; reserva contando de OUTRO corretor também
  // não ("assim como indisponível"). Reserva dele, vencida e lote
  // livre seguem podendo.
  // Reserva de outro corretor, dentro das 24 horas, não entra; a dele, a
  // vencida e a possível venda entram.
  const porChave = useMemo(() => new Map(((atual?.dev?.mapaPontos || []) as any[]).map((p) => [`${parteDaChave(p?.quadra)}-${parteDaChave(p?.lote)}`, p])), [atual?.dev?.mapaPontos]);
  const bloqueioDoPonto = (k: string): BloqueioVenda | null => {
    const s = todos[k];
    if (!s || s.tipo === "possivel") return null;
    if (s.tipo === "vendido" || s.tipo === "semCorretor") return bloqueioParaVenda({ vendido: true, reservado: false, reservaDoOperador: null });
    const c = situacaoDoLote(porChave.get(k)).classe;
    return bloqueioParaVenda({ vendido: c === "vendido", reservado: c !== "vendido" && c !== "livre", reservaDoOperador: c !== "outro" });
  };
  const info = (p: PontoMapa) => {
    const s = todos[p.k];
    if (!s) return "";
    const quem = nomeC(d, s.c), em = s.lote?.em ? `, ${s.lote.fonte === "sistema" ? "em" : "marcou"} ${quandoCurto(s.lote.em)}` : "";
    const base = { vendido: s.c ? `vendido por ${quem}${em}` : "vendido, sem corretor", possivel: `possível venda de ${quem}${em}`, contando: `reservado por ${quem}, contando${bloqueioDoPonto(p.k) === "reserva_outro" ? " — não pode iniciar venda" : ""}`, vencida: `reserva vencida de ${quem}${em}`, semCorretor: "vendido, sem corretor", reservado: "reservado", livre: "livre" }[s.tipo];
    // Trilha (28/12/2026): lote livre porque a mensagem da marcação
    // foi APAGADA no grupo — a linha diz isso, não só "livre".
    const achado = eventoDoLote(d.eventos, atual.id, p.quadra, p.lote);
    if (achado?.ev.tipo === "apagada" && s.tipo === "livre" && (!s.lote?.em || achado.ev.em >= s.lote.em)) {
      return "livre — marcação apagada no grupo";
    }
    return base;
  };
  // Selo da trilha na linha de informação (prévia aprovada,
  // 28/12/2026): quando o fato mais recente relevante do lote é a
  // edição ou a exclusão da mensagem da marcação, a linha ganha a
  // pílula "✎ EDITADA 15:02" (âmbar) ou "APAGADA 16:40" (vermelha).
  // Marcação mais nova que o evento esconde o selo.
  const seloInfo = (p: PontoMapa): { rotulo: string; classe: string } | null => {
    const s = todos[p.k];
    if (!s) return null;
    const achado = eventoDoLote(d.eventos, atual.id, p.quadra, p.lote);
    if (!achado || (s.lote?.em && achado.ev.em < s.lote.em)) return null;
    const hora = horaDoEvento(achado.ev.em, d.agora);
    return achado.ev.tipo === "editada"
      ? { rotulo: `✎ EDITADA ${hora}`, classe: "bg-amber-500 text-white" }
      : { rotulo: `APAGADA ${hora}`, classe: "bg-red-600 text-white" };
  };
  // Seleção múltipla: os pontos escolhidos, na ordem dos toques.
  const itensSel = sel.map((k) => pontoDeSel.get(k)).filter(Boolean) as PontoMapa[];
  // Quadra do último lote tocado, para pegar inteira de uma vez. Com
  // filtro ou período ligado, só entram as bolinhas que ele está vendo.
  const ultimoSel = itensSel[itensSel.length - 1];
  const lotesDaQuadra = ultimoSel ? [...pontoDeSel.values()].filter((p) => p.quadra === ultimoSel.quadra) : [];
  const vistosDaQuadra = lotesDaQuadra.filter((p) => bolas[p.k]?.cor !== "#e2e8f0");
  const quadraToda = vistosDaQuadra.length > 0 && vistosDaQuadra.every((p) => sel.includes(p.k));
  const virarQuadra = () => setSel((s) => (quadraToda ? s.filter((k) => pontoDeSel.get(k)?.quadra !== ultimoSel.quadra) : [...new Set([...s.filter((k) => k !== ultimoSel.k), ...vistosDaQuadra.map((p) => p.k).filter((k) => k !== ultimoSel.k), ultimoSel.k])]));
  const jaTemDono = (ps: PontoMapa[]) => ps.filter((p) => ["vendido", "possivel", "contando", "vencida"].includes(todos[p.k]?.tipo) && todos[p.k]?.c).length;
  const avisoTroca = (ps: PontoMapa[]) => { const x = jaTemDono(ps); return ps.length > 1 && x ? `${x} ${x === 1 ? "já tem" : "já têm"} corretor e ${x === 1 ? "vai trocar" : "vão trocar"} para quem você escolher.` : ""; };
  const iniciarVendaSel = () => {
    // Vendido e reservado por outro corretor ficam de fora da venda
    // (regra dele, 28/12/2026); nenhum podendo, a barra mostra o
    // motivo de cada lote barrado.
    const { permitidos, barrados } = dividirSelecaoParaVenda(itensSel.map((p) => ({ p, bloqueio: bloqueioDoPonto(p.k) })));
    if (!permitidos.length) {
      setErroSel(
        barrados.map(({ p, bloqueio }) => `Q${p.quadra} L${p.lote}: ${bloqueio === "vendido" ? "já vendido" : "reservado por outro corretor"}`).join(" · ") +
        " — nenhum lote da seleção pode iniciar venda."
      );
      return;
    }
    const grupos = agruparPorQuadra(permitidos.map(({ p }) => p));
    const principal = grupoPrincipal(grupos);
    if (!principal) return;
    // As outras quadras NÃO caem mais fora (correção 29/12/2026,
    // ordem do Rafael): vão como lotes adicionais da Nova Venda,
    // igual ao Ver Mapa — lá elas aparecem nos grupos, gravam e
    // viram a bolinha como qualquer lote do campo principal.
    const extras = grupos
      .filter((g) => g !== principal)
      .map((g) => ({ quadra: g.quadra, lotes: g.lotes.map((p) => p.lote).join(", ") }));
    onCadastrarVenda?.(atual.id, principal.quadra, principal.lotes.map((p) => p.lote), extras.length ? extras : undefined);
    setSel([]);
    setErroSel("");
  };
  // Mudar situação não passa por cima da reserva de outro corretor.
  const soltos = (ps: PontoMapa[]) => ps.filter((p) => bloqueioDoPonto(p.k) !== "reserva_outro");
  const marcarSel = async (status: StatusBarraSelecao) => {
    // "Marcar como vendido" passa pela folha de corretores
    // (escolher quem vendeu, ou deixar sem corretor) ANTES de
    // gravar — pedido dele, 30/12/2026. As outras Opções marcam
    // direto, como sempre.
    if (!soltos(itensSel).length) { setErroSel("Reserva de outro corretor: só muda quando vencer ou se você cancelar a reserva."); return; }
    if (status === "indisponivel") {
      vendaMarcadaRef.current = false;
      setErroMarcar("");
      setQuemMarcarAberto(true);
      return;
    }
    if (!onMarcarStatusLotes) return;
    const vao = soltos(itensSel);
    if (!vao.length) return;
    setSalvandoSel(true); setErroSel("");
    try {
      await onMarcarStatusLotes(atual.id, vao.map((p) => ({ quadra: p.quadra, lote: p.lote })), status);
      setSel([]);
    } catch (e: any) { setErroSel(e?.message || "Não consegui salvar."); }
    setSalvandoSel(false);
  };
  // Confirmou quem vendeu na folha: (1) marca vendido pela
  // gravação de sempre; (2) grava a atribuição pela decisão
  // dono:, a mesma do "Editar quem vendeu" — o escolhido vira o
  // autor das vendas, "Sem corretor" (r vazio) deixa sem
  // atribuição. Falha no (1) = nada atribuído e a folha fica
  // aberta pra tentar de novo; falha no (2) = a venda JÁ foi
  // marcada e a nova tentativa só atribui (vendaMarcadaRef).
  const aplicarMarcarVendido = async (c: string) => {
    if (!onMarcarStatusLotes) return;
    const lotes = soltos(itensSel).map((p) => ({ quadra: p.quadra, lote: p.lote }));
    const donosNovos = soltos(itensSel).map((p) => ({ emp: atual.id, k: p.k, q: p.quadra, l: p.lote, r: c, vermelho: true }));
    const n = lotes.length;
    if (!n) return;
    setSalvandoMarcar(true); setErroMarcar("");
    if (!vendaMarcadaRef.current) {
      try {
        await onMarcarStatusLotes(atual.id, lotes, "indisponivel");
        vendaMarcadaRef.current = true;
      } catch (e: any) {
        setErroMarcar(e?.message || "Não consegui marcar como vendido.");
        setSalvandoMarcar(false);
        return;
      }
    }
    // A venda já está gravada; quem vendeu vai por trás e, se falhar, o
    // aviso com "Tentar de novo" refaz só a atribuição.
    void atribuir(donosNovos, {
      titulo: `${n} ${n === 1 ? "lote" : "lotes"}`, mapa: atual.nome,
      rotulo: c ? `Quem vendeu: ${nomeC(d, c)}` : "Sem corretor",
    }).catch(() => setAvisoQuem(""));
    setQuemMarcarAberto(false);
    setSel([]);
    setAvisoQuem(`${n} ${n === 1 ? "lote marcado" : "lotes marcados"} como vendido — quem vendeu: ${c ? nomeC(d, c) : "sem corretor"}.`);
    setSalvandoMarcar(false);
  };
  // "Editar quem vendeu" em lote (30/12/2026, prévia aprovada):
  // a seleção pode ser MISTA (vendida, reservada contando/vencida,
  // possível venda, de qualquer autor) — entram as que têm venda ou
  // reserva marcada por trás; lote livre (e a reservada sem
  // marcação na Central) fica de fora e a folha avisa a conta.
  // Aplica a decisão dono: em todas de uma vez (a rota já aceita
  // até 200 ids), igual ao "Quem vendeu?" de uma bolinha só.
  const selQuem = dividirSelecaoQuemVendeu(itensSel.map((p) => ({ ...p, tipo: todos[p.k]?.tipo ?? "livre" as const })));
  const aplicarQuemVendeu = (c: string) => {
    if (!selQuem.entram.length) return;
    const n = selQuem.entram.length;
    void atribuir(selQuem.entram.map((p) => ({ emp: atual.id, k: p.k, q: p.quadra, l: p.lote, r: c, vermelho: ["vendido", "possivel", "semCorretor"].includes(p.tipo) })), {
      titulo: `${n} ${n === 1 ? "lote" : "lotes"}`, mapa: atual.nome,
      rotulo: c ? `Quem vendeu: ${nomeC(d, c)}` : "Sem corretor", dono: c ? nomeNaBolinha({ nome: nomeC(d, c), dono: c === eleId }) : "",
    }).catch(() => setAvisoQuem(""));
    setQuemAberto(false);
    setSel([]);
    setAvisoQuem(`Quem vendeu em ${n} ${n === 1 ? "lote" : "lotes"}: ${c ? nomeC(d, c) : "sem corretor"}.`);
  };
  // ── Reservar, trocar o tipo e cancelar (31/12/2026) ──────────
  // As mesmas contas e o mesmo painel de Empreendimentos: quem reservou,
  // para quê, e a caixinha do grupo, que sempre nasce desmarcada.
  const agoraMs = +new Date(d.agora);
  const eleId = d.corretores.find((x) => x.dono === true || (x.cor || "").toLowerCase() === COR_DO_DONO)?.id || "";
  const divReserva = itensSel.map((p) => {
    const t = todos[p.k]?.tipo;
    return { p, b: bloqueioDoReservar(porChave.get(p.k), { vendido: t === "vendido" || t === "semCorretor", possivel: t === "possivel", agoraMs }) };
  });
  const mudarReserva = async (mudar: (p: any, por: string, agora: string) => any, status: StatusBarraSelecao, soPonto = false) => {
    if (!onMarcarStatusLotes || itensSel.length !== 1) return;
    setSalvandoSel(true); setErroSel("");
    try { await onMarcarStatusLotes(atual.id, itensSel.map((p) => ({ quadra: p.quadra, lote: p.lote })), status, { mudar, soPonto }); }
    catch (e: any) { setErroSel(e?.message || "Não consegui salvar."); }
    setSalvandoSel(false);
  };
  const confirmarReservaSel = async (escolha: EscolhaReserva) => {
    const lotes = divReserva.filter((x) => !x.b).map((x) => x.p), entra = lotes.map(({ quadra, lote }) => ({ quadra, lote }));
    if (!entra.length || !onMarcarStatusLotes || !onPostarReserva) return;
    const c = d.corretores.find((x) => x.id === escolha.corretor), dono = nomeNaBolinha(c && { nome: c.nome, dono: c.id === eleId });
    const nomeRes = escolha.corretor === eleId ? "no seu nome" : `no nome de ${dono}`;
    setSalvandoSel(true); setErroSel("");
    try {
      await onMarcarStatusLotes(atual.id, entra, "reservado", { mudar: (p, por, agora) => pontoReservado(p, { para: escolha.para, dono, por, em: escolha.quando }, agora) });
    } catch (e: any) {
      setErroSel(e?.message || "Não consegui gravar a reserva. Nada foi postado no grupo.");
      setSalvandoSel(false);
      return;
    }
    // O nome já está na bolinha; a decisão é para o ranking. Falhou, o
    // aviso com "Tentar de novo" refaz só ela.
    void atribuir(lotes.map((l) => ({ emp: atual.id, k: l.k, q: l.quadra, l: l.lote, r: escolha.corretor, vermelho: false })), {
      titulo: `${entra.length} ${entra.length === 1 ? "lote" : "lotes"}`, mapa: atual.nome, rotulo: `Quem reservou: ${dono}`, dono,
    }).catch(() => undefined);
    const devId = atual.id;
    setSel([]);
    // Sem a caixinha: a reserva fica só no sistema — o passo (c)
    // nem é chamado e nada vai ao grupo.
    if (!escolha.grupo) {
      setPostPendente(null);
      setAvisoReserva(`Reserva feita ${nomeRes} — só no sistema, nada foi postado no grupo.`);
      setSalvandoSel(false);
      return;
    }
    setAvisoReserva("");
    try {
      const r = await onPostarReserva(devId, entra);
      if (r.postado) {
        setPostPendente(null);
        setAvisoReserva(r.envios?.length && r.envios.every((e) => e.jaPostado)
          ? `Reserva feita ${nomeRes} — a marcação desta reserva já estava no grupo ${r.grupos.join(", ")} como "Vendido"; não postei de novo.`
          : `Reserva feita ${nomeRes} e marcação postada no grupo ${r.grupos.join(", ")} como "Vendido".`);
      } else if (r.motivo === "inconfirmado") {
        // A resposta do post se perdeu e a conferência não fechou:
        // cartão de NÃO CONFIRMADO (a marcação pode já estar no
        // grupo) — nunca o de "falhou". Tentar de novo é seguro.
        setPostPendente({ devId, lotes: entra, nomeReserva: nomeRes, gruposFalha: [], soJids: [], motivo: "inconfirmado", inconformado: true });
      } else {
        const falhas = (r.envios || []).filter((e) => !e.ok);
        setPostPendente({
          devId, lotes: entra, nomeReserva: nomeRes,
          gruposFalha: falhas.map((e) => e.grupo),
          soJids: falhas.map((e) => e.jid),
          motivo: r.motivo === "sem_grupo" ? "não achei o grupo deste empreendimento pra postar" : (falhas[0]?.erro || "o envio falhou"),
        });
      }
    } catch (e: any) {
      setPostPendente({ devId, lotes: entra, nomeReserva: nomeRes, gruposFalha: [], soJids: [], motivo: e?.message || "o envio falhou" });
    }
    setSalvandoSel(false);
  };
  const repostarReserva = async () => {
    if (!postPendente || !onPostarReserva) return;
    setRepostando(true);
    try {
      const r = await onPostarReserva(postPendente.devId, postPendente.lotes, postPendente.soJids.length ? postPendente.soJids : undefined);
      if (r.postado) {
        setPostPendente(null);
        setAvisoReserva(r.envios?.length && r.envios.every((e) => e.jaPostado)
          ? `A marcação já estava no grupo ${r.grupos.join(", ")} — tinha postado da primeira vez; não postei de novo.`
          : `Marcação postada no grupo ${r.grupos.join(", ")}.`);
      } else if (r.motivo === "inconfirmado") {
        setPostPendente({ ...postPendente, gruposFalha: [], soJids: [], motivo: "inconfirmado", inconformado: true });
      } else {
        const falhas = (r.envios || []).filter((e) => !e.ok);
        setPostPendente({
          ...postPendente,
          gruposFalha: falhas.map((e) => e.grupo),
          soJids: falhas.map((e) => e.jid),
          motivo: r.motivo === "sem_grupo" ? postPendente.motivo : (falhas[0]?.erro || postPendente.motivo),
          inconformado: false,
        });
      }
    } catch { /* mantém o cartão como está pra ele tentar de novo */ }
    setRepostando(false);
  };
  // Blocos do fluxo da SELEÇÃO/RESERVA (aviso de sucesso, cartão de
  // falha do post e a barra/cartão de confirmação): eles FLUTUAM
  // sobre o rodapé do mapa, no mesmo padrão da barra do Ver Mapa
  // (App.tsx) — nunca ocupam espaço no layout. Motivo (bug do
  // Rafael, 28/12/2026 21:34): em fluxo, na tela cheia o mapa é
  // flex-1 e ENCOLHIA a cada passo do Reservar (a barra aparece →
  // vira o cartão de confirmação → some → entra o aviso), e a cada
  // repintada no tamanho novo o MapaToque segura a vista no
  // enquadramento — a vista "voltava pro meio" do mapa. No Iniciar
  // venda a barra flutua sobre o mapa, por isso o clique ficava no
  // lugar. Flutuando, nem o mapa muda de tamanho nem a página muda
  // de altura durante o fluxo: a vista fica onde ele está, do
  // início ao fim, igual ao Iniciar venda.
  const avisosDoMapa = (
    <>
      {avisoReserva && (
        <p role="status" className="pointer-events-auto rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900 shadow">{avisoReserva}</p>
      )}
      {avisoQuem && (
        <p role="status" className="pointer-events-auto rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900 shadow flex items-center gap-2"><span className="flex-1">{avisoQuem}</span><button type="button" onClick={() => setAvisoQuem("")} className="shrink-0 min-h-[36px] px-2 font-bold">OK</button></p>
      )}
      {postPendente && (
        <div role="alert" className="pointer-events-auto rounded-xl border border-amber-400 bg-amber-50 px-3 py-2.5 shadow">
          <p className="text-sm font-bold text-amber-900">{postPendente.inconformado ? "Reserva feita — não consegui confirmar o post no grupo" : "Reserva feita, mas a mensagem do grupo falhou"}</p>
          <p className="mt-0.5 text-[13px] text-amber-900">
            {postPendente.inconformado
              ? <>{agruparPorQuadra(postPendente.lotes).map((g) => `Q${g.quadra}: Lotes ${g.lotes.map((l) => l.lote).join(" e ")}`).join(" · ")} — {nomeMapaDe(d, postPendente.devId)} já está reservado {postPendente.nomeReserva}. A resposta do envio se perdeu na conexão e a conferência não fechou: a marcação PODE já estar no grupo. Tentar de novo é seguro — o sistema confere antes e não posta duas vezes.</>
              : <>{agruparPorQuadra(postPendente.lotes).map((g) => `Q${g.quadra}: Lotes ${g.lotes.map((l) => l.lote).join(" e ")}`).join(" · ")} — {nomeMapaDe(d, postPendente.devId)} já está reservado {postPendente.nomeReserva}; só o post no grupo{postPendente.gruposFalha.length ? ` (${postPendente.gruposFalha.join(", ")})` : ""} não saiu: {postPendente.motivo}.</>}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={repostando} onClick={() => void repostarReserva()} className="flex-1 min-h-[44px] rounded-xl bg-amber-500 text-white text-sm font-bold disabled:opacity-60">{repostando ? "Postando…" : "Tentar postar de novo"}</button>
            <button type="button" onClick={() => setPostPendente(null)} className="min-h-[44px] px-4 rounded-xl border border-amber-400 bg-white text-sm font-bold text-amber-900">Deixar pra depois</button>
          </div>
        </div>
      )}
    </>
  );
  const cfgLink = configDoLink(atual.id, mapasDoLink);
  const pontoUnico = itensSel.length === 1 ? porChave.get(itensSel[0].k) : null, sitUnico = pontoUnico ? todos[itensSel[0].k] : null;
  const dadosUnico = pontoUnico ? dadosDoLote(pontoUnico, {
    vendido: sitUnico?.tipo === "vendido" || sitUnico?.tipo === "semCorretor" ? info(itensSel[0]) : null,
    possivel: sitUnico?.tipo === "possivel" ? nomeC(d, sitUnico.c) : null, cfg: cfgLink, prazoHoras: d.prazoHoras, agoraMs,
  }) : null;
  const historicoUnico = pontoUnico ? montarHistoricoLote({ ponto: pontoUnico, info: atual.dev.lotesInfo?.[`${pontoUnico.quadra}-${pontoUnico.lote}`], venda: null, central: d, empId: atual.id }) : [];
  const blocoSelecao = (
    <>
      {itensSel.length > 0 && (
        <div className={`pointer-events-auto ${editando ? "" : "w-full max-w-md"}`}>
          {(
            <div className={editando ? "" : "rounded-2xl border border-slate-200 bg-white p-3 shadow"}>
              <PainelSelecaoLotes
                key={itensSel.length === 1 ? itensSel[0].k : "varios"}
                itens={itensSel} conta={contarSelecao(itensSel.map((p) => todos[p.k]?.tipo))} unico={dadosUnico}
                quadra={ultimoSel ? { nome: ultimoSel.quadra, total: vistosDaQuadra.length, toda: quadraToda, filtrada: vistosDaQuadra.length < lotesDaQuadra.length, onVirar: virarQuadra } : null}
                onTirar={(k) => setSel((s) => alternarSelecao(s, k))}
                onFechar={() => { setSel([]); setErroSel(""); }}
                onIniciarVenda={iniciarVendaSel}
                onMarcar={d.admin && onMarcarStatusLotes ? marcarSel : undefined}
                reservar={d.admin && onMarcarStatusLotes && onPostarReserva ? {
                  corretores: d.corretores.map((c) => ({ id: c.id, nome: c.nome, dono: c.id === eleId })), vender: cfgLink ? cfgLink.venderMeusReservados : null,
                  entram: divReserva.filter((x) => !x.b).length,
                  fora: divReserva.filter((x) => x.b).map(({ p, b }) => `Q${p.quadra} L${p.lote} — ${motivoBloqueioReserva(b!)}`),
                  onConfirmar: confirmarReservaSel,
                } : undefined}
                onTrocarTipo={d.admin && onMarcarStatusLotes ? (t: TipoReserva) => mudarReserva((p, por, agora) => pontoComTipo(p, t, por, agora), "reservado", true) : undefined}
                onCancelarReserva={d.admin && onMarcarStatusLotes ? () => mudarReserva((p, por, agora) => pontoCancelado(p, por, agora), "disponivel") : undefined}
                onEditarQuemVendeu={d.admin && selQuem.entram.some((p) => p.tipo !== "vencida") ? () => { setAvisoQuem(""); setQuemAberto(true); } : undefined}
                historico={historicoUnico.length ? <HistoricoDoPainel entradas={historicoUnico} /> : undefined}
                salvando={salvandoSel}
                erro={erroSel}
              />
            </div>
          )}
        </div>
      )}
    </>
  );
  // Na TELA CHEIA os blocos flutuantes NÃO entram (ordem dele,
  // 29/12/2026 11:43): com o cartão do Reservar aberto, ele girava
  // junto e cobria o mapa deitado inteiro. Em tela cheia é SÓ o mapa
  // (Sair, zoom e a faixa de informação) — a seleção fica preservada
  // nos estados e ele sai da tela cheia pra confirmar.
  const temBlocosReserva = !telaCheia && !!(avisoReserva || avisoQuem || postPendente || (!editando && itensSel.length > 0));
  // Conteúdo da linha de informação do lote tocado — o mesmo texto
  // embaixo do mapa (tela normal) e na faixa sobre o mapa (tela cheia).
  const conteudoInfo = () => toque ? <><b>Q{toque.quadra}, LT{toque.lote}</b>: {info(toque)}{(() => { const selo = seloInfo(toque); return selo ? <> <span className={`inline-block rounded-full px-2 py-0.5 align-middle text-[10px] font-black uppercase tracking-wide ${selo.classe}`}>{selo.rotulo}</span></> : null; })()}</> : "Toque em uma bolinha.";
  // Aberto/fechado DESTE cartão controlado aqui (29/12/2026,
  // correção do mapa fora do cartão): o mapa e a continuação vivem
  // FORA do Cartao (ver o retorno), então o estado de encolher —
  // com a mesma chave de localStorage que o Cartao sempre usou —
  // mora no MapaCorretor e o Cartao só obedece (props fechado/
  // onVirar). Fechou o cartão, some tudo junto, como sempre foi.
  const [fechadoMapa, setFechadoMapa] = useState(() => { try { return localStorage.getItem("monitoramento-mapa-fechado") === "1"; } catch { return false; } });
  const virarMapa = () => { const v = !fechadoMapa; setFechadoMapa(v); try { localStorage.setItem("monitoramento-mapa-fechado", v ? "1" : "0"); } catch { /* sem espaço */ } };
  return (
   <div className="space-y-3">
    {/* Importações em segundo plano (01/01/2027): a barrinha com
        o numerozinho mora aqui, no topo do sistema, enquanto
        houver importação rodando — e o resumo/falha ficam até
        ele dispensar. Só admin importa. */}
    {d.admin && <IndicadorImportacao onTerminou={() => onRecarregar?.()} nomeGrupo={(jid) => d.grupos.find((g) => g.jid === jid)?.nome} />}
    <Cartao chave="mapa" titulo="Mapa por corretor" resumo={`${atual.nome}${fx ? `, ${nomeDoPeriodo(per).toLowerCase()}` : ""}`} fechado={fechadoMapa} onVirar={virarMapa}>
      {/* Linha ÚNICA de controles (prévia aprovada pelo Rafael,
          29/12/2026): seletor do mapa, botão de data do período,
          botão Filtros e o chaveamento das reservas vencidas — os 4
          na mesma linha, no lugar das linhas empilhadas de antes.
          A linha solta do "Último PDF" saiu daqui: virou um
          cartãozinho branco sobre o mapa (mais abaixo).
          ENXUTADA (pedido dele, 01/01/2027, print das 23:04): a
          linha estava "muito grande, aparecendo muito" — alturas,
          fontes, ícones e respiros menores, sem tirar função
          nenhuma: seletor, data, Filtros com o selo e a chave das
          vencidas seguem os 4 na linha. A LISTA do seletor é
          SEMPRE alfabética (regra dele, 02/01/2027): o PDF mais
          recente não pula pra frente dela — quem decide o mapa da
          abertura é a memória do último que ele viu (ultimoMapa). */}
      <div className="relative mb-2 flex items-stretch gap-1">
        <select aria-label="Qual mapa?" value={atual.id} onChange={(e) => { escolheuRef.current = true; gravarUltimoMapa(usuario, e.target.value); setId(e.target.value); setMarcados(null); setStatusMarcados(null); setListaC(false); setToque(null); setSel([]); setErroSel(""); setAvisoReserva(""); }} className="min-w-0 flex-1 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-[13px] font-semibold text-slate-900">
          {porNome(devs).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
        </select>
        <CampoPeriodo per={per} dias={dias} agora={agora} total={fx ? Object.keys(pontos).length : 0} onMudar={(p) => { setMarcados(null); setStatusMarcados(null); setPer(p); }} />
        <button type="button" aria-expanded={listaC} onClick={() => setListaC((v) => !v)}
          className="shrink-0 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 flex items-center gap-1 text-slate-900 active:opacity-90">
          <Filter size={16} aria-hidden="true" className="shrink-0 text-[#4d7c2a]" />
          <span className="text-[13px] font-extrabold">Filtros</span>
          <span className="min-w-[20px] h-5 px-1 rounded-full bg-[#eef7e8] text-[#2f5d1f] text-[11px] font-black flex items-center justify-center">{marcasAtivas > 0 ? marcasAtivas : listaCorretores.length}</span>
        </button>
        <div className="shrink-0 flex flex-col items-center justify-between">
          <p className="text-[9px] font-semibold leading-[1.1] text-center text-slate-500">Reservas<br />vencidas</p>
          <Chave pequena on={vencidas} nome="Mostrar reservas vencidas" onMudar={setVencidas} />
        </div>
      </div>
      {listaC && (
        <div className="mb-1">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3">
            <p className="rounded-xl bg-[#eef7e8] px-3 py-2 text-[13px] font-semibold text-[#234d17]">Sem nada marcado, o mapa mostra tudo. Marque um ou mais itens pra filtrar — dá pra combinar status e corretores.</p>
            <div className="mt-2.5 flex items-baseline justify-between px-0.5">
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Status das bolinhas</p>
              <span className="flex items-baseline gap-2.5">
                {statusMarcados && <span className="text-xs font-bold text-[#2f5d1f]">{statusMarcados.length} marcado{statusMarcados.length > 1 ? "s" : ""}</span>}
                <button type="button" onClick={marcarTodosStatus} className="text-xs font-bold text-[#2f5d1f] underline underline-offset-2 py-0.5">{secaoTodaMarcada(statusMarcados, idsStatus) ? "Desmarcar todos" : "Selecionar todos"}</button>
              </span>
            </div>
            {linhasStatus.map((l) => (
              <label key={l.v} className="flex items-center gap-2.5 min-h-[48px] border-b border-slate-200/70 cursor-pointer">
                <input type="checkbox" checked={!!statusMarcados?.includes(l.v)} onChange={() => alternarStatus(l.v)} className="w-5 h-5 shrink-0 accent-[#4d7c2a]" />
                {l.bola === "x"
                  ? <span aria-hidden="true" className="w-5 h-5 shrink-0 rounded-full bg-[#8a97a5] text-white text-[11px] font-black flex items-center justify-center">✕</span>
                  : <MiniBola bola={l.bola} />}
                <span className="flex-1 min-w-0 text-sm font-semibold text-slate-900">{l.rotulo}</span>
                <b className="text-sm text-slate-900">{l.n}</b>
              </label>
            ))}
            <div className="mt-2.5 flex items-baseline justify-between px-0.5">
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Corretores</p>
              <span className="flex items-baseline gap-2.5">
                {marcados && <span className="text-xs font-bold text-[#2f5d1f]">{marcados.length} marcado{marcados.length > 1 ? "s" : ""}</span>}
                {listaCorretores.length > 0 && <button type="button" onClick={marcarTodosCorretores} className="text-xs font-bold text-[#2f5d1f] underline underline-offset-2 py-0.5">{secaoTodaMarcada(marcados, idsCorretores) ? "Desmarcar todos" : "Selecionar todos"}</button>}
              </span>
            </div>
            {listaCorretores.map((c) => (
              <label key={c.id} className="flex items-center gap-2.5 min-h-[48px] border-b border-slate-200/70 cursor-pointer">
                <input type="checkbox" checked={!!marcados?.includes(c.id)} onChange={() => alternarCorretor(c.id)} className="w-5 h-5 shrink-0 accent-[#4d7c2a]" />
                <MiniBola bola={{ cor: cor(c.id), metade: "#e02020" }} />
                <span className="flex-1 min-w-0 text-sm font-semibold text-slate-900">{c.nome}</span>
                <span className="text-xs text-slate-500">{contagemC(c)}</span>
              </label>
            ))}
            {!listaCorretores.length && <p className="text-sm text-slate-500 py-3">Nenhum corretor marcou neste mapa.</p>}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => { setMarcados(null); setStatusMarcados(null); }} className="flex-1 min-h-[44px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900">Limpar</button>
              <button type="button" onClick={() => setListaC(false)} className="flex-1 min-h-[44px] rounded-full bg-[#1f3010] text-white text-sm font-bold">Pronto</button>
            </div>
          </div>
        </div>
      )}
      {/* A LEGENDA SAIU DAQUI (ordem dele, 30/12/2026, print
          anotado das 08:31): ela ficava neste cartão e quebrava
          em duas linhas — o "Possível venda" caía pra segunda.
          Agora ela mora na continuação, logo abaixo do mapa,
          junto/antes da linha de informação, com os 4 itens numa
          linha só (ver a continuação, mais abaixo). */}
    </Cartao>
    {/* O MAPA SAIU DO CARTÃO (correção 29/12/2026, print das
        21:22): no iPhone dele o mapa renderizava no lugar certo
        (largura da tela, layout conferido pelas posições dos
        botões de zoom), mas a PINTURA de tudo que passava da caixa
        do cartão era cortada exatamente na caixa de preenchimento
        do cartão (29→361px dos 390 da tela): o cartãozinho virava
        "ltimo PDF" e os botões de expandir e zoom + ficavam meio
        fora. O cartão (borda + raio + sombra) é quem recorta a
        pintura no WebKit do iPhone — nem a versão 100vw nem a das
        margens de 45px escapavam, porque o mapa continuava DENTRO
        do cartão. Agora o mapa é bloco próprio na coluna: sangra
        só os respiros do main e da página (28px no celular) e não
        atravessa cartão nenhum. Fechado o cartão (fechadoMapa),
        some o mapa junto. */}
    {!fechadoMapa && (
      <div data-editando={editando || undefined} className={editando ? "fixed inset-0 !m-0 z-[99999] bg-white flex flex-col" : telaCheia ? "fixed inset-0 z-[99999] bg-slate-100 flex flex-col gap-2 overflow-y-auto" : undefined}
        style={telaCheia ? { padding: "calc(0.5rem + env(safe-area-inset-top, 0px)) calc(0.5rem + env(safe-area-inset-right, 0px)) calc(0.5rem + env(safe-area-inset-bottom, 0px)) calc(0.5rem + env(safe-area-inset-left, 0px))", ...(girar ? { top: "50%", left: "50%", right: "auto", bottom: "auto", width: "100dvh", height: "100dvw", transform: "translate(-50%, -50%) rotate(90deg)" } : {}) } : undefined}>
      {/* Largura total: fora da tela cheia, SÓ O MAPA vai de BORDA
          A BORDA da tela (classe mapa-borda-a-borda no index.css) —
          e ele é bloco PRÓPRIO na coluna, FORA do cartão das opções
          (correção 29/12/2026, print das 21:22: dentro do cartão, o
          WebKit do iPhone cortava a PINTURA de tudo que passava da
          caixa de preenchimento do cartão, com o layout já em
          largura total — "ltimo PDF", expandir e zoom cortados).
          Fora do cartão, o sangramento é só main + página (28px no
          celular). Dentro da tela cheia a camada já é a tela
          inteira e o mapa segue o flex. */}
      <div className={`relative overflow-hidden ${editando ? "flex-1 min-h-0" : `rounded-2xl ${telaCheia ? "flex-1 min-h-0" : "h-[270px] sm:h-[360px] mapa-borda-a-borda max-lg:rounded-none"}`}`}>
        <MapaToque key={atual.id} ref={mapaRef} dev={atual.dev} bolas={bolas} escolhidos={sel} girado={girar} semZoom={editando} onTocar={(p) => { setToque(p); setSel((s) => alternarSelecao(s, p.k)); }} className="absolute inset-0" />
        {/* Pilha do canto superior esquerdo do mapa (prévia
            aprovada, 29/12/2026): o cartãozinho branco do "Último
            PDF" e, LOGO ABAIXO dele, o botão de expandir — o botão
            desceu porque o cartãozinho ficou com o canto. Na tela
            cheia o cartãozinho some (lá é só o mapa) e fica só o
            botão "Sair", no mesmo canto.
            DISCRETO (pedido dele, 01/01/2027, print das 23:04): o
            cartãozinho ocupava espaço demais com DUAS linhas — a
            do horário e a do modo ("Só quando eu tocar"). Agora é
            UMA linha só, compacta, só com a informação do último
            PDF e a setinha de que é tocável; o modo de atualização
            NÃO fica mais na frente: ele mora dentro da folha que
            abre no toque (FolhaAtualizacaoMapa, que já traz as
            três escolhas e o aviso de mapa novo). Com mapa novo
            esperando, o cartãozinho segue âmbar — é só a cor, sem
            linha extra. */}
        {!editando && <div className="absolute left-2.5 top-2.5 z-10 flex flex-col items-start gap-2">
          {!telaCheia && (d.admin ? (
            <button type="button" aria-haspopup="dialog" aria-label="Último PDF — abrir atualização do mapa" onClick={() => setAtualizacaoAberta(true)}
              className={`rounded-lg px-2 py-1 text-left text-[11px] font-semibold leading-tight shadow ${temNovo ? "border border-amber-400 bg-amber-50 text-amber-900" : "bg-white text-slate-600"}`}>
              {pdfAuto ? <>Último PDF: <b className="text-slate-900">{quandoCurto(pdfAuto.em)}</b></> : "Sem PDF nos últimos 45 dias"} <span aria-hidden="true" className="text-slate-400">▾</span>
            </button>
          ) : (
            <p className="rounded-lg bg-white px-2 py-1 text-[11px] font-semibold leading-tight text-slate-600 shadow">
              {pdfAuto ? <>Último PDF: <b className="text-slate-900">{quandoCurto(pdfAuto.em)}</b></> : "Sem PDF nos últimos 45 dias"}
            </p>
          ))}
          <button type="button" onClick={() => setTelaCheia((v) => !v)} aria-label={telaCheia ? "Sair da tela cheia" : "Ver o mapa em tela cheia"} aria-pressed={telaCheia}
            className={`h-11 rounded-xl bg-white shadow-md flex items-center justify-center gap-1.5 text-slate-900 ${telaCheia ? "px-3.5 text-sm font-bold" : "w-11"}`}>
            {telaCheia ? <><Minimize2 size={18} />Sair</> : <Maximize2 size={20} />}
          </button>
        </div>}
        {atualizandoMapa === atual.id && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/85 px-8">
            <div className="w-full max-w-xs"><BarraCarregando grande passos={["Buscando o último PDF no WhatsApp…", "Lendo os lotes…", "Atualizando as bolinhas…"]} /></div>
          </div>
        )}
        {/* Os blocos do fluxo de reservar flutuam sobre o rodapé do
            mapa (ver blocosReserva): a pilha não ocupa layout, então
            o mapa nunca muda de tamanho durante o fluxo. Fora dos
            cartões, o toque atravessa e o mapa segue arrastável. */}
        {temBlocosReserva && (
          <div ref={pilhaRef} className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex max-h-[calc(100%-4rem)] flex-col gap-2 overflow-y-auto">
            {avisosDoMapa}
            {!editando && blocoSelecao}
          </div>
        )}
        {/* Na tela cheia, a informação do lote vira uma FAIXA fina
            sobre a base do mapa (prévia aprovada da paisagem): a
            linha de baixo some e nada mais divide a tela com o mapa. */}
        {telaCheia && (
          <p role="status" className="absolute inset-x-0 bottom-0 z-10 bg-slate-900/70 px-3 py-1.5 text-[13px] text-white">{conteudoInfo()}</p>
        )}
      </div>
      {editando && (
        <div className="relative z-10 -mt-4 shrink-0 max-h-[64dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-white px-4 pt-3.5 shadow-[0_-6px_18px_rgba(15,23,42,0.18)]" style={{ paddingBottom: "calc(0.9rem + env(safe-area-inset-bottom, 0px))" }}>{blocoSelecao}</div>
      )}
      </div>
    )}
    {!fechadoMapa && !telaCheia && (
     <section className="bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-2">
      {avisoMapa && (
        <p role="status" className={`mt-1 flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-semibold ${avisoMapa.erro ? "border-red-300 bg-red-50 text-red-900" : "border-emerald-300 bg-emerald-50 text-emerald-900"}`}>
          <span className="min-w-0 flex-1">{avisoMapa.texto}</span>
          <button type="button" onClick={() => setAvisoMapa(null)} className="shrink-0 min-h-[40px] px-2 font-bold">OK</button>
        </p>
      )}
      {fx && <p className="mt-2 text-xs text-slate-500">Em cinza: fora desse período.{semData > 0 && ` ${semData} vendidos não têm data guardada.`}</p>}
      {/* LEGENDA EM UMA LINHA SÓ, DEPOIS DO MAPA (ordem dele,
          30/12/2026, print anotado das 08:31): os 4 itens —
          Vendido · Reserva vencida · Contando · Possível venda —
          numa linha só, sem quebrar (flex-nowrap + whitespace-
          nowrap), com fonte (10px) e bolinha (15px) um pouco
          menores, o espaço distribuído (justify-between) e a
          linha sangrando o respiro lateral da continuação
          (-mx-4, com px-1 de volta) e o tracking-tight —
          medido em navegador a 390px e 360px: sem o
          sangramento os 4 itens somam ~344px e o último
          vazava do cartão (a caixa útil da continuação é
          ~300px); com ele, cabem com folga nas duas larguras.
          Antes ela ficava no cartão das opções e o "Possível
          venda" caía pra segunda linha. */}
      <div className="mt-2 -mx-4 flex flex-nowrap items-center justify-between gap-1 px-1 text-[10px] leading-tight tracking-tight text-slate-600" aria-label="Legenda das bolinhas">
        {([["Vendido", { cor: "#ffc400", metade: "#e02020" }], ["Reserva vencida", { cor: "#2563eb", marca: "vencida" }], ["Contando", { cor: "#ffc400", marca: "contando" }], ["Possível venda", { cor: "#ffc400", metade: "#e02020", marca: "duvida" }]] as [string, Bola][]).filter(([, b]) => b.marca !== "duvida" || d.ajustes.mostrarDuvida).map(([t, b]) => <span key={t} className="flex items-center gap-0.5 whitespace-nowrap"><span className="flex shrink-0 [&_svg]:h-[15px] [&_svg]:w-[15px]"><MiniBola bola={b} /></span>{t}</span>)}
      </div>
      {!telaCheia && <p role="status" className="min-h-[24px] mt-2 text-sm text-slate-900">{conteudoInfo()}</p>}
      {d.admin && !telaCheia && toque && ["semCorretor", "vendido", "possivel"].includes(todos[toque.k]?.tipo) && (
        <DeQuem key={`${atual.id}|${toque.k}`} d={d} atual={todos[toque.k].tipo === "vendido" ? todos[toque.k].c : ""} onSalvar={(c) => atribuir([{ emp: atual.id, k: toque.k, q: toque.quadra, l: toque.lote, r: c, vermelho: true }], { titulo: `Q${toque.quadra}, LT${toque.lote}`, mapa: atual.nome, rotulo: c ? `Vendido por ${nomeC(d, c)}` : "Sem corretor" })} />
      )}
      {fx && (
        <details key={chaveFx} className="mon-lista mt-1 border-t border-slate-200">
          <summary className="min-h-[44px] flex items-center justify-between cursor-pointer text-sm font-bold text-slate-900"><span>Ver lotes por data ({Object.entries(pontos).filter(([k, p]) => pontoVisivelNoFiltro(p, marcadosSet, statusSet, statusDaBolinha(k, p, cancSet))).length})</span><span className="mon-seta" aria-hidden="true">▾</span></summary>
          {dias.map(([x]) => {
            const doDia = Object.entries(pontos).filter(([k, p]) => p.lote?.em && diaDe(p.lote.em) === x && pontoVisivelNoFiltro(p, marcadosSet, statusSet, statusDaBolinha(k, p, cancSet))).map(([, p]) => p);
            if (!doDia.length) return null;
            return (
              <div key={x} className="mb-2">
                <p className="mt-2 rounded-lg bg-slate-100 px-2.5 py-1.5 text-sm font-bold text-slate-900">{tituloDoDia(x, agora)} ({doDia.length})</p>
                {d.corretores.map((c) => {
                  const meus = doDia.filter((p) => p.c === c.id);
                  if (!meus.length) return null;
                  return (
                    <div key={c.id} className="flex items-start gap-2.5 py-2.5 border-b border-slate-100 last:border-0">
                      <span className="w-4 h-4 mt-0.5 rounded-full border border-slate-300 shrink-0" style={{ background: c.cor }} />
                      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900">{c.nome}</p>
                        {([["contando", "Contando"], ["vendido", "Vendido"], ["possivel", "Possível venda"], ["vencida", "Reserva vencida"]] as const).map(([t, r]) => {
                          const ls = meus.filter((p) => p.tipo === t).map((p) => p.lote!);
                          return ls.length ? <p key={t} className="text-sm text-slate-600">{r}: {porQuadra(ls).map(([q, l]) => `${q}, LT ${l}`).join("; ")}</p> : null;
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!n.porC.size && <p className="text-sm text-slate-500 py-2">Nenhum lote nesse período.</p>}
        </details>
      )}
      {quemAberto && (
        <FolhaQuemVendeu d={d} rotulos={selQuem.entram.map((p) => `Q${p.quadra} L${p.lote}`)} fora={selQuem.fora.length} salvando={false} erro="" aviso={avisoTroca(selQuem.entram)}
          onEscolher={aplicarQuemVendeu} onCancelar={() => setQuemAberto(false)} />
      )}
      {quemMarcarAberto && (
        <FolhaQuemVendeu d={d} rotulos={soltos(itensSel).map((p) => `Q${p.quadra} L${p.lote}`)} fora={0} salvando={salvandoMarcar} erro={erroMarcar} aviso={avisoTroca(itensSel)} rotuloFolha="Quem vendeu"
          onEscolher={(c) => void aplicarMarcarVendido(c)} onCancelar={() => setQuemMarcarAberto(false)} />
      )}
      {atualizacaoAberta && d.admin && (
        <FolhaAtualizacaoMapa key={atual.id} emp={atual.id} nome={atual.nome} inicial={quando} temNovo={temNovo}
          onFechar={() => setAtualizacaoAberta(false)}
          onSalvo={(ligouAuto) => { if (ligouAuto) void atualizarMapa(atual.id, atual.nome); else onRecarregar?.(); }}
          onAtualizar={() => void atualizarMapa(atual.id, atual.nome)}
          onImportar={() => { setAtualizacaoAberta(false); setImportarAberto(true); }} />
      )}
      {importarAberto && d.admin && (
        <FolhaImportar grupos={d.grupos.map((g) => ({ jid: g.jid, nome: g.nome }))} empreendimentos={d.empreendimentos}
          devFixo={{ id: atual.id, nome: atual.nome }} pdfEm={pdfAuto?.em || null}
          onFechar={() => setImportarAberto(false)} onImportado={() => onRecarregar?.()} />
      )}
      <button type="button" aria-expanded={baixar} onClick={() => setBaixar((v) => !v)} className="mt-2 w-full min-h-[46px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900 flex items-center justify-center gap-2"><Download size={16} />Baixar mapa</button>
      {baixar && <Baixar key={atual.id} d={d} dev={atual.dev} nome={atual.nome} soInicial={marcados && marcados.length === 1 && d.corretores.some((c) => c.id === marcados[0]) ? marcados[0] : ""} vencidasInicial={vencidas} per={per} />}
     </section>
    )}
   </div>
  );
}
/** Diz quem vendeu o lote da bolinha tocada. O Salvar fica
 *  SEMPRE habilitado (bug dele, 29/12/2026 13:26): antes ele
 *  nascia desabilitado enquanto o seletor mostrasse o mesmo
 *  nome já exibido na linha — mas esse nome é só a SUGESTÃO
 *  vinda da marcação (no caso dele, de uma marcação APAGADA no
 *  grupo, Q37 LT17/Heder Andrade), sem nenhuma decisão gravada.
 *  Ele abria o "Quem vendeu?", via o nome certo e não conseguia
 *  CONFIRMAR: botão esmaecido e morto, sem explicação. Agora o
 *  Salvar grava a decisão no servidor (inclusive confirmar o
 *  nome já sugerido, ou "Sem corretor") e mostra o "Salvo";
 *  erro de verdade aparece como erro, nunca como botão morto. */
function DeQuem({ d, atual, onSalvar }: { d: CentralTela; atual: string; onSalvar: (c: string) => Promise<void> }) {
  const [c, setC] = useState(atual);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const [salvo, setSalvo] = useState(false);
  const salvar = async () => {
    setIndo(true); setErro(""); setSalvo(false);
    try { await onSalvar(c); setSalvo(true); } catch (e: any) { setErro(e?.message || "Não consegui salvar."); }
    setIndo(false);
  };
  return (
    <div className="mt-1">
      <div className="flex items-end gap-2">
        <div className="flex-1 min-w-0"><Selecao nome="Quem vendeu?" valor={c} onMudar={(v) => { setC(v); setSalvo(false); }} opcoes={[{ v: "", t: "Sem corretor" }, ...d.corretores.map((x) => ({ v: x.id, t: x.nome }))]} /></div>
        <Pilula on disabled={indo} onClick={() => void salvar()}>{indo ? "Salvando…" : "Salvar"}</Pilula>
      </div>
      {salvo && !erro && <p role="status" className="text-sm font-semibold text-emerald-700">Salvo — a atribuição ficou gravada.</p>}
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
    </div>
  );
}
/** Folha de corretores da Central (30/12/2026, prévia aprovada):
 *  a lista do cadastro (bolinha na cor de cada um) + "Sem
 *  corretor". Nasceu pro "Editar quem vendeu" em lote e é a MESMA
 *  folha das escolhas AO MARCAR (extensão do mesmo dia): "Quem
 *  vendeu estes N lotes?" ao marcar vendido pela barra e "Quem
 *  reservou estes N lotes?" no botão Reservar — título, aviso de
 *  quem fica de fora e texto de seleção vazia vêm por prop, com
 *  os textos do Editar como padrão. Tocar num corretor ESCOLHE
 *  na hora (quem chama aplica a decisão dono:). */
function FolhaQuemVendeu({ aviso, d, rotulos, fora, salvando, erro, onEscolher, onCancelar, titulo, textoFora, textoVazio, rotuloFolha }: {
  d: CentralTela; rotulos: string[]; fora: number; salvando: boolean; erro: string;
  onEscolher: (c: string) => void; onCancelar: () => void;
  aviso?: string; titulo?: string; textoFora?: string; textoVazio?: string; rotuloFolha?: string;
}) {
  const n = rotulos.length;
  return (
    <div className="fixed inset-0 z-[100000] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={rotuloFolha || "Editar quem vendeu"}>
      <button type="button" aria-label="Fechar" onClick={onCancelar} className="absolute inset-0 bg-slate-900/50" />
      <div className="relative w-full max-w-lg max-h-[86vh] overflow-y-auto rounded-t-3xl bg-white px-4 pt-3 pb-4 shadow-2xl">
        <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-300" aria-hidden="true" />
        <p className="text-lg font-black text-slate-900">{titulo ?? <>Quem vendeu {n === 1 ? "este lote" : `estes ${n} lotes`}?</>}</p>
        {n > 0
          ? <p className="mt-0.5 text-sm text-slate-500">Vale {n === 1 ? "pra bolinha selecionada" : `pras ${n} bolinhas selecionadas`}: {rotulos.slice(0, 6).join(" · ")}{rotulos.length > 6 ? ` e mais ${rotulos.length - 6}` : ""}</p>
          : <p className="mt-0.5 text-sm font-semibold text-amber-700">{textoVazio ?? "Nenhum lote da seleção tem venda ou reserva marcada — nada pra atribuir aqui."}</p>}
        {aviso && <p className="mt-0.5 text-sm font-semibold text-amber-700">{aviso}</p>}
        {fora > 0 && <p className="mt-0.5 text-sm font-semibold text-amber-700">{textoFora ?? `${fora} ${fora === 1 ? "lote fica" : "lotes ficam"} de fora (livre, sem venda nem reserva marcada): nada muda ${fora === 1 ? "nele" : "neles"}.`}</p>}
        <div className="mt-2 divide-y divide-slate-100">
          <button type="button" disabled={salvando || !n} onClick={() => onEscolher("")}
            className="flex w-full min-h-[52px] items-center gap-3 text-left text-[15px] font-bold text-slate-900 active:bg-slate-50 disabled:opacity-50">
            <span className="w-6 h-6 shrink-0 rounded-full border border-slate-300 bg-slate-200" aria-hidden="true" />
            Sem corretor
          </button>
          {d.corretores.map((c) => (
            <button key={c.id} type="button" disabled={salvando || !n} onClick={() => onEscolher(c.id)}
              className="flex w-full min-h-[52px] items-center gap-3 text-left text-[15px] font-bold text-slate-900 active:bg-slate-50 disabled:opacity-50">
              <span className="w-6 h-6 shrink-0 rounded-full border border-white shadow" style={{ background: c.cor }} aria-hidden="true" />
              {c.nome}
            </button>
          ))}
        </div>
        {salvando && <p role="status" className="mt-1 text-sm font-semibold text-slate-500">Salvando…</p>}
        {erro && <p role="alert" className="mt-1 text-sm font-semibold text-red-700">{erro}</p>}
        <button type="button" onClick={onCancelar} disabled={salvando} className="mt-3 w-full min-h-[48px] rounded-xl border border-slate-300 bg-white text-[15px] font-bold text-slate-900 disabled:opacity-50">Cancelar</button>
      </div>
    </div>
  );
}
function Baixar({ d, dev, nome, soInicial, vencidasInicial, per }: { d: CentralTela; dev: any; nome: string; soInicial: string; vencidasInicial: boolean; per: Per }) {
  const [forma, setForma] = useState<FormaMapa>("lista");
  // Folha do cliente (pedido dele, 02/01/2027): reservado sai como
  // vendido pro cliente — nasce ligado na forma cliente; ele pode
  // desligar pra ver os reservados como reservados (amarelo).
  const [resVend, setResVend] = useState(true);
  const [vencidas, setVencidas] = useState(vencidasInicial);
  const [so, setSo] = useState(soInicial);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  // O mapa de cliente mostra o que está livre agora: não usa o período.
  const fx = forma === "cliente" ? null : faixaDoPeriodo(per, +new Date(d.agora));
  const pontos = useMemo(() => pontosNoPeriodo(pontosPorCorretor(dev, d.lotes, forma !== "cliente" && vencidas, d.ajustes.mostrarDuvida), fx), [dev, d, forma, vencidas, fx?.join()]);
  const quem = d.corretores.filter((c) => Object.values(pontos).some((p) => p.c === c.id));
  const vai = async (tipo: "pdf" | "png") => {
    setIndo(true); setErro("");
    try { await baixarMapa({ dev, titulo: nome, pontos, corretores: d.corretores, horarios: d.horarios, forma, vencidas, duvida: d.ajustes.mostrarDuvida, so: quem.some((c) => c.id === so) ? so : "", periodo: fx ? nomeDoPeriodo(per) : "", reservadoComoVendido: resVend }, tipo); }
    catch (e: any) { setErro(e?.message || "Não consegui montar o arquivo."); }
    setIndo(false);
  };
  return (
    <div className="mt-2 rounded-2xl bg-slate-50 p-3 space-y-3">
      <div><p className="text-xs text-slate-500 mb-1">O que baixar</p><div className="flex flex-wrap gap-2">{([["lista", "Mapa e lista"], ["mapa", "Só o mapa"], ["cliente", "Para cliente"]] as const).map(([v, t]) => <Pilula key={v} on={forma === v} onClick={() => setForma(v)}>{t}</Pilula>)}</div></div>
      {forma !== "cliente" && <>
        <div><p className="text-xs text-slate-500 mb-1">Reservas vencidas</p><div className="flex gap-2"><Pilula on={vencidas} onClick={() => setVencidas(true)}>Mostrar</Pilula><Pilula on={!vencidas} onClick={() => setVencidas(false)}>Esconder</Pilula></div></div>
        <Selecao nome="Corretor" valor={so} onMudar={setSo} opcoes={[{ v: "", t: "Todos" }, ...quem.map((c) => ({ v: c.id, t: c.nome }))]} />
      </>}
      {fx && <p className="text-xs text-slate-600">Vai sair com o período: <b>{nomeDoPeriodo(per)}</b>.</p>}
      {forma === "cliente" && <>
        <p className="text-xs text-slate-500">Sem nome de corretor. As contagens da legenda são livre, reservado e vendido.</p>
        <div><p className="text-xs text-slate-500 mb-1">Reservados no mapa do cliente</p><div className="flex gap-2"><Pilula on={resVend} onClick={() => setResVend(true)}>Como vendidos</Pilula><Pilula on={!resVend} onClick={() => setResVend(false)}>Como reservados</Pilula></div></div>
      </>}
      <div className="flex gap-2 items-center"><Pilula on disabled={indo} onClick={() => void vai("pdf")}>Baixar PDF</Pilula><Pilula disabled={indo} onClick={() => void vai("png")}>Baixar imagem</Pilula>{indo && <Loader2 size={18} className="animate-spin text-slate-500" />}</div>
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
    </div>
  );
}

// ── Mapas recebidos ─────────────────────────────────────────────
function Mapas({ d, aoErrar }: { d: CentralTela; aoErrar: (t: string) => void }) {
  const abrir = async (id: string) => {
    const aba = window.open("", "_blank");
    const j = await authFetch(`/api/monitoramento/pdfs/${encodeURIComponent(id)}/url`).then((r) => r.json()).catch(() => null);
    if (j?.url && aba) aba.location.href = new URL(j.url, window.location.origin).href;
    else { aba?.close(); aoErrar(j?.error || "Não consegui abrir o PDF."); }
  };
  return (
    <Cartao chave="mapas" titulo="Mapas recebidos" resumo={d.mapas.length ? `${d.mapas.length} ${d.mapas.length > 1 ? "mapas" : "mapa"}, último em ${quandoCurto(d.mapas[0].em)}` : "Nenhum"}>
      {d.mapas.length ? <VerTodos itens={d.mapas} primeiros={4} render={(m) => (
        <div key={m.id} className="py-2 border-t border-slate-100 first:border-t-0 flex items-center justify-between gap-3">
          <div className="min-w-0"><p className="text-sm font-bold text-slate-900">{m.nome}</p><p className="text-xs text-slate-500">{quandoCurto(m.em)}{m.vermelhos ? ` · ${m.vermelhos} vendidos` : m.erro ? ` · ${m.erro}` : ""}</p></div>
          {d.admin && <Pilula onClick={() => void abrir(m.id)}>Abrir</Pilula>}
        </div>)} /> : <p className="text-sm text-slate-500">Nenhum mapa recebido.</p>}
    </Cartao>
  );
}

// ── Grupos monitorados ──────────────────────────────────────────
function Grupos({ d, mandar, abrir }: { d: CentralTela; mandar: Mandar; abrir: AbrirConversa }) {
  const [aberto, setAberto] = useState("");
  const [add, setAdd] = useState<{ jid: string; nome: string }[] | "carregando" | null>(null);
  const [busca, setBusca] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const tentar = async (f: () => Promise<void>) => {
    setOcupado(true); setErro("");
    try { await f(); } catch (e: any) { setErro(e?.message || "Não consegui salvar."); }
    setOcupado(false);
  };
  const ajustar = (g: GrupoTela, m: Partial<GrupoTela>) => {
    const novo = { ler: g.ler, pdf: g.pdf, emps: d.ajustes.grupos[g.jid]?.emps || [], ...("ler" in m ? { ler: m.ler! } : {}), ...("pdf" in m ? { pdf: m.pdf! } : {}), ...(m.emps ? { emps: m.emps } : {}) };
    return tentar(() => mandar("central/config", { ajustes: { ...d.ajustes, grupos: { ...d.ajustes.grupos, [g.jid]: novo } } }));
  };
  // A lista de grupos do WhatsApp: a mesma da antiga ativação.
  const lista = async () => {
    const j = await authFetch("/api/monitoramento/grupos").then((r) => r.json()).catch(() => null);
    if (!j?.grupos?.length) throw new Error(j?.mensagem || "Não consegui ler os grupos do WhatsApp.");
    return j.grupos as { jid: string; nome: string; selecionado: boolean; empreendimento: string }[];
  };
  const mudarLista = (mudar: (jids: string[]) => string[], nome?: { jid: string; nome: string }) => tentar(async () => {
    const jids = mudar(d.grupos.map((g) => g.jid));
    await mandar("grupos", {
      grupos: jids.map((jid) => ({ jid, empreendimento: "__MULTI__" })),
      todos: [...new Set([...d.grupos.map((g) => g.jid), ...jids])],
      nomes: Object.fromEntries([...d.grupos.map((g) => [g.jid, g.nome]), ...(nome ? [[nome.jid, nome.nome]] : [])]),
    });
  });
  const abrirAdd = async () => {
    if (add) { setAdd(null); return; }
    setAdd("carregando"); setErro("");
    try { setAdd(await lista()); } catch (e: any) { setAdd(null); setErro(e.message); }
  };
  const nomes = (g: GrupoTela) => g.emps.map((e) => semEtapa(nomeMapaDe(d, e))).filter(Boolean);
  return (
    <Cartao chave="grupos" titulo={<>Grupos monitorados <span className="font-medium text-slate-500">· {d.grupos.length}</span></>}>
      {d.grupos.map((g) => (
        <div key={g.jid} className="border-t border-slate-100 first:border-t-0 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <button type="button" disabled={!d.admin} aria-expanded={aberto === g.jid} onClick={() => setAberto(aberto === g.jid ? "" : g.jid)} className="min-w-0 flex-1 text-left">
              <span className="block text-[15px] font-bold text-slate-900">{g.nome}</span>
              <span className="block text-xs text-slate-500">{!g.ler && !g.pdf ? "Desligado" : nomes(g).slice(0, 4).join(", ") + (nomes(g).length > 4 ? ` e mais ${nomes(g).length - 4}` : "") || "Escolha os empreendimentos"}</span>
              {d.admin && <span className="block text-xs font-bold text-[#4d7c2a] mt-0.5">{aberto === g.jid ? "Fechar ▴" : "Opções ▾"}</span>}
            </button>
            {d.admin && <Chave on={g.ler || g.pdf} disabled={ocupado} nome={`Monitorar ${g.nome}`} onMudar={(v) => void ajustar(g, { ler: v, pdf: v })} />}
          </div>
          {aberto === g.jid && d.admin && (
            <div className="mt-2 rounded-2xl bg-slate-50 p-3">
              <Opcao titulo="Ler marcações" texto="Lote vendido ou reservado"><Chave on={g.ler} disabled={ocupado} nome="Ler marcações" onMudar={(v) => void ajustar(g, { ler: v })} /></Opcao>
              <Opcao titulo="Ler mapas em PDF" texto="Atualiza as bolinhas"><Chave on={g.pdf} disabled={ocupado} nome="Ler mapas em PDF" onMudar={(v) => void ajustar(g, { pdf: v })} /></Opcao>
              <p className="text-sm font-semibold text-slate-900 pt-2.5 border-t border-slate-100 mb-2">Empreendimentos deste grupo</p>
              <div className="flex flex-wrap gap-2">
                {porNome(d.empreendimentos).map((e) => <Pilula key={e.id} on={g.emps.includes(e.id)} disabled={ocupado} onClick={() => {
                  const ids = g.emps.includes(e.id) ? g.emps.filter((x) => x !== e.id) : [...g.emps, e.id];
                  void ajustar(g, { emps: ids });
                }}>{semEtapa(e.nome)}</Pilula>)}
              </div>
              <div className="flex gap-2 mt-3 pt-3 border-t border-slate-200"><Pilula onClick={() => abrir({ jid: g.jid, mensagemId: "" }, { area: "grupos" })}>Ver conversa</Pilula><Pilula vermelho disabled={ocupado} onClick={() => { if (window.confirm(`Tirar "${g.nome}" da lista? As mensagens não são apagadas.`)) void mudarLista((j) => j.filter((x) => x !== g.jid)); }}>Tirar da lista</Pilula></div>
            </div>
          )}
        </div>
      ))}
      {erro && <p role="alert" className="text-sm font-semibold text-red-700 my-2">{erro}</p>}
      {d.admin && <button type="button" aria-expanded={!!add} onClick={() => void abrirAdd()} className="mt-2 w-full min-h-[46px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900">{add ? "Fechar" : "+ Adicionar grupo"}</button>}
      {add === "carregando" && <p className="text-sm text-slate-500 py-3 text-center">Lendo os grupos do WhatsApp…</p>}
      {Array.isArray(add) && (
        <div className="mt-2">
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar grupo" className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3 text-base" />
          {add.filter((x) => x.nome && !d.grupos.some((g) => g.jid === x.jid) && x.nome.toLowerCase().includes(busca.trim().toLowerCase())).slice(0, 60).map((x) => (
            <Opcao key={x.jid} titulo={x.nome}><Pilula disabled={ocupado} onClick={() => void mudarLista((j) => [...j, x.jid], x)}>Adicionar</Pilula></Opcao>
          ))}
        </div>
      )}
    </Cartao>
  );
}
