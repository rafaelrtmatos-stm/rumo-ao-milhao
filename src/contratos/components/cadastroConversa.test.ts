// ─────────────────────────────────────────────────────────────────────────────
// Testes da rodada 23/12/2026 (Cadastro por Conversa — 3 defeitos
// dos prints das 04:58–04:59) sobre
// src/contratos/components/CadastroConversa.tsx.
// Rodar com:  npx tsx src/contratos/components/cadastroConversa.test.ts
//
// DEFEITO 1: rua solta não era reconhecida — "Endereço joana
//   darc 354" e "Tv Joana Darc" caíam em "Não consegui
//   identificar dados de cadastro nessa mensagem."
// DEFEITO 2: na pergunta do empreendimento, "Joana darc 536"
//   era aceito como EMPREENDIMENTO ("vai como você escreveu").
//   Cara de endereço não vira empreendimento: coleta como
//   endereço (se estiver faltando) e a pergunta se repete.
// DEFEITO 3: colar "+5593992112108" coletava o contato, mas a
//   resposta abria com "Não consegui identificar...". A frase
//   só pode sair quando NADA foi coletado — rotulosRecebidos
//   cobre todo campo coletado, e o telefone com código do
//   país agora é reconhecido.
// ─────────────────────────────────────────────────────────────────────────────

import {
  interpretarMensagemLivre,
  extrairEnderecoSolto,
  pareceEnderecoSolto,
  rotulosRecebidos,
} from "./CadastroConversa";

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

const FALTAM_TUDO = [
  "nome", "rg", "cpf", "estadoCivil", "nascimento", "endereco",
  "numero", "bairro", "cep", "contato", "lote", "quadra",
  "empreendimento", "valorTotal", "entrada", "plano", "vencimento",
];
const SEM_ENDERECO = FALTAM_TUDO.filter((f) => f !== "endereco" && f !== "numero");
const SEM_EMPREENDIMENTO = FALTAM_TUDO.filter((f) => f !== "empreendimento");

// ── Defeito 1: endereço solto ────────────────────────────────
{
  const r = interpretarMensagemLivre("Endereço joana darc 354", FALTAM_TUDO);
  teste(
    "'Endereço joana darc 354' → endereço + nº (e NÃO empreendimento)",
    /joana darc/i.test(String(r.endereco || "")) &&
      String(r.numero) === "354" &&
      !r.empreendimento,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Tv Joana Darc", FALTAM_TUDO);
  teste(
    "'Tv Joana Darc' (sem número) → endereço, nº segue faltando",
    /joana darc/i.test(String(r.endereco || "")) &&
      !r.numero &&
      !r.empreendimento,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Rua Joana Darc, 536", FALTAM_TUDO);
  teste(
    "'Rua Joana Darc, 536' → endereço + nº",
    /joana darc/i.test(String(r.endereco || "")) && String(r.numero) === "536",
    JSON.stringify(r)
  );
}
{
  const e = extrairEnderecoSolto("Endereço: Av. Central 1000");
  teste(
    "extrairEnderecoSolto com rótulo e tipo abreviado",
    !!e && /central/i.test(e.endereco) && e.numero === "1000",
    JSON.stringify(e)
  );
}

// ── Defeito 2: endereço não vira empreendimento ─────────────
{
  const r = interpretarMensagemLivre("Joana darc 536", FALTAM_TUDO);
  teste(
    "'Joana darc 536' (endereço faltando) → endereço + nº, NÃO empreendimento",
    /joana darc/i.test(String(r.endereco || "")) &&
      String(r.numero) === "536" &&
      !r.empreendimento,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Joana darc 536", SEM_ENDERECO);
  teste(
    "'Joana darc 536' (endereço já coletado) → nada atribuído, NÃO vira empreendimento",
    !r.empreendimento && !r.endereco,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Mararu Ville 2", FALTAM_TUDO);
  teste(
    "'Mararu Ville 2' (etapa de 1 dígito) segue virando empreendimento",
    r.empreendimento === "Mararu Ville 2" && !r.endereco,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Céu Azul 2", FALTAM_TUDO);
  teste(
    "'Céu Azul 2' segue virando empreendimento",
    r.empreendimento === "Céu Azul 2" && !r.endereco,
    JSON.stringify(r)
  );
}
teste(
  "pareceEnderecoSolto: tipo/nome+número sim; etapa de 1 dígito não",
  pareceEnderecoSolto("Tv Joana Darc") &&
    pareceEnderecoSolto("Joana darc 536") &&
    !pareceEnderecoSolto("Mararu Ville 2") &&
    !pareceEnderecoSolto("Jardim Cipoal")
);

// ── Defeito 3: telefone com código do país + confirmação ────
{
  const r = interpretarMensagemLivre("+5593992112108", FALTAM_TUDO);
  const rotulos = rotulosRecebidos(r);
  teste(
    "'+5593992112108' → contato coletado",
    String(r.telefone1 || "") === "+5593992112108",
    JSON.stringify(r)
  );
  teste(
    "coletou → a confirmação sai ('contato'), nunca o 'não identifiquei'",
    rotulos.includes("contato") && rotulos.length >= 1,
    JSON.stringify(rotulos)
  );
}
{
  const r = interpretarMensagemLivre("5593992112108", FALTAM_TUDO);
  teste(
    "'5593992112108' (sem o +) → contato coletado (e não valor/entrada)",
    !!r.telefone1 && !r.valorTotal && !r.entrada,
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("telefone +5593992112108", FALTAM_TUDO);
  teste(
    "'telefone +5593992112108' nomeado → contato coletado inteiro",
    String(r.telefone1 || "").includes("5593992112108"),
    JSON.stringify(r)
  );
}
teste(
  "rotulosRecebidos({}) = [] — o 'não identifiquei' só com parsed vazio",
  rotulosRecebidos({}).length === 0
);
teste(
  "rotulosRecebidos cobre campo fora da lista de faltantes (telefone2)",
  rotulosRecebidos({ telefone2: "93912345678" }).includes("contato")
);
teste(
  "rotulosRecebidos confirma empreendimento com o nome resolvido",
  rotulosRecebidos({ empreendimento: "qualquer" }, { nome: "MARARU VILLE" })[0] ===
    "empreendimento (MARARU VILLE)"
);

// ── Regressões dos fluxos existentes ─────────────────────────
{
  const r = interpretarMensagemLivre("Rua das Flores, 123, Maracanã", FALTAM_TUDO);
  teste(
    "regressão: linha completa 'Rua, nº, bairro' segue igual",
    r.endereco === "Rua das Flores" && String(r.numero) === "123" && r.bairro === "Maracanã",
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Avenida Maracanã número 287", FALTAM_TUDO);
  teste(
    "regressão: 'Avenida X número N' segue igual",
    /Maracanã/.test(String(r.endereco || "")) && String(r.numero) === "287",
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("93 99211-2108", FALTAM_TUDO);
  teste(
    "regressão: telefone local solto segue coletando",
    String(r.telefone1 || "") === "93 99211-2108",
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("quadra 07 lote 12", FALTAM_TUDO);
  teste(
    "regressão: 'quadra 07 lote 12' segue coletando quadra e lote",
    String(r.quadra) === "07" && String(r.lote) === "12",
    JSON.stringify(r)
  );
}
{
  const r = interpretarMensagemLivre("Endereço joana darc 354", SEM_EMPREENDIMENTO);
  teste(
    "'Endereço joana darc 354' com empreendimento já coletado → endereço + nº",
    /joana darc/i.test(String(r.endereco || "")) && String(r.numero) === "354",
    JSON.stringify(r)
  );
}

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
