// ─────────────────────────────────────────────────────────────────────────────
// Teste da TELA PÚBLICA do link "Continuar a venda" (item 6 do pacote
// de 27/12/2026, desenho aprovado pelo Rafael na prévia):
//  - cliente sem sessão vê só a mensagem "Tudo certo por aqui!" com a
//    marca Rafael Tavares Corretor — sem login, sem formulário e sem
//    NENHUM dado do cadastro;
//  - a portinha "Área do corretor" usa o MESMO login do sistema e a
//    senha errada algumas vezes trava por uns minutos;
//  - corretor já logado nem passa por aqui: o App consome o código e
//    abre a continuação direto (comportamento de sempre, intacto).
//
// Rodar: ./node_modules/.bin/tsx src/components/telaPublicaContinuar.test.ts
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  BLOQUEIO_SENHA_MS,
  MAX_FALHAS_SENHA,
  deveMostrarTelaPublica,
  lerBloqueioSenha,
  limparBloqueioSenha,
  minutosRestantesBloqueio,
  registrarFalhaSenha,
  type ArmazenamentoMinimo,
} from "../lib/continuarPublico";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "TelaPublicaContinuar.tsx"), "utf8");
const reserva = readFileSync(join(aqui, "ReservaNaVenda.tsx"), "utf8");
const main = readFileSync(join(aqui, "..", "main.tsx"), "utf8");

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

// ── 1) A decisão: tela pública só sem sessão e com código do link ───
ok(deveMostrarTelaPublica(true, false) === true, "com código e sem sessão → tela pública");
ok(deveMostrarTelaPublica(true, true) === false, "com código e COM sessão → NÃO mostra (abre a continuação direto)");
ok(deveMostrarTelaPublica(false, false) === false, "sem código e sem sessão → login comum");
ok(deveMostrarTelaPublica(false, true) === false, "sem código e com sessão → app normal");

// ── 2) Espiar o código NÃO consome (quem consome é o App logado) ────
const corpoEspiar = entre(reserva, "export function temCodigoDoLinkGuardado", "\n}");
ok(corpoEspiar.length > 0, "ReservaNaVenda exporta temCodigoDoLinkGuardado");
ok(!corpoEspiar.includes("removeItem"), "temCodigoDoLinkGuardado não remove o código (só espia)");
ok(corpoEspiar.includes("sessionStorage.getItem"), "temCodigoDoLinkGuardado lê o código guardado");

// ── 3) A trava da senha: errou algumas vezes, trava por uns minutos ─
function armazenamentoFalso(): ArmazenamentoMinimo & { mapa: Map<string, string> } {
  const mapa = new Map<string, string>();
  return {
    mapa,
    getItem: (k) => (mapa.has(k) ? mapa.get(k)! : null),
    setItem: (k, v) => { mapa.set(k, v); },
    removeItem: (k) => { mapa.delete(k); },
  };
}
{
  const s = armazenamentoFalso();
  const t0 = 1_700_000_000_000;
  ok(lerBloqueioSenha(s, t0).falhas === 0, "trava: começa zerada");
  let est = registrarFalhaSenha(s, t0);
  ok(est.falhas === 1 && est.bloqueadoAte === 0, "trava: 1ª falha não trava");
  est = registrarFalhaSenha(s, t0);
  ok(est.falhas === 2 && est.bloqueadoAte === 0, "trava: 2ª falha não trava");
  est = registrarFalhaSenha(s, t0);
  ok(est.falhas === MAX_FALHAS_SENHA && est.bloqueadoAte === t0 + BLOQUEIO_SENHA_MS, "trava: 3ª falha trava por 5 min");
  ok(minutosRestantesBloqueio(lerBloqueioSenha(s, t0), t0) === 5, "trava: faltam 5 min no começo do bloqueio");
  ok(minutosRestantesBloqueio(lerBloqueioSenha(s, t0 + 60_000), t0 + 60_000) === 4, "trava: faltam 4 min depois de 1 min");
  ok(lerBloqueioSenha(s, t0 + BLOQUEIO_SENHA_MS).bloqueadoAte === 0, "trava: vencido o prazo, destrava e zera");
  registrarFalhaSenha(s, t0);
  registrarFalhaSenha(s, t0);
  registrarFalhaSenha(s, t0);
  limparBloqueioSenha(s);
  ok(lerBloqueioSenha(s, t0).falhas === 0 && lerBloqueioSenha(s, t0).bloqueadoAte === 0, "trava: senha certa limpa falhas e bloqueio");
}

// ── 4) A tela pública: marca do corretor, mensagem e nenhum dado ────
ok(tela.includes("Tudo certo por aqui!"), "tela pública: título 'Tudo certo por aqui!'");
ok(tela.includes("Agora o seu corretor irá finalizar."), "tela pública: texto 'Agora o seu corretor irá finalizar.'");
ok(tela.includes("Sua parte já foi feita."), "tela pública: linha de apoio 'Sua parte já foi feita.'");
ok(tela.includes("Rafael Tavares Corretor"), "tela pública: rodapé com a marca Rafael Tavares Corretor");
ok(tela.includes("Área do corretor"), "tela pública: portinha 'Área do corretor' no rodapé");
ok(!/rumo/i.test(tela), "tela pública: NENHUMA menção à marca do sistema nesta tela");
ok(!tela.includes("reservas-site") && !tela.includes("buscarReserva"), "tela pública: não chama a API da reserva (nenhum dado do cadastro)");
ok(!tela.includes("/api/auth/user"), "tela pública: não busca dados de usuário");

// ── 5) A folha da senha: mesmo login, trava ligada, aviso honesto ───
ok(tela.includes("Digite sua senha para continuar esta venda."), "folha da senha: texto aprovado");
ok(tela.includes("/api/auth/login"), "folha da senha: entra pelo MESMO login do sistema");
ok(tela.includes("registrarFalhaSenha") && tela.includes("limparBloqueioSenha"), "folha da senha: falha registra na trava e acerto limpa");
ok(tela.includes("Sem a senha, nenhum dado do cadastro aparece."), "folha da senha: aviso 'Sem a senha, nenhum dado do cadastro aparece.'");
ok(tela.includes("onLogin(dados)"), "folha da senha: sucesso entrega o login pro Root (que autentica e consome o código)");

// ── 6) A fiação no Root: pública só no lugar da parede de login ─────
ok(main.includes("TelaPublicaContinuar"), "main: Root renderiza a tela pública");
ok(entre(main, 'if (auth.status === "login")', 'if (auth.status === "setup")').includes("deveMostrarTelaPublica(temCodigoContinuar, false)") || entre(main, "auth.status === \"login\"", "effectivePermissions").includes("deveMostrarTelaPublica(temCodigoContinuar, false)"), "main: a tela pública entra no ramo do login, com código e sem sessão");
ok(main.includes("<LoginScreen onLogin={handleLogin} avisoSessao={avisoSessao} />"), "main: sem código do link, a tela de login comum segue igual (o avisoSessao é o aviso de sessão expirada do 401, desligado por padrão)");
ok(main.includes("temCodigoDoLinkGuardado()"), "main: Root espia o código guardado sem consumir");

console.log(`\n${total - falhas}/${total} PASS`);
if (falhas) process.exit(1);
