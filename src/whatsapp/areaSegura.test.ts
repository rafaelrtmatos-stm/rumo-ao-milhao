import assert from "node:assert/strict";
import { medidasDoQuadro } from "./areaSegura";
import { numeroDoContato } from "../../server/numeroContato";

const iphone = { offsetTop: 0, larguraVisivel: 390, telaLargura: 390, telaAltura: 844, appInstaladoIos: true };

// área segura da conversa
{ // app instalado: fica no que o iPhone desenha; os 47px são só cor
    assert.deepEqual(medidasDoQuadro({ ...iphone, alturaVisivel: 797 }), { topo: 0, altura: 797, faixaEmbaixo: 47 });
}
{ // iPhone que entrega a tela inteira: sem faixa, respiro normal
    assert.deepEqual(medidasDoQuadro({ ...iphone, alturaVisivel: 844 }), { topo: 0, altura: 844, faixaEmbaixo: 0 });
}
{ // teclado aberto: respeita a área visível
    assert.deepEqual(medidasDoQuadro({ ...iphone, alturaVisivel: 460 }), { topo: 0, altura: 460, faixaEmbaixo: 0 });
}
{ // navegador comum: não muda nada
    assert.equal(medidasDoQuadro({ ...iphone, alturaVisivel: 797, appInstaladoIos: false }).altura, 797);
}
{ // aparelho deitado usa o lado menor
    assert.equal(medidasDoQuadro({ ...iphone, larguraVisivel: 844, alturaVisivel: 370 }).altura, 370);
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
