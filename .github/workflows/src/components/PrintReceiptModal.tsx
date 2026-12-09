import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileDown,
  FileText,
  Printer,
  Receipt,
  Share2,
  X,
} from 'lucide-react';
import type {
  Cliente,
  ConfiguracoesOficina,
  OrdemServico,
  PecaEstoque,
  TransacaoFinanceira,
  Venda,
} from '../types/database';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatMetersNumber,
  isProductByMeter,
  OS_STATUS_META,
} from '../lib/formatters';
import {
  buildNotaServicoTransacaoPdf,
  buildOsPdf,
  buildVendaPdf,
  downloadPdf,
  sharePdfViaWhatsApp,
  type OsDocumentKind,
  type WhatsAppShareResult,
} from '../lib/pdfShare';

interface Props {
  config: ConfiguracoesOficina | null;
  pecas?: PecaEstoque[];
  clientes?: Cliente[];
  transacoes?: TransacaoFinanceira[];
  os?: OrdemServico | null;
  venda?: Venda | null;
  transacao?: TransacaoFinanceira | null;
  linkedOs?: OrdemServico | null;
  initialOsKind?: OsDocumentKind;
  onClose: () => void;
}

export const PrintReceiptModal: React.FC<Props> = ({
  config,
  pecas = [],
  clientes = [],
  transacoes = [],
  os,
  venda,
  transacao,
  linkedOs,
  initialOsKind = 'os',
  onClose,
}) => {
  const [format, setFormat] = useState<'a4' | 'thermal'>('a4');
  const [osKind, setOsKind] = useState<OsDocumentKind>(initialOsKind);
  const [busyAction, setBusyAction] = useState<'pdf' | 'whatsapp' | null>(null);
  const [shareFeedback, setShareFeedback] = useState<WhatsAppShareResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setOsKind(initialOsKind);
  }, [initialOsKind, os?.id]);

  useEffect(() => {
    document.body.classList.remove('print-mode-a4', 'print-mode-thermal');
    document.body.classList.add(format === 'a4' ? 'print-mode-a4' : 'print-mode-thermal');
    return () => {
      document.body.classList.remove('print-mode-a4', 'print-mode-thermal');
    };
  }, [format]);

  const effectiveOs = os || (transacao && linkedOs ? linkedOs : null);
  const effectiveTransacao =
    transacao ||
    (effectiveOs
      ? transacoes.find((t) => t.os_id === effectiveOs.id && t.tipo === 'RECEBER') || null
      : null);
  const isNotaTransacao = Boolean(transacao && !effectiveOs);

  if (!effectiveOs && !venda && !transacao) return null;

  const storeName = config?.nome_loja || 'RTerp Eletrônica & Segurança';
  const storePhone = config?.telefone || '';
  const storeDoc = config?.cnpj || '';
  const storeAddr = config?.endereco || '';
  const storeFooter =
    config?.rodape_os ||
    'Equipamentos não retirados em até 90 dias após aviso estarão sujeitos à taxa de estadia/descarte.';

  const activeOsKind: OsDocumentKind = transacao && effectiveOs ? 'nota_servico' : osKind;

  const docHeaderTitle = effectiveOs
    ? activeOsKind === 'nota_servico'
      ? `Nota de Serviço #${effectiveOs.numero_os}`
      : `OS #${effectiveOs.numero_os}`
    : venda
      ? `Nota de Venda #${venda.numero_venda}`
      : `Nota de Serviço #${transacao?.id.slice(0, 6).toUpperCase()}`;

  const resolvedClientAddress = effectiveOs
    ? (
        clientes.find(
          (c) =>
            c.id === effectiveOs.cliente_id ||
            c.nome.trim().toLowerCase() === effectiveOs.cliente_nome.trim().toLowerCase(),
        )?.endereco ||
        effectiveOs.observacoes_internas?.match(/Endereço:\s*([^\n]+)/i)?.[1] ||
        ''
      ).trim()
    : '';

  const osPaymentSummary = (() => {
    if (!effectiveOs) return '';
    const forma = (effectiveTransacao?.forma_pagamento || '').trim();
    const pix = Number(effectiveTransacao?.valor_pix ?? effectiveOs.valor_pix ?? 0);
    const dinheiro = Number(effectiveTransacao?.valor_dinheiro ?? effectiveOs.valor_dinheiro ?? 0);
    const cartao = Number(effectiveTransacao?.valor_cartao ?? effectiveOs.valor_cartao ?? 0);
    const split: string[] = [];
    if (pix > 0) split.push(`Pix: ${formatCurrency(pix)}`);
    if (dinheiro > 0) split.push(`Dinheiro: ${formatCurrency(dinheiro)}`);
    if (cartao > 0) split.push(`Cartão: ${formatCurrency(cartao)}`);
    if (forma && forma.toLowerCase().includes('misto')) return forma;
    if (split.length > 0) return forma ? `${forma} (${split.join(' · ')})` : split.join(' · ');
    return forma;
  })();

  const osNoteBalloon = (() => {
    if (!effectiveOs) return '';
    const candidates = [
      (effectiveOs.observacoes_nota || '').trim(),
      (effectiveTransacao?.observacoes || '').trim(),
      (effectiveOs.observacoes_produto || '').trim(),
    ].filter(Boolean);
    const unique: string[] = [];
    for (const txt of candidates) {
      if (!unique.some((u) => u.toLowerCase() === txt.toLowerCase())) {
        unique.push(txt);
      }
    }
    return unique.join('\n');
  })();

  const handlePrint = () => {
    window.print();
  };

  const generateCurrentPdf = async () => {
    if (effectiveOs) {
      return buildOsPdf(
        effectiveOs,
        config,
        activeOsKind,
        resolvedClientAddress,
        effectiveTransacao,
      );
    }
    if (venda) {
      return buildVendaPdf(venda, config, pecas);
    }
    return buildNotaServicoTransacaoPdf(transacao as TransacaoFinanceira, config, linkedOs);
  };

  const handleDownloadPdf = async () => {
    setBusyAction('pdf');
    setActionError(null);
    try {
      const {doc, fileName} = await generateCurrentPdf();
      downloadPdf(doc, fileName);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao gerar PDF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareWhatsApp = async () => {
    setBusyAction('whatsapp');
    setActionError(null);
    setShareFeedback(null);
    try {
      const {doc, fileName, message} = await generateCurrentPdf();
      const phone = effectiveOs?.cliente_telefone || venda?.cliente_telefone || null;
      const result = await sharePdfViaWhatsApp({doc, fileName, phone, message});
      if (result.method !== 'cancelled') {
        setShareFeedback(result);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao compartilhar PDF via WhatsApp.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/70 backdrop-blur-sm flex flex-col items-center justify-center p-0 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0">
      {/* Controls Bar (hidden on print) */}
      <div className="no-print w-full max-w-5xl bg-white dark:bg-zinc-900 border-b sm:border sm:rounded-t-2xl border-zinc-200 dark:border-zinc-800 px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-zinc-900 dark:text-white whitespace-nowrap">
              {docHeaderTitle}
            </span>

            {effectiveOs && (
              <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
                <button
                  type="button"
                  onClick={() => setOsKind('os')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    activeOsKind === 'os'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                  }`}
                >
                  Ordem de Serviço
                </button>
                <button
                  type="button"
                  onClick={() => setOsKind('nota_servico')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    activeOsKind === 'nota_servico'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                  }`}
                >
                  Nota de Serviço
                </button>
              </div>
            )}

            <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => setFormat('a4')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  format === 'a4'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Folha A4</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat('thermal')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  format === 'thermal'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Cupom 80mm</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleShareWhatsApp}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{busyAction === 'whatsapp' ? 'Gerando PDF...' : 'Enviar PDF WhatsApp'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-zinc-700 bg-blue-50 dark:bg-zinc-800 hover:bg-blue-100 dark:hover:bg-zinc-700 disabled:opacity-60 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{busyAction === 'pdf' ? 'Gerando...' : 'Baixar PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir ({format === 'a4' ? 'A4' : '80mm'})</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              aria-label="Fechar impressão"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {actionError && (
          <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {actionError}
          </div>
        )}

        {shareFeedback && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {shareFeedback.method === 'native_share'
                  ? `PDF "${shareFeedback.fileName}" compartilhado!`
                  : `PDF "${shareFeedback.fileName}" baixado! Anexe o arquivo na conversa do WhatsApp.`}
              </span>
            </div>
            {shareFeedback.method === 'download_and_link' && (
              <a
                href={shareFeedback.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap"
              >
                <span>Abrir WhatsApp</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>

      {/* Printable Preview Area */}
      <div className="w-full max-w-5xl bg-zinc-200 dark:bg-zinc-950 sm:border-x sm:border-b border-zinc-200 dark:border-zinc-800 sm:rounded-b-2xl p-4 sm:p-8 overflow-y-auto max-h-[82vh] print:max-h-none print:p-0 print:bg-white print:border-0 print:overflow-visible">
        {format === 'a4' ? (
          <div className="print-a4-container bg-white text-black mx-auto max-w-[210mm] p-8 shadow-md print:shadow-none print:p-0 space-y-5 text-xs leading-relaxed">
            {/* A4 Header */}
            <div className="flex items-start justify-between gap-6 border-b-2 border-black pb-4">
              <div className="flex items-center gap-4">
                {config?.logo_url && (
                  <img
                    src={config.logo_url}
                    alt={storeName}
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 object-contain border border-neutral-200 rounded-lg p-1.5"
                  />
                )}
                <div>
                  <h1 className="text-2xl font-extrabold uppercase tracking-tight">{storeName}</h1>
                  {storeDoc && <p className="font-mono">CNPJ/CPF: {storeDoc}</p>}
                  {storePhone && <p>Telefone / WhatsApp: {storePhone}</p>}
                  {storeAddr && <p>{storeAddr}</p>}
                  {config?.email && <p>E-mail: {config.email}</p>}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="border-2 border-black px-3 py-2">
                  <p className="text-[10px] uppercase font-semibold">
                    {effectiveOs
                      ? activeOsKind === 'nota_servico'
                        ? 'Nota de Serviço'
                        : 'Ordem de Serviço'
                      : venda
                        ? 'Nota de Venda'
                        : 'Nota de Serviço'}
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums">
                    #
                    {effectiveOs
                      ? effectiveOs.numero_os
                      : venda
                        ? venda.numero_venda
                        : transacao?.id.slice(0, 6).toUpperCase()}
                  </p>
                </div>
                <p className="mt-1 font-mono">
                  Emissão:{' '}
                  {effectiveOs
                    ? formatDateTime(effectiveOs.data_entrada)
                    : venda
                      ? formatDateTime(venda.data_venda)
                      : formatDate(transacao?.data_pagamento || transacao?.data_vencimento)}
                </p>
              </div>
            </div>

            {effectiveOs ? (
              <>
                <div className="grid grid-cols-2 gap-4 border border-neutral-300 p-3">
                  <div>
                    <p className="font-bold uppercase text-[10px] text-neutral-600">Dados do Cliente</p>
                    <p className="font-semibold text-sm">{effectiveOs.cliente_nome}</p>
                    <p>Telefone: {effectiveOs.cliente_telefone || 'Não informado'}</p>
                    {resolvedClientAddress && <p>Endereço: {resolvedClientAddress}</p>}
                  </div>
                  <div>
                    <p className="font-bold uppercase text-[10px] text-neutral-600">Atendimento & Situação</p>
                    <p>
                      Status: <strong>{OS_STATUS_META[effectiveOs.status]?.label || effectiveOs.status}</strong> · Tipo:{' '}
                      <strong>{effectiveOs.tipo_atendimento}</strong>
                    </p>
                    <p>
                      Técnico: {effectiveOs.tecnico_nome || 'A definir'} · Garantia:{' '}
                      {effectiveOs.garantia_dias} dias
                    </p>
                  </div>
                </div>

                <div className="border border-neutral-300 p-3 space-y-2">
                  <p className="font-bold uppercase text-[10px] text-neutral-600">
                    Equipamento / Serviço & Laudo Técnico
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <p>
                      <strong>Equipamento / Serviço:</strong> {effectiveOs.equipamento}
                    </p>
                    <p>
                      <strong>Categoria:</strong> {effectiveOs.categoria_equipamento}
                    </p>
                    <p>
                      <strong>Marca / Modelo:</strong> {effectiveOs.marca_modelo || '—'}
                    </p>
                    <p>
                      <strong>Nº Série:</strong>{' '}
                      <span className="font-mono">{effectiveOs.numero_serie || '—'}</span>
                    </p>
                  </div>
                  <p>
                    <strong>Acessórios Entregues:</strong> {effectiveOs.acessorios_entregues || 'Nenhum'}
                  </p>
                  <p>
                    <strong>Defeito / Serviço:</strong> {effectiveOs.defeito_relatado}
                  </p>
                  {effectiveOs.diagnostico_tecnico && (
                    <p>
                      <strong>Diagnóstico Técnico / Laudo:</strong> {effectiveOs.diagnostico_tecnico}
                    </p>
                  )}
                  {effectiveOs.pecas_utilizadas && (
                    <p>
                      <strong>Material Usado / Peças:</strong> {effectiveOs.pecas_utilizadas}
                    </p>
                  )}
                  {effectiveOs.tipo_atendimento === 'AUTORIZADA' && (
                    <div className="pt-2 border-t border-neutral-200 grid grid-cols-2 gap-2">
                      <p>
                        <strong>Marca Autorizada:</strong> {effectiveOs.marca_autorizada || '—'}
                      </p>
                      <p>
                        <strong>OS Fabricante:</strong> {effectiveOs.numero_os_fabricante || '—'}
                      </p>
                      <p>
                        <strong>NF / Data Compra:</strong> {effectiveOs.numero_nota_fiscal || '—'} (
                        {effectiveOs.data_compra_nf || '—'})
                      </p>
                      <p>
                        <strong>Loja Compra:</strong> {effectiveOs.loja_revendedora || '—'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="border border-neutral-300 p-3 space-y-2">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-300">
                        <th className="py-1.5">Descrição Financeira</th>
                        <th className="py-1.5 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums">
                      <tr className="border-b border-neutral-200">
                        <td className="py-1.5 font-sans">Mão de Obra / Serviço Técnico</td>
                        <td className="py-1.5 text-right">{formatCurrency(effectiveOs.valor_mao_obra)}</td>
                      </tr>
                      <tr className="border-b border-neutral-200">
                        <td className="py-1.5 font-sans">Material Usado / Peças</td>
                        <td className="py-1.5 text-right">{formatCurrency(effectiveOs.valor_pecas)}</td>
                      </tr>
                      {Number(effectiveOs.desconto) > 0 && (
                        <tr className="border-b border-neutral-200">
                          <td className="py-1.5 font-sans">Desconto</td>
                          <td className="py-1.5 text-right">- {formatCurrency(effectiveOs.desconto)}</td>
                        </tr>
                      )}
                      <tr>
                        <td className="py-2 font-sans font-bold text-sm">VALOR TOTAL</td>
                        <td className="py-2 text-right font-bold text-sm">
                          {formatCurrency(effectiveOs.valor_total)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  {osPaymentSummary && (
                    <p className="pt-2 border-t border-neutral-200 text-xs">
                      <strong>Pagamento:</strong> {osPaymentSummary}
                    </p>
                  )}
                </div>

                {osNoteBalloon && (
                  <div className="rounded-xl border-2 border-neutral-800 bg-neutral-50 p-3 space-y-1">
                    <p className="font-bold uppercase text-[10px] text-neutral-700">
                      Observações da Nota de Serviço
                    </p>
                    <p className="whitespace-pre-line text-xs text-black">{osNoteBalloon}</p>
                  </div>
                )}
              </>
            ) : venda ? (
              <>
                <div className="grid grid-cols-2 gap-4 border border-neutral-300 p-3">
                  <div>
                    <p className="font-bold uppercase text-[10px] text-neutral-600">Cliente</p>
                    <p className="font-semibold text-sm">{venda.cliente_nome}</p>
                    {venda.cliente_telefone && <p>Telefone: {venda.cliente_telefone}</p>}
                  </div>
                  <div>
                    <p className="font-bold uppercase text-[10px] text-neutral-600">Pagamento</p>
                    <p>
                      Forma: <strong>{venda.forma_pagamento}</strong>
                    </p>
                    <p>
                      Vendedor: {venda.vendedor_nome || 'Balcão'} · Status: {venda.status}
                    </p>
                  </div>
                </div>

                <table className="w-full border border-neutral-300 border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-300 bg-neutral-100">
                      <th className="p-2 text-left">Item</th>
                      <th className="p-2 text-right">Qtd</th>
                      <th className="p-2 text-right">Unitário</th>
                      <th className="p-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {(venda.itens || []).map((item, idx) => {
                      const matched = item.peca_id ? pecas.find((p) => p.id === item.peca_id) : undefined;
                      const byMeter = isProductByMeter(matched);
                      return (
                        <tr key={idx} className="border-b border-neutral-200">
                          <td className="p-2 font-sans">
                            {item.nome} {item.codigo_sku ? `(${item.codigo_sku})` : ''}
                          </td>
                          <td className="p-2 text-right">
                            {byMeter ? `${formatMetersNumber(item.quantidade)} m` : item.quantidade}
                          </td>
                          <td className="p-2 text-right">
                            {formatCurrency(item.preco_unitario)}
                            {byMeter ? '/m' : ''}
                          </td>
                          <td className="p-2 text-right">{formatCurrency(item.subtotal)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="flex justify-end">
                  <div className="w-64 space-y-1 font-mono tabular-nums text-right">
                    <p>Subtotal: {formatCurrency(venda.subtotal)}</p>
                    {Number(venda.desconto) > 0 && <p>Desconto: - {formatCurrency(venda.desconto)}</p>}
                    <p className="text-sm font-bold border-t border-black pt-1">
                      TOTAL: {formatCurrency(venda.valor_total)}
                    </p>
                  </div>
                </div>

                {venda.observacoes && (
                  <div className="rounded-xl border-2 border-neutral-800 bg-neutral-50 p-3 space-y-1">
                    <p className="font-bold uppercase text-[10px] text-neutral-700">
                      Observações da Nota
                    </p>
                    <p className="whitespace-pre-line text-xs text-black">{venda.observacoes}</p>
                  </div>
                )}
              </>
            ) : isNotaTransacao && transacao ? (
              <>
                <div className="border border-neutral-300 p-3 space-y-2">
                  <p className="font-bold uppercase text-[10px] text-neutral-600">
                    Discriminação do Serviço / Recebimento
                  </p>
                  <p className="text-sm font-semibold">{transacao.descricao}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <p>
                      <strong>Categoria:</strong> {transacao.categoria || 'Serviços / Reparo'}
                    </p>
                    <p>
                      <strong>Forma de Pagamento:</strong> {transacao.forma_pagamento || 'PIX'}
                    </p>
                    <p>
                      <strong>Situação:</strong> {transacao.status === 'PAGO' ? 'Pago / Quitado' : 'Pendente'}
                    </p>
                    <p>
                      <strong>Data:</strong> {formatDate(transacao.data_pagamento || transacao.data_vencimento)}
                    </p>
                  </div>
                </div>

                {transacao.observacoes && (
                  <div className="rounded-xl border-2 border-neutral-800 bg-neutral-50 p-3 space-y-1">
                    <p className="font-bold uppercase text-[10px] text-neutral-700">
                      Observações da Nota de Serviço
                    </p>
                    <p className="whitespace-pre-line text-xs text-black">{transacao.observacoes}</p>
                  </div>
                )}

                <div className="border border-neutral-300 p-3 flex items-center justify-between font-mono tabular-nums">
                  <span className="font-sans font-bold text-sm">VALOR TOTAL DO SERVIÇO</span>
                  <span className="font-bold text-base">{formatCurrency(transacao.valor)}</span>
                </div>
              </>
            ) : null}

            {/* Termos & Assinaturas */}
            <div className="pt-2 border-t border-neutral-300 text-[11px] text-neutral-700">
              <p className="font-semibold uppercase text-[10px]">Termos & Garantia</p>
              <p>{storeFooter}</p>
            </div>

            <div className="grid grid-cols-2 gap-10 pt-8 text-center">
              <div className="border-t border-black pt-1.5">
                <p className="font-semibold">{storeName}</p>
                <p className="text-[10px] text-neutral-600">Responsável / Técnico</p>
              </div>
              <div className="border-t border-black pt-1.5">
                <p className="font-semibold">
                  {effectiveOs ? effectiveOs.cliente_nome : venda ? venda.cliente_nome : 'Cliente'}
                </p>
                <p className="text-[10px] text-neutral-600">Assinatura do Cliente</p>
              </div>
            </div>
          </div>
        ) : (
          /* Thermal 80mm Receipt */
          <div className="print-thermal-container bg-white text-black mx-auto w-[80mm] p-3 shadow-md print:shadow-none font-mono text-[11px] leading-snug space-y-2.5">
            <div className="text-center border-b border-dashed border-black pb-2">
              {config?.logo_url && (
                <img
                  src={config.logo_url}
                  alt={storeName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 object-contain mx-auto mb-1.5 grayscale"
                />
              )}
              <p className="font-extrabold text-sm uppercase">{storeName}</p>
              {storeDoc && <p>CNPJ: {storeDoc}</p>}
              {storePhone && <p>Tel: {storePhone}</p>}
              {storeAddr && <p className="text-[10px]">{storeAddr}</p>}
            </div>

            <div className="text-center border-b border-dashed border-black pb-2">
              <p className="font-bold text-xs">
                {effectiveOs
                  ? activeOsKind === 'nota_servico'
                    ? `NOTA DE SERVIÇO #${effectiveOs.numero_os}`
                    : `ORDEM DE SERVIÇO #${effectiveOs.numero_os}`
                  : venda
                    ? `NOTA DE VENDA #${venda.numero_venda}`
                    : `NOTA DE SERVIÇO #${transacao?.id.slice(0, 6).toUpperCase()}`}
              </p>
              <p>
                {effectiveOs
                  ? formatDateTime(effectiveOs.data_entrada)
                  : venda
                    ? formatDateTime(venda.data_venda)
                    : formatDate(transacao?.data_pagamento || transacao?.data_vencimento)}
              </p>
            </div>

            {effectiveOs ? (
              <>
                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p>
                    <strong>CLIENTE:</strong> {effectiveOs.cliente_nome}
                  </p>
                  {effectiveOs.cliente_telefone && (
                    <p>
                      <strong>FONE:</strong> {effectiveOs.cliente_telefone}
                    </p>
                  )}
                  <p>
                    <strong>STATUS:</strong> {OS_STATUS_META[effectiveOs.status]?.shortLabel || effectiveOs.status}
                  </p>
                  <p>
                    <strong>TÉCNICO:</strong> {effectiveOs.tecnico_nome || '—'}
                  </p>
                </div>

                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p>
                    <strong>EQUIP/SERV:</strong> {effectiveOs.equipamento}
                  </p>
                  {effectiveOs.marca_modelo && (
                    <p>
                      <strong>MOD:</strong> {effectiveOs.marca_modelo}
                    </p>
                  )}
                  {effectiveOs.numero_serie && (
                    <p>
                      <strong>SÉRIE:</strong> {effectiveOs.numero_serie}
                    </p>
                  )}
                  {effectiveOs.acessorios_entregues && (
                    <p>
                      <strong>ACESS:</strong> {effectiveOs.acessorios_entregues}
                    </p>
                  )}
                  <p>
                    <strong>DEF/SERV:</strong> {effectiveOs.defeito_relatado}
                  </p>
                  {effectiveOs.diagnostico_tecnico && (
                    <p>
                      <strong>LAUDO:</strong> {effectiveOs.diagnostico_tecnico}
                    </p>
                  )}
                  {effectiveOs.pecas_utilizadas && (
                    <p>
                      <strong>MAT/PEÇAS:</strong> {effectiveOs.pecas_utilizadas}
                    </p>
                  )}
                </div>

                <div className="border-b border-dashed border-black pb-2 space-y-0.5 tabular-nums">
                  <div className="flex justify-between">
                    <span>Mão de obra/Serv:</span>
                    <span>{formatCurrency(effectiveOs.valor_mao_obra)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Material/Peças:</span>
                    <span>{formatCurrency(effectiveOs.valor_pecas)}</span>
                  </div>
                  {Number(effectiveOs.desconto) > 0 && (
                    <div className="flex justify-between">
                      <span>Desconto:</span>
                      <span>-{formatCurrency(effectiveOs.desconto)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-xs pt-1 border-t border-dotted border-black">
                    <span>TOTAL:</span>
                    <span>{formatCurrency(effectiveOs.valor_total)}</span>
                  </div>
                  {osPaymentSummary && (
                    <p className="text-[10px] pt-1 font-sans">
                      <strong>PGTO:</strong> {osPaymentSummary}
                    </p>
                  )}
                  <p className="text-[10px] pt-0.5">Garantia: {effectiveOs.garantia_dias} dias</p>
                </div>
                {osNoteBalloon && (
                  <div className="border border-black p-1.5 text-[10px] font-sans space-y-0.5">
                    <p className="font-bold uppercase">OBS. DA NOTA:</p>
                    <p className="whitespace-pre-line">{osNoteBalloon}</p>
                  </div>
                )}
              </>
            ) : venda ? (
              <>
                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p>
                    <strong>CLIENTE:</strong> {venda.cliente_nome}
                  </p>
                  <p>
                    <strong>PGTO:</strong> {venda.forma_pagamento} ({venda.status})
                  </p>
                  {venda.vendedor_nome && (
                    <p>
                      <strong>VENDEDOR:</strong> {venda.vendedor_nome}
                    </p>
                  )}
                </div>
                <div className="border-b border-dashed border-black pb-2 space-y-1">
                  <p className="font-bold">ITENS:</p>
                  {(venda.itens || []).map((item, idx) => {
                    const matched = item.peca_id ? pecas.find((p) => p.id === item.peca_id) : undefined;
                    const byMeter = isProductByMeter(matched);
                    return (
                      <div key={idx}>
                        <p className="truncate">{item.nome}</p>
                        <div className="flex justify-between tabular-nums text-[10px]">
                          <span>
                            {byMeter ? `${formatMetersNumber(item.quantidade)}m` : `${item.quantidade}x`}{' '}
                            {formatCurrency(item.preco_unitario)}
                            {byMeter ? '/m' : ''}
                          </span>
                          <span>{formatCurrency(item.subtotal)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="border-b border-dashed border-black pb-2 tabular-nums">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <span>{formatCurrency(venda.subtotal)}</span>
                  </div>
                  {Number(venda.desconto) > 0 && (
                    <div className="flex justify-between">
                      <span>Desconto:</span>
                      <span>-{formatCurrency(venda.desconto)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-xs pt-1">
                    <span>TOTAL:</span>
                    <span>{formatCurrency(venda.valor_total)}</span>
                  </div>
                </div>
                {venda.observacoes && (
                  <div className="border border-black p-1.5 text-[10px] font-sans space-y-0.5">
                    <p className="font-bold uppercase">OBS. DA NOTA:</p>
                    <p className="whitespace-pre-line">{venda.observacoes}</p>
                  </div>
                )}
              </>
            ) : isNotaTransacao && transacao ? (
              <>
                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p>
                    <strong>SERVIÇO:</strong> {transacao.descricao}
                  </p>
                  <p>
                    <strong>CAT:</strong> {transacao.categoria}
                  </p>
                  <p>
                    <strong>PGTO:</strong> {transacao.forma_pagamento || 'PIX'} ({transacao.status})
                  </p>
                  {transacao.observacoes && (
                    <p className="whitespace-pre-line">
                      <strong>OBS. DA NOTA:</strong> {transacao.observacoes}
                    </p>
                  )}
                </div>
                <div className="border-b border-dashed border-black pb-2 flex justify-between font-bold text-xs tabular-nums">
                  <span>TOTAL:</span>
                  <span>{formatCurrency(transacao.valor)}</span>
                </div>
              </>
            ) : null}

            <div className="text-center text-[10px] pt-1 space-y-3">
              <p>{storeFooter}</p>
              <div className="pt-6 border-t border-black">
                Assinatura do Cliente · {formatDate(new Date().toISOString())}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
