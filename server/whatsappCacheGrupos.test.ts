// ─────────────────────────────────────────────────────────────────────────────
// Teste do CACHE PERSISTENTE da lista de grupos da ABA WHATSAPP
// (rodada cache-whatsapp, 22/12/2026): a queixa do Rafael era
// "demora o carregamento dos grupos, não fica nada salvo" — toda
// abertura refazia fetchAllGroups + foto por grupo ao vivo.
// Provas deste teste:
//   1) 1ª abertura (sem cache): busca ao vivo, lista vem com nome
//      e FOTO do grupo, e o resultado é SALVO.
//   2) 2ª abertura (com cache): responde com o SALVO — nenhuma
//      chamada nova de fetchAllGroups/foto — mesmo com a
//      Evolution QUEBRADA (500) e o nome do grupo trocado lá.
//   3) Abrir a conversa também usa o cache (nome + foto salvos).
//   4) As travas seguem intactas: corretor sem visibilidade não
//      vê nada (lista vazia + 403) e grupo não aceito = 404.
// Rodar com:  npx tsx server/whatsappCacheGrupos.test.ts
// Express local + Evolution SIMULADA (HTTP local, com contadores)
// + localUsersService de verdade em diretório temporário. Sem
// Supabase (env apagada): o cache vive no espelho em memória, que
// é o mesmo caminho de fallback da produção sem service role.
// ─────────────────────────────────────────────────────────────────────────────

import fs from "fs";
import http from "http";
import os from "os";
import path from "path";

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-whats-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

// ── Evolution simulada (com contadores e modo "quebrada") ───────────────────
const G1 = "120363000000000101@g.us"; // REALIZA ALENQUER
const G2 = "120363000000000102@g.us"; // AGENDA E CADASTROS
const G3 = "120363000000000103@g.us"; // BASE GEO FLORESTAL (nunca aceito)
const FOTO_G1 = "https://pps.whatsapp.net/foto-g1.jpg";
let chamadasFetchAll = 0;
let chamadasFoto = 0;
let evolutionQuebrada = false;
let nomeG1 = "REALIZA ALENQUER";
const stub = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (url.pathname.startsWith("/instance/connectionState/")) {
    return json({
      instance: {
        instanceName: "monitoramento",
        state: evolutionQuebrada ? "close" : "open",
      },
    });
  }
  if (url.pathname === "/instance/fetchInstances") {
    return json([
      {
        instance: {
          instanceName: "monitoramento",
          ownerJid: "5593999999999@s.whatsapp.net",
        },
      },
    ]);
  }
  if (url.pathname.startsWith("/group/fetchAllGroups/")) {
    chamadasFetchAll++;
    if (evolutionQuebrada) return json({ erro: "evolution fora" }, 500);
    return json([
      { id: G1, subject: nomeG1, size: 128 },
      { id: G2, subject: "AGENDA E CADASTROS", size: 57 },
      { id: G3, subject: "BASE GEO FLORESTAL", size: 33 },
    ]);
  }
  if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
    chamadasFoto++;
    if (evolutionQuebrada) return json({ erro: "evolution fora" }, 500);
    const numero = url.searchParams.get("number") || "";
    if (numero === G1) return json({ profilePictureUrl: FOTO_G1 });
    return json({ erro: "sem foto" }, 404);
  }
  return json({ erro: "rota desconhecida" }, 404);
});
await new Promise<void>((r) => stub.listen(0, r));
const stubPorta = (stub.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${stubPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const { localUsersService } = await import("./localUsersService.js");

await localUsersService.create({ id: "u-admin", email: "admin@teste.local", password: "senha-teste", isAdmin: true });
await localUsersService.create({ id: "u-corretor", email: "corretor@teste.local", password: "senha-teste", isAdmin: false });

const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
  "u-corretor": { id: "u-corretor", email: "corretor@teste.local", isAdmin: false },
};
const app = express();
app.use(express.json());
app.use(
  "/api",
  createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null)
);
const servidor = await new Promise<http.Server>((r) => {
  const s = app.listen(0, () => r(s));
});
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api`;

async function chamar(
  metodo: string,
  caminho: string,
  opts: { usuario?: string; corpo?: any } = {}
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}

// ── Aceite dos grupos G1 e G2 ───────────────────────────────────────────────
const aceite = await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { gruposAceitos: [G1, G2] },
});
teste("admin aceita G1 e G2", aceite.j?.ok === true, JSON.stringify(aceite.j));

// ── 1) Primeira abertura: ao vivo, com foto, e SALVA ────────────────────────
const lista1 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
const g1Lista1 = (lista1.j?.grupos || []).find((g: any) => g.jid === G1);
teste(
  "1ª abertura: G1 vem da Evolution com nome e participantes",
  g1Lista1?.nome === "REALIZA ALENQUER" && g1Lista1?.participantes === 128,
  JSON.stringify(g1Lista1)
);
teste(
  "1ª abertura: G1 vem com a FOTO de perfil (fotoUrl da Evolution)",
  g1Lista1?.fotoUrl === FOTO_G1,
  JSON.stringify(g1Lista1)
);
teste(
  "1ª abertura: fetchAllGroups foi chamado (busca ao vivo)",
  chamadasFetchAll >= 1,
  `chamadas=${chamadasFetchAll}`
);
const fetchAllApos1 = chamadasFetchAll;
const fotosApos1 = chamadasFoto;

// ── 2) Evolution quebra e o nome muda lá: a lista responde do SALVO ────────
evolutionQuebrada = true;
nomeG1 = "NOME TROCADO NA EVOLUTION";
const lista2 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
const g1Lista2 = (lista2.j?.grupos || []).find((g: any) => g.jid === G1);
teste(
  "2ª abertura (Evolution quebrada): lista responde 200 com os grupos",
  lista2.status === 200 && (lista2.j?.grupos?.length || 0) === 2,
  JSON.stringify(lista2.j?.grupos)
);
teste(
  "2ª abertura: nome é o SALVO (não o trocado na Evolution)",
  g1Lista2?.nome === "REALIZA ALENQUER",
  JSON.stringify(g1Lista2)
);
teste(
  "2ª abertura: foto é a SALVA",
  g1Lista2?.fotoUrl === FOTO_G1,
  JSON.stringify(g1Lista2)
);
teste(
  "2ª abertura: NENHUMA chamada nova de fetchAllGroups (cache fresco)",
  chamadasFetchAll === fetchAllApos1,
  `antes=${fetchAllApos1} depois=${chamadasFetchAll}`
);
teste(
  "2ª abertura: NENHUMA chamada nova de foto (cache fresco)",
  chamadasFoto === fotosApos1,
  `antes=${fotosApos1} depois=${chamadasFoto}`
);

// ── 3) Abrir a conversa também sai do cache ─────────────────────────────────
const msgs = await chamar(
  "GET",
  `/whatsapp/conversas/${encodeURIComponent(G1)}/mensagens`,
  { usuario: "u-admin" }
);
teste(
  "conversa do G1: nome e foto vêm do cache com a Evolution quebrada",
  msgs.status === 200 && msgs.j?.nome === "REALIZA ALENQUER" && msgs.j?.fotoUrl === FOTO_G1,
  JSON.stringify({ status: msgs.status, nome: msgs.j?.nome, fotoUrl: msgs.j?.fotoUrl })
);

// ── 4) Travas intactas com cache ligado ─────────────────────────────────────
const listaCorretor = await chamar("GET", "/whatsapp/conversas", { usuario: "u-corretor" });
teste(
  "corretor sem visibilidade: lista vazia (trava por usuário intacta)",
  (listaCorretor.j?.grupos?.length || 0) === 0,
  JSON.stringify(listaCorretor.j?.grupos)
);
const msgsCorretor = await chamar(
  "GET",
  `/whatsapp/conversas/${encodeURIComponent(G1)}/mensagens`,
  { usuario: "u-corretor" }
);
teste(
  "corretor sem visibilidade: mensagens = 403 no servidor",
  msgsCorretor.status === 403,
  JSON.stringify(msgsCorretor.j)
);
const msgsG3 = await chamar(
  "GET",
  `/whatsapp/conversas/${encodeURIComponent(G3)}/mensagens`,
  { usuario: "u-admin" }
);
teste(
  "grupo NÃO aceito (G3): mensagens = 404 até pro admin",
  msgsG3.status === 404,
  JSON.stringify(msgsG3.j)
);

console.log(`\n${total - falhas}/${total} PASS`);
servidor.close();
stub.close();
process.exit(falhas ? 1 : 0);
