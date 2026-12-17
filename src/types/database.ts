export type UserRole = 'ADMIN' | 'FUNCIONARIO';

export type OsStatus =
  | 'ABERTA'
  | 'EM_ANALISE'
  | 'AGUARDANDO_PECA'
  | 'AGUARDANDO_PECA_FABRICA'
  | 'AGUARDANDO_VALIDACAO_FABRICANTE'
  | 'AUDITORIA_FABRICA'
  | 'APROVADA'
  | 'PRONTA'
  | 'AGUARDANDO_PAGAMENTO'
  | 'FINALIZADO_AGUARDANDO_PAGAMENTO'
  | 'PAGO_RETIRADA_PENDENTE'
  | 'FINALIZADO_PAGO_ENTREGUE'
  | 'ENTREGUE'
  | 'FINALIZADO'
  | 'ABANDONADO'
  | (string & {});

export type StatusOsCategoria = 'ANDAMENTO' | 'FINANCEIRO';

export interface StatusOsConfig {
  id: string;
  user_id: string;
  codigo: string;
  nome: string;
  categoria: StatusOsCategoria;
  cor: string;
  is_padrao: boolean;
  ordem: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export type OsPrioridade = 'BAIXA' | 'NORMAL' | 'ALTA' | 'URGENTE';
export type TipoAtendimento = 'LOJA' | 'AUTORIZADA';

export interface Funcionario {
  id: string;
  owner_id: string;
  funcionario_user_id: string | null;
  nome: string;
  email: string;
  cargo: string;
  comissao_percentual: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ConfiguracoesOficina {
  id: string;
  user_id: string;
  nome_loja: string;
  cnpj: string;
  telefone: string;
  email: string;
  endereco: string;
  rodape_os: string;
  garantia_padrao_dias: number;
  catalogo_ativo: boolean;
  chave_pix: string;
  nome_recebedor_pix: string;
  cidade_pix: string;
  link_checkout_cartao: string;
  aceita_cartao_online: boolean;
  observacao_catalogo: string;
  logo_url: string;
  marcas_autorizadas: string[];
  categorias_equipamento: string[];
  created_at: string;
  updated_at: string;
}

export interface Cliente {
  id: string;
  user_id: string;
  nome: string;
  tipo: 'PF' | 'PJ';
  documento: string | null;
  telefone: string;
  email: string | null;
  endereco: string | null;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PecaEstoque {
  id: string;
  user_id: string;
  codigo_sku: string;
  referencia?: string | null;
  nome: string;
  categoria: string;
  fornecedor: string | null;
  localizacao: string | null;
  numero_gaveta?: string | null;
  numero_ampola?: string | null;
  quantidade: number;
  estoque_minimo: number;
  preco_custo: number;
  preco_venda: number;
  foto_url: string;
  descricao_detalhada: string;
  created_at: string;
  updated_at: string;
}

export interface OrdemServico {
  id: string;
  user_id: string;
  numero_os: number;
  cliente_id: string | null;
  cliente_nome: string;
  cliente_telefone: string | null;
  tecnico_id: string | null;
  tecnico_nome: string;
  tecnico_email: string;
  criado_por_nome: string;
  comissao_percentual: number;
  categoria_equipamento: string;
  equipamento: string;
  marca_modelo: string | null;
  numero_serie: string | null;
  acessorios_entregues: string | null;
  defeito_relatado: string;
  diagnostico_tecnico: string | null;
  pecas_utilizadas: string | null;
  observacoes_produto: string;
  fotos_urls: string[];
  status: OsStatus;
  prioridade: OsPrioridade;
  valor_mao_obra: number;
  valor_pecas: number;
  desconto: number;
  valor_total: number;
  garantia_dias: number;
  data_entrada: string;
  data_saida: string | null;
  created_at: string;
  updated_at: string;
  tipo_atendimento: TipoAtendimento | null;
  marca_autorizada: string | null;
  numero_os_fabricante: string | null;
  numero_nota_fiscal: string | null;
  data_compra_nf: string | null;
  loja_revendedora: string | null;
  prazo_garantia_fabrica?: string | null;
  status_garantia_fabrica?: string | null;
  protocolo_fabricante?: string | null;
  codigo_rastreio_peca?: string | null;
  checklist_entrada?: string | null;
  observacoes_internas?: string | null;
  observacoes_nota?: string | null;
  valor_pix?: number | null;
  valor_dinheiro?: number | null;
  valor_cartao?: number | null;
  fotos_entrada?: unknown;
  fotos_saida?: unknown;
  assinatura_cliente?: string | null;
}

export interface TransacaoFinanceira {
  id: string;
  user_id: string;
  os_id: string | null;
  venda_id?: string | null;
  descricao: string;
  categoria: string;
  tipo: 'RECEBER' | 'PAGAR';
  escopo: 'LOJA' | 'PESSOAL';
  status: 'PENDENTE' | 'PAGO';
  valor: number;
  forma_pagamento: string;
  valor_pix?: number | null;
  valor_dinheiro?: number | null;
  valor_cartao?: number | null;
  data_vencimento: string;
  data_pagamento: string | null;
  is_conta_fixa: boolean;
  observacoes: string;
  created_at: string;
  updated_at: string;
}

export interface MetasOficina {
  id: string;
  user_id: string;
  meta_mensal: number;
  custos_fixos_mensais: number;
  dias_uteis_mes: number;
  dias_uteis_restantes: number;
  ticket_medio_estimado: number;
  created_at: string;
  updated_at: string;
}

export interface CotacaoPreco {
  id: string;
  user_id: string;
  produto_nome: string;
  codigo_sku: string | null;
  fornecedor: string;
  preco_unitario: number;
  frete: number;
  prazo_entrega_dias: number;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PedidoPeca {
  id: string;
  user_id: string;
  peca_id: string | null;
  os_id: string | null;
  numero_os: number | null;
  nome_peca: string;
  codigo_sku: string;
  quantidade: number;
  motivo: 'FALTANTE' | 'PARA_OS';
  status: 'PENDENTE' | 'PEDIDO_FEITO' | 'RECEBIDA';
  prioridade: OsPrioridade;
  solicitado_por: string;
  fornecedor_sugerido: string;
  observacoes: string;
  created_at: string;
  updated_at: string;
}

export interface VendaItemJson {
  peca_id: string | null;
  codigo_sku: string;
  nome: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

export interface Venda {
  id: string;
  user_id: string;
  numero_venda: number;
  cliente_id: string | null;
  cliente_nome: string;
  cliente_telefone: string;
  vendedor_id: string | null;
  vendedor_nome: string;
  forma_pagamento: string;
  status: 'CONCLUIDA' | 'PENDENTE' | 'CANCELADA';
  subtotal: number;
  desconto: number;
  valor_total: number;
  observacoes: string;
  itens: VendaItemJson[];
  data_venda: string;
  created_at: string;
  updated_at: string;
}

export interface PedidoCatalogo {
  id: string;
  user_id: string;
  numero_pedido: number;
  cliente_nome: string;
  cliente_telefone: string;
  forma_pagamento: string;
  status: 'AGUARDANDO_PAGAMENTO' | 'PAGO_ONLINE' | 'CONCLUIDO' | 'CANCELADO';
  referencia_pagamento: string;
  pagamento_online: boolean;
  subtotal: number;
  desconto: number;
  valor_total: number;
  observacoes: string;
  itens: VendaItemJson[];
  venda_id: string | null;
  numero_venda: number | null;
  created_at: string;
  updated_at: string;
}

export interface ServicoCatalogo {
  id: string;
  user_id: string;
  nome: string;
  categoria: string;
  valor_padrao: number;
  garantia_dias: number;
  tempo_estimado: string;
  descricao: string;
  created_at: string;
  updated_at: string;
}

export interface AssinaturaSaas {
  id: string;
  owner_user_id: string;
  plano: string;
  status: string;
  data_vencimento: string;
  valor_mensalidade: number;
  link_pagamento: string | null;
  termos_aceitos?: boolean | null;
  termos_aceitos_em?: string | null;
  termos_versao?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CatalogoPublicoResponse {
  catalogo_ativo: boolean;
  oficina: {
    user_id?: string;
    nome_loja: string;
    logo_url?: string;
    telefone: string;
    endereco?: string;
    catalogo_ativo: boolean;
    chave_pix?: string;
    nome_recebedor_pix?: string;
    cidade_pix?: string;
    link_checkout_cartao?: string;
    aceita_cartao_online?: boolean;
    observacao_catalogo?: string;
  };
  produtos: Array<{
    id: string;
    codigo_sku: string;
    nome: string;
    categoria: string;
    quantidade: number;
    preco_venda: number;
    foto_url: string;
    descricao_detalhada: string;
  }>;
}

export type VisitaTecnicaStatus =
  | 'Aguardando Confirmação'
  | 'Confirmada'
  | 'A Caminho'
  | 'Em Atendimento'
  | 'Concluída'
  | 'Cancelada';

export interface ConfigAgendamento {
  id: string | number;
  user_id?: string;
  agendamento_ativo: boolean;
  horario_manha: string;
  horario_tarde: string;
  dias_disponiveis: string;
  mensagem_status: string;
  updated_at: string;
}

export interface VisitaTecnica {
  id: string;
  user_id?: string;
  cliente_id: string | null;
  cliente_nome: string;
  cliente_telefone: string;
  origem: 'WhatsApp IA' | 'Aplicativo' | string;
  data_visita: string;
  turno_horario: string;
  tipo_servico: string;
  endereco: string;
  ponto_referencia: string | null;
  link_maps: string | null;
  recado_cliente: string | null;
  checklist_materiais: string | null;
  prioridade: 'Normal' | 'Urgente';
  status: VisitaTecnicaStatus;
  created_at: string;
}

export interface OsPrefillDraft {
  nonce: number;
  cliente_id: string | null;
  cliente_nome: string;
  cliente_telefone: string;
  endereco: string;
  equipamento: string;
  defeito_relatado: string;
  pecas_utilizadas: string;
  prioridade: OsPrioridade;
}

export type SaasPlanCode = 'APP_BASICO' | 'APP_PRO_IA';

export interface ConfigIaEmpresa {
  id: string;
  owner_id: string;
  instancia: string;
  plano: 'basico' | 'pro_ia' | string;
  ia_ativa: boolean;
  aviso_temporario: string;
  nome_empresa: string;
  nome_responsavel?: string | null;
  whatsapp_responsavel: string;
  grupo_transbordo: string;
  prompt_personalizado: string;
  mensagem_boas_vindas: string;
  notificar_vendas_pdv: boolean;
  notificar_transbordo: boolean;
  whatsapp_conectado: boolean;
  created_at: string;
  updated_at: string;
}

export type ConfigIaEmpresaDto = ConfigIaEmpresa;

export type AppSection =
  | 'dashboard'
  | 'ordens'
  | 'agendamentos'
  | 'atendimento_ia'
  | 'clientes'
  | 'estoque'
  | 'pdv'
  | 'precificacao'
  | 'catalogo'
  | 'financeiro'
  | 'funcionarios'
  | 'configuracoes';

