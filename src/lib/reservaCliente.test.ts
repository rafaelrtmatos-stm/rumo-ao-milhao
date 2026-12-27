// Venda em cima da reserva do site. Dados inventados.
// Rodar com: npx tsx src/lib/reservaCliente.test.ts
import { chaveDoLote, chavesDosLotes, dadosDaReserva, diferencas, juntarPessoa, mesmaPessoa, quandoReservou, type ReservaSite } from "./reservaCliente";
let falhas = 0;
const ok = (n: string, c: boolean) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}`); if (!c) falhas++; };
const mensagem = `CADASTRO DO COMPRADOR

NOME: ANA EXEMPLO DA SILVA
RG: 1234567
CPF: 111.222.333-44
DATA DE NASCIMENTO: 10/05/1990
ESTADO CIVIL: SOLTEIRA
ENDEREÇO: RUA DAS FLORES
N°: 120
BAIRRO: CENTRO
CEP: 68200-000
CONTATO: (93) 90000-0001
LOTE: 19, 20
QUADRA: 13
EMPREENDIMENTO: PAES DE CARVALHO 2ª ETAPA
VALOR TOTAL: R$ 30.500,00
ENTRADA: R$ 500,00
PARCELAS: 100x de R$ 300,00
DATA DE VENCIMENTO: 10/01
VENDEDOR: RAFAEL TAVARES

CONTINUAR A VENDA: https://www.rumoaomilhao.imb.br/?continuar=abcdefghijklmnopqrstuvwx`;
const r: ReservaSite = { codigo: "abcdefghijklmnopqrstuvwx", empreendimento_id: "e", lotes: ["13-19"], nome: "Ana", mensagem, situacao: "aberta", criada_em: "2026-12-26T12:12:00Z" };
const d = dadosDaReserva(r, "PAES DE CARVALHO 2ª ETAPA");
ok("lê o cadastro da mensagem", /ana exemplo/i.test(d.nome) && String(d.cpf).replace(/\D/g, "") === "11122233344" && !!d.telefone1 && d.numero == "120" && Number(d.entrada) === 500);
ok("vale o lote que ficou reservado, não o pedido", d.quadra === "13" && d.lote === "19" && !d.lotesExtras.length && !d.gruposQuadras.length);
ok("o link e o vendedor não entram nos dados", !JSON.stringify(d).includes("http") && !d.vendedor);
const d2 = dadosDaReserva({ ...r, lotes: ["13-19", "13-20", "9-1"] });
ok("vários lotes e quadras", d2.lote === "19" && d2.lotesExtras.join() === "20" && d2.gruposQuadras[0].quadra === "9" && d2.gruposQuadras[0].lotes[0] === "1");
ok("chave igual à do site", chaveDoLote("09", "01") === "9-1" && chavesDosLotes("9", "1, 02;3").join() === "9-1,9-2,9-3" && !chavesDosLotes("", "1").length);
ok("mesma pessoa pelo CPF, mesmo com nome escrito diferente", mesmaPessoa(d, { nome: "Ana E. Silva", cpf: "11122233344" }));
ok("CPF diferente é outra pessoa, mesmo com nome igual", !mesmaPessoa(d, { nome: d.nome, cpf: "999.888.777-66" }));
ok("sem CPF, compara o nome sem acento", mesmaPessoa({ nome: "JOÃO DE SÁ" }, { nome: "joao de sa" }) && !mesmaPessoa({ nome: "" }, { nome: "" }));
ok("igual com outra escrita não é diferença", !diferencas(d, { ...d, telefone1: "+55 93 90000-0001", endereco: "Rua das Flôres", estadoCivil: "solteiro", nome: String(d.nome).toLowerCase() }).length);
const novo = { nome: d.nome, cpf: d.cpf, telefone1: "(93) 90000-0009", endereco: "Avenida Nova", bairro: "" };
ok("mostra só o que mudou", diferencas(d, novo).map((x) => x.campo).join() === "telefone1,endereco");
const j = juntarPessoa(d, novo, ["telefone1"]);
ok("junta: escolha dele, o novo e o que faltava", String(j.telefone1).replace(/\D/g, "").endsWith("0001") && j.endereco === "Avenida Nova" && /centro/i.test(j.bairro) && j.lote === undefined);
ok("quando reservou", quandoReservou(new Date(2026, 11, 26, 9, 12).toISOString(), new Date(2026, 11, 26, 20)) === "hoje às 09:12" && quandoReservou(new Date(2026, 11, 25, 23, 50).toISOString(), new Date(2026, 11, 26, 1)) === "ontem às 23:50");
process.exit(falhas ? 1 : 0);
