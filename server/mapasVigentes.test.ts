// Testes do mapa vigente por empreendimento (ciclo da reserva).
// Rodar: ./node_modules/.bin/tsx server/mapasVigentes.test.ts
import { ultimoMapaPorEmpreendimento, normNomeMapa } from "./mapasVigentes";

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

const T = (iso: string, emp: string, status = "processado") => ({
  recebida_em: iso,
  documento: { empreendimento: emp, status, nomeArquivo: "mapa.pdf" },
});

// 1) A versão mais recente (primeira na ordem desc) é a vigente.
{
  const r = ultimoMapaPorEmpreendimento([
    T("2026-12-23T13:00:00.000Z", "Chácara Cumaru"),
    T("2026-12-22T09:00:00.000Z", "Chácara Cumaru"),
  ]);
  igual(r["chacara cumaru"], "2026-12-23T13:00:00.000Z", "1. vigente = mais recente");
}

// 2) Versão substituída é ignorada — vale a anterior não substituída.
{
  const r = ultimoMapaPorEmpreendimento([
    T("2026-12-23T13:00:00.000Z", "Paes de Carvalho", "substituido"),
    T("2026-12-22T09:00:00.000Z", "Paes de Carvalho", "pendente"),
  ]);
  igual(r["paes de carvalho"], "2026-12-22T09:00:00.000Z", "2. substituído não é vigente");
}

// 3) Sem empreendimento identificado, não entra; documento nulo idem.
{
  const r = ultimoMapaPorEmpreendimento([
    { recebida_em: "2026-12-23T13:00:00.000Z", documento: { status: "pendente" } },
    { recebida_em: "2026-12-23T12:00:00.000Z", documento: null },
    T("2026-12-23T11:00:00.000Z", "Mararu Ville 2"),
  ]);
  igual(Object.keys(r).length, 1, "3. só entra documento com empreendimento");
  igual(r["mararu ville 2"], "2026-12-23T11:00:00.000Z", "3b. mararu registrado");
}

// 4) Normalização: acento, caixa e pontuação não mudam a chave.
{
  igual(normNomeMapa("CHÁCARA  Cumaru!"), "chacara cumaru", "4. normalização do nome");
  const r = ultimoMapaPorEmpreendimento([T("2026-12-23T10:00:00.000Z", "CHACARA CUMARU")]);
  igual(r["chacara cumaru"], "2026-12-23T10:00:00.000Z", "4b. chave normalizada");
}

// 5) Empreendimentos diferentes não se misturam; lista vazia → {}.
{
  const r = ultimoMapaPorEmpreendimento([
    T("2026-12-23T13:00:00.000Z", "Chácara Cumaru"),
    T("2026-12-23T12:00:00.000Z", "Paes de Carvalho"),
  ]);
  igual(Object.keys(r).length, 2, "5. dois empreendimentos");
  igual(Object.keys(ultimoMapaPorEmpreendimento([])).length, 0, "5b. vazio");
}

console.log(falhas === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
