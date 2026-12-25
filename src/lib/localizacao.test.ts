// Rodar com:  npx tsx src/lib/localizacao.test.ts
import { lerLocalizacao, ehLinkGoogleMaps, aplicarLocalizacao, linkDoPonto } from "./localizacao";
let falhas = 0;
const perto = (nome: string, txt: string, lat: number, lng: number) => {
  const p = lerLocalizacao(txt);
  const ok = !!p && Math.abs(p.lat - lat) < 1e-5 && Math.abs(p.lng - lng) < 1e-5;
  if (!ok) falhas++;
  console.log(ok ? "ok  " : "ERRO", nome, ok ? "" : JSON.stringify(p));
};
const certo = (nome: string, v: boolean) => { if (!v) falhas++; console.log(v ? "ok  " : "ERRO", nome); };
perto("Mararu 1 graus", `2°29'32.5"S 54°41'12.4"W`, -2.492361, -54.686778);
perto("Mararu 2 graus", `2°29'33.2"S 54°41'06.3"W`, -2.492556, -54.685083);
perto("Sol Nascente", `2°27'16.8"S 54°49'44.0"W`, -2.454667, -54.828889);
perto("aspas do iPhone", `2°29’33.2”S 54°41’06.3”W`, -2.492556, -54.685083);
perto("duas aspas simples e O", `2º29'33,2''S, 54º41'06,3''O`, -2.492556, -54.685083);
perto("decimal", "-1.9233197,-54.7318192", -1.9233197, -54.7318192);
perto("pino vence o centro da tela", "https://www.google.com/maps/place/2%C2%B027'02.2%22S+54%C2%B049'08.9%22W/@-2.4600000,-54.8000000,182m/data=!3m1!1e3!4m4!3m3!8m2!3d-2.4506111!4d-54.8191389?entry=ttu", -2.4506111, -54.8191389);
perto("graus dentro do link", "https://www.google.com/maps/place/2%C2%B029'33.2%22S+54%C2%B041'06.3%22W/@-2.5,-54.7,15z", -2.492556, -54.685083);
perto("q=", "https://www.google.com/maps?q=-2.492556,-54.685083", -2.492556, -54.685083);
perto("q= codificado", "https://maps.google.com/?q=-2.492556%2C-54.685083&z=17", -2.492556, -54.685083);
perto("search", "https://www.google.com/maps/search/-2.492556,+-54.685083?entry=tts", -2.492556, -54.685083);
perto("destination", "https://www.google.com/maps/dir/?api=1&destination=-2.49,-54.68", -2.49, -54.68);
perto("@", "https://www.google.com/maps/@-2.49,-54.68,15z", -2.49, -54.68);
certo("texto solto não vira ponto", lerLocalizacao("Mararu, Santarém") === null);
certo("vazio não vira ponto", lerLocalizacao("") === null);
certo("link curto precisa do servidor", lerLocalizacao("https://maps.app.goo.gl/abc123") === null && ehLinkGoogleMaps("https://maps.app.goo.gl/abc123"));
certo("não abre site estranho", !ehLinkGoogleMaps("https://google.com.exemplo.com/x") && !ehLinkGoogleMaps("http://127.0.0.1/"));
const a = aplicarLocalizacao({ nome: "x", lat: -2.438489, lng: -54.699611, mapaLocalizacaoUrl: `2°29'33.2"S 54°41'06.3"W` } as any);
certo("o que foi colado corrige ponto antigo", Math.abs(a.lat + 2.492556) < 1e-5 && a.mapaLocalizacaoUrl === linkDoPonto(a));
const semLink = { nome: "y", lat: -2.4, lng: -54.8 } as any;
certo("sem localização colada, ponto fica como está", aplicarLocalizacao(semLink) === semLink);
if (falhas) { console.error(falhas + " falha(s)"); process.exit(1); }
console.log("Tudo certo.");
