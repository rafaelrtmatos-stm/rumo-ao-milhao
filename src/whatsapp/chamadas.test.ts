// Rótulos do histórico de chamadas (29/12/2026).
// Rodar: ./node_modules/.bin/tsx src/whatsapp/chamadas.test.ts
import { ROTULO_DESFECHO, nomeExibicao, quandoChamada } from "./chamadas";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

const agora = new Date("2026-12-29T17:00:00");
teste("hoje mostra Hoje + hora", quandoChamada("2026-12-29T16:56:00", agora) === "Hoje às 16:56", quandoChamada("2026-12-29T16:56:00", agora));
teste("ontem mostra Ontem + hora", quandoChamada("2026-12-28T09:12:00", agora) === "Ontem às 09:12", quandoChamada("2026-12-28T09:12:00", agora));
teste("antes de ontem mostra a data", quandoChamada("2026-12-26T14:03:00", agora) === "26/12 às 14:03", quandoChamada("2026-12-26T14:03:00", agora));
teste("data inválida não quebra", quandoChamada("não é data", agora) === "");
teste("todo desfecho tem rótulo", ["tocando", "atendida", "recusada", "nao_atendida", "encerrada"].every((d) => !!ROTULO_DESFECHO[d as keyof typeof ROTULO_DESFECHO]));
teste("nome manda; sem nome, o número; sem nada, desconhecido",
  nomeExibicao({ nome: "Ana", numero: "(93) 91111-1111" }) === "Ana" &&
  nomeExibicao({ nome: "", numero: "(93) 91111-1111" }) === "(93) 91111-1111" &&
  nomeExibicao({ nome: "", numero: "" }) === "Contato desconhecido");

console.log(`\n${total - falhas}/${total}`);
process.exit(falhas ? 1 : 0);
