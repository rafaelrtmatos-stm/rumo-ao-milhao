// Rodar: ./node_modules/.bin/tsx server/apagadaEvolution.test.ts
import { extrairApagadasEvolution as x } from "./monitoramentoWebhook.js";
let f = 0;
const ok = (c: boolean, n: string) => { if (c) console.log(`PASS  ${n}`); else { f++; console.log(`FAIL  ${n}`); } };
const g = "1@g.us";
ok(x({ event: "messages.delete", data: { id: "A", remoteJid: g, fromMe: true } })[0]?.citadaId === "A", "delete com a chave solta");
ok(x({ event: "MESSAGES_DELETE", data: [{ key: { id: "B", remoteJid: g } }] })[0]?.apagada === true, "delete com key, nome em maiúsculas");
ok(x({ event: "messages.update", data: { keyId: "C", remoteJid: g, status: "DELETED" } })[0]?.citadaId === "C", "update com status DELETED");
ok(x({ event: "messages.update", data: { keyId: "C", remoteJid: g, status: "READ" } }).length === 0, "mensagem lida não é apagada");
ok(x({ event: "messages.upsert", data: { key: { id: "D", remoteJid: g } } }).length === 0, "mensagem normal não é apagada");
ok(x({ event: "messages.delete", data: { id: "E", remoteJid: "status@broadcast" } }).length === 0, "fora de grupo/cliente ignora");
console.log(f ? `${f} FALHA(S)` : "TUDO OK");
process.exit(f ? 1 : 0);
