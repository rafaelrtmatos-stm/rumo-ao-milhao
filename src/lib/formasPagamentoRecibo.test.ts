// Rodar com:  npx tsx src/lib/formasPagamentoRecibo.test.ts
import { adicionarForma, diferencaFormasRecibo, formasDoTexto, formasReciboFecham, lerFormasRecibo, mudarValorForma, valorDigitado } from './formasPagamentoRecibo';
import { interpretarMensagemRecibo, mesclarDados } from '../contratos/components/CadastroConversa';

let falhas = 0;
const igual = (nome: string, a: unknown, b: unknown) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) falhas++;
  console.log(`  ${ok ? '✓' : '✗'} ${nome}${ok ? '' : ` — veio ${JSON.stringify(a)}, esperado ${JSON.stringify(b)}`}`);
};
const f = (t: string) => formasDoTexto(t).formas.map((x) => `${x.forma} ${x.valor}`);
const msg = (t: string) => { const r = interpretarMensagemRecibo(t, []); return [r.valor, r.formaPagamento, (r.formasPagamento || []).length]; };

let l = adicionarForma([], 'Pix', 1000);
igual('abre com o total no Pix e zero no dinheiro', l, [{ forma: 'Pix', valor: 1000 }, { forma: 'Dinheiro', valor: 0 }]);
igual('com zero numa forma não baixa', formasReciboFecham(l, 1000), false);
l = mudarValorForma(l, 0, 700, 1000);
igual('700 no pix → 300 entra sozinho', l.map((x) => x.valor), [700, 300]);
igual('fecha', formasReciboFecham(l, 1000), true);
igual('total mudou depois → bloqueia', [formasReciboFecham(l, 1200), diferencaFormasRecibo(l, 1200)], [false, 200]);
l = mudarValorForma(adicionarForma(l, 'Pix', 1000), 1, 200, 1000);
igual('três formas: falta 100', [l.length, diferencaFormasRecibo(l, 1000)], [3, 100]);
igual('centavos fecham', formasReciboFecham([{ forma: 'Pix', valor: 0.1 }, { forma: 'Boleto', valor: 0.2 }], 0.3), true);
igual('forma única sempre pode', formasReciboFecham([], 1000), true);
igual('venda antiga', [lerFormasRecibo(undefined), lerFormasRecibo([{ forma: 'Pix', valor: 5 }])], [[], []]);
igual('digitação', ['700', '1.500', '700,50', '1.234,5', ''].map(valorDigitado), [700, 1500, 700.5, 1234.5, 0]);

const D = ['Pix 700', 'Dinheiro 300'];
for (const t of ['700 no Pix e 300 em espécie', 'R$ 700,00 no pix e R$ 300,00 em dinheiro', '700 reais no pix, 300 reais em espécie',
  'pix 700, dinheiro 300', 'Pix: R$ 700\nEspécie: R$ 300', 'pagou 700 via pix e o resto, 300, foi dinheiro 300']) igual(t, f(t), D);
igual('três seguidas', f('pix 700 dinheiro 300 boleto 200'), ['Pix 700', 'Dinheiro 300', 'Boleto 200']);
igual('mil', f('2 mil no pix e 1.500 em dinheiro'), ['Pix 2000', 'Dinheiro 1500']);
igual('cartão', f('500 no cartão de crédito e 250,50 na transferência'), ['Cartão de crédito 500', 'Transferência 250.5']);
igual('uma forma só não divide', f('recebi 700 no pix'), []);
igual('quadra e lote não viram valor', f('quadra 12 lote 8, 700 no pix e 300 em espécie'), D);

igual('mensagem inteira: soma', msg('Recebi de João da Silva 700 no pix e 300 em espécie, quadra 12 lote 8'), [1000, 'Pix', 2]);
igual('nome intacto', interpretarMensagemRecibo('Recebi de João da Silva 700 no pix e 300 em espécie', []).nome?.toLowerCase(), 'joão da silva');
igual('total à parte manda', msg('Recebi de João da Silva R$ 1.200, 700 no pix e 300 em espécie')[0], 1200);
igual('entrada dividida', msg('entrada de 700 no pix e 300 em espécie'), [1000, 'Pix', 2]);
igual('preço do lote não entra', msg('NOME: JOAO DA SILVA\nVALOR TOTAL: R$ 30.500,00\nENTRADA: 700 no pix e 300 em espécie')[0], 1000);
igual('espécie sozinha = Dinheiro', msg('Recebi de João da Silva R$ 500 em espécie'), [500, 'Dinheiro', 0]);
igual('forma única como sempre', msg('Recebi de João da Silva R$ 500 no pix'), [500, 'Pix', 0]);
igual('corrigir pra uma forma desfaz a divisão',
  mesclarDados(interpretarMensagemRecibo('700 no pix e 300 em espécie', []), interpretarMensagemRecibo('foi tudo no pix', [])).formasPagamento, []);
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo'); if (falhas) process.exit(1);
