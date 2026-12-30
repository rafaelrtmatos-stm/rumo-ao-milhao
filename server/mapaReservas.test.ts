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
t("link da 3ª etapa do Paes", linkDoMapa("dev-1798582151105") === "https://www.rafaeltavarescorretor.com.br/paes-3-etapa/reserva/");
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

// ── Tela do Mapa de Reservas lê pelo autor (correção 29/12/2026) ──
// A tela interna pintava de preto só o que estava na lista manual
// (mapas_reserva.lotes); reserva dele feita pelo Empreendimentos ou
// pelo Monitoramento não entra na lista e aparecia VERMELHA, enquanto
// site e Monitoramento mostravam certo (caso real: Q11 L20, reserva
// restaurada hoje às 16:35 e vermelha no print das 16:45).
import { situacaoMapaReservas } from "../src/components/MapaReservas";
const agoraTela = Date.parse("2026-12-29T19:45:00Z"); // 16:45 em Santarém
const pt = (status: string, extra: any = {}) => ({ quadra: "11", lote: "20", status, ...extra });
const resDele = (data: string, usuario = "Rafael Tavares") => [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario, data, origem: "manual" }];
t("Q11 L20: reserva dele fora da lista = meu (preto)", situacaoMapaReservas(pt("reservado", { historico: resDele("2026-12-29T19:35:00Z") }), undefined, undefined, agoraTela) === "meu");
t("Q11 L17: na lista + reserva dele = meu", situacaoMapaReservas(pt("reservado", { lote: "17", historico: resDele("2026-12-29T17:58:00Z", "Rafael Tavares Corretor") }), "livre", undefined, agoraTela) === "meu");
t("Q10 L14/L15: na lista, bolinha livre = meu (inalterado)", situacaoMapaReservas(pt("disponivel", { quadra: "10", lote: "14" }), "livre", undefined, agoraTela) === "meu" && situacaoMapaReservas(pt("disponivel", { quadra: "10", lote: "15" }), "livre", undefined, agoraTela) === "meu");
t("reserva de outro fora da lista = ocupado (vermelho)", situacaoMapaReservas(pt("reservado", { historico: resDele("2026-12-29T18:00:00Z", "Daniel Andrade") }), undefined, undefined, agoraTela) === "ocupado");
t("na lista mas reservado por outro = ocupado (vermelho)", situacaoMapaReservas(pt("reservado", { historico: resDele("2026-12-29T18:00:00Z", "Daniel Andrade") }), "livre", undefined, agoraTela) === "ocupado");
t("vendido = vendido, mesmo na lista", situacaoMapaReservas(pt("indisponivel"), "livre", undefined, agoraTela) === "vendido" && situacaoMapaReservas(pt("vendido"), undefined, undefined, agoraTela) === "vendido");
t("cliente reservou pelo link = cliente (roxo)", situacaoMapaReservas(pt("disponivel"), "reservado", undefined, agoraTela) === "cliente");
t("reserva dele VENCIDA fora da lista não é meu", situacaoMapaReservas(pt("reservado", { historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data: "2026-12-28T10:00:00Z", origem: "monitoramento" }] }), undefined, undefined, agoraTela) === "ocupado");
t("livre fora da lista = livre (azul)", situacaoMapaReservas(pt("disponivel"), undefined, undefined, agoraTela) === "livre");
t("toque pendente pra pôr ocupado na lista = meu", situacaoMapaReservas(pt("reservado", { historico: resDele("2026-12-29T18:00:00Z", "Daniel Andrade") }), undefined, true, agoraTela) === "meu");
t("toque pendente pra tirar da lista (livre) = livre", situacaoMapaReservas(pt("disponivel"), "livre", false, agoraTela) === "livre");
t("toque pendente pra tirar da lista (reservado) = ocupado", situacaoMapaReservas(pt("reservado", { historico: resDele("2026-12-29T19:35:00Z") }), "livre", false, agoraTela) === "ocupado");
console.log(`\nTOTAL ${n - f}/${n}`); if (f) process.exit(1);
