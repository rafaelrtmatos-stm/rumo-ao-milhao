// Testes da REVISÃO DA NAVEGAÇÃO da aba WhatsApp (24/12/2026 —
// print riscado do Rafael). Rodar:
//   ./node_modules/.bin/tsx src/whatsapp/whatsappNavegacao.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a
// ORGANIZAÇÃO da tela lendo a estrutura dos componentes:
//   · as pílulas do topo da aba são "Conversas | Grupos" — Grupos
//     é a vista dedicada (só grupos) e vale pra todos, sem
//     seletor dentro da lista (o filtroLista morreu);
//   · a pílula "Conexão" SAIU da aba e a pílula de status
//     ("Conectado · número") acompanha a tela de Conexão;
//   · a tela de Conexão NÃO sumiu do sistema: mora nas
//     Configurações → Integrações (cartão "Conexão do WhatsApp"
//     no App.tsx, que grava a chave local e navega pra aba, que
//     abre direto na vista "conexao") — QR, importar histórico e
//     desconectar seguem no PainelConexao;
//   · o cartão do administrador e a faixa "N grupos esperando
//     aceite" SAÍRAM da lista de conversas.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const aba = readFileSync(join(aqui, "WhatsappApp.tsx"), "utf8");
const app = readFileSync(join(aqui, "..", "App.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

// ── 1) Pílulas do topo: Conversas | Grupos, pra todos ─────────
const barra = entre(aba, "barra da aba (revisão 24/12/2026", '{vista === "conexao"');
ok(barra.includes('botaoVista("conversas", "Conversas")'), "1a. pílula Conversas no topo");
ok(barra.includes('botaoVista("grupos", "Grupos")'), "1b. pílula Grupos no topo");
ok(!/souAdmin && botaoVista\("(conversas|grupos)"/.test(barra), "1c. as duas pílulas NÃO são gated por admin");
ok(barra.includes('souAdmin && botaoVista("transmissao", "Transmissão")') && barra.split("souAdmin").length === 2, "1c2. só a Transmissão é do administrador");
ok(!/botaoVista\(\s*"conexao"/.test(aba), "1d. nenhuma pílula leva à Conexão");

// ── 2) A vista Grupos é a lista filtrada (sem seletor interno) ─
ok(
  aba.includes('vista === "grupos" ? c.tipo === "grupo" : true'),
  "2a. conversasVisiveis filtra pela vista do topo"
);
ok(!aba.includes("filtroLista"), "2b. filtroLista morreu (sem seletor na lista)");
ok(!aba.includes("botaoFiltroLista"), "2c. botaoFiltroLista morreu");

// ── 3) Cartão do admin e faixa de pendentes FORA da lista ─────
ok(
  !aba.includes("Administrador — grupos e liberações"),
  "3a. cartão do administrador saiu da lista"
);
ok(!aba.includes("totalPendentes"), "3b. totalPendentes morreu");
ok(!aba.includes('"grupo esperando"'), "3c. faixa de grupos esperando aceite saiu");

// ── 4) Conexão: a tela segue viva, a pílula de status junto ───
const blocoConexao = entre(aba, '{vista === "conexao" && souAdmin && (', "{(vista !==");
ok(blocoConexao.includes("<PainelConexao isAdmin />"), "4a. PainelConexao renderiza na vista conexao");
ok(blocoConexao.includes("pilulaStatus"), "4b. a pílula de status acompanha a tela de Conexão");
ok(
  (aba.match(/Conectado\$\{/g) || []).length === 1,
  "4c. o texto 'Conectado · número' existe uma vez só (na pílula)"
);
const painelConexao = entre(aba, "function PainelConexao", "export default function WhatsappApp");
ok(painelConexao.includes("<ConexaoWhatsappLive />"), "4d. QR/pareamento (ConexaoWhatsappLive) intacto");
ok(painelConexao.includes("<SecaoImportarHistorico />"), "4e. importar histórico intacto");
ok(
  painelConexao.includes("/api/whatsapp/conexao/desconectar"),
  "4f. desconectar intacto"
);
ok(
  aba.includes('localStorage.getItem("whatsappAbrirConexao")') &&
    aba.includes('localStorage.removeItem("whatsappAbrirConexao")'),
  "4g. a aba consome (e limpa) a chave que as Configurações gravam"
);
ok(
  aba.includes('onClick={() => eu?.isAdmin && setVista("conexao")}'),
  "4h. a faixa 'WhatsApp não conectado' continua levando à Conexão"
);

// ── 5) A entrada nova mora nas Configurações (App.tsx) ────────
ok(app.includes("onAbrirConexaoWhatsapp"), "5a. ConfigSection conhece a entrada da Conexão");
const integracoes = entre(app, 'abaConfig === "integracoes" && isAdmin', 'abaConfig === "usuarios"');
ok(integracoes.includes("Conexão do WhatsApp"), "5b. cartão da Conexão na aba Integrações");
ok(
  integracoes.includes("onAbrirConexaoWhatsapp?.()"),
  "5c. o botão do cartão chama a entrada"
);
ok(
  app.includes('localStorage.setItem("whatsappAbrirConexao", "1")') &&
    app.includes('setSection("whatsapp")'),
  "5d. a entrada grava a chave e navega pra aba WhatsApp"
);

console.log(falhas === 0 ? "\nTUDO VERDE" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
