// ============================================================
// TEXTO DO CADASTRO — fonte ÚNICA de leitura do cadastro fixo
// do Rafael (CADASTRO DO COMPRADOR / NOME / RG / CPF / ...).
//
// parseFicha nasceu no Cadastro por Conversa da Nova Venda
// (src/App.tsx) e foi movida pra cá SEM mudar o comportamento,
// pra ser reaproveitada — sem duplicar a lógica — pelo
// "Contrato por Cadastro Colado" do módulo de Contratos
// (pedido do Rafael em 21/12/2026: gerar contrato colando o
// cadastro, igual ao modo inteligente da venda, sem registrar
// venda). normalizarDadosChat (saída do Gemini/foto) e
// limparCargoDoNome (vendedor sem o cargo do sistema) vieram
// junto pelo mesmo motivo.
// ============================================================

export function parseFicha(text: string): Record<string, any> {
  const result: Record<string, any> = {};
  const lines = text.split(/\r?\n/);
  const cleanCurrency = (v: string) =>
    parseFloat(v.replace(/R\$\s*/gi, "").replace(/\./g, "").replace(",", ".").trim()) || 0;

  // Converte DD/MM/AAAA ou DD/MM/AA → YYYY-MM-DD (formato do input type="date")
  const toISODate = (v: string): string => {
    const m = v.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (!m) return v;
    const day = m[1].padStart(2, "0");
    const month = m[2].padStart(2, "0");
    const year = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${year}-${month}-${day}`;
  };

  for (const rawLine of lines) {
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx < 0) continue;
    // Normalize key: remove accents, uppercase, and strip trailing parenthetical like (3) or (2)
    const key = rawLine.slice(0, colonIdx).trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*[\(\[]\d+[\)\]]\s*$/, "").trim();
    const val = rawLine.slice(colonIdx + 1).trim();
    if (!val) continue;

    if (key === "NOME") { result.nome = val; }
    else if (key === "RG") { result.rg = val; }
    else if (key === "CPF") { result.cpf = val; }
    else if (key === "ESTADO CIVIL") { result.estadoCivil = val; }
    else if (["DATA DE ANIVERSARIO", "NASCIMENTO", "DATA NASC", "DATA NASCIMENTO", "ANIVERSARIO", "DATA DE NASCIMENTO"].includes(key)) {
      result.nascimento = toISODate(val);
    }
    else if (["ENDERECO", "RUA"].includes(key)) { result.endereco = val; }
    else if (["No", "NUMERO", "NUM", "Nº"].includes(key.replace(/[ºo]/i, "o"))) { result.numero = val; }
    else if (key === "BAIRRO") { result.bairro = val; }
    else if (key === "CEP") { result.cep = val; }
    else if (["CONTATO", "TELEFONE", "FONE", "TEL", "CONTATO PRINCIPAL"].includes(key)) {
      const phones = val.split("/").map((p) => p.trim()).filter(Boolean);
      if (phones[0]) result.telefone1 = phones[0];
      if (phones[1]) result.telefone2 = phones[1];
    }
    else if (["CONTATO SECUNDARIO", "TELEFONE 2", "FONE 2", "TEL 2", "CELULAR 2"].includes(key)) {
      result.telefone2 = val.split("/")[0].trim();
    }
    else if (key === "LOTE") {
      // Suporte a múltiplos lotes: "5, 8, 12" ou "5/8/12"
      const lotes = val.split(/[,\/;]/).map((l:string) => l.trim()).filter(Boolean);
      result.lote = lotes[0] || val;
      if (lotes.length > 1) result.lotesExtras = lotes.slice(1);
    }
    else if (key === "QUADRA") { result.quadra = val; }
    else if (key === "EMPREENDIMENTO") { result.empreendimento = val; }
    else if (["VALOR TOTAL", "VALOR"].includes(key)) { result.valorTotal = cleanCurrency(val); }
    else if (key === "ENTRADA") { result.entrada = cleanCurrency(val); }
    else if (["PARCELAS", "QUANTIDADE DE PARCELAS"].includes(key)) {
      const m = val.match(/^(\d+)[xX]?\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)/i);
      if (m) { result.numeroParcelas = parseInt(m[1]); result.valorParcela = cleanCurrency(m[2]); }
      else { result.numeroParcelas = parseInt(val.replace(/\D/g, "")) || 0; }
    }
    else if (["VENCIMENTO", "DATA DE VENCIMENTO", "DATA VENCIMENTO"].includes(key)) {
      // Handle "TODO DIA 10", "DIA 10", "10", or full date "10/05/2025"
      const dayMatch = val.match(/\b(\d{1,2})\b/);
      const fullDate = toISODate(val);
      if (fullDate !== val) {
        result.dataVencimento = fullDate;
      } else if (dayMatch) {
        result.diaVencimento = dayMatch[1];
      }
    }
    else if (key === "PROFISSAO") { result.profissao = val; }
    else if (key === "CIDADE") { result.cidade = val; }
    else if (key === "ESTADO") { result.estado = val; }
    else if (key === "NACIONALIDADE") { result.nacionalidade = val; }
    else if (key === "VENDEDOR") { result.vendedor = val; }
  }
  return result;
}

export function limparCargoDoNome(nome?: string): string {
  return (nome || '').replace(/\s*\((administrador|admin|corretor|angariador[^)]*)\)\s*$/i, '').trim();
}

export function normalizarDadosChat(d: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  const put = (k: string, v: any) => { if (v !== undefined && v !== null && v !== "") out[k] = v; };
  put("nome", d.nome || d.nomeComprador);
  put("rg", d.rg);
  put("cpf", d.cpf);
  put("estadoCivil", d.estadoCivil);
  put("profissao", d.profissao);
  put("nacionalidade", d.nacionalidade);
  put("nascimento", d.nascimento);
  put("endereco", d.endereco);
  put("numero", d.numero);
  put("bairro", d.bairro);
  put("cidade", d.cidade);
  put("estado", d.estado);
  put("cep", d.cep);
  put("telefone1", d.telefone1);
  put("telefone2", d.telefone2);
  put("lote", d.lote || d.numeroLote);
  put("quadra", d.quadra);
  put("empreendimento", d.empreendimento || d.empreendimentoNome);
  put("valorTotal", d.valorTotal ?? d.valorLote);
  put("entrada", d.entrada ?? d.valorEntrada);
  put("numeroParcelas", d.numeroParcelas ?? d.quantidadeParcelas);
  put("valorParcela", d.valorParcela);
  put("dataVencimento", d.dataVencimento);
  put("diaVencimento", d.diaVencimento);
  return out;
}
