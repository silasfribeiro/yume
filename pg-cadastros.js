// Abas de cadastro dentro de Produtos: Categorias, Coleções, Combos e Locais de estoque.
import { sb, S, q, carregarTudo, estTotal, prod } from './db.js';
import { corBadge, ic, esc, money, num, toast, modal, confirmar, $, cabecalho } from './ui.js';
import { cartaoCombos, ligarCombos } from './pg-combos.js';

const ABAS = [['', 'Produtos'], ['categorias', 'Categorias'], ['colecoes', 'Coleções'], ['combos', 'Combos'], ['locais', 'Locais']];

export function abasProdutos(ativa = '') {
  return `<div class="tabs" data-abas>${ABAS.map(([k, n]) => `<button type="button" data-aba="${k}" class="${k === ativa ? 'on' : ''}">${n}</button>`).join('')}</div>`;
}
export function ligarAbas(el) {
  const t = el.querySelector('[data-abas]');
  if (t) t.onclick = e => { const b = e.target.closest('[data-aba]'); if (b) location.hash = '#/produtos' + (b.dataset.aba ? '/' + b.dataset.aba : ''); };
}

const CORES = ['#A6C969', '#CADBB7', '#FEE398', '#EFF2EE', '#F6F1DB', '#D9C2E0', '#F4C7C3', '#BFD8E8'];

export function editar(tabela, item, campos) {
  const d = item || {};
  modal(`<div class="mh"><h2>${item ? 'Editar' : 'Adicionar'}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fx">
      <div class="field"><label class="f">Nome</label><input class="in" name="nome" required value="${esc(d.nome || '')}"></div>
      ${campos.includes('cor') ? `<label class="f">Cor da etiqueta</label><div class="row field" id="cores">${CORES.map(c => `<button type="button" data-c="${c}" title="${c}" style="width:34px;height:34px;border-radius:50%;background:${c};border:3px solid ${(d.cor || CORES[0]) === c ? 'var(--oliva)' : 'var(--borda-forte)'};cursor:pointer"></button>`).join('')}
        <label id="outraCor" title="Outra cor" style="position:relative;height:34px;padding:0 12px;border-radius:999px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:800;font-size:.85rem;border:3px solid ${d.cor && !CORES.includes(d.cor) ? 'var(--oliva)' : 'var(--borda-forte)'};${d.cor && !CORES.includes(d.cor) ? corBadge(d.cor) : 'background:conic-gradient(from 0deg,#F4C7C3,#FEE398,#A6C969,#BFD8E8,#D9C2E0,#F4C7C3)'}">
          <span>${ic('plus')}</span>Outras
          <input type="color" id="corIn" value="${d.cor && /^#[0-9a-f]{6}$/i.test(d.cor) ? d.cor : '#A6C969'}" style="position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;border:0;padding:0"></label></div>
      <div class="row field"><span class="small muted">Prévia:</span><span class="badge" id="previa" style="${corBadge(d.cor || CORES[0])}">${esc(d.nome || 'Etiqueta')}</span></div>` : ''}
      ${campos.includes('descricao') ? `<div class="field"><label class="f">Descrição</label><textarea class="in" name="descricao">${esc(d.descricao || '')}</textarea></div>` : ''}
      <button class="btn full">${ic('check')}Salvar</button></form>`, {
    onMount: (m, close) => {
      let cor = d.cor || CORES[0];
      const cs = $('#cores', m);
      const marcar = (el) => { cs.querySelectorAll('button,#outraCor').forEach(x => x.style.borderColor = x === el ? 'var(--oliva)' : 'var(--borda-forte)'); const p = $('#previa', m); p.setAttribute('style', corBadge(cor)); p.textContent = m.querySelector('[name=nome]').value || 'Etiqueta'; };
      if (cs) {
        cs.onclick = e => { const b = e.target.closest('button[data-c]'); if (!b) return; cor = b.dataset.c; marcar(b); };
        const ci = $('#corIn', m), oc = $('#outraCor', m);
        ci.oninput = () => { cor = ci.value; const [bg, fg] = corBadge(cor).split(';'); oc.style.background = bg.split(':')[1]; oc.style.color = fg.split(':')[1]; marcar(oc); };
        m.querySelector('[name=nome]').addEventListener('input', () => { $('#previa', m).textContent = m.querySelector('[name=nome]').value || 'Etiqueta'; });
      }
      $('#fx', m).onsubmit = async e => {
        e.preventDefault(); const f = new FormData(e.target);
        const reg = { nome: f.get('nome').trim() };
        if (campos.includes('cor')) reg.cor = cor;
        if (campos.includes('descricao')) reg.descricao = f.get('descricao').trim() || null;
        if (tabela === 'locais' && !item) reg.tipo = 'outro';
        try {
          if (item) await q(sb.from(tabela).update(reg).eq('id', item.id)); else await q(sb.from(tabela).insert(reg));
          await carregarTudo(); close(); toast('Salvo'); window.rotear();
        } catch (err) { toast(/duplicate/i.test(err.message) ? 'Já existe um com esse nome' : err.message, true); }
      };
    }
  });
}

const usados = (campo, id) => S.produtos.filter(p => p[campo] === id).length;

async function excluir(t, item) {
  const extra = t === 'locais' ? '' : t === 'categorias' ? ' Os produtos dessa categoria ficam "sem categoria".' : ' Os produtos dessa coleção ficam "sem coleção".';
  if (!(await confirmar(`Excluir <b>${esc(item.nome)}</b>?${extra}`, { ok: 'Excluir', perigo: true }))) return;
  try { await q(sb.from(t).delete().eq('id', item.id)); await carregarTudo(); toast('Excluído'); window.rotear(); }
  catch (e) {
    if (t === 'locais' && /foreign key|violates/i.test(e.message)) {
      if (await confirmar('Esse local já tem histórico de estoque, então não dá pra excluir. Quer <b>desativar</b>? (Antes, transfira o que sobrou nele.)', { ok: 'Desativar' })) {
        await q(sb.from('locais').update({ ativo: false }).eq('id', item.id)); await carregarTudo(); window.rotear();
      }
    } else toast(e.message, true);
  }
}

function pagina(el, aba, titulo, botao, corpo) {
  el.innerHTML = `
    ${cabecalho({ titulo: 'Produtos', sub: 'Catálogo e estoque', ...botao })}
    ${abasProdutos(aba)}
    <div class="card" style="max-width:760px">${titulo ? `<h3>${titulo}</h3>` : ''}${corpo}</div>`;
  ligarAbas(el);
}

function ligarLista(el, tabela, lista, campos) {
  const n = el.querySelector('[data-novo]'); if (n) n.onclick = () => editar(tabela, null, campos);
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => editar(tabela, lista.find(x => x.id === b.dataset.ed), campos));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => excluir(tabela, lista.find(x => x.id === b.dataset.del)));
}

export function renderCategorias(el) {
  pagina(el, 'categorias', '', { principal: { icone: 'plus', texto: 'Nova categoria', attrs: 'data-novo' } },
    `<p class="small muted" style="margin-top:0">O tipo do produto: boton, adesivo, print… A cor aparece na etiqueta.</p>
    <div class="list">${S.categorias.map(c => `<div class="li"><span class="badge" style="${corBadge(c.cor)}">${esc(c.nome)}</span><span class="grow small muted">${usados('categoria_id', c.id)} produto(s)</span>
      <button class="btn ghost icon-only" data-ed="${c.id}">${ic('edit')}</button><button class="btn ghost icon-only" data-del="${c.id}">${ic('trash')}</button></div>`).join('')}</div>`);
  ligarLista(el, 'categorias', S.categorias, ['cor']);
}

export function renderColecoes(el) {
  pagina(el, 'colecoes', '', { principal: { icone: 'plus', texto: 'Nova coleção', attrs: 'data-novo' } },
    `<p class="small muted" style="margin-top:0">Agrupa produtos de um mesmo tema ou lançamento: “Poções & Feitiços”, “Outono”…</p>
    ${S.colecoes.length ? `<div class="list">${S.colecoes.map(c => `<div class="li"><div class="grow"><b>${esc(c.nome)}</b><div class="small muted">${usados('colecao_id', c.id)} produto(s)${c.descricao ? ' · ' + esc(c.descricao) : ''}</div></div>
      <button class="btn ghost icon-only" data-ed="${c.id}">${ic('edit')}</button><button class="btn ghost icon-only" data-del="${c.id}">${ic('trash')}</button></div>`).join('')}</div>` : '<p class="muted">Nenhuma coleção ainda.</p>'}`);
  ligarLista(el, 'colecoes', S.colecoes, ['descricao']);
}

export function renderCombos(el) {
  el.innerHTML = `${cabecalho({ titulo: 'Produtos', sub: 'Catálogo e estoque', principal: { id: 'addCombo', icone: 'plus', texto: 'Novo combo' } })}${abasProdutos('combos')}<div style="max-width:760px">${cartaoCombos().replace(/<button class="btn sm" id="addCombo">[\s\S]*?<\/button>/, '')}</div>`;
  ligarAbas(el);
  ligarCombos(el);
}

export function renderLocais(el) {
  const tipoNome = { atelie: 'Estoque principal', box: 'Box', outro: 'Outro' };
  const locais = S.locais.filter(l => l.tipo !== 'evento');
  const resumo = (lid) => {
    let un = 0, venda = 0, custo = 0;
    S.estoque.filter(e => e.local_id === lid && e.quantidade > 0).forEach(e => { const p = prod(e.produto_id); un += e.quantidade; venda += e.quantidade * (p?.preco || 0); custo += e.quantidade * (p?.custo || 0); });
    return { un, venda, custo };
  };
  const eventosComMala = S.locais.filter(l => l.tipo === 'evento' && l.ativo !== false && resumo(l.id).un > 0);
  pagina(el, 'locais', '', { principal: { icone: 'plus', texto: 'Novo local', attrs: 'data-novo' }, mais: [{ href: '#/movimentar', icone: 'swap', texto: 'Entrada / transferência' }] },
    `<p class="small muted" style="margin-top:0">Onde os produtos ficam guardados. O estoque de cada evento aparece aqui enquanto a mala não volta.</p>
    <div class="list">${[...locais, ...eventosComMala].map(l => { const r = resumo(l.id); return `<div class="li"><div class="grow"><b>${esc(l.nome)}</b>${l.ativo === false ? ' <span class="badge nevoa">inativo</span>' : ''}
      <div class="small muted">${l.tipo === 'evento' ? 'Mala do evento' : tipoNome[l.tipo]} · ${num(r.un)} un. · ${money(r.venda)} em preço de venda · ${money(r.custo)} de custo</div></div>
      ${l.tipo !== 'evento' ? `<button class="btn ghost icon-only" data-ed="${l.id}">${ic('edit')}</button>` : ''}${l.tipo === 'outro' ? `<button class="btn ghost icon-only" data-del="${l.id}">${ic('trash')}</button>` : ''}</div>`; }).join('')}</div>
    <p class="small muted" style="margin-bottom:0">Para criar, renomear ou encerrar um Box e ajustar aluguel e comissão, use a tela <a href="#/box">Box</a> › Custos.</p>`);
  ligarLista(el, 'locais', S.locais, []);
}
