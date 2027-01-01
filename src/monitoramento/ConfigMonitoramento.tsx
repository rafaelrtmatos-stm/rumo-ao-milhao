// Aba Configuração do Monitoramento. Quase tudo salva na hora;
// a exceção é a ordem dos blocos do Painel: ela monta no
// rascunho, mexendo à vontade, e só grava no OK (ajuste dele,
// 29/12/2026 — salvar a cada toque deixava cada subida lenta).
// É a tela que a engrenagem da página abre (29/12/2026): as
// configurações DESTA aba moram aqui — a primeira é a ordem dos
// blocos do Painel, pedido dele.
import React, { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { ConexaoWhatsappLive } from "./ConexaoWhatsapp";
import type { Mandar } from "./CentralMonitoramento";
import type { AjustesTela, CentralTela, CorretorTela } from "./centralTela";
import { BLOCOS_MONITORAMENTO, mesmaOrdem, moverBloco, ordenarBlocos } from "./ordemBlocos";
import { Cartao, Chave, Opcao, Pilula } from "./pecasCentral";
import { FolhaImportar } from "./FolhaImportar";

export function ConfigMonitoramento({ d, mandar, onImportar }: { d: CentralTela; mandar: Mandar; onImportar?: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [importarAberto, setImportarAberto] = useState(false);
  const [erro, setErro] = useState("");
  const [juntar, setJuntar] = useState<string[] | null>(null);
  const salvar = async (corpo: any) => {
    setOcupado(true); setErro("");
    try { await mandar("central/config", corpo); } catch (e: any) { setErro(e?.message || "Não consegui salvar."); }
    setOcupado(false);
  };
  /** A gravação ÚNICA da ordem dos blocos, no OK do cartão:
   *  devolve true quando gravou (o mandar resolve depois de
   *  recarregar a Central, então d.ordemBlocos já volta novo). */
  const salvarOrdemBlocos = async (ordemBlocos: string[]): Promise<boolean> => {
    setOcupado(true); setErro("");
    try { await mandar("central/config", { ordemBlocos }); return true; }
    catch (e: any) { setErro(e?.message || "Não consegui salvar."); return false; }
    finally { setOcupado(false); }
  };
  const aj = (m: Partial<AjustesTela>) => void salvar({ ajustes: { ...d.ajustes, ...m } });
  const passo = (nome: string, valor: string, menos: () => void, mais: () => void) => (
    <div className="flex items-center gap-1.5 shrink-0">
      <button type="button" disabled={ocupado} aria-label={`Diminuir ${nome}`} onClick={menos} className="w-11 h-11 rounded-xl border border-slate-300 bg-white text-xl font-bold disabled:opacity-50">−</button>
      <b className="min-w-[56px] text-center text-sm tabular-nums">{valor}</b>
      <button type="button" disabled={ocupado} aria-label={`Aumentar ${nome}`} onClick={mais} className="w-11 h-11 rounded-xl border border-slate-300 bg-white text-xl font-bold disabled:opacity-50">+</button>
    </div>
  );
  const corretores = (f: (l: CorretorTela[]) => CorretorTela[]) => salvar({ corretores: f(d.corretores) });
  const juntarAgora = async () => {
    const [fica, ...saem] = d.corretores.filter((c) => juntar!.includes(c.id)).sort((a, b) => Number(!!b.dono) - Number(!!a.dono));
    await corretores((l) => l.filter((c) => !saem.includes(c)).map((c) => c === fica ? {
      ...c, dono: c.dono || saem.some((s) => s.dono),
      nomes: [...(c.nomes || []), ...saem.flatMap((s) => [s.nome, ...(s.nomes || [])])], jids: [...(c.jids || []), ...saem.flatMap((s) => s.jids || [])],
      antigos: [...(c.antigos || []), ...saem.flatMap((s) => [s.id, ...(s.antigos || [])])],
    } : c));
    setJuntar(null);
  };
  return (
    <>
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
      <Cartao chave="config-ordem" titulo="Ordem dos blocos do Painel">
        <OrdemDosBlocos d={d} salvando={ocupado} onSalvarOrdem={salvarOrdemBlocos} />
      </Cartao>
      <Cartao chave="config-whatsapp" titulo="WhatsApp"><ConexaoWhatsappLive /></Cartao>
      <Cartao chave="config-importar" titulo="Importar">
        <p className="text-sm text-slate-600">A porta manual do que o automático não trouxe: um mapa salvo fora do grupo, ou a conversa exportada do WhatsApp de um grupo monitorado — entra só o que o sistema ainda não tem.</p>
        <button type="button" onClick={() => setImportarAberto(true)} className="mt-3 w-full min-h-[46px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900">Importar mapa ou conversa</button>
        {importarAberto && (
          <FolhaImportar grupos={d.grupos.map((g) => ({ jid: g.jid, nome: g.nome }))} empreendimentos={d.empreendimentos}
            onFechar={() => setImportarAberto(false)} onImportado={() => onImportar?.()} />
        )}
      </Cartao>
      <Cartao chave="config-reserva" titulo="Reserva">
        <Opcao titulo="Tempo da reserva" texto="Vale para as próximas marcações">{passo("o tempo", `${d.prazoHoras}h`, () => void salvar({ prazoHoras: Math.max(1, d.prazoHoras - 1) }), () => void salvar({ prazoHoras: Math.min(168, d.prazoHoras + 1) }))}</Opcao>
        <Opcao titulo="Avisar antes de vencer" texto="Só na sua tela do Monitoramento">{passo("o aviso", `${d.avisoMin} min`, () => void salvar({ avisoMin: Math.max(0, d.avisoMin - 15) }), () => void salvar({ avisoMin: Math.min(720, d.avisoMin + 15) }))}</Opcao>
      </Cartao>
      <Cartao chave="config-ranking" titulo="Ranking">
        <Opcao titulo="Perde ponto se não sair no mapa" texto="Depois que a reserva vence"><Chave on={d.ajustes.rankingPerde} disabled={ocupado} nome="Perde ponto se não sair no mapa" onMudar={(v) => aj({ rankingPerde: v })} /></Opcao>
        <Opcao titulo="Mostrar “?” no mapa" texto="Possível venda ou vendido sem corretor"><Chave on={d.ajustes.mostrarDuvida} disabled={ocupado} nome="Mostrar ? no mapa" onMudar={(v) => aj({ mostrarDuvida: v })} /></Opcao>
        <Opcao titulo="Contar o “?” como venda" texto="Se desligado, espera você confirmar"><Chave on={d.ajustes.contarDuvida} disabled={ocupado} nome="Contar possível venda" onMudar={(v) => aj({ contarDuvida: v })} /></Opcao>
      </Cartao>
      <Cartao chave="config-bolinhas" titulo="Mapa e bolinhas">
        <Opcao titulo="Atualizar bolinhas pelo PDF" texto="Quando chega mapa novo no grupo"><Chave on={d.ajustes.bolinhasPdf} disabled={ocupado} nome="Atualizar bolinhas pelo PDF" onMudar={(v) => aj({ bolinhasPdf: v })} /></Opcao>
        <Opcao titulo="Ignorar tabela de preço" texto="Não conta como mapa"><Chave on={d.ajustes.ignorarTabelaPreco} disabled={ocupado} nome="Ignorar tabela de preço" onMudar={(v) => aj({ ignorarTabelaPreco: v })} /></Opcao>
        <Opcao titulo="Vendido nunca volta a livre sozinho" texto="Só você libera"><Chave on={d.ajustes.vendidoNuncaVolta} disabled={ocupado} nome="Vendido nunca volta a livre sozinho" onMudar={(v) => aj({ vendidoNuncaVolta: v })} /></Opcao>
      </Cartao>
      <Cartao chave="config-corretores" titulo="Corretores">
        {d.corretores.map((c) => (
          <LinhaCorretor key={c.id + c.nome + c.cor} c={c} ocupado={ocupado} escolhendo={!!juntar} marcado={!!juntar?.includes(c.id)}
            onMarcar={() => setJuntar((j) => (j!.includes(c.id) ? j!.filter((x) => x !== c.id) : [...j!, c.id]))}
            onSalvar={(m) => void corretores((l) => l.map((x) => (x.id === c.id ? { ...x, ...m, ...(m.nome ? { nomes: [...(x.nomes || []), x.nome] } : {}) } : x)))} />
        ))}
        {!juntar ? <button type="button" onClick={() => setJuntar([])} className="mt-3 w-full min-h-[46px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900">Juntar nomes repetidos</button> : (
          <div className="mt-3">
            <p className="text-xs text-slate-500 mb-2">Marque os nomes que são da mesma pessoa.</p>
            <div className="flex gap-2"><Pilula on disabled={ocupado || juntar.length < 2} onClick={() => void juntarAgora()}>Juntar{juntar.length > 1 ? ` ${juntar.length}` : ""}</Pilula><Pilula onClick={() => setJuntar(null)}>Cancelar</Pilula></div>
          </div>
        )}
      </Cartao>
    </>
  );
}

/** Ordem dos blocos do Painel (pedido dele, 29/12/2026; ajuste
 *  do mesmo dia, 18:04): as setas mexem SÓ no rascunho local —
 *  sobe e desce na hora, sem gravar nada — e o botão OK grava a
 *  ordem inteira de uma vez (POST central/config com
 *  `ordemBlocos`, a mesma rota/persistência por usuário de
 *  sempre). Sair do painel sem dar OK descarta o rascunho: o
 *  estado mora neste componente, que desmonta ao sair, e nada é
 *  gravado sem o OK. Sem rascunho, a lista mostrada é a ordem
 *  vigente (salva juntada com a padrão, em ordenarBlocos). */
function OrdemDosBlocos({ d, salvando, onSalvarOrdem }: { d: CentralTela; salvando: boolean; onSalvarOrdem: (ordem: string[]) => Promise<boolean> }) {
  const salva = ordenarBlocos(d.ordemBlocos);
  const [rascunho, setRascunho] = useState<string[] | null>(null);
  const [confirmou, setConfirmou] = useState(false);
  const ordem = rascunho ?? salva;
  const mudou = rascunho !== null && !mesmaOrdem(rascunho, salva);
  const mover = (id: string, dir: -1 | 1) => { setConfirmou(false); setRascunho(moverBloco(ordem, id, dir)); };
  const darOk = async () => { if (await onSalvarOrdem(ordem)) { setRascunho(null); setConfirmou(true); } };
  const seta = "w-11 h-11 shrink-0 rounded-xl border border-slate-300 bg-white flex items-center justify-center text-slate-800 disabled:opacity-40 active:scale-95";
  return (
    <>
      <p className="text-xs text-slate-500 pb-1">O que vem primeiro no Painel do Monitoramento. Suba e desça à vontade: nada salva até você tocar em OK. Se sair sem dar OK, fica a ordem salva.</p>
      {ordem.map((id, i) => {
        const b = BLOCOS_MONITORAMENTO.find((x) => x.id === id);
        if (!b) return null;
        return (
          <div key={id} className="flex items-center gap-2 min-h-[52px] border-t border-slate-100 first:border-t-0 py-1">
            <div className="flex-1 min-w-0">
              <p className="text-base font-semibold text-slate-900">{b.rotulo}</p>
              {b.nota && <p className="text-xs text-slate-500">{b.nota}</p>}
            </div>
            <button type="button" aria-label={`Subir ${b.rotulo}`} disabled={salvando || i === 0} onClick={() => mover(id, -1)} className={seta}><ArrowUp size={20} /></button>
            <button type="button" aria-label={`Descer ${b.rotulo}`} disabled={salvando || i === ordem.length - 1} onClick={() => mover(id, 1)} className={seta}><ArrowDown size={20} /></button>
          </div>
        );
      })}
      {mudou ? (
        <div className="pt-3">
          <p className="text-xs font-semibold text-amber-700 pb-2">Você mudou a ordem, mas ainda não salvou.</p>
          <div className="flex gap-2">
            <Pilula on disabled={salvando} onClick={() => void darOk()}>OK — salvar a ordem</Pilula>
            <Pilula disabled={salvando} onClick={() => { setRascunho(null); setConfirmou(false); }}>Desfazer</Pilula>
          </div>
        </div>
      ) : confirmou ? (
        <p className="text-xs font-semibold text-green-700 pt-3">Ordem salva — já está valendo no Painel.</p>
      ) : null}
    </>
  );
}

function LinhaCorretor({ c, ocupado, escolhendo, marcado, onMarcar, onSalvar }: { c: CorretorTela; ocupado: boolean; escolhendo: boolean; marcado: boolean; onMarcar: () => void; onSalvar: (m: Partial<CorretorTela>) => void }) {
  const [nome, setNome] = useState(c.nome);
  const [cor, setCor] = useState(c.cor);
  const mudou = (nome.trim() && nome.trim() !== c.nome) || cor !== c.cor;
  return (
    <div className="flex items-center gap-2.5 min-h-[52px] border-t border-slate-100 first:border-t-0">
      {escolhendo && <input type="checkbox" checked={marcado} onChange={onMarcar} aria-label={`Marcar ${c.nome}`} className="w-5 h-5 accent-[#4d7c2a]" />}
      <input type="color" value={cor} onChange={(e) => setCor(e.target.value)} aria-label={`Cor de ${c.nome}`} className="w-10 h-10 shrink-0 rounded-lg border border-slate-300 bg-white p-0.5" />
      <input value={nome} onChange={(e) => setNome(e.target.value)} aria-label={`Nome de ${c.nome}`} className="flex-1 min-w-0 min-h-[40px] bg-transparent text-base font-semibold text-slate-900 outline-none focus:border-b-2 focus:border-[#4d7c2a]" />
      {mudou && <Pilula on disabled={ocupado} onClick={() => onSalvar({ cor, ...(nome.trim() !== c.nome ? { nome: nome.trim() } : {}) })}>Salvar</Pilula>}
    </div>
  );
}
