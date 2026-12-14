// Cartão "Combos e promoções" (em Configurações).
import { sb, S, q, carregarTudo, cat, prod } from './db.js';
import { corBadge, ic, esc, money, toast, modal, confirmar, parseNum, $ } from './ui.js';

const resumo = (c) => {
  const cats = (c.categoria_ids || []).map(id => cat(id)?.nome).filter(Boolean);
  const ps = (c.produto_ids || []).map(id => prod(id)?.nome).filter(Boolean);
  const para = [...cats, ...ps];
  return `${c.quantidade} por ${money(c.preco)} · ${para.length ? esc(para.join(', ')) : 'qualquer produto'}`;
};

export function cartaoCombos() {
  const cs = S.combos || [];
  return `<div class="card" id="combos"><div class="row between"><h3>${ic('star')} Combos e promoções</h3><button class="btn sm" id="addCombo">${ic('plus')}Novo</button></div>
    ${cs.length ? `<div class="list">${cs.map(c => `<div class="li"><div class="grow"><b>${esc(c.nome)}</b>${c.ativo ? '' : ' <span class="badge nevoa">pausado</span>'}
      <div class="small muted">${resumo(c)}</div></div>
      <button class="btn ghost icon-only" data-edc="${c.id}">${ic('edit')}</button><button class="btn ghost icon-only" data-delc="${c.id}">${ic('trash')}</button></div>`).join('')}</div>`
    : '<p class="small muted" style="margin-bottom:0">Ex.: “3 adesivos por R$ 10”. No caixa, o desconto entra sozinho quando os itens do combo estão no carrinho.</p>'}</div>`;
}

export function ligarCombos(el) {
  const card = $('#combos', el);
  if (!card) return;
  const add = $('#addCombo', card) || document.getElementById('addCombo'); if (add) add.onclick = () => editarCombo(null);
  card.querySelectorAll('[data-edc]').forEach(b => b.onclick = () => editarCombo(S.combos.find(c => c.id === b.dataset.edc)));
  card.querySelectorAll('[data-delc]').forEach(b => b.onclick = async () => {
    const c = S.combos.find(x => x.id === b.dataset.delc);
    if (!(await confirmar(`Excluir o combo <b>${esc(c.nome)}</b>? As vendas já feitas continuam iguais.`, { ok: 'Excluir', perigo: true }))) return;
    await q(sb.from('combos').delete().eq('id', c.id)); await carregarTudo(); toast('Combo excluído'); window.rotear();
  });
}

function editarCombo(item) {
  const d = item || { quantidade: 3, preco: '', categoria_ids: [], produto_ids: [], ativo: true };
  const catsSel = new Set(d.categoria_ids || []);
  const prodsSel = new Set(d.produto_ids || []);
  modal(`<div class="mh"><h2>${item ? 'Editar combo' : 'Novo combo'}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fc">
      <div class="field"><label class="f">Nome</label><input class="in" name="nome" required placeholder="Ex.: 3 adesivos por R$ 10" value="${esc(d.nome || '')}"></div>
      <div class="grid g2">
        <div class="field"><label class="f">Quantidade de itens</label><input class="in" name="qtd" inputmode="numeric" required value="${d.quantidade}"></div>
        <div class="field"><label class="f">Preço do combo (R$)</label><input class="in" name="preco" inputmode="decimal" required placeholder="0,00" value="${d.preco !== '' ? String(d.preco).replace('.', ',') : ''}"></div>
      </div>
      <label class="f">Vale para estas categorias</label>
      <div class="chips field" id="ccats" style="flex-wrap:wrap">${S.categorias.map(c => `<button type="button" class="chip ${catsSel.has(c.id) ? 'on' : ''}" data-c="${c.id}" style="${catsSel.has(c.id) ? '' : corBadge(c.cor)}">${esc(c.nome)}</button>`).join('')}</div>
      <label class="f">…e/ou estes produtos</label>
      <div class="search field">${ic('search')}<input class="in" id="bp" placeholder="Buscar produto para incluir..."></div>
      <div id="psel" class="chips field" style="flex-wrap:wrap"></div>
      <div id="pres" class="list" style="max-height:180px;overflow:auto"></div>
      <p class="small muted">Sem nada marcado, o combo vale para qualquer produto. Mistura também vale: “3 itens de Adesivo ou Cartela”.</p>
      <label class="row field" style="gap:8px"><input type="checkbox" name="ativo" ${d.ativo ? 'checked' : ''}> Combo ativo</label>
      <button class="btn full">${ic('check')}Salvar</button></form>`, {
    onMount: (m, close) => {
      $('#ccats', m).onclick = e => {
        const b = e.target.closest('[data-c]'); if (!b) return;
        const id = b.dataset.c;
        catsSel.has(id) ? catsSel.delete(id) : catsSel.add(id);
        b.classList.toggle('on', catsSel.has(id));
        b.setAttribute('style', catsSel.has(id) ? '' : corBadge(cat(id)?.cor));
      };
      const desenharProds = () => {
        $('#psel', m).innerHTML = [...prodsSel].map(id => `<button type="button" class="chip on" data-rm="${id}">${esc(prod(id)?.nome || '?')} ✕</button>`).join('');
        const b = $('#bp', m).value.trim().toLowerCase();
        $('#pres', m).innerHTML = b ? S.produtos.filter(p => p.ativo && !prodsSel.has(p.id) && p.nome.toLowerCase().includes(b)).slice(0, 12)
          .map(p => `<div class="li" data-add="${p.id}" style="cursor:pointer"><div class="grow">${esc(p.nome)}</div><span class="small muted">${money(p.preco)}</span>${ic('plus')}</div>`).join('') : '';
      };
      $('#bp', m).oninput = desenharProds;
      $('#psel', m).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { prodsSel.delete(b.dataset.rm); desenharProds(); } };
      $('#pres', m).onclick = e => { const b = e.target.closest('[data-add]'); if (b) { prodsSel.add(b.dataset.add); $('#bp', m).value = ''; desenharProds(); } };
      desenharProds();
      $('#fc', m).onsubmit = async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        const reg = {
          nome: f.get('nome').trim(), quantidade: Math.max(1, parseInt(f.get('qtd'), 10) || 1), preco: parseNum(f.get('preco')),
          categoria_ids: [...catsSel], produto_ids: [...prodsSel], ativo: !!f.get('ativo'),
        };
        try {
          if (item) await q(sb.from('combos').update(reg).eq('id', item.id)); else await q(sb.from('combos').insert(reg));
          await carregarTudo(); close(); toast('Combo salvo 🏷️'); window.rotear();
        } catch (err) { toast(err.message, true); }
      };
    },
  });
}
