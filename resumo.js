// Resumo de vendas em texto, pronto para mandar no WhatsApp (ou copiar).
import { prod, pagNome } from './db.js';
import { ic, esc, money, toast, modal, $ } from './ui.js';

/** Monta o texto do resumo. extras: linhas a mais (ex.: custos do evento). */
export function textoResumo(titulo, vendas, extras = []) {
  const fat = vendas.reduce((s, v) => s + Number(v.total), 0);
  const itens = vendas.flatMap(v => v.venda_itens || []);
  const un = itens.reduce((s, i) => s + i.quantidade, 0);
  const custo = itens.reduce((s, i) => s + i.quantidade * Number(i.custo_unit || 0), 0);
  const porPag = {};
  vendas.forEach(v => porPag[v.forma_pagamento] = (porPag[v.forma_pagamento] || 0) + Number(v.total));
  const porProd = {};
  itens.forEach(i => { const k = i.produto_id || '?'; porProd[k] = (porProd[k] || 0) + i.quantidade; });
  const top = Object.entries(porProd).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const l = [`*${titulo}*`, '',
    `💰 Faturamento: *${money(fat)}*`,
    `🧾 ${vendas.length} venda(s) · ${un} item(ns)`,
    vendas.length ? `🎯 Ticket médio: ${money(fat / vendas.length)}` : null,
    `📈 Lucro bruto: ${money(fat - custo)}`,
    ...extras];
  const pags = Object.entries(porPag).filter(([, v]) => v > 0);
  if (pags.length) { l.push('', '*Por forma de pagamento*'); pags.sort((a, b) => b[1] - a[1]).forEach(([k, v]) => l.push(`• ${pagNome[k] || k}: ${money(v)}`)); }
  if (top.length) { l.push('', '*Mais vendidos*'); top.forEach(([id, q], i) => l.push(`${i + 1}. ${prod(id)?.nome || 'Produto excluído'} (${q})`)); }
  l.push('', '_Enviado pelo Yume_ 🌿');
  return l.filter(x => x !== null).join('\n');
}

/** Abre a janela com o texto, botão de copiar e de mandar no WhatsApp. */
export function mostrarResumo(titulo, vendas, extras = []) {
  const texto = textoResumo(titulo, vendas, extras);
  modal(`<div class="mh"><h2>Resumo</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <textarea class="in" id="txt" style="min-height:260px;font-family:inherit">${esc(texto)}</textarea>
    <div class="grid g2" style="margin-top:12px">
      <button class="btn sec" id="cop">${ic('clipboard')}Copiar</button>
      <a class="btn" id="zap" target="_blank" rel="noopener" href="#">Mandar no WhatsApp</a>
    </div>`, {
    onMount: m => {
      const t = $('#txt', m);
      const atual = () => $('#zap', m).href = 'https://wa.me/?text=' + encodeURIComponent(t.value);
      t.oninput = atual; atual();
      $('#cop', m).onclick = async () => { try { await navigator.clipboard.writeText(t.value); toast('Copiado'); } catch { t.select(); document.execCommand('copy'); toast('Copiado'); } };
    }
  });
}
