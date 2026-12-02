import React, {useEffect, useState} from 'react';
import {Printer, X, FileText, Receipt} from 'lucide-react';
import type {ConfiguracoesOficina, OrdemServico, Venda} from '../types/database';
import {formatCurrency, formatDate, formatDateTime, OS_STATUS_META} from '../lib/formatters';

interface Props {
  config: ConfiguracoesOficina | null;
  os?: OrdemServico | null;
  venda?: Venda | null;
  onClose: () => void;
}

export const PrintReceiptModal: React.FC<Props> = ({config, os, venda, onClose}) => {
  const [format, setFormat] = useState<'a4' | 'thermal'>('a4');

  useEffect(() => {
    document.body.classList.remove('print-mode-a4', 'print-mode-thermal');
    document.body.classList.add(format === 'a4' ? 'print-mode-a4' : 'print-mode-thermal');
    return () => {
      document.body.classList.remove('print-mode-a4', 'print-mode-thermal');
    };
  }, [format]);

  if (!os && !venda) return null;

  const storeName = config?.nome_loja || 'RTerp Eletrônica & Segurança';
  const storePhone = config?.telefone || '';
  const storeDoc = config?.cnpj || '';
  const storeAddr = config?.endereco || '';
  const storeFooter =
    config?.rodape_os ||
    'Equipamentos não retirados em até 90 dias após aviso estarão sujeitos à taxa de estadia/descarte.';

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/70 backdrop-blur-sm flex flex-col items-center justify-center p-0 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0">
      {/* Controls Bar (hidden on print) */}
      <div className="no-print w-full max-w-4xl bg-white dark:bg-zinc-900 border-b sm:border sm:rounded-t-2xl border-zinc-200 dark:border-zinc-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-zinc-900 dark:text-white">
            Impressão · {os ? `OS #${os.numero_os}` : `Venda #${venda?.numero_venda}`}
          </span>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700 ml-2">
            <button
              type="button"
              onClick={() => setFormat('a4')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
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

      {/* Printable Preview Area */}
      <div className="w-full max-w-4xl bg-zinc-200 dark:bg-zinc-950 sm:border-x sm:border-b border-zinc-200 dark:border-zinc-800 sm:rounded-b-2xl p-4 sm:p-8 overflow-y-auto max-h-[85vh] print:max-h-none print:p-0 print:bg-white print:border-0 print:overflow-visible">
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
                    {os ? 'Ordem de Serviço' : 'Comprovante de Venda'}
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums">
                    #{os ? os.numero_os : venda?.numero_venda}
                  </p>
                </div>
                <p className="mt-1 font-mono">
                  Emissão: {formatDateTime(os ? os.data_entrada : venda?.data_venda)}
                </p>
              </div>
            </div>

            {os ? (
              <>
                <div className="grid grid-cols-2 gap-4 border border-neutral-300 p-3">
                  <div>
                    <p className="font-bold uppercase text-[10px] text-neutral-600">Dados do Cliente</p>
                    <p className="font-semibold text-sm">{os.cliente_nome}</p>
                    <p>Telefone: {os.cliente_telefone || 'Não informado'}</p>
                  </div>
                  <div>
                    <p className="font-bold uppercase text-[10px] text-neutral-600">Atendimento & Situação</p>
                    <p>
                      Status: <strong>{OS_STATUS_META[os.status]?.label || os.status}</strong> · Tipo:{' '}
                      <strong>{os.tipo_atendimento}</strong>
                    </p>
                    <p>Técnico: {os.tecnico_nome || 'A definir'} · Garantia: {os.garantia_dias} dias</p>
                  </div>
                </div>

                <div className="border border-neutral-300 p-3 space-y-2">
                  <p className="font-bold uppercase text-[10px] text-neutral-600">Equipamento & Diagnóstico</p>
                  <div className="grid grid-cols-2 gap-2">
                    <p><strong>Equipamento:</strong> {os.equipamento}</p>
                    <p><strong>Categoria:</strong> {os.categoria_equipamento}</p>
                    <p><strong>Marca / Modelo:</strong> {os.marca_modelo || '—'}</p>
                    <p><strong>Nº Série:</strong> <span className="font-mono">{os.numero_serie || '—'}</span></p>
                  </div>
                  <p><strong>Acessórios Entregues:</strong> {os.acessorios_entregues || 'Nenhum'}</p>
                  <p><strong>Defeito Relatado:</strong> {os.defeito_relatado}</p>
                  {os.diagnostico_tecnico && (
                    <p><strong>Diagnóstico Técnico / Laudo:</strong> {os.diagnostico_tecnico}</p>
                  )}
                  {os.pecas_utilizadas && (
                    <p><strong>Peças Utilizadas:</strong> {os.pecas_utilizadas}</p>
                  )}
                  {os.observacoes_produto && (
                    <p><strong>Observações:</strong> {os.observacoes_produto}</p>
                  )}
                  {os.tipo_atendimento === 'AUTORIZADA' && (
                    <div className="pt-2 border-t border-neutral-200 grid grid-cols-2 gap-2">
                      <p><strong>Marca Autorizada:</strong> {os.marca_autorizada || '—'}</p>
                      <p><strong>OS Fabricante:</strong> {os.numero_os_fabricante || '—'}</p>
                      <p><strong>NF / Data Compra:</strong> {os.numero_nota_fiscal || '—'} ({os.data_compra_nf || '—'})</p>
                      <p><strong>Loja Compra:</strong> {os.loja_revendedora || '—'}</p>
                    </div>
                  )}
                </div>

                <div className="border border-neutral-300 p-3">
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
                        <td className="py-1.5 text-right">{formatCurrency(os.valor_mao_obra)}</td>
                      </tr>
                      <tr className="border-b border-neutral-200">
                        <td className="py-1.5 font-sans">Peças e Componentes</td>
                        <td className="py-1.5 text-right">{formatCurrency(os.valor_pecas)}</td>
                      </tr>
                      {Number(os.desconto) > 0 && (
                        <tr className="border-b border-neutral-200">
                          <td className="py-1.5 font-sans">Desconto</td>
                          <td className="py-1.5 text-right">- {formatCurrency(os.desconto)}</td>
                        </tr>
                      )}
                      <tr>
                        <td className="py-2 font-sans font-bold text-sm">VALOR TOTAL</td>
                        <td className="py-2 text-right font-bold text-sm">{formatCurrency(os.valor_total)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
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
                    <p>Forma: <strong>{venda.forma_pagamento}</strong></p>
                    <p>Vendedor: {venda.vendedor_nome || 'Balcão'} · Status: {venda.status}</p>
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
                    {(venda.itens || []).map((item, idx) => (
                      <tr key={idx} className="border-b border-neutral-200">
                        <td className="p-2 font-sans">
                          {item.nome} {item.codigo_sku ? `(${item.codigo_sku})` : ''}
                        </td>
                        <td className="p-2 text-right">{item.quantidade}</td>
                        <td className="p-2 text-right">{formatCurrency(item.preco_unitario)}</td>
                        <td className="p-2 text-right">{formatCurrency(item.subtotal)}</td>
                      </tr>
                    ))}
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
                <p className="font-semibold">{os ? os.cliente_nome : venda?.cliente_nome}</p>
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
                {os ? `ORDEM DE SERVIÇO #${os.numero_os}` : `COMPROVANTE VENDA #${venda?.numero_venda}`}
              </p>
              <p>{formatDateTime(os ? os.data_entrada : venda?.data_venda)}</p>
            </div>

            {os ? (
              <>
                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p><strong>CLIENTE:</strong> {os.cliente_nome}</p>
                  {os.cliente_telefone && <p><strong>FONE:</strong> {os.cliente_telefone}</p>}
                  <p><strong>STATUS:</strong> {OS_STATUS_META[os.status]?.shortLabel || os.status}</p>
                  <p><strong>TÉCNICO:</strong> {os.tecnico_nome || '—'}</p>
                </div>

                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p><strong>EQUIP:</strong> {os.equipamento}</p>
                  {os.marca_modelo && <p><strong>MOD:</strong> {os.marca_modelo}</p>}
                  {os.numero_serie && <p><strong>SÉRIE:</strong> {os.numero_serie}</p>}
                  {os.acessorios_entregues && <p><strong>ACESS:</strong> {os.acessorios_entregues}</p>}
                  <p><strong>DEFEITO:</strong> {os.defeito_relatado}</p>
                  {os.diagnostico_tecnico && <p><strong>LAUDO:</strong> {os.diagnostico_tecnico}</p>}
                  {os.pecas_utilizadas && <p><strong>PEÇAS:</strong> {os.pecas_utilizadas}</p>}
                </div>

                <div className="border-b border-dashed border-black pb-2 space-y-0.5 tabular-nums">
                  <div className="flex justify-between">
                    <span>Mão de obra:</span>
                    <span>{formatCurrency(os.valor_mao_obra)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Peças:</span>
                    <span>{formatCurrency(os.valor_pecas)}</span>
                  </div>
                  {Number(os.desconto) > 0 && (
                    <div className="flex justify-between">
                      <span>Desconto:</span>
                      <span>-{formatCurrency(os.desconto)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-xs pt-1 border-t border-dotted border-black">
                    <span>TOTAL:</span>
                    <span>{formatCurrency(os.valor_total)}</span>
                  </div>
                  <p className="text-[10px] pt-1">Garantia: {os.garantia_dias} dias</p>
                </div>
              </>
            ) : venda ? (
              <>
                <div className="border-b border-dashed border-black pb-2 space-y-0.5">
                  <p><strong>CLIENTE:</strong> {venda.cliente_nome}</p>
                  <p><strong>PGTO:</strong> {venda.forma_pagamento} ({venda.status})</p>
                  {venda.vendedor_nome && <p><strong>VENDEDOR:</strong> {venda.vendedor_nome}</p>}
                </div>
                <div className="border-b border-dashed border-black pb-2 space-y-1">
                  <p className="font-bold">ITENS:</p>
                  {(venda.itens || []).map((item, idx) => (
                    <div key={idx}>
                      <p className="truncate">{item.nome}</p>
                      <div className="flex justify-between tabular-nums text-[10px]">
                        <span>{item.quantidade}x {formatCurrency(item.preco_unitario)}</span>
                        <span>{formatCurrency(item.subtotal)}</span>
                      </div>
                    </div>
                  ))}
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
