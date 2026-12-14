// Tela "O que produzir": produtos para repor antes que acabem.
import { cat } from './db.js';
import { ic, esc, num, vazio, loading, corBadge, toast, $, cabecalho } from './ui.js';
import { listaProduzir } from './planejamento.js';

export async function render(el, _, vivo) {
  el.innerHTML = `${cabecalho({ voltar: { href: '#/produtos', texto: 'Produtos' }, titulo: 'O que produzir', sub: 'Sugestão pelo ritmo de vendas' })}${loading()}`;
  const { linhas, proximo } = await listaProduzir();
  if (!vivo()) return;
  const texto = () => `Yume · repor\n` + linhas.map(l => `• ${l.p.nome}${l.p.variacao ? ` (${l.p.variacao})` : ''}: ${l.produzir} un. (tem ${l.total})`).join('\n');
  el.innerHTML = `
    ${cabecalho({ voltar: { href: '#/produtos', texto: 'Produtos' }, titulo: 'O que produzir', sub: 'Sugestão pelo ritmo de vendas', ...(linhas.length ? { principal: { id: 'wpp', href: '#', icone: 'share', texto: 'Mandar no WhatsApp', attrs: 'target="_blank" rel="noopener"' }, mais: [{ id: 'copiar', icone: 'copy', texto: 'Copiar lista' }] } : {}) })}
    <p class="muted small" style="margin-top:0">Produtos abaixo do mínimo, que acabam em menos de 30 dias no ritmo dos últimos 60 dias${proximo ? `, ou que não dão para <b>${esc(proximo.nome)}</b>` : ''}. A quantidade sugerida cobre ~45 dias${proximo ? ' e o próximo evento' : ''}.</p>
    <div class="card">${linhas.length ? `<div class="list">${linhas.map(l => {
      const c = cat(l.p.categoria_id);
      return `<a class="li" href="#/produto/${l.p.id}" style="text-decoration:none;color:inherit">
        <div class="thumb">${l.p.foto_url ? `<img src="${esc(l.p.foto_url)}">` : ic('image')}</div>
        <div class="grow"><b>${esc(l.p.nome)}</b>${l.p.variacao ? ` <span class="small muted">${esc(l.p.variacao)}</span>` : ''}
          <div class="row" style="gap:4px;margin-top:3px;flex-wrap:wrap">${c ? `<span class="badge" style="${corBadge(c.cor)}">${esc(c.nome)}</span>` : ''}${l.motivos.map(m => `<span class="badge ${/esgot|acaba/.test(m) ? 'manteiga' : 'nevoa'}">${esc(m)}</span>`).join('')}</div>
          <div class="small muted">tem ${num(l.total)} · vendeu ${num(l.vend60)} em 60 dias</div></div>
        <div style="text-align:right"><div class="num">${num(l.produzir)}</div><div class="small muted">produzir</div></div></a>`;
    }).join('')}</div>` : vazio('Tudo em dia por aqui 🌿<br><span class="small">Nada acabando nem abaixo do mínimo.</span>', 'check')}</div>`;
  const w = $('#wpp', el); if (w) w.href = 'https://wa.me/?text=' + encodeURIComponent(texto());
  const cp = $('#copiar', el); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(texto()); toast('Lista copiada'); } catch (_) { toast('Não deu para copiar', true); } };
}
