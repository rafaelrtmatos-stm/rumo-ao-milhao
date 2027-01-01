// ─────────────────────────────────────────────────────────────
// Teste da DETECÇÃO DO GRUPO pelo nome do arquivo da
// exportação (pedido do Rafael, 01/01/2027):
//   · nome original pt ("Conversa do WhatsApp com X.zip") e en
//     ("WhatsApp Chat - X.zip") detectam e casam com o grupo
//     monitorado, sem ligar pra caixa/acentos;
//   · arquivo renomeado ("Top1.zip") NÃO detecta nada — a
//     folha nasce com o seletor vazio e ele escolhe;
//   · nome que não casa com grupo nenhum, ou casa com mais de
//     um, NÃO detecta (nada de chutar o grupo errado — foi o
//     chute antigo que jogou 138 linhas no Base geo).
// Rodar: ./node_modules/.bin/tsx src/monitoramento/detectarGrupoArquivo.test.ts
// ─────────────────────────────────────────────────────────────
import { detectarGrupoPeloArquivo, nomeGrupoNoNomeDoArquivo } from "./importacaoJobsCliente";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome} ${detalhe}`); }
}

const GRUPOS = [
  { jid: "120363410645069872@g.us", nome: "Realiza Alenquer" },
  { jid: "120363420383768258@g.us", nome: "Base geo" },
  { jid: "120363425046306531@g.us", nome: "Realiza Monte Alegre" },
];

// Extração do nome cru
teste("pt: extrai o nome do 'Conversa do WhatsApp com X.zip'",
  nomeGrupoNoNomeDoArquivo("Conversa do WhatsApp com Realiza Alenquer.zip") === "Realiza Alenquer");
teste("pt txt: extrai o nome do 'Conversa do WhatsApp com X.txt'",
  nomeGrupoNoNomeDoArquivo("Conversa do WhatsApp com Realiza Monte Alegre.txt") === "Realiza Monte Alegre");
teste("en: extrai o nome do 'WhatsApp Chat - X.zip'",
  nomeGrupoNoNomeDoArquivo("WhatsApp Chat - Realiza Alenquer.zip") === "Realiza Alenquer");
teste("renomeado: 'Top1.zip' não tem nome de grupo",
  nomeGrupoNoNomeDoArquivo("Top1.zip") === null);
teste("renomeado: 'conversa.zip' não tem nome de grupo",
  nomeGrupoNoNomeDoArquivo("conversa.zip") === null);

// Casamento com os grupos monitorados
teste("detecta o Realiza Alenquer pelo nome pt",
  detectarGrupoPeloArquivo("Conversa do WhatsApp com Realiza Alenquer.zip", GRUPOS) === "120363410645069872@g.us");
teste("detecta o Realiza Alenquer pelo nome en",
  detectarGrupoPeloArquivo("WhatsApp Chat - Realiza Alenquer.zip", GRUPOS) === "120363410645069872@g.us");
teste("casa sem ligar pra caixa nem acentos",
  detectarGrupoPeloArquivo("Conversa do WhatsApp com REALIZA ALENQUER.zip", GRUPOS) === "120363410645069872@g.us");
teste("detecta o Base geo quando o arquivo é dele",
  detectarGrupoPeloArquivo("Conversa do WhatsApp com Base geo.zip", GRUPOS) === "120363420383768258@g.us");
teste("Top1.zip NÃO detecta grupo nenhum (seletor nasce vazio)",
  detectarGrupoPeloArquivo("Top1.zip", GRUPOS) === null);
teste("nome de grupo que não é monitorado NÃO detecta",
  detectarGrupoPeloArquivo("Conversa do WhatsApp com Grupo Que Nao Existe.zip", GRUPOS) === null);
teste("nome ambíguo (dois grupos com o mesmo nome) NÃO detecta",
  detectarGrupoPeloArquivo("Conversa do WhatsApp com Realiza Alenquer.zip", [
    { jid: "a@g.us", nome: "Realiza Alenquer" },
    { jid: "b@g.us", nome: "Realiza Alenquer" },
  ]) === null);

console.log(`\n${total - falhas}/${total}`);
if (falhas) process.exit(1);
