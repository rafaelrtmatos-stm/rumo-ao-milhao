// Rodar com:  npx tsx src/lib/atualizarApp.test.ts
import { LIMITE_PUXAR, arquivoDaVersao, descidaDoPuxar, telaAceitaPuxar } from './atualizarApp';
let falhas = 0;
const teste = (nome: string, ok: boolean) => { if (!ok) falhas++; console.log(`  ${ok ? '✓' : '✗'} ${nome}`); };
teste('desligado em Nova Venda, WhatsApp e calculadora', !['vendas', 'whatsapp', 'calculadora'].some(telaAceitaPuxar));
teste('ligado nas listas', ['dashboard', 'empreendimentos', 'historico-vendas', 'clientes', 'monitoramento', 'contratos'].every(telaAceitaPuxar));
teste('puxada curta não dispara', descidaDoPuxar(80) < LIMITE_PUXAR);
teste('puxada normal dispara', descidaDoPuxar(140) >= LIMITE_PUXAR);
teste('não desce sem limite nem sobe', descidaDoPuxar(900) === 96 && descidaDoPuxar(-50) === 0);
teste('lê a versão da página', arquivoDaVersao('<script src="/assets/index-Ab_1-x.js">') === 'index-Ab_1-x.js');
teste('sem arquivo, sem versão', arquivoDaVersao('<script src="/src/main.tsx">') === null);
if (falhas) process.exit(1);
