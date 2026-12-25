// Rodar: npx tsx src/versaoDaTela.test.ts — o dbService de verdade, com
// um servidor de mentira que recusa versão velha. Dados sintéticos.
import "fake-indexeddb/auto";
const g: any = globalThis;
g.window = Object.assign(new EventTarget(), { location: { origin: "http://x", search: "" } });
g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
try { Object.defineProperty(g, "navigator", { value: { onLine: true }, configurable: true }); } catch {}
let falhas = 0;
const t = (nome: string, cond: boolean) => { console.info((cond ? "ok   " : "FALHA ") + nome); if (!cond) falhas++; };
console.log = () => {}; console.warn = () => {};
const ponto = (lote: string, status: string) => ({ quadra: "1", lote, status });
let srv: any;
const R = (b: any, status = 200) => new Response(JSON.stringify(b), { status });
g.fetch = async (u: any, o: any = {}) => {
  const b = o.body ? JSON.parse(o.body) : null;
  await new Promise((r) => setTimeout(r, 15));
  if (o.method === "PUT") {
    if (b._versao !== srv._versao) return R({ codigo: "conflito-versao", empreendimentoId: "A", versaoAtual: srv._versao }, 409);
    srv = { ...srv, ...b, _versao: srv._versao + 1 };
    return R({ ok: true, _versao: srv._versao });
  }
  return R([srv]);
};
const st = () => srv.mapaPontos.map((p: any) => p.status[0]).join("");
const novo = () => ({ id: "A", nome: "T", _versao: 5, lotesInfo: {}, mapaPontos: [ponto("1", "disponivel"), ponto("2", "disponivel")] });

(async () => {
  const { dbService, ErroConflitoVersao, EVENTO_VERSAO_GRAVADA }: any = await import("./dbService");
  const recusa = (p: Promise<any>) => p.then(() => false).catch((e) => e instanceof ErroConflitoVersao);

  srv = novo(); let tela: any = structuredClone(srv);
  const carimbos: any[] = []; g.window.addEventListener(EVENTO_VERSAO_GRAVADA, (e: any) => carimbos.push(e.detail));
  const mudou = { ...tela, mapaPontos: [ponto("1", "reservado"), tela.mapaPontos[1]] };
  const [a, b] = await Promise.all([dbService.upsertEmpreendimento(mudou), dbService.salvarPontosEmpreendimento("A", mudou.mapaPontos, tela._versao)]);
  t("mesma tela, cadastro e bolinhas juntos: sem recusa", a === 6 && b === 7);
  t("a tela recebe o carimbo novo (5>6>7)", carimbos.map((c) => `${c.de}>${c.para}`).join() === "5>6,6>7");

  t("cópia aberta antes dessa gravação é recusada", await recusa(dbService.upsertEmpreendimento(tela)));

  srv = novo(); srv._versao = 20; tela = structuredClone(srv);
  srv = { ...srv, _versao: 21, mapaPontos: [ponto("1", "vendido"), srv.mapaPontos[1]] }; // outro aparelho
  const velha = { ...tela, mapaPontos: [tela.mapaPontos[0], ponto("2", "vendido")] };
  t("tela antiga é recusada", await recusa(dbService.upsertEmpreendimento(velha)));
  const nova = await dbService.recarregarEmpreendimentoDoServidor("A");
  t("depois do Recarregar a cópia antiga CONTINUA recusada", await recusa(dbService.upsertEmpreendimento(velha)));
  t("bolinhas antigas também", await recusa(dbService.salvarPontosEmpreendimento("A", velha.mapaPontos, tela._versao)));
  t("mapa do outro aparelho intacto", st() === "vd");
  t("a tela recarregada grava", (await dbService.upsertEmpreendimento({ ...nova, nome: "N" })) === 22 && st() === "vd");
  process.exit(falhas ? 1 : 0);
})();
