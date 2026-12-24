// Testes das DUAS SEÇÕES da seleção de grupos do Monitoramento
// (rodada 24/12/2026, desenho do Rafael). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/gruposDuasSecoes.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO da tela lendo a estrutura do componente
// GruposWhatsappLive (ConexaoWhatsapp.tsx):
//   · a lista vira duas barrinhas recolhíveis — "Selecionados"
//     no topo e "Não selecionados" embaixo — cada cabeçalho com
//     nome + contagem e chevron que expande/recolhe no toque;
//   · as duas barras nascem ABERTAS (estado inicial true);
//   · marcar o checkbox move o grupo de seção na hora: as duas
//     listas visíveis são filtros do MESMO estado `grupos`
//     (selecionado × não selecionado), sem estado paralelo;
//   · a busca filtra os visíveis das DUAS seções (a divisão é
//     feita sobre `gruposVisiveis`, que já é o resultado da
//     busca);
//   · o salvamento NÃO mudou: mesmo POST, mesmo corpo (grupos
//     selecionados + todos + nomes + empreendimentosConhecidos).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const conexao = readFileSync(join(aqui, "ConexaoWhatsapp.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

// ── A barra recolhível existe e mostra nome + contagem ──────
ok(conexao.includes("function BarraSecaoGrupos("), "1. componente BarraSecaoGrupos existe");
ok(conexao.includes("{titulo} ({total})"), "2. cabeçalho da barra mostra nome + contagem");
ok(conexao.includes('aria-expanded={aberta}'), "3. cabeçalho é botão expansível (aria-expanded)");
ok(conexao.includes("ChevronDown"), "4. chevron no cabeçalho da barra");

// ── As duas seções, Selecionados no topo ────────────────────
const iSel = conexao.indexOf('titulo="Selecionados"');
const iNaoSel = conexao.indexOf('titulo="Não selecionados"');
ok(iSel >= 0, "5. seção Selecionados presente");
ok(iNaoSel >= 0, "6. seção Não selecionados presente");
ok(iSel >= 0 && iNaoSel > iSel, "7. Selecionados vem ANTES de Não selecionados");
ok(conexao.includes("destaque") && conexao.indexOf("destaque", iSel) > iSel, "8. barra dos Selecionados tem destaque visual");

// ── As duas barras nascem abertas ───────────────────────────
ok(conexao.includes("const [selAberto, setSelAberto] = useState(true);"), "9. barra Selecionados nasce aberta");
ok(conexao.includes("const [naoSelAberto, setNaoSelAberto] = useState(true);"), "10. barra Não selecionados nasce aberta");
ok(conexao.includes("aoAlternar={() => setSelAberto((v) => !v)}"), "11. toque no cabeçalho alterna a barra Selecionados");
ok(conexao.includes("aoAlternar={() => setNaoSelAberto((v) => !v)}"), "12. toque no cabeçalho alterna a barra Não selecionados");

// ── Mover de seção = filtro sobre o mesmo estado ────────────
ok(
  conexao.includes("const visiveisSel = gruposVisiveis.filter((g) => g.selecionado);"),
  "13. visíveis selecionados = filtro de selecionado sobre os visíveis"
);
ok(
  conexao.includes("const visiveisNaoSel = gruposVisiveis.filter((g) => !g.selecionado);"),
  "14. visíveis não selecionados = filtro complementar sobre os visíveis"
);
ok(conexao.includes("visiveisSel.map(cartaoGrupo)"), "15. seção Selecionados renderiza os cartões dela");
ok(conexao.includes("visiveisNaoSel.map(cartaoGrupo)"), "16. seção Não selecionados renderiza os cartões dela");
ok(
  (conexao.match(/const cartaoGrupo = /g) || []).length === 1,
  "17. um ÚNICO cartão compartilhado pelas duas seções (sem duplicar o cartão)"
);
ok(
  conexao.includes("x.jid === g.jid ? { ...x, selecionado: e.target.checked } : x"),
  "18. checkbox continua gravando no MESMO estado `grupos` (é isso que move o grupo de seção)"
);

// ── Busca sobre as duas seções ──────────────────────────────
const iBusca = conexao.indexOf("const gruposVisiveis = termoBusca");
const iDivisao = conexao.indexOf("const visiveisSel = ");
ok(iBusca >= 0 && iDivisao > iBusca, "19. a divisão em seções é feita DEPOIS do filtro da busca");

// ── Salvamento intacto ──────────────────────────────────────
ok(conexao.includes('authFetch("/api/monitoramento/grupos", {'), "20. salvar continua no mesmo endpoint");
ok(conexao.includes("grupos: selecionados.map((g) => ({"), "21. corpo do salvar: grupos selecionados como antes");
ok(conexao.includes("todos: grupos.map((g) => g.jid)"), "22. corpo do salvar: lista de todos os jids como antes");
ok(conexao.includes("empreendimentosConhecidos: opcoesEmpreendimento"), "23. corpo do salvar: empreendimentosConhecidos como antes");
ok(
  conexao.includes("Salvar seleção (${totalSel} grupo"),
  "24. botão Salvar continua mostrando a contagem de selecionados"
);

console.log(falhas === 0 ? "\nTUDO VERDE" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
