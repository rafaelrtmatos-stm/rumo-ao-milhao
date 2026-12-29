// Testes dos DOIS comportamentos da CONVERSA COMUM da aba
// WhatsApp (28/12/2026, pedido do Rafael — copiando o WhatsApp):
//   ./node_modules/.bin/tsx src/whatsapp/conversaApagadaCitacao.test.ts
//
// 1. APAGADA NA CONVERSA = JEITO DO WHATSAPP: a bolha continua no
//    lugar, no histórico, só com o aviso ("Você apagou esta
//    mensagem" / "Esta mensagem foi apagada") — SEM mostrar o
//    conteúdo. O bloco do conteúdo preservado ("Só você vê") era
//    apresentação de Monitoramento e SAIU da conversa comum.
// 2. CITADA CLICÁVEL: tocar na miniatura da mensagem citada rola
//    até a original e a destaca (mesmo mecanismo de destaque da
//    aba); original fora das carregadas → aviso discreto, sem
//    inventar alcance.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  alvoDaCitacao,
  citacaoCarregada,
  textoApagada,
  AVISO_CITADA_ANTIGA,
} from "./citacao";

const aqui = dirname(fileURLToPath(import.meta.url));
const aba = readFileSync(join(aqui, "WhatsappApp.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

// ── Regras puras ─────────────────────────────────────────────
ok(textoApagada(true) === "Você apagou esta mensagem", "apagada por ele: 'Você apagou esta mensagem'");
ok(textoApagada(false) === "Esta mensagem foi apagada", "apagada por outro: 'Esta mensagem foi apagada'");
ok(alvoDaCitacao({ citadaId: "A1" }) === "A1", "alvo da citação vem do citadaId");
ok(alvoDaCitacao({ citada: { id: "B2" } }) === "B2", "alvo da citação cai pro citada.id");
ok(alvoDaCitacao({ citadaId: "A1", citada: { id: "B2" } }) === "A1", "citadaId tem prioridade sobre citada.id");
ok(alvoDaCitacao({}) === null, "sem citação: sem alvo (miniatura não clicável)");
ok(alvoDaCitacao({ citada: {} }) === null, "citada sem id: sem alvo");
const msgs = [{ id: "1" }, { id: "2" }, { id: "3" }];
ok(citacaoCarregada(msgs, "2") === true, "original carregada é encontrada");
ok(citacaoCarregada(msgs, "99") === false, "original fora das carregadas não é encontrada");
ok(citacaoCarregada([], "1") === false, "conversa vazia: nada carregado");
ok(AVISO_CITADA_ANTIGA.includes("não está carregada"), "aviso da citada antiga explica o limite");

// ── Fiação na tela (estrutura da Bolha e da conversa) ───────
// 1. Apagada estilo WhatsApp: aviso certo e NADA do conteúdo.
ok(aba.includes("textoApagada(minha)"), "bolha apagada usa o aviso do WhatsApp (textoApagada)");
ok(!aba.includes("Só você vê"), "conversa comum NÃO mostra mais o 'Só você vê'");
ok(!aba.includes("Você apagou para todos."), "frase antiga da apagada saiu da conversa");
ok(!aba.includes("const guardada") && !aba.includes("tipoAntes ? { ...msg"), "bloco do conteúdo preservado saiu da bolha da conversa");
ok(aba.includes('msg.tipoMidia === "apagada"'), "a bolha continua existindo pra apagada (não some da conversa)");

// 2. Citada clicável: prop, clique e destino.
ok(aba.includes("onCitada?: (id: string) => void"), "Bolha aceita o callback da citada");
ok(aba.includes("onCitada={irParaCitada}"), "a conversa passa o irParaCitada pra cada bolha");
ok(aba.includes("onCitada(alvoCitacao)"), "o clique na miniatura chama o callback com o alvo");
ok(aba.includes("alvoDaCitacao(msg)"), "o alvo é resolvido pela regra pura (citadaId/citada.id)");
ok(aba.includes('"Ir para a mensagem citada"'), "miniatura clicável é acessível (aria-label)");
ok(aba.includes("const irParaCitada = useCallback"), "existe o destino do toque na citada");
ok(aba.includes("citacaoCarregada(conv.mensagens || [], id)"), "o destino confere se a original está carregada");
ok(aba.includes("setDestaqueMsgId(id)"), "original carregada: destaca pelo mecanismo de destaque da aba");
ok(aba.includes("AVISO_CITADA_ANTIGA"), "original fora das carregadas: mostra o aviso discreto");
ok(aba.includes("setAvisoCitada(true)"), "o aviso da citada antiga é exibido (e some sozinho)");

// 3. O que não podia mudar: mensagens normais e a citada parada.
ok(aba.includes("<TextoComLinks texto={msg.texto} />"), "mensagem normal segue com o texto e os links");
ok(aba.includes("citadaResolvida"), "a resolução da citada pelo porId continua");
ok(aba.includes("textoApagada(!!citadaRes.deMim)"), "citada que virou apagada mostra o aviso do WhatsApp na miniatura");

console.log(falhas === 0 ? "TUDO VERDE" : `${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
