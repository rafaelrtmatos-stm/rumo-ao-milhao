export type Section =
  | "inicio"
  | "dashboard"
  | "vendas"
  | "historico-vendas"
  | "empreendimentos"
  | "proprietarios"
  | "contratos"
  | "monitoramento"
  | "whatsapp"
  | "clientes"
  | "aniversarios"
  | "calculadora"
  | "config"
  | "usuarios"
  | "historico";

export interface VendaExcluida {
  venda: Venda;
  dataExclusao: string; // ISO string
  expiresAt: string;    // ISO string (dataExclusao + 30 dias)
}

export interface Venda {
  id: string;
  clienteId: string;
  empreendimentoId: string;
  numeroLote: string;
  quadra: string;
  rua?: string;
  valorLote: number;
  valorEntrada: number;
  quantidadeParcelas: number;
  valorParcela: number;
  dataVencimento: string;
  dataVenda: string;
  /** Só no formulário (AAAA-MM-DD): vira dataVenda ao salvar. */
  diaVenda?: string;
  vendedor: string;
  vendedorId?: string;
  status: "ativo" | "pago" | "atrasado" | "cancelado" | "pendente" | "rascunho";
  formaPagamento?: string;
  custo?: number;
  comissao?: number;
  user_id?: string;
  modoAvista?: "dinheiro" | "pix" | "cheque" | "permuta" | "outro";
  descricaoAvista?: string;
  numeroContrato?: string;
  // UNIFICAÇÃO (22/12/2026): id do contrato (módulo Contratos)
  // gerado a partir desta venda — o outro lado do vínculo
  // (o contrato grava vendaId). numeroContrato guarda o número.
  contratoId?: string;
  clienteNome?: string;
  empreendimentoNome?: string;
  contratoGerado?: boolean;
  contratoSnapshot?: {
    vendedor: {
      nome: string; nacionalidade: string; estadoCivil: string;
      rg: string; cpf: string; endereco: string; numero: string;
      bairro: string; cidade: string; estado: string; cep: string;
    };
    empreendimento: { nome: string; comunidade: string; cidade: string; estado: string };
    extra: {
      rua: string; comunidade: string; formaPagamento: string;
      medidaFrente: string; medidaLateralDir: string; medidaLateralEsq: string;
      medidaFundos: string; areaTotal: string;
    };
    tipoContrato: 'avista' | 'parcelado';
    geradoEm: string;
  };
  rascunho?: boolean;
  medidaFrente?: string;
  medidaLateralDir?: string;
  medidaLateralEsq?: string;
  medidaFundos?: string;
  areaTotal?: string;
  comprador2?: any;
  // Dados do recibo — persistidos para que, ao gerar o recibo novamente,
  // continuem preenchidos (e ainda editáveis) em vez de resetar.
  reciboObservacao?: string;
  reciboCarimboPago?: boolean;
  reciboCorretor?: string;
  reciboCidade?: string;
  reciboFormaPagamento?: string;
  // Recibo pago em 2+ formas (ex.: Pix 700 + Dinheiro 300). Vazio = forma única.
  reciboFormas?: { forma: string; valor: number }[];
  numeroRecibo?: string;
  // Recibo em dois estados (01/01/2027): recibo que NASCE depois
  // desta frente é marcado com reciboDoisEstados no nascimento
  // (junto com a reserva do número) e nasce AGUARDANDO pagamento —
  // a folha sai "Aguardando pagamento" (âmbar, sem selo verde, sem
  // carimbo e sem assinatura) até confirmarem o pagamento
  // (reciboCarimboPago). Recibos antigos NÃO têm a marca e seguem
  // renderizando exatamente como sempre. Ver lib/reciboEstado.
  reciboDoisEstados?: boolean;
}


export interface Cliente {
  id: string;
  nome: string;
  cpf?: string;
  rg?: string;
  dataNascimento?: string;
  estadoCivil?: string;
  profissao?: string;
  endereco?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  cep?: string;
  telefone1?: string;
  telefone2?: string;
  telefone3?: string;
  genero?: string;
  dataCadastro?: string;
  [key: string]: any;
}

export interface MapaPontoHistorico {
  clienteAnterior?: string;
  vendaIdAnterior?: string;
  dataVenda?: string;
  dataLiberacao?: string;
  status?: string;
  observacao?: string;
  [key: string]: any;
}

export interface MapaPonto {
  id: string;
  empreendimentoId: string;
  quadra: string;
  lote: string;
  xPercent: number;
  yPercent: number;
  status: "disponivel" | "reservado" | "indisponivel";
  observacao?: string;
  vendaId?: string;
  clienteNome?: string;
  criadoEm: string;
  atualizadoEm: string;
  historico?: MapaPontoHistorico[];
  [key: string]: any;
}

export interface Empreendimento {
  id: string;
  nome: string;
  // Trava de versão (Etapa 1): carimbo do servidor; toda gravação
  // declara a versão em que se baseou e adota a devolvida.
  _versao?: number;
  endereco?: string;
  cidade?: string;
  estado?: string;
  totalLotes: number;
  lotesVendidos: number;
  lotesDisponiveis?: number;
  lotesIndisponiveis?: number;
  lotesReservados?: number;
  lotesVendidosUsuario?: number;
  lotesVendidosApp?: number;
  descricao?: string;
  comunidade?: string;
  quadras?: string;
  ruas?: string;
  ruasPorQuadra?: Record<string, string>;
  ruasFaixas?: any[];
  lotesPorQuadra?: Record<string, { inicio?: number; fim?: number; especificos?: string }>;
  lotesInfo?: Record<string, any>;
  lat?: number;
  lng?: number;
  mapaImagemUrl?: string;
  mapaImagemBase64?: string;
  // Minuta (modelo de contrato) do empreendimento — campo de TODOS os
  // cadastros, existentes e futuros (01/01/2027). O PDF mora no Storage
  // do sistema (bucket `mapas`, prefixo `minutas/`); aqui no cadastro
  // fica só a REFERÊNCIA — o arquivo nunca entra em base64 no JSON.
  minuta?: {
    url: string;
    path: string;
    nome: string;
    tamanho?: number;
    atualizadaEm: string;
  } | null;
  // Marca da lista leve (21/12/2026): o registro TEM imagem de mapa em
  // base64 guardada no servidor, mas a lista não a carrega — o app busca
  // sob demanda ao abrir o mapa (dbService.carregarMapaEmpreendimento).
  temMapaImagem?: boolean;
  mapaRecortado?: boolean;
  mapaCrop?: { x: number; y: number; width: number; height: number };
  // Estado do mapa ANTES do primeiro corte (corte não-destrutivo): guarda a imagem
  // original, as referências do PDF e os pontos no espaço de coordenadas original.
  // Permite REEDITAR o corte sobre a imagem original e RESTAURAR o tamanho original.
  mapaOriginalBackup?: {
    mapaImagemBase64?: string;
    mapaImagemUrl?: string;
    mapaImagemLeveBase64?: string;
    mapaImagemMedResBase64?: string;
    mapaImagemHighResBase64?: string;
    mapaPdfOriginalBase64?: string;
    mapaPdfUrl?: string;
    mapaPdfOriginalName?: string;
    mapaPdfPagina?: number;
    mapaImagemNaturalWidth?: number;
    mapaImagemNaturalHeight?: number;
    mapaOrientacao?: string;
    mapaMarkerReferenceWidth?: number;
    mapaPontos?: MapaPonto[];
  } | null;
  /** Cópia de como o mapa era antes de cortar ou girar (lib/bolinhaMapa). */
  mapaOriginal?: { url: string; w: number; h: number; giro: 0 | 90 | 180 | 270; orientacao?: string; ref?: number; sz?: number; enq?: any } | null;
  mapaPontos?: MapaPonto[];
  mapaBolinhaTamanho?: "pequena" | "media" | "grande";
  mapaHistorico?: any[];
  [key: string]: any;
}

export interface Vendedor { id: string; nome: string; [key: string]: any; }
export interface Proprietario { id: string; nome: string; cpf: string; genero?: string; estadoCivil?: string; [key: string]: any; }
export interface Address { [key: string]: any; }
export interface AppTheme { [key: string]: any; }
export interface AppConfig {
  vendedores?: Vendedor[];
  proprietarios?: Proprietario[];
  chavePix?: string;
  tipoChavePix?: string;
  nomeBeneficiario?: string;
  cidadeBeneficiario?: string;
  nomeFantasia?: string;
  cnpj?: string;
  banco?: string;
  agencia?: string;
  contaBancaria?: string;
  tipoConta?: string;
  [key: string]: any;
}
