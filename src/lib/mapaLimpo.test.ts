import fs from "fs";
import { chave, cortar, faltando, juntar, marcarDuvidas, pontosNovos, porExtenso, sobraDoSistema, travado, type Achado } from "./mapaLimpo.js";
import { arrumarResposta } from "../../server/mapaLimpo.js";
import { gabaritosDoMapa } from "../../server/gabaritosMapa.js";
void fs;
const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };
const r = arrumarResposta('```json\n[{"q":"Quadra 07","l":"05","p":[500,250]},{"q":"Q-A","l":"12","p":[1,2]},{"q":"1","l":"300,00","p":[1,2]},{"q":"1","l":"3","p":[1200,2]}]\n```')!;
ok(r.length === 2 && r[0].q === "7" && r[0].l === "5" && r[0].x === 0.25 && r[1].q === "A", "limpa a resposta da IA", r);
ok(arrumarResposta('[{"q":"1","l":"1","p":[1,2]},{"q":"1","l":"2","p"')!.length === 1 && arrumarResposta("não sei") === null && arrumarResposta("[]")!.length === 0, "resposta cortada, sem lista e vazia");
const c = cortar(4096, 2568);
ok(c.length <= 16 && c.every((p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= 1.0001 && p.y + p.h <= 1.0001) && cortar(700, 500).length === 1 && cortar(20000, 5000).length <= 16, "corta em partes", c.length);
// Planta real da Cumaru (119 lotes): a IA vê cada parte, erra um pouco a
// posição, erra a quadra de alguns e deixa outros sem quadra.
const planta = gabaritosDoMapa("1797970011360")[0];
let s = 7; const ale = () => (s = (s * 16807) % 2147483647) / 2147483647;
const partes = c.map((corte) => ({ corte, lotes: planta.flatMap((p): Achado[] => {
  const x = (p.x - corte.x) / corte.w, y = (p.y - corte.y) / corte.h;
  if (x < 0.01 || x > 0.99 || y < 0.01 || y > 0.99) return [];
  const e = ale();
  return [{ q: e < 0.06 ? "" : e < 0.12 ? "9" : p.quadra, l: p.lote, x: x + (ale() - 0.5) * 0.012, y: y + (ale() - 0.5) * 0.012 }];
}) }));
const l = juntar(partes, 2568 / 4096), certos = l.filter((o) => planta.some((p) => chave(p.quadra, p.lote) === chave(o.q, o.l) && Math.hypot(p.x - o.x, p.y - o.y) < 0.006));
ok(l.length === 119 && certos.length >= 116, "junta as partes e acerta a quadra", [l.length, certos.length]);
ok(l.filter((o) => !certos.includes(o)).every((o) => o.duvida || o.q === "9"), "o que errou fica à vista");
const L = (id: number, q: string, n: string) => ({ id, q, l: n, x: id / 10, y: 0.5, duvida: "" });
const d = marcarDuvidas([L(1, "1", "1"), L(2, "1", "01"), L(3, "", "4"), L(4, "2", "1")]);
ok(d.filter(travado).length === 3 && !travado(marcarDuvidas([d[0], d[3]])[0]), "repetido e sem quadra travam; resolvido, destrava");
ok(faltando([L(1, "1", "1"), L(2, "1", "4")]).join() === "1-2,1-3", "avisa o que falta na sequência");
const atuais = [{ id: "a", quadra: "1", lote: "01", status: "vendido", vendaId: "v", historico: [1], linhaSeqId: "f", xPercent: 5, yPercent: 5 }, { quadra: "1", lote: "2", status: "disponivel" }, { quadra: "1", lote: "3", status: "reservado" }];
const sb = sobraDoSistema(atuais, [L(1, "1", "1")]);
ok(sb.presos.join() === "1-3" && sb.saem.join() === "1-2", "reservado e vendido não somem");
const n = pontosNovos(atuais, [L(1, "1", "1"), L(2, "1", "9")], "D");
ok(n[0].status === "vendido" && n[0].vendaId === "v" && n[0].id === "a" && n[0].xPercent === 10 && !("linhaSeqId" in n[0]) && n[1].status === "disponivel", "vendido continua vendido no lugar novo");
ok(porExtenso(["1-38", "2-59", "2-60"]) === "Q1, LT38 · Q2, LT59, 60", "por extenso");
