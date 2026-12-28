// Rodar: npx tsx server/mapaReservas.test.ts
import { aplicarMudanca, chaveReserva } from "./mapaReservas";
import { contarMapa, linkDoMapa } from "../src/components/MapaReservas";
let f = 0, n = 0;
const t = (nome: string, ok: boolean, d: any = "") => { n++; if (!ok) f++; console.log(`${ok ? "PASS" : "FAIL"}  ${nome} ${ok ? "" : JSON.stringify(d)}`); };
const dev: any = { mapaPontos: [{ quadra: "36", lote: "9", status: "disponivel" }, { quadra: "13", lote: "17", status: "reservado" }, { quadra: "37", lote: "2", status: "indisponivel" }, { quadra: "9", lote: "1", status: "vendido" }] };
const copia = JSON.stringify(dev);
let r = aplicarMudanca({ ligado: false, lotes: {} }, { adicionar: ["36-9", "13-17", "37-2", "9-1", "99-9"] }, dev);
t("entra livre e reservado do oficial; vendido e inexistente não", Object.keys(r.lotes).join() === "36-9,13-17" && r.recusados.length === 3, r);
t("não liga sozinho", r.ligado === false);
r = aplicarMudanca({ ligado: true, lotes: { "36-9": "reservado", "13-17": "livre" } }, { remover: ["13-17"] }, dev);
t("tela antiga só tira o que mandou tirar", r.ligado && r.lotes["36-9"] === "reservado" && !r.lotes["13-17"]);
t("oficial intacto", JSON.stringify(dev) === copia);
t("contagem tira o vendido no oficial", JSON.stringify(contarMapa(dev, { "36-9": "livre", "37-2": "livre", "13-17": "reservado" })) === '{"livres":1,"reservados":1,"vendidos":1}');
t("chave", chaveReserva("07", "09") === "7-9");
t("link no domínio", linkDoMapa("1798049392345") === "https://www.rafaeltavarescorretor.com.br/mapa-paes-2-etapa/" && linkDoMapa("x") === null);
console.log(`\n${n - f}/${n}`); if (f) process.exit(1);

// ── Pacote automático (27/12/2026): config + classificação ────
import { normalizarConfigMapa, classificarPontoCliente, ehDoRafael, reservaVencidaDoPonto } from "./mapaReservas";
t("config nasce desligada", JSON.stringify(normalizarConfigMapa(undefined)) === '{"automatico":false,"venderMeusReservados":false,"reservarAutomatico":false}' && JSON.stringify(normalizarConfigMapa({ automatico: true })) === '{"automatico":true,"venderMeusReservados":false,"reservarAutomatico":false}');
const r2 = aplicarMudanca({ ligado: true, lotes: {}, config: { automatico: true } }, { config: { reservarAutomatico: true } }, dev);
t("PATCH da config mistura sem apagar o resto", r2.config.automatico === true && r2.config.reservarAutomatico === true && r2.config.venderMeusReservados === false, r2.config);
t("é do Rafael", ehDoRafael("Rafael Tavares Corretor") && ehDoRafael("Rafael Tavares Matos") && ehDoRafael("RAFAEL TAVARES") && !ehDoRafael("Daniel Andrade") && !ehDoRafael(null));

const agora = Date.parse("2026-12-27T20:00:00Z");
const ponto = (status: string, extra: any = {}) => ({ quadra: "37", lote: "9", status, ...extra });
const histRes = (usuario: string, data: string, origem = "monitoramento") => [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario, data, origem }];
t("disponível = livre", classificarPontoCliente(ponto("disponivel"), agora) === "livre");
t("vendido = vendido", classificarPontoCliente(ponto("indisponivel"), agora) === "vendido");
t("reserva dele ativa = dele", classificarPontoCliente(ponto("reservado", { historico: histRes("Rafael Tavares Corretor", "2026-12-27T15:00:00Z") }), agora) === "dele");
t("reserva de outro = outro", classificarPontoCliente(ponto("reservado", { historico: histRes("Daniel Andrade", "2026-12-27T15:00:00Z") }), agora) === "outro");
t("reserva sem autor = outro", classificarPontoCliente(ponto("reservado"), agora) === "outro");
t("reserva vencida dele = livre", classificarPontoCliente(ponto("reservado", { historico: histRes("Rafael Tavares", "2026-12-26T10:00:00Z") }), agora) === "livre");
t("reserva vencida de outro = livre", classificarPontoCliente(ponto("reservado", { historico: histRes("Daniel Andrade", "2026-12-25T10:00:00Z") }), agora) === "livre");
t("reserva manual recente dele não vence pela idade", classificarPontoCliente(ponto("reservado", { historico: histRes("Rafael Tavares", "2026-12-25T10:00:00Z", "manual") }), agora) === "dele");
t("carimbo reservaVencida = livre", reservaVencidaDoPonto(ponto("reservado", { historico: histRes("Rafael Tavares", "2026-12-27T10:00:00Z"), reservaVencida: { corretor: "Rafael Tavares", marcadaEm: "2026-12-27T10:00:00Z", venceuEm: "2026-12-27T19:00:00Z" } }), agora) === true);
t("reservou de novo depois do carimbo = não vencida", reservaVencidaDoPonto(ponto("reservado", { historico: [...histRes("Rafael Tavares", "2026-12-27T10:00:00Z"), ...histRes("Daniel Andrade", "2026-12-27T19:30:00Z")], reservaVencida: { corretor: "Rafael Tavares", marcadaEm: "2026-12-27T10:00:00Z", venceuEm: "2026-12-27T19:00:00Z" } }), agora) === false);
