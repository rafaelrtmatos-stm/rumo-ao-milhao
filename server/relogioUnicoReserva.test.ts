// Testes do RELÓGIO ÚNICO da reserva (rodada 23/12/2026).
// Rodar: ./node_modules/.bin/tsx server/relogioUnicoReserva.test.ts
//
// A fonte da verdade do prazo é a config PERSISTIDA do Painel
// (config.prazoReservaHoras do estado monitoramentoPainel, padrão
// 24h). configMotorDoEstadoPainel monta a config do motor a
// partir desse estado — é o que o servidor (processarMensagens) e
// o gancho do Agente consomem. Estes testes provam: (1) sem nada
// salvo, o prazo é 24h em todo lugar (o CONFIG_PADRAO carrega as
// mesmas 24h — NADA de 48h paralelas); (2) o valor salvo no
// Painel é o que o motor recebe; (3) valor inválido cai no padrão
// honesto de 24h.
import { configMotorDoEstadoPainel } from "./monitoramentoWebhook";
import { CONFIG_PADRAO } from "../src/monitoramento/motor";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function igual(a: any, b: any, nome: string) {
  ok(a === b, `${nome} (esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)})`);
}

// 1) O fallback do sistema é o padrão do Painel: 24h (não 48h).
igual(CONFIG_PADRAO.reservaValidade.modo, "horas", "1. CONFIG_PADRAO em modo horas");
igual(CONFIG_PADRAO.reservaValidade.valor, 24, "1. CONFIG_PADRAO = 24h (padrão do Painel)");

// 2) Sem estado nenhum (nada salvo): motor roda com 24h.
{
  const c = configMotorDoEstadoPainel(null);
  igual(c.reservaValidade.valor, 24, "2. estado null → 24h");
  igual(c.reservaValidade.modo, "horas", "2. estado null → modo horas");
  const c2 = configMotorDoEstadoPainel(undefined);
  igual(c2.reservaValidade.valor, 24, "2. estado undefined → 24h");
  const c3 = configMotorDoEstadoPainel({});
  igual(c3.reservaValidade.valor, 24, "2. estado sem config → 24h");
}

// 3) Valor salvo no Painel é o que o motor recebe (fonte única).
{
  const c = configMotorDoEstadoPainel({ config: { prazoReservaHoras: 8 } });
  igual(c.reservaValidade.valor, 8, "3. salvo 8h → motor 8h");
  const c4 = configMotorDoEstadoPainel({ config: { prazoReservaHoras: 4 } });
  igual(c4.reservaValidade.valor, 4, "3. salvo 4h → motor 4h");
  const c168 = configMotorDoEstadoPainel({ config: { prazoReservaHoras: 168 } });
  igual(c168.reservaValidade.valor, 168, "3. salvo 168h (teto) → motor 168h");
}

// 4) Valor inválido salvo → padrão honesto de 24h (nunca quebra).
for (const invalido of [0, -5, 169, 9999, "abc", NaN, null, undefined]) {
  const c = configMotorDoEstadoPainel({
    config: { prazoReservaHoras: invalido as any },
  });
  igual(c.reservaValidade.valor, 24, `4. inválido ${String(invalido)} → 24h`);
}

// 5) O resto da config do motor não muda: prazo de confirmação
// segue o do CONFIG_PADRAO (4h — relógio DIFERENTE, da confirmação
// no mapa, que não é o prazo da reserva).
{
  const c = configMotorDoEstadoPainel({ config: { prazoReservaHoras: 8 } });
  igual(c.prazoConfirmacaoHoras, CONFIG_PADRAO.prazoConfirmacaoHoras, "5. prazoConfirmacaoHoras preservado");
}

console.log(
  falhas === 0
    ? "\nTodos os testes do relógio único da reserva passaram."
    : `\n${falhas} teste(s) do relógio único FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
