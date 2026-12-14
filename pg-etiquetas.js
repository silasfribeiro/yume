// Etiquetas com QR code para imprimir (em folha A4 comum ou adesiva).
import { S, cat, estTotal, prod } from './db.js';
import { ic, esc, money, toast, vazio, $, cabecalho } from './ui.js';
import { codigoQR, svgQR } from './qr.js';

const TAMANHOS = { p: { nome: 'Pequena (3,5 cm)', mm: 35 }, m: { nome: 'Média (5 cm)', mm: 50 }, g: { nome: 'Grande (7 cm)', mm: 70 } };
const estado = { qtd: {}, tam: 'p', preco: true, nome: true, busca: '', cat: '' };

/** Abre a tela já com um produto escolhido (ex.: a partir da ficha do produto). */
export function etiquetaDe(produtoId) { estado.qtd = { [produtoId]: 1 }; location.hash = '#/etiquetas'; }

export function render(el) {
  const ativos = S.produtos.filter(p => p.ativo);
  el.innerHTML = `
    ${cabecalho({ voltar: { href: '#/produtos', texto: 'Produtos' }, titulo: 'Etiquetas com QR code', sub: 'Imprima e use para vender no caixa' })}
    <p class="small muted" style="margin-top:0">Escolha quantas etiquetas de cada produto e imprima. No caixa, toque em <b>Ler QR</b> e aponte a câmera: o produto entra na venda na hora.
      O QR leva o código (SKU) do produto, quando ele tem; senão, um código interno do Yume.</p>
    <div class="card">
      <div class="grid g3 stack-sm">
        <div class="field"><label class="f">Tamanho</label><select class="in" id="tam">${Object.entries(TAMANHOS).map(([k, t]) => `<option value="${k}" ${estado.tam === k ? 'selected' : ''}>${t.nome}</option>`).join('')}</select></div>
        <label class="row" style="gap:8px;align-self:end;margin-bottom:12px"><input type="checkbox" id="cNome" ${estado.nome ? 'checked' : ''}> Mostrar o nome</label>
        <label class="row" style="gap:8px;align-self:end;margin-bottom:12px"><input type="checkbox" id="cPreco" ${estado.preco ? 'checked' : ''}> Mostrar o preço</label>
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="btn sec sm" id="umCada">Uma de cada</button>
        <button class="btn sec sm" id="peloEst">Uma por unidade em estoque</button>
        <button class="btn ghost sm" id="zerar">Zerar</button>
      </div>
    </div>
    <div class="search field" style="margin-top:14px">${ic('search')}<input class="in" id="busca" placeholder="Filtrar produtos..." value="${esc(estado.busca)}"></div>
    <div class="card" id="lista"></div>
    <div style="height:80px"></div>`;

  const desenhar = () => {
    const b = estado.busca.toLowerCase();
    const ps = ativos.filter(p => !b || [p.nome, p.sku, p.variacao, cat(p.categoria_id)?.nome].join(' ').toLowerCase().includes(b));
    $('#lista', el).innerHTML = ps.length ? `<div class="list">${ps.map(p => `
      <div class="li"><div class="grow"><b>${esc(p.nome)}</b>${p.variacao ? ` <span class="small muted">${esc(p.variacao)}</span>` : ''}
        <div class="small muted">${money(p.preco)} · ${p.sku ? 'código ' + esc(p.sku) : 'sem código (usa o interno)'} · ${estTotal(p.id)} em estoque</div></div>
        <input class="in" type="number" min="0" style="width:74px" data-q="${p.id}" value="${estado.qtd[p.id] || ''}" placeholder="0"></div>`).join('')}</div>`
      : vazio('Nenhum produto encontrado.', 'search');
    resumo();
  };
  const barra = document.createElement('div'); barra.className = 'cart-bar'; document.body.appendChild(barra);
  const resumo = () => {
    const n = Object.values(estado.qtd).reduce((s, v) => s + (Number(v) || 0), 0);
    barra.innerHTML = `<div class="grow"><div class="num">${n} etiqueta(s)</div><div class="small">${TAMANHOS[estado.tam].nome}</div></div>
      <button class="btn folha" id="imp" ${n ? '' : 'disabled'}>${ic('download')}Imprimir</button>`;
    $('#imp', barra).onclick = imprimir;
  };

  const imprimir = async () => {
    const lista = Object.entries(estado.qtd).filter(([, v]) => Number(v) > 0).map(([id, v]) => ({ p: prod(id), n: Math.min(500, Number(v)) })).filter(x => x.p);
    if (!lista.length) return;
    try {
      const mm = TAMANHOS[estado.tam].mm;
      const svgs = {};
      for (const { p } of lista) svgs[p.id] = await svgQR(codigoQR(p));
      let imp = document.getElementById('impressao');
      if (!imp) { imp = document.createElement('div'); imp.id = 'impressao'; imp.setAttribute('aria-hidden', 'true'); document.body.appendChild(imp); }
      imp.style.setProperty('--etq', mm + 'mm');
      imp.innerHTML = lista.flatMap(({ p, n }) => Array.from({ length: n }, () => `<div class="etq">
        <div class="etq-qr">${svgs[p.id]}</div>
        ${estado.nome ? `<div class="etq-nome">${esc(p.nome)}${p.variacao ? ' · ' + esc(p.variacao) : ''}</div>` : ''}
        ${estado.preco ? `<div class="etq-preco">${money(p.preco)}</div>` : ''}</div>`)).join('');
      document.body.classList.add('imprimindo');
      const fim = () => { document.body.classList.remove('imprimindo'); window.removeEventListener('afterprint', fim); };
      window.addEventListener('afterprint', fim);
      setTimeout(() => { window.print(); setTimeout(fim, 1500); }, 150);
    } catch (e) { toast(e.message, true); }
  };

  $('#lista', el).oninput = e => { const t = e.target; if (t.dataset.q) { estado.qtd[t.dataset.q] = Math.max(0, parseInt(t.value, 10) || 0); resumo(); } };
  $('#busca', el).oninput = e => { estado.busca = e.target.value; desenhar(); };
  $('#tam', el).onchange = e => { estado.tam = e.target.value; resumo(); };
  $('#cNome', el).onchange = e => { estado.nome = e.target.checked; };
  $('#cPreco', el).onchange = e => { estado.preco = e.target.checked; };
  $('#umCada', el).onclick = () => { ativos.forEach(p => estado.qtd[p.id] = 1); desenhar(); };
  $('#peloEst', el).onclick = () => { ativos.forEach(p => estado.qtd[p.id] = Math.max(0, estTotal(p.id))); desenhar(); };
  $('#zerar', el).onclick = () => { estado.qtd = {}; desenhar(); };
  desenhar();
}
