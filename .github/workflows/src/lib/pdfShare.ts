import {jsPDF} from 'jspdf';
import type {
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
} from './formatters';

export type OsDocumentKind = 'os' | 'nota_servico';

export interface WhatsAppShareResult {
  method: 'native_share' | 'download_and_link' | 'cancelled';
  fileName: string;
  whatsappUrl: string;
}

export function normalizeWhatsAppPhone(phone?: string | null): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const normalized = normalizeWhatsAppPhone(phone);
  const base = normalized ? `https://wa.me/${normalized}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

async function tryLoadLogoDataUrl(url?: string | null): Promise<string | null> {
  if (!url || typeof window === 'undefined') return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 2500);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('img-error'));
      };
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 200;
    canvas.height = img.naturalHeight || 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function drawHeader(
  doc: jsPDF,
  config: ConfiguracoesOficina | null,
  logoDataUrl: string | null,
  docTitle: string,
  docNumber: string,
  emissionDate: string,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let leftX = margin;

  const storeName = (config?.nome_loja || 'RTerp Eletrônica & Segurança').toUpperCase();

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', margin, 12, 20, 20);
      leftX = margin + 24;
    } catch {
      leftX = margin;
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const nameLines = doc.splitTextToSize(storeName, pageWidth - leftX - 58);
  doc.text(nameLines, leftX, 17);

  let infoY = 17 + nameLines.length * 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);

  if (config?.cnpj) {
    doc.text(`CNPJ/CPF: ${config.cnpj}`, leftX, infoY);
    infoY += 4;
  }
  if (config?.telefone) {
    doc.text(`Tel/WhatsApp: ${config.telefone}`, leftX, infoY);
    infoY += 4;
  }
  if (config?.endereco) {
    const addrLines = doc.splitTextToSize(config.endereco, pageWidth - leftX - 58);
    doc.text(addrLines, leftX, infoY);
    infoY += addrLines.length * 3.8;
  }

  // Right document number box
  const boxW = 48;
  const boxX = pageWidth - margin - boxW;
  doc.setDrawColor(29, 78, 216);
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(boxX, 12, boxW, 18, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(29, 78, 216);
  doc.text(docTitle, boxX + boxW / 2, 17.5, {align: 'center'});

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(docNumber, boxX + boxW / 2, 24.5, {align: 'center'});

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Emissão: ${emissionDate}`, pageWidth - margin, 34, {align: 'right'});

  const bottomY = Math.max(infoY + 4, 38);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(margin, bottomY, pageWidth - margin, bottomY);

  return bottomY + 6;
}

function drawSectionBox(
  doc: jsPDF,
  y: number,
  title: string,
  lines: Array<{label: string; value: string}>,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const maxWidth = pageWidth - margin * 2 - 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(29, 78, 216);

  const wrappedRows: Array<{label: string; lines: string[]}> = [];
  let contentHeight = 8;

  for (const row of lines) {
    if (!row.value) continue;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const fullText = row.label ? `${row.label}: ${row.value}` : row.value;
    const split = doc.splitTextToSize(fullText, maxWidth);
    wrappedRows.push({label: row.label, lines: split});
    contentHeight += split.length * 4.5 + 1;
  }

  if (y + contentHeight + 10 > 275) {
    doc.addPage();
    y = 16;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, pageWidth - margin * 2, contentHeight + 4, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(29, 78, 216);
  doc.text(title.toUpperCase(), margin + 3.5, y + 5.5);

  let curY = y + 10.5;
  for (const r of wrappedRows) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(r.lines, margin + 3.5, curY);
    curY += r.lines.length * 4.5 + 1;
  }

  return y + contentHeight + 9;
}

function drawFooterAndSignatures(
  doc: jsPDF,
  y: number,
  config: ConfiguracoesOficina | null,
  clientName: string,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const storeName = config?.nome_loja || 'RTerp Eletrônica & Segurança';
  const footerText =
    config?.rodape_os ||
    'Equipamentos não retirados em até 90 dias após aviso estarão sujeitos à taxa de estadia/descarte.';

  if (y + 38 > 282) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('TERMOS & GARANTIA', margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const footerLines = doc.splitTextToSize(footerText, pageWidth - margin * 2);
  doc.text(footerLines, margin, y + 4.5);

  const sigY = y + 12 + footerLines.length * 4 + 12;
  const lineW = (pageWidth - margin * 2 - 20) / 2;

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.line(margin, sigY, margin + lineW, sigY);
  doc.line(pageWidth - margin - lineW, sigY, pageWidth - margin, sigY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(storeName, margin + lineW / 2, sigY + 4.5, {align: 'center'});
  doc.text(clientName || 'Cliente', pageWidth - margin - lineW / 2, sigY + 4.5, {align: 'center'});

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Responsável / Técnico', margin + lineW / 2, sigY + 8.5, {align: 'center'});
  doc.text('Assinatura do Cliente', pageWidth - margin - lineW / 2, sigY + 8.5, {align: 'center'});

  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text('RTerp · Desenvolvido por Realtech Soluções', pageWidth / 2, 290, {align: 'center'});
}

function resolveNoteBalloonText(
  os?: OrdemServico | null,
  transacao?: TransacaoFinanceira | null,
): string {
  const candidates = [
    (os?.observacoes_nota || '').trim(),
    (transacao?.observacoes || '').trim(),
    (os?.observacoes_produto || '').trim(),
  ].filter(Boolean);

  const unique: string[] = [];
  for (const text of candidates) {
    if (!unique.some((existing) => existing.toLowerCase() === text.toLowerCase())) {
      unique.push(text);
    }
  }
  return unique.join('\n');
}

function buildPaymentDetailLines(
  source?: {
    forma_pagamento?: string | null;
    valor_pix?: number | null;
    valor_dinheiro?: number | null;
    valor_cartao?: number | null;
  } | null,
): Array<{label: string; value: string}> {
  if (!source) return [];
  const lines: Array<{label: string; value: string}> = [];
  if (source.forma_pagamento) {
    lines.push({label: 'Forma de Pagamento', value: source.forma_pagamento});
  }
  const pix = Number(source.valor_pix || 0);
  const dinheiro = Number(source.valor_dinheiro || 0);
  const cartao = Number(source.valor_cartao || 0);
  const splitParts: string[] = [];
  if (pix > 0) splitParts.push(`Pix: ${formatCurrency(pix)}`);
  if (dinheiro > 0) splitParts.push(`Dinheiro: ${formatCurrency(dinheiro)}`);
  if (cartao > 0) splitParts.push(`Cartão: ${formatCurrency(cartao)}`);
  if (splitParts.length > 0 && !(source.forma_pagamento || '').toLowerCase().includes('misto')) {
    lines.push({label: 'Composição Recebida', value: splitParts.join(' · ')});
  }
  return lines;
}

export async function buildOsPdf(
  os: OrdemServico,
  config: ConfiguracoesOficina | null,
  kind: OsDocumentKind = 'os',
  clientAddress?: string | null,
  linkedTransacao?: TransacaoFinanceira | null,
): Promise<{doc: jsPDF; fileName: string; message: string}> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const logoData = await tryLoadLogoDataUrl(config?.logo_url);
  const title = kind === 'nota_servico' ? 'NOTA DE SERVIÇO' : 'ORDEM DE SERVIÇO';
  const fileName =
    kind === 'nota_servico' ? `Nota_Servico_OS_${os.numero_os}.pdf` : `OS_${os.numero_os}.pdf`;

  let y = drawHeader(
    doc,
    config,
    logoData,
    title,
    `#${os.numero_os}`,
    formatDateTime(os.data_entrada),
  );

  const resolvedAddress =
    (clientAddress || '').trim() ||
    (os.observacoes_internas?.match(/Endereço:\s*([^\n]+)/i)?.[1] || '').trim();

  const statusLabel = OS_STATUS_META[os.status]?.label || os.status;
  y = drawSectionBox(doc, y, 'Cliente & Atendimento', [
    {label: 'Cliente', value: os.cliente_nome},
    {label: 'Telefone / WhatsApp', value: os.cliente_telefone || 'Não informado'},
    ...(resolvedAddress ? [{label: 'Endereço', value: resolvedAddress}] : []),
    {
      label: 'Status / Tipo',
      value: `${statusLabel} · ${os.tipo_atendimento === 'AUTORIZADA' ? 'Garantia Autorizada' : 'Particular / Loja'}`,
    },
    {
      label: 'Técnico / Garantia',
      value: `${os.tecnico_nome || 'A definir'} · Garantia de ${os.garantia_dias} dias`,
    },
  ]);

  const equipLines: Array<{label: string; value: string}> = [
    {label: 'Equipamento / Serviço', value: os.equipamento || '—'},
    {label: 'Categoria', value: os.categoria_equipamento || '—'},
    {label: 'Marca / Modelo', value: os.marca_modelo || '—'},
    {label: 'Nº Série', value: os.numero_serie || '—'},
    {label: 'Defeito / Serviço', value: os.defeito_relatado || '—'},
  ];
  if (os.diagnostico_tecnico) {
    equipLines.push({label: 'Diagnóstico Técnico / Laudo', value: os.diagnostico_tecnico});
  }
  if (os.pecas_utilizadas) {
    equipLines.push({label: 'Material Usado / Peças', value: os.pecas_utilizadas});
  }
  if (os.acessorios_entregues) {
    equipLines.push({label: 'Acessórios Entregues', value: os.acessorios_entregues});
  }
  if (os.tipo_atendimento === 'AUTORIZADA') {
    equipLines.push({
      label: 'Garantia Autorizada',
      value: `Marca: ${os.marca_autorizada || '—'} · OS Fabricante: ${os.numero_os_fabricante || '—'} · NF: ${os.numero_nota_fiscal || '—'} (${os.data_compra_nf || '—'}) · Loja: ${os.loja_revendedora || '—'}`,
    });
  }

  y = drawSectionBox(doc, y, 'Equipamento / Serviço & Laudo Técnico', equipLines);

  const finLines: Array<{label: string; value: string}> = [
    {label: 'Mão de Obra / Serviço', value: formatCurrency(os.valor_mao_obra)},
    {label: 'Material Usado / Peças', value: formatCurrency(os.valor_pecas)},
  ];
  if (Number(os.desconto) > 0) {
    finLines.push({label: 'Desconto', value: `- ${formatCurrency(os.desconto)}`});
  }
  finLines.push({label: 'VALOR TOTAL', value: formatCurrency(os.valor_total)});

  const paymentLines = buildPaymentDetailLines(
    linkedTransacao || {
      valor_pix: os.valor_pix,
      valor_dinheiro: os.valor_dinheiro,
      valor_cartao: os.valor_cartao,
    },
  );
  finLines.push(...paymentLines);

  y = drawSectionBox(doc, y, 'Resumo Financeiro & Pagamento', finLines);

  const noteText = resolveNoteBalloonText(os, linkedTransacao);
  if (noteText) {
    y = drawSectionBox(doc, y, 'Observações da Nota de Serviço', [{label: '', value: noteText}]);
  }

  drawFooterAndSignatures(doc, y, config, os.cliente_nome);

  const storeName = config?.nome_loja || 'Assistência Técnica';
  const docLabel = kind === 'nota_servico' ? 'Nota de Serviço' : 'Ordem de Serviço';
  const message =
    `Olá ${os.cliente_nome}! Segue a *${docLabel} #${os.numero_os}* da *${storeName}*.\n` +
    `• Equipamento/Serviço: ${os.equipamento}\n` +
    `• Status: ${statusLabel}\n` +
    `• Valor Total: *${formatCurrency(os.valor_total)}*\n` +
    `(Arquivo PDF em anexo)`;

  return {doc, fileName, message};
}

export async function buildVendaPdf(
  venda: Venda,
  config: ConfiguracoesOficina | null,
  pecas: PecaEstoque[] = [],
): Promise<{doc: jsPDF; fileName: string; message: string}> {
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const logoData = await tryLoadLogoDataUrl(config?.logo_url);
  const fileName = `Nota_Venda_${venda.numero_venda}.pdf`;

  let y = drawHeader(
    doc,
    config,
    logoData,
    'NOTA DE VENDA',
    `#${venda.numero_venda}`,
    formatDateTime(venda.data_venda),
  );

  y = drawSectionBox(doc, y, 'Cliente & Pagamento', [
    {label: 'Cliente', value: venda.cliente_nome},
    {label: 'Telefone', value: venda.cliente_telefone || 'Não informado'},
    {label: 'Forma de Pagamento', value: `${venda.forma_pagamento} · Status: ${venda.status}`},
    {label: 'Vendedor', value: venda.vendedor_nome || 'Balcão'},
  ]);

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Table header
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.rect(margin, y, pageWidth - margin * 2, 7, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 58, 138);
  doc.text('ITEM / PRODUTO', margin + 2.5, y + 4.8);
  doc.text('QTD', pageWidth - margin - 52, y + 4.8, {align: 'right'});
  doc.text('UNITÁRIO', pageWidth - margin - 27, y + 4.8, {align: 'right'});
  doc.text('SUBTOTAL', pageWidth - margin - 2.5, y + 4.8, {align: 'right'});
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);

  for (const item of venda.itens || []) {
    if (y > 265) {
      doc.addPage();
      y = 16;
    }
    const matchedPeca = item.peca_id ? pecas.find((p) => p.id === item.peca_id) : undefined;
    const byMeter = isProductByMeter(matchedPeca);
    const label = item.codigo_sku ? `${item.nome} (${item.codigo_sku})` : item.nome;
    const itemLines = doc.splitTextToSize(label, pageWidth - margin * 2 - 68);
    const rowH = Math.max(6.5, itemLines.length * 4.2 + 2.5);
    const qtyStr = byMeter ? `${formatMetersNumber(item.quantidade)} m` : String(item.quantidade);
    const unitStr = byMeter
      ? `${formatCurrency(item.preco_unitario)}/m`
      : formatCurrency(item.preco_unitario);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, pageWidth - margin * 2, rowH);
    doc.text(itemLines, margin + 2.5, y + 4.2);
    doc.text(qtyStr, pageWidth - margin - 52, y + 4.2, {align: 'right'});
    doc.text(unitStr, pageWidth - margin - 27, y + 4.2, {
      align: 'right',
    });
    doc.text(formatCurrency(item.subtotal), pageWidth - margin - 2.5, y + 4.2, {align: 'right'});
    y += rowH;
  }

  y += 4;
  const totalLines: Array<{label: string; value: string}> = [
    {label: 'Subtotal', value: formatCurrency(venda.subtotal)},
  ];
  if (Number(venda.desconto) > 0) {
    totalLines.push({label: 'Desconto', value: `- ${formatCurrency(venda.desconto)}`});
  }
  totalLines.push({label: 'VALOR TOTAL', value: formatCurrency(venda.valor_total)});
  y = drawSectionBox(doc, y, 'Totais da Venda', totalLines);

  if (venda.observacoes?.trim()) {
    y = drawSectionBox(doc, y, 'Observações da Nota', [{label: '', value: venda.observacoes.trim()}]);
  }

  drawFooterAndSignatures(doc, y, config, venda.cliente_nome);

  const storeName = config?.nome_loja || 'Assistência Técnica';
  const message =
    `Olá ${venda.cliente_nome}! Segue a *Nota de Venda #${venda.numero_venda}* da *${storeName}*.\n` +
    `• Pagamento: ${venda.forma_pagamento} (${venda.status})\n` +
    `• Valor Total: *${formatCurrency(venda.valor_total)}*\n` +
    `(Arquivo PDF em anexo)`;

  return {doc, fileName, message};
}

export async function buildNotaServicoTransacaoPdf(
  transacao: TransacaoFinanceira,
  config: ConfiguracoesOficina | null,
  linkedOs?: OrdemServico | null,
): Promise<{doc: jsPDF; fileName: string; message: string}> {
  if (linkedOs) {
    return buildOsPdf(linkedOs, config, 'nota_servico', undefined, transacao);
  }

  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  const logoData = await tryLoadLogoDataUrl(config?.logo_url);
  const shortCode = transacao.id.slice(0, 6).toUpperCase();
  const fileName = `Nota_Servico_${shortCode}.pdf`;

  let y = drawHeader(
    doc,
    config,
    logoData,
    'NOTA DE SERVIÇO',
    `#${shortCode}`,
    formatDate(transacao.data_pagamento || transacao.data_vencimento),
  );

  y = drawSectionBox(doc, y, 'Discriminação do Serviço', [
    {label: 'Descrição', value: transacao.descricao},
    {label: 'Categoria', value: transacao.categoria || 'Serviços / Reparo'},
    {label: 'Situação', value: `${transacao.status === 'PAGO' ? 'Pago / Quitado' : 'Pendente'}`},
    ...buildPaymentDetailLines(transacao),
    {label: 'Vencimento', value: formatDate(transacao.data_vencimento)},
    ...(transacao.data_pagamento
      ? [{label: 'Data de Pagamento', value: formatDate(transacao.data_pagamento)}]
      : []),
  ]);

  if (transacao.observacoes?.trim()) {
    y = drawSectionBox(doc, y, 'Observações da Nota de Serviço', [
      {label: '', value: transacao.observacoes.trim()},
    ]);
  }

  y = drawSectionBox(doc, y, 'Valor Total', [
    {label: 'VALOR DO SERVIÇO', value: formatCurrency(transacao.valor)},
  ]);

  drawFooterAndSignatures(doc, y, config, 'Cliente');

  const storeName = config?.nome_loja || 'Assistência Técnica';
  const message =
    `Olá! Segue a *Nota de Serviço* da *${storeName}*.\n` +
    `• Descrição: ${transacao.descricao}\n` +
    `• Status: ${transacao.status}\n` +
    `• Valor: *${formatCurrency(transacao.valor)}*\n` +
    `(Arquivo PDF em anexo)`;

  return {doc, fileName, message};
}

export function downloadPdf(doc: jsPDF, fileName: string) {
  doc.save(fileName);
}

export async function sharePdfViaWhatsApp(params: {
  doc: jsPDF;
  fileName: string;
  phone?: string | null;
  message: string;
}): Promise<WhatsAppShareResult> {
  const {doc, fileName, phone, message} = params;
  const whatsappUrl = buildWhatsAppUrl(phone, message);
  const blob = doc.output('blob');
  const file = new File([blob], fileName, {type: 'application/pdf'});

  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };

  if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    try {
      if (nav.canShare({files: [file]})) {
        await nav.share({
          files: [file],
          title: fileName,
          text: message,
        });
        return {method: 'native_share', fileName, whatsappUrl};
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return {method: 'cancelled', fileName, whatsappUrl};
      }
      // Fall through to PDF download + WhatsApp link on desktop/iframe restriction
    }
  }

  // Desktop / iframe fallback: download the PDF and trigger WhatsApp link safely
  doc.save(fileName);
  const link = document.createElement('a');
  link.href = whatsappUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {method: 'download_and_link', fileName, whatsappUrl};
}
