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
