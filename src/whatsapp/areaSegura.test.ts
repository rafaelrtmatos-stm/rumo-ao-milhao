import assert from "node:assert/strict";
import { medidasDoQuadro } from "./areaSegura";
import { numeroDoContato } from "../../server/numeroContato";

const iphone = { offsetTop: 0, larguraVisivel: 390, telaLargura: 390, telaAltura: 844, appInstaladoIos: true };

// área segura da conversa
{ // app instalado: vai até o fim da tela (sobravam 47px)
    assert.deepEqual(medidasDoQuadro({ ...iphone, alturaVisivel: 797 }), { topo: 0, altura: 844 });
}
{ // teclado aberto: respeita a área visível
    assert.equal(medidasDoQuadro({ ...iphone, alturaVisivel: 460 }).altura, 460);
}
{ // navegador comum: não muda nada
    assert.equal(medidasDoQuadro({ ...iphone, alturaVisivel: 797, appInstaladoIos: false }).altura, 797);
}
{ // aparelho deitado usa o lado menor
    assert.equal(medidasDoQuadro({ ...iphone, larguraVisivel: 844, alturaVisivel: 370 }).altura, 390);
}

// número do contato
{ // celular com e sem o 9, fixo, exterior e lid
    assert.equal(numeroDoContato("559300001111@s.whatsapp.net"), "(93) 0000-1111");
    assert.equal(numeroDoContato("559390001111@s.whatsapp.net"), "(93) 99000-1111");
    assert.equal(numeroDoContato("5593990001111@s.whatsapp.net"), "(93) 99000-1111");
    assert.equal(numeroDoContato("14155550100@s.whatsapp.net"), "+14155550100");
    assert.equal(numeroDoContato("123456789012345@lid"), "");
}
console.log("TUDO VERDE");
