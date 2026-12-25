// ============================================================
// CPF DA FOLHA DO RECIBO (24/12/2026 — defeito do recibo
// avulso): a folha do ReciboModalPadrao lia o CPF SÓ do
// cliente cadastrado (achado pelo clienteId da venda). O
// recibo AVULSO monta uma venda SEM clienteId, com o CPF
// digitado no formulário guardado em venda.clienteCpf — o
// formulário mostrava o CPF e o recibo gerado saía "CPF: —"
// (print do Rafael, 24/12 21:21). Regra única de resolução:
// o CPF do cliente cadastrado MANDA; sem cliente (ou sem CPF
// nele), vale o CPF carregado na própria venda/formulário;
// sem nenhum dos dois, "" (a folha imprime "—").
// ============================================================
export const resolverCpfDoRecibo = (
  cpfCliente?: string | null,
  cpfVenda?: string | null,
): string => {
  const doCliente = String(cpfCliente || "").trim();
  if (doCliente) return doCliente;
  return String(cpfVenda || "").trim();
};

export const maskCPF = (value: string) => {
  return value
    .replace(/\D/g, '')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})/, '$1-$2')
    .replace(/(-\d{2})\d+?$/, '$1');
};

// ============================================================
// RG SEM LETRAS (FRENTE 7, 22/12/2026 — regra do Rafael: "o RG
// não deve vir nada de letras; o sistema não puxa letras para
// RG"). Caso real: a extração trouxe "0635847 — MTE/PA" (número
// + órgão emissor colados) e a validação rejeitou, bloqueando
// o Finalizar Venda. separarRgOrgao parte o valor em NÚMERO
// (dígitos + formatação . e -) e ÓRGÃO EMISSOR (o resto); o
// campo RG guarda SÓ o número, e o emissor vai pro campo de
// órgão emissor onde ele existir (senão é descartado do RG).
// ============================================================
export const separarRgOrgao = (value: string): { rg: string; orgao: string } => {
  const bruto = String(value || '').trim();
  if (!bruto) return { rg: '', orgao: '' };
  const m = bruto.match(/^([\d][\d.\-]*)/);
  if (!m) return { rg: '', orgao: bruto };
  const rg = m[1].replace(/[.\-]+$/, '');
  const orgao = bruto
    .slice(m[1].length)
    .replace(/^[\s—–\-/,;:]+/, '')
    .trim();
  return { rg, orgao };
};

export const maskRG = (value: string) => {
  const { rg, orgao } = separarRgOrgao(value);
  let out = rg;
  // Digitando: um separador no fim (antes do próximo dígito)
  // não some enquanto ele ainda está compondo o número.
  if (!orgao && out.length > 0 && out.length < 14 && /[.\-]\s*$/.test(String(value || ''))) {
    out += String(value).trim().slice(-1);
  }
  return out.slice(0, 14);
};

export const validateRG = (rg: string): boolean => {
  // Valida a PARTE NUMÉRICA: emissor colado (legado/extração)
  // não pode reprovar um RG bom.
  const clean = separarRgOrgao(rg || '').rg.replace(/\s+/g, '').trim();
  if (clean.length < 5 || clean.length > 14) return false;
  if (!/^[\d.\-]+$/.test(clean)) return false;
  return clean.replace(/\D/g, '').length >= 5;
};

export const maskCEP = (value: string) => {
  return value
    .replace(/\D/g, '')
    .replace(/(\d{5})(\d)/, '$1-$2')
    .replace(/(-\d{3})\d+?$/, '$1');
};

export const maskPhone = (value: string) => {
  let digits = value.replace(/\D/g, '');

  // Remove código do país +55 ou 55 no início se tiver 12+ dígitos
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  // Limitar a 11 dígitos (DDD + número)
  digits = digits.slice(0, 11);

  if (digits.length <= 10) {
    return digits
      .replace(/(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{4})(\d)/, '$1-$2')
      .replace(/(-\d{4})\d+?$/, '$1');
  } else {
    return digits
      .replace(/(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{5})(\d)/, '$1-$2')
      .replace(/(-\d{4})\d+?$/, '$1');
  }
};

export const validateCPF = (cpf: string): boolean => {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false; // todos iguais

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10 || check1 === 11) check1 = 0;
  if (check1 !== parseInt(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10 || check2 === 11) check2 = 0;
  return check2 === parseInt(digits[10]);
};
