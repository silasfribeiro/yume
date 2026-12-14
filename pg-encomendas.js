// Encomendas: pedidos de clientes para entregar depois (com sinal, prazo e situação).
// Ao entregar, vira uma venda normal (baixa o estoque e entra no faturamento).
import { sb, S, q, prod, est, atelie, locaisFixos, recarregarEstoque, canalNome, pagNome } from './db.js';
import { abasVendas } from './pg-vendas.js';
import { cabecalho, ic, esc, money, toast, modal, confirmar, vazio, parseNum, diaISO, dataBR, $ } from './ui.js';

export const SITUACAO = { aberta: 'A fazer', produzindo: 'Produzindo', pronta: 'Pronta', entregue: 'Entregue', cancelada: 'Cancelada' };
const COR = { aberta: 'manteiga', produzindo: 'manteiga', pronta: '', entregue: 'nevoa', cancelada: 'nevoa' };
const ABERTAS = ['aberta', 'produzindo', 'pronta'];

export async function listarEncomendas() { return q(sb.from('encomendas').select('*')); }
export const totalEncomenda = e => (e.itens || []).reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.preco) || 0), 0);
/** Quantidade de cada produto reservada por encomendas ainda não entregues. */
export async function reservasDeEncomendas() {
  const r = {};
  for (const e of await listarEncomendas()) if (ABERTAS.includes(e.status)) (e.itens || []).forEach(i => { if (i.produto_id) r[i.produto_id] = (r[i.produto_id] || 0) + (Number(i.quantidade) || 0); });
  return r;
}

const estado = { filtro: 'abertas' };
const hoje = () => diaISO();
const quando = e => {
  if (!e.data_entrega) return 'sem data';
  const d = Math.round((new Date(e.data_entrega + 'T12:00') - new Date(hoje() + 'T12:00')) / 864e5);
  if (!ABERTAS.includes(e.status)) return dataBR(e.data_entrega + 'T12:00');
  return d < 0 ? `<b style="color:var(--erro)">atrasada ${-d} dia(s)</b>` : d === 0 ? '<b>entrega hoje</b>' : d === 1 ? 'entrega amanhã' : `entrega ${dataBR(e.data_entrega + 'T12:00')} (em ${d} dias)`;
};
const linkZap = tel => { const n = String(tel || '').replace(/\D/g, ''); return n.length >= 10 ? `https://wa.me/${n.length <= 11 ? '55' + n : n}` : null; };

export async function render(el, _, vivo) {
  const todas = await listarEncomendas();
  if (vivo && !vivo()) return;
  const lista = todas.filter(e => estado.filtro === 'abertas' ? ABERTAS.includes(e.status) : !ABERTAS.includes(e.status))
    .sort((a, b) => estado.filtro === 'abertas' ? String(a.data_entrega || '9999').localeCompare(String(b.data_entrega || '9999')) : String(b.data_entrega || b.criado_em).localeCompare(String(a.data_entrega || a.criado_em)));
  const abertas = todas.filter(e => ABERTAS.includes(e.status));
  const aReceber = abertas.reduce((s, e) => s + totalEncomenda(e) - (Number(e.sinal) || 0), 0);

  el.innerHTML = `
    ${cabecalho({ titulo: 'Vendas', sub: 'Faturamento e lucro', principal: { id: 'nova', icone: 'plus', texto: 'Nova encomenda' } })}
    ${abasVendas('encomendas')}
    <div class="grid g3 stack-sm" style="margin-bottom:14px">
      <div class="stat hl"><div class="lbl">Em aberto</div><div class="num">${abertas.length}</div><div class="small">${abertas.filter(e => e.data_entrega && e.data_entrega < hoje()).length} atrasada(s)</div></div>
      <div class="stat"><div class="lbl">Para esta semana</div><div class="num">${abertas.filter(e => e.data_entrega && e.data_entrega <= diaISO(new Date(Date.now() + 7 * 864e5))).length}</div><div class="small">nos próximos 7 dias</div></div>
      <div class="stat"><div class="lbl">A receber</div><div class="num">${money(aReceber)}</div><div class="small">já descontando os sinais</div></div>
    </div>
    <div class="seg" id="filtro"><button data-f="abertas" class="${estado.filtro === 'abertas' ? 'on' : ''}">Em aberto</button><button data-f="fechadas" class="${estado.filtro === 'fechadas' ? 'on' : ''}">Entregues e canceladas</button></div>
    <div class="card">${lista.length ? `<div class="list">${lista.map(e => `
      <div class="li" data-ab="${e.id}" style="cursor:pointer"><div class="grow"><b>${esc(e.cliente || 'Cliente')}</b> <span class="badge ${COR[e.status]}">${SITUACAO[e.status] || e.status}</span>
        <div class="small muted">${(e.itens || []).map(i => `${i.quantidade}× ${esc(prod(i.produto_id)?.nome || i.nome || 'item')}`).join(', ') || 'sem itens'}</div>
        <div class="small">${quando(e)} · ${money(totalEncomenda(e))}${Number(e.sinal) ? ` · sinal ${money(e.sinal)}` : ''}</div></div>
        <span class="muted">›</span></div>`).join('')}</div>`
      : vazio(estado.filtro === 'abertas' ? 'Nenhuma encomenda em aberto.' : 'Nada por aqui ainda.', 'clipboard', estado.filtro === 'abertas' ? `<button class="btn" id="nova2">${ic('plus')}Nova encomenda</button>` : '')}</div>`;

  const recarregar = () => render(el, _, vivo);
  $('#nova', el).onclick = () => editarEncomenda(null, recarregar);
  const n2 = $('#nova2', el); if (n2) n2.onclick = () => editarEncomenda(null, recarregar);
  $('#filtro', el).onclick = e => { const b = e.target.closest('[data-f]'); if (b) { estado.filtro = b.dataset.f; recarregar(); } };
  el.querySelectorAll('[data-ab]').forEach(li => li.onclick = () => detalhe(todas.find(x => x.id === li.dataset.ab), recarregar));
}

function detalhe(e, depois) {
  const zap = linkZap(e.contato);
  const falta = totalEncomenda(e) - (Number(e.sinal) || 0);
  const proxima = { aberta: 'produzindo', produzindo: 'pronta' }[e.status];
  modal(`<div class="mh"><h2>${esc(e.cliente || 'Encomenda')}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <div class="row" style="gap:6px;margin-bottom:10px"><span class="badge ${COR[e.status]}">${SITUACAO[e.status]}</span><span class="small">${quando(e)}</span></div>
    ${e.contato ? `<div class="small" style="margin-bottom:10px">Contato: ${esc(e.contato)} ${zap ? `· <a href="${zap}" target="_blank" rel="noopener">abrir WhatsApp</a>` : ''}</div>` : ''}
    <div class="list">${(e.itens || []).map(i => `<div class="li"><div class="grow">${i.quantidade}× <b>${esc(prod(i.produto_id)?.nome || i.nome || 'item')}</b>${i.produto_id ? `<div class="small muted">em estoque: ${est(i.produto_id, atelie()?.id)} no estoque principal</div>` : ''}</div><div>${money(i.quantidade * i.preco)}</div></div>`).join('')}</div>
    <div class="row between" style="margin-top:10px"><span>Total</span><b>${money(totalEncomenda(e))}</b></div>
    ${Number(e.sinal) ? `<div class="row between small"><span>Sinal recebido</span><span>${money(e.sinal)}</span></div><div class="row between"><span>Falta receber</span><b>${money(falta)}</b></div>` : ''}
    ${e.observacao ? `<p class="small" style="white-space:pre-wrap">${esc(e.observacao)}</p>` : ''}
    ${e.venda_id ? '<p class="small muted">Venda registrada na entrega.</p>' : ''}
    <div class="stack" style="margin-top:14px">
      ${proxima ? `<button class="btn" id="avancar">${ic('check')}Marcar como “${SITUACAO[proxima]}”</button>` : ''}
      ${ABERTAS.includes(e.status) ? `<button class="btn ${proxima ? 'sec' : ''}" id="entregar">${ic('cart')}Entregar e registrar a venda</button>` : ''}
      <div class="row"><button class="btn sec sm" id="editar">${ic('edit')}Editar</button>
        ${ABERTAS.includes(e.status) ? `<button class="btn ghost sm" id="cancelar">Cancelar encomenda</button>` : `<button class="btn ghost sm" id="reabrir">Reabrir</button>`}
        <button class="btn ghost sm" id="excluir" style="color:var(--erro)">${ic('trash')}Excluir</button></div>
    </div>`, {
    onMount: (m, close) => {
      const mudar = async (reg, msg) => { try { await q(sb.from('encomendas').update(reg).eq('id', e.id)); close(); toast(msg); depois(); } catch (err) { toast(err.message, true); } };
      const av = $('#avancar', m); if (av) av.onclick = () => mudar({ status: proxima }, SITUACAO[proxima]);
      const en = $('#entregar', m); if (en) en.onclick = () => { close(); entregar(e, depois); };
      $('#editar', m).onclick = () => { close(); editarEncomenda(e, depois); };
      const ca = $('#cancelar', m); if (ca) ca.onclick = async () => { if (await confirmar('Cancelar esta encomenda?', { ok: 'Cancelar encomenda', perigo: true })) mudar({ status: 'cancelada' }, 'Encomenda cancelada'); };
      const re = $('#reabrir', m); if (re) re.onclick = () => mudar({ status: 'aberta' }, 'Encomenda reaberta');
      $('#excluir', m).onclick = async () => {
        if (!(await confirmar('Excluir esta encomenda? Ela vai para a lixeira por 30 dias.' + (e.venda_id ? ' A venda registrada na entrega continua.' : ''), { ok: 'Excluir', perigo: true }))) return;
        try { await q(sb.from('encomendas').delete().eq('id', e.id)); close(); toast('Encomenda excluída'); depois(); } catch (err) { toast(err.message, true); }
      };
    }
  });
}

/** Entrega: registra a venda (com baixa de estoque) e marca a encomenda como entregue. */
function entregar(e, depois) {
  const comProduto = (e.itens || []).filter(i => i.produto_id);
  const locs = locaisFixos();
  const total = totalEncomenda(e);
  modal(`<div class="mh"><h2>Entregar encomenda</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fe">
      <p class="small muted" style="margin-top:0">Vai registrar uma venda de <b>${money(total)}</b> para ${esc(e.cliente || 'o cliente')} e tirar os produtos do estoque escolhido.${Number(e.sinal) ? ` O sinal de ${money(e.sinal)} faz parte desse valor.` : ''}</p>
      <div class="grid g2">
        <div class="field"><label class="f">Sai do estoque</label><select class="in" name="local">${locs.map(l => `<option value="${l.id}" ${l.id === atelie()?.id ? 'selected' : ''}>${esc(l.nome)}</option>`).join('')}</select></div>
        <div class="field"><label class="f">Canal</label><select class="in" name="canal">${['atelie', 'online', 'outro'].map(c => `<option value="${c}">${canalNome[c]}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label class="f">Forma de pagamento (do restante)</label><select class="in" name="pag">${Object.entries(pagNome).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
      <div id="avisoEst" class="small" style="color:var(--erro);margin-bottom:10px"></div>
      <button class="btn full">${ic('check')}Confirmar entrega</button></form>`, {
    onMount: (m, close) => {
      const f = $('#fe', m);
      const checar = () => {
        const lid = f.local.value;
        const faltam = comProduto.filter(i => est(i.produto_id, lid) < i.quantidade).map(i => `${prod(i.produto_id)?.nome}: tem ${est(i.produto_id, lid)}, precisa ${i.quantidade}`);
        $('#avisoEst', m).innerHTML = faltam.length ? 'Estoque insuficiente nesse local — o estoque vai ficar negativo:<br>' + faltam.map(esc).join('<br>') + '<br>Registre a entrada do que foi produzido antes, se for o caso.' : '';
      };
      f.local.onchange = checar; checar();
      f.onsubmit = async ev => {
        ev.preventDefault();
        try {
          const vendaId = await q(sb.rpc('registrar_venda', { p: {
            local_id: f.local.value, canal: f.canal.value, forma_pagamento: f.pag.value, origem: 'manual',
            observacao: `Encomenda de ${e.cliente || 'cliente'}` + (Number(e.sinal) ? ` (sinal ${money(e.sinal)})` : ''),
            itens: comProduto.map(i => ({ produto_id: i.produto_id, quantidade: i.quantidade, preco_unit: i.preco })) } }));
          await q(sb.from('encomendas').update({ status: 'entregue', venda_id: vendaId || null, entregue_em: new Date().toISOString() }).eq('id', e.id));
          await recarregarEstoque(); close(); toast('Encomenda entregue e venda registrada'); depois();
        } catch (err) { toast(err.message, true); }
      };
    }
  });
}

export function editarEncomenda(item, depois = () => {}) {
  const d = item ? structuredClone(item) : { status: 'aberta', itens: [], data_entrega: diaISO(new Date(Date.now() + 7 * 864e5)) };
  const itens = d.itens || [];
  const ativos = S.produtos.filter(p => p.ativo);
  modal(`<div class="mh"><h2>${item ? 'Editar encomenda' : 'Nova encomenda'}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fo">
      <div class="grid g2">
        <div class="field"><label class="f">Cliente</label><input class="in" name="cliente" required value="${esc(d.cliente || '')}" placeholder="Nome"></div>
        <div class="field"><label class="f">WhatsApp / contato</label><input class="in" name="contato" value="${esc(d.contato || '')}" placeholder="(11) 99999-9999" inputmode="tel"></div>
        <div class="field"><label class="f">Data de entrega</label><input class="in" type="date" name="data_entrega" value="${esc(d.data_entrega || '')}"></div>
        <div class="field"><label class="f">Sinal recebido (R$)</label><input class="in" name="sinal" inputmode="decimal" value="${d.sinal ? String(d.sinal).replace('.', ',') : ''}" placeholder="0,00"></div>
      </div>
      <label class="f">Itens</label>
      <div id="itens" class="list" style="margin-bottom:8px"></div>
      <div class="search field">${ic('search')}<input class="in" id="buscaP" placeholder="Adicionar produto..." list="listaP" autocomplete="off"></div>
      <datalist id="listaP">${ativos.map(p => `<option value="${esc(p.nome)}">`).join('')}</datalist>
      <div class="row between" style="margin-bottom:12px"><span>Total</span><b id="tot"></b></div>
      <div class="field"><label class="f">Observação</label><textarea class="in" name="observacao" placeholder="Ex.: nome para personalizar, cor, embalagem para presente...">${esc(d.observacao || '')}</textarea></div>
      <button class="btn full">${ic('check')}Salvar</button></form>`, {
    onMount: (m, close) => {
      const box = $('#itens', m);
      const desenhar = () => {
        box.innerHTML = itens.length ? itens.map((i, k) => `<div class="li"><div class="grow"><b>${esc(prod(i.produto_id)?.nome || i.nome)}</b></div>
          <input class="in" style="width:64px" type="number" min="1" data-q="${k}" value="${i.quantidade}">
          <input class="in" style="width:90px" inputmode="decimal" data-p="${k}" value="${String(i.preco).replace('.', ',')}" title="Preço por unidade">
          <button type="button" class="btn ghost icon-only" data-x="${k}">${ic('x')}</button></div>`).join('') : '<div class="small muted">Busque um produto abaixo para adicionar.</div>';
        $('#tot', m).textContent = money(totalEncomenda({ itens }));
      };
      box.oninput = ev => {
        const t = ev.target;
        if (t.dataset.q) itens[t.dataset.q].quantidade = Math.max(1, parseInt(t.value, 10) || 1);
        if (t.dataset.p) itens[t.dataset.p].preco = parseNum(t.value);
        $('#tot', m).textContent = money(totalEncomenda({ itens }));
      };
      box.onclick = ev => { const b = ev.target.closest('[data-x]'); if (b) { itens.splice(+b.dataset.x, 1); desenhar(); } };
      const bp = $('#buscaP', m);
      const adicionar = () => {
        const p = ativos.find(x => x.nome.toLowerCase() === bp.value.trim().toLowerCase());
        if (!p) return;
        const ja = itens.find(i => i.produto_id === p.id);
        if (ja) ja.quantidade++; else itens.push({ produto_id: p.id, quantidade: 1, preco: Number(p.preco) || 0 });
        bp.value = ''; desenhar();
      };
      bp.addEventListener('change', adicionar); bp.addEventListener('input', () => { if (ativos.some(x => x.nome === bp.value)) adicionar(); });
      bp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); adicionar(); } });
      desenhar();
      $('#fo', m).onsubmit = async ev => {
        ev.preventDefault(); const f = new FormData(ev.target);
        if (!itens.length) { toast('Adicione pelo menos um produto', true); return; }
        const reg = { cliente: f.get('cliente').trim(), contato: f.get('contato').trim() || null, data_entrega: f.get('data_entrega') || null,
          sinal: parseNum(f.get('sinal')) || 0, observacao: f.get('observacao').trim() || null, itens };
        try {
          if (item) await q(sb.from('encomendas').update(reg).eq('id', item.id)); else await q(sb.from('encomendas').insert({ ...reg, status: 'aberta' }));
          close(); toast('Encomenda salva'); depois();
        } catch (err) { toast(err.message, true); }
      };
    }
  });
}
