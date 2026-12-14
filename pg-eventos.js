import { mostrarResumo } from './resumo.js';
import { sb, S, q, prod, cat, est, atelie, localDoEvento, recarregarEstoque, carregarTudo, vendasPeriodo, pagNome } from './db.js';
import { ic, esc, money, num, toast, modal, confirmar, vazio, dataBR, diaISO, parseNum, loading, $ } from './ui.js';
import { abrirTransferencia } from './pg-movimentar.js';
import { editarDespesa, CATEGORIAS_DESPESA } from './pg-despesas.js';
import { sugestaoMala } from './planejamento.js';

const statusNome = { planejado: 'Planejado', aberto: 'Acontecendo', fechado: 'Fechado' };

function formEvento(ev = null) {
  const d = ev || {};
  modal(`<div class="mh"><h2>${ev ? 'Editar evento' : 'Novo evento'}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fe">
      <div class="field"><label class="f">Nome *</label><input class="in" name="nome" required value="${esc(d.nome || '')}" placeholder="Ex.: Artist Alley CCXP"></div>
      <div class="field"><label class="f">Local</label><input class="in" name="lugar" value="${esc(d.lugar || '')}" placeholder="Ex.: São Paulo Expo"></div>
      <div class="grid g2"><div class="field"><label class="f">Início</label><input class="in" type="date" name="data_inicio" value="${d.data_inicio || ''}"></div>
        <div class="field"><label class="f">Fim</label><input class="in" type="date" name="data_fim" value="${d.data_fim || ''}"></div></div>
      <div class="field"><label class="f">Custo da mesa / inscrição (R$)</label><input class="in" name="custo_mesa" inputmode="decimal" value="${d.custo_mesa ? String(d.custo_mesa).replace('.', ',') : ''}" placeholder="0,00"></div>
      <div class="field"><label class="f">Observações</label><textarea class="in" name="observacoes">${esc(d.observacoes || '')}</textarea></div>
      <button class="btn full">${ic('check')}Salvar</button></form>`, {
    onMount: (m, close) => $('#fe', m).onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      const reg = { nome: f.get('nome').trim(), lugar: f.get('lugar').trim() || null, data_inicio: f.get('data_inicio') || null, data_fim: f.get('data_fim') || f.get('data_inicio') || null, custo_mesa: parseNum(f.get('custo_mesa')), observacoes: f.get('observacoes').trim() || null };
      try {
        let id = ev?.id;
        if (ev) await q(sb.from('eventos').update(reg).eq('id', ev.id));
        else { const [r] = await q(sb.from('eventos').insert(reg).select()); id = r.id; }
        await carregarTudo(); close(); toast('Evento salvo');
        location.hash = `#/evento/${id}`; window.rotear();
      } catch (err) { toast(err.message, true); }
    }
  });
}

const estadoEv = { aba: 'agenda' };
export async function renderLista(el, _, vivo) {
  // faturamento por evento
  const vendas = await q(sb.from('vendas').select('evento_id,total').not('evento_id', 'is', null));
  if (!vivo()) return;
  const fat = {}; vendas.forEach(v => fat[v.evento_id] = (fat[v.evento_id] || 0) + Number(v.total));
  const hojeS = diaISO();
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const proximos = S.eventos.filter(e => e.status !== 'fechado' && (!e.data_fim && !e.data_inicio || (e.data_fim || e.data_inicio) >= hojeS || e.status === 'aberto'))
    .sort((a, b) => String(a.data_inicio || '9999').localeCompare(String(b.data_inicio || '9999')));
  const anteriores = S.eventos.filter(e => !proximos.includes(e));
  const falta = e => {
    if (!e.data_inicio) return 'sem data';
    const d = Math.round((new Date(e.data_inicio + 'T12:00') - new Date(hojeS + 'T12:00')) / 864e5);
    if (e.status === 'aberto' || (d <= 0 && (e.data_fim || e.data_inicio) >= hojeS)) return '<b>acontecendo agora</b>';
    return d === 1 ? '<b>amanhã</b>' : d < 0 ? 'já passou (falta fechar)' : `em <b>${d} dias</b>`;
  };
  const unNaMala = e => { const L = localDoEvento(e.id); return L ? S.estoque.filter(x => x.local_id === L.id && x.quantidade > 0).reduce((t, x) => t + x.quantidade, 0) : 0; };
  const cartao = (ev, agenda) => `
      <div class="card" style="position:relative">
        <a href="#/evento/${ev.id}" style="position:absolute;inset:0;z-index:0" aria-label="${esc(ev.nome)}"></a>
        <div class="row between"><h3>${esc(ev.nome)}</h3><span class="badge ${ev.status === 'aberto' ? '' : ev.status === 'fechado' ? 'nevoa' : 'manteiga'}">${statusNome[ev.status]}</span></div>
        <div class="small muted">${ev.data_inicio ? dataBR(ev.data_inicio + 'T12:00') : 'Sem data'}${ev.data_fim && ev.data_fim !== ev.data_inicio ? ' a ' + dataBR(ev.data_fim + 'T12:00') : ''}${ev.lugar ? ' · ' + esc(ev.lugar) : ''}</div>
        ${agenda ? `<div class="row between" style="margin-top:10px"><span class="small">${falta(ev)}</span><span class="small">${unNaMala(ev) ? '🎒 ' + unNaMala(ev) + ' un. na mala' : ev.status === 'planejado' ? '<span class="muted">mala ainda não montada</span>' : ''}</span></div>
          ${ev.data_inicio ? `<button class="btn ghost sm" data-ics="${ev.id}" style="position:relative;z-index:1;margin-top:6px;padding-left:0">${ic('calendar')}Pôr na agenda do celular</button>` : ''}`
        : `<div class="row between" style="margin-top:10px"><span class="small">Faturamento</span><span class="num">${money(fat[ev.id] || 0)}</span></div>`}
      </div>`;
  // agrupa a agenda por mês
  let mesAtual = '', agendaHTML = '';
  for (const ev of proximos) {
    const m = ev.data_inicio ? MES[+ev.data_inicio.slice(5, 7) - 1].replace(/^./, c => c.toUpperCase()) + ' de ' + ev.data_inicio.slice(0, 4) : 'Sem data definida';
    if (m !== mesAtual) { agendaHTML += (mesAtual ? '</div>' : '') + `<h3 style="margin:18px 0 8px">${m}</h3><div class="grid g2 stack-sm">`; mesAtual = m; }
    agendaHTML += cartao(ev, true);
  }
  if (mesAtual) agendaHTML += '</div>';
  el.innerHTML = `
    <div class="page-head"><h1>Eventos</h1><button class="btn sm" id="novo">${ic('plus')}Novo evento</button></div>
    ${S.eventos.length ? `
    <div class="tabs" id="abaEv"><button data-v="agenda" class="${estadoEv.aba === 'agenda' ? 'on' : ''}">Agenda (${proximos.length})</button><button data-v="anteriores" class="${estadoEv.aba === 'anteriores' ? 'on' : ''}">Anteriores (${anteriores.length})</button></div>
    ${estadoEv.aba === 'agenda'
      ? (proximos.length ? agendaHTML : vazio('Nenhum evento marcado.<br>Cadastre o próximo para montar a mala e acompanhar as vendas.', 'calendar', `<button class="btn" id="novo2">${ic('plus')}Cadastrar evento</button>`))
      : (anteriores.length ? `<div class="grid g2 stack-sm">${anteriores.sort((a, b) => String(b.data_inicio || '').localeCompare(String(a.data_inicio || ''))).map(ev => cartao(ev, false)).join('')}</div>` : vazio('Nenhum evento anterior ainda.', 'calendar'))}`
      : vazio('Nenhum evento cadastrado ainda.<br>Cadastre o próximo artist alley pra montar a mala e usar o caixa rápido ✨', 'calendar', `<button class="btn" id="novo2">${ic('plus')}Cadastrar evento</button>`)}`;
  const ab = $('#abaEv', el); if (ab) ab.onclick = e => { const b = e.target.closest('[data-v]'); if (b) { estadoEv.aba = b.dataset.v; window.rotear(); } };
  el.querySelectorAll('[data-ics]').forEach(b => b.onclick = e => { e.preventDefault(); baixarICS(S.eventos.find(x => x.id === b.dataset.ics)); });
  $('#novo', el).onclick = () => formEvento();
  const n2 = $('#novo2', el); if (n2) n2.onclick = () => formEvento();
}

/** Arquivo de calendário (.ics): abre direto na agenda do celular/computador. */
function baixarICS(ev) {
  const d = x => x.replace(/-/g, '');
  const fimD = new Date((ev.data_fim || ev.data_inicio) + 'T12:00'); fimD.setDate(fimD.getDate() + 1);
  const limpa = t => String(t || '').replace(/[\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yume//PT-BR', 'BEGIN:VEVENT', `UID:${ev.id}@yume`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${d(ev.data_inicio)}`, `DTEND;VALUE=DATE:${diaISO(fimD).replace(/-/g, '')}`, `SUMMARY:${limpa(ev.nome)}`, ev.lugar ? `LOCATION:${limpa(ev.lugar)}` : null,
    'BEGIN:VALARM', 'TRIGGER:-P2D', 'ACTION:DISPLAY', `DESCRIPTION:${limpa(ev.nome)} em 2 dias: montar a mala`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = (ev.nome || 'evento').replace(/[^\w\- ]+/g, '').trim() + '.ics';
  document.body.appendChild(a); a.click(); a.remove();
}

export async function renderDetalhe(el, id, vivo) {
  const ev = S.eventos.find(e => e.id === id);
  if (!ev) { el.innerHTML = vazio('Evento não encontrado.', 'search', `<a class="btn" href="#/eventos">Voltar</a>`); return; }
  const L = localDoEvento(ev.id), A = atelie();
  const vendas = await vendasPeriodo(new Date('2000-01-01'), new Date('2100-01-01'), x => x.eq('evento_id', ev.id));
  if (!vivo()) return;

  const itens = vendas.flatMap(v => v.venda_itens);
  const fat = vendas.reduce((s, v) => s + Number(v.total), 0);
  const custoProd = itens.reduce((s, i) => s + i.quantidade * Number(i.custo_unit), 0);
  const despEv = await q(sb.from('despesas').select('*').eq('evento_id', ev.id));
  if (!vivo()) return;
  const totDesp = despEv.reduce((s, d) => s + Number(d.valor), 0);
  const lucro = fat - custoProd - Number(ev.custo_mesa || 0) - totDesp;
  const un = itens.reduce((s, i) => s + i.quantidade, 0);
  const mala = L ? S.estoque.filter(e => e.local_id === L.id && e.quantidade > 0) : [];
  const unMala = mala.reduce((s, e) => s + e.quantidade, 0);
  const porP = {}; itens.forEach(i => { const r = porP[i.produto_id] ||= { q: 0, v: 0 }; r.q += i.quantidade; r.v += i.quantidade * i.preco_unit; });
  const top = Object.entries(porP).sort((a, b) => b[1].q - a[1].q).slice(0, 10);
  const porPag = {}; vendas.forEach(v => porPag[v.forma_pagamento] = (porPag[v.forma_pagamento] || 0) + Number(v.total));
  const porDia = {}; vendas.forEach(v => { const d = new Date(v.data).toLocaleDateString('pt-BR'); porDia[d] = (porDia[d] || 0) + Number(v.total); });

  // comparação com outros eventos fechados
  let comp = '';
  const outros = S.eventos.filter(e => e.id !== ev.id && e.status === 'fechado');
  if (outros.length) {
    const vs = await q(sb.from('vendas').select('evento_id,total').in('evento_id', outros.map(o => o.id)));
    if (!vivo()) return;
    const f = {}; vs.forEach(v => f[v.evento_id] = (f[v.evento_id] || 0) + Number(v.total));
    const lista = [{ e: ev, v: fat }, ...outros.map(o => ({ e: o, v: f[o.id] || 0 }))].sort((a, b) => b.v - a.v);
    const mx = Math.max(1, ...lista.map(x => x.v));
    comp = `<div class="card" style="margin-top:14px"><h3>Comparando com outros eventos</h3>${lista.slice(0, 8).map(x => `<div style="margin:8px 0"><div class="row between small"><b>${esc(x.e.nome)}${x.e.id === ev.id ? ' (este)' : ''}</b><span>${money(x.v)}</span></div><div class="bar-h"><span style="width:${x.v / mx * 100}%;${x.e.id === ev.id ? 'background:var(--oliva)' : ''}"></span></div></div>`).join('')}</div>`;
  }

  el.innerHTML = `
    <div class="page-head"><a class="btn ghost sm" href="#/eventos">${ic('back')}Eventos</a>
      <div class="row"><button class="btn ghost sm" id="zapR">${ic('share')}Resumo</button><button class="btn ghost sm" id="ed">${ic('edit')}Editar</button></div></div>
    <div class="row between"><div><h1>${esc(ev.nome)}</h1><div class="muted small">${ev.data_inicio ? dataBR(ev.data_inicio + 'T12:00') : ''}${ev.lugar ? ' · ' + esc(ev.lugar) : ''}</div></div>
      <span class="badge ${ev.status === 'aberto' ? '' : ev.status === 'fechado' ? 'nevoa' : 'manteiga'}">${statusNome[ev.status]}</span></div>

    ${ev.status !== 'fechado' ? `
    <div class="card" style="margin-top:14px">
      <div class="row" style="gap:8px;margin-bottom:6px"><span class="badge ${ev.status === 'planejado' ? 'oliva' : 'nevoa'}">1. Antes</span><span class="badge ${ev.status === 'aberto' ? 'oliva' : 'nevoa'}">2. Durante</span><span class="badge nevoa">3. Depois</span></div>
      <div class="grid g3">
        <button class="btn sec" id="mala">${ic('package')}Montar a mala</button>
        <div class="row" style="gap:8px;flex-wrap:nowrap"><a class="btn grow" href="#/caixa/${L?.id}">${ic('cart')}Abrir caixa rápido</a><button class="btn sec" id="qrEv" title="Vender com QR" style="flex:none">${ic('qr')}</button></div>
        <button class="btn sec" id="fechar">${ic('check')}Fechar evento</button>
      </div>
      <p class="small muted" style="margin:10px 0 0">Na mala: <b>${num(unMala)}</b> unidade(s) de ${mala.length} produto(s).</p>
    </div>` : ''}

    <div class="grid g4" style="margin-top:14px">
      <div class="stat verde"><div class="lbl">Faturamento</div><div class="num">${money(fat)}</div><div class="small">${vendas.length} vendas · ${un} itens</div></div>
      <div class="stat ${lucro >= 0 ? '' : 'destaque'}"><div class="lbl">Lucro</div><div class="num">${money(lucro)}</div><div class="small">menos produtos, mesa e despesas</div></div>
      <div class="stat"><div class="lbl">Mesa + despesas</div><div class="num">${money(Number(ev.custo_mesa || 0) + totDesp)}</div><div class="small">mesa ${money(ev.custo_mesa)}${totDesp ? ` · despesas ${money(totDesp)}` : ''}</div></div>
      <div class="stat"><div class="lbl">Ticket médio</div><div class="num">${money(vendas.length ? fat / vendas.length : 0)}</div></div>
    </div>

    <div class="grid g2 stack-sm" style="margin-top:14px;align-items:start">
      <div class="card"><h3>Mais vendidos</h3>${top.length ? `<div class="list">${top.map(([pid, r]) => { const p = prod(pid); return `<div class="li"><div class="thumb">${p?.foto_url ? `<img src="${esc(p.foto_url)}">` : ic('image')}</div><div class="grow"><b>${esc(p?.nome || '—')}</b><div class="small muted">${money(r.v)}</div></div><b>${r.q}</b></div>`; }).join('')}</div>` : '<p class="muted small">Ainda sem vendas.</p>'}</div>
      <div class="stack">
        <div class="card"><h3>Por forma de pagamento</h3>${Object.keys(porPag).length ? Object.entries(porPag).map(([k, v]) => `<div class="li"><span class="grow">${pagNome[k] || k}</span><b>${money(v)}</b></div>`).join('') : '<p class="muted small">—</p>'}</div>
        ${Object.keys(porDia).length > 1 ? `<div class="card"><h3>Por dia</h3>${Object.entries(porDia).map(([k, v]) => `<div class="li"><span class="grow">${k}</span><b>${money(v)}</b></div>`).join('')}</div>` : ''}
        ${mala.length ? `<div class="card"><h3>Ainda na mala</h3>${mala.map(e => `<div class="li"><span class="grow">${esc(prod(e.produto_id)?.nome || '')}</span><b>${e.quantidade}</b></div>`).join('')}</div>` : ''}
      </div>
    </div>
    <div class="card" style="margin-top:14px"><div class="row between"><h3>Despesas do evento</h3><button class="btn sm sec" id="addDesp">${ic('plus')}Lançar despesa</button></div>
      ${despEv.length ? `<div class="list">${despEv.map(d => `<div class="li" data-desp="${d.id}" style="cursor:pointer"><div class="grow"><b>${esc(d.descricao || CATEGORIAS_DESPESA[d.categoria] || '')}</b><div class="small muted">${CATEGORIAS_DESPESA[d.categoria] || ''}${d.criado_por ? ' · ' + esc(d.criado_por) : ''}</div></div><b>${money(d.valor)}</b></div>`).join('')}</div>`
      : '<p class="small muted" style="margin-bottom:0">Transporte, hospedagem, alimentação, displays… entram no lucro do evento.</p>'}</div>
    ${comp}
    ${ev.observacoes ? `<div class="card" style="margin-top:14px"><h3>Observações</h3><p style="white-space:pre-wrap;margin:6px 0 0">${esc(ev.observacoes)}</p></div>` : ''}
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn ghost sm" id="del" style="color:var(--erro)">${ic('trash')}Excluir evento</button></div>`;

  $('#ed', el).onclick = () => formEvento(ev);
  const qe = $('#qrEv', el); if (qe && L) qe.onclick = async () => (await import('./pg-caixa.js')).venderComQR(L.id);
  $('#zapR', el).onclick = () => mostrarResumo(ev.nome + (ev.data_inicio ? ' · ' + dataBR(ev.data_inicio + 'T12:00') : ''), vendas, [
    'Mesa + despesas: ' + money(Number(ev.custo_mesa || 0) + totDesp), '✅ Lucro do evento: *' + money(lucro) + '*', unMala ? '🎒 Ainda na mala: ' + unMala + ' un.' : null]);
  $('#addDesp', el).onclick = () => editarDespesa(null, () => window.rotear(), ev.id);
  el.querySelectorAll('[data-desp]').forEach(li => li.onclick = () => editarDespesa(despEv.find(d => d.id === li.dataset.desp), () => window.rotear()));
  const mb = $('#mala', el); if (mb) mb.onclick = async () => {
    const abrir = async (itens = {}) => {
      if (ev.status === 'planejado') { await q(sb.from('eventos').update({ status: 'aberto' }).eq('id', ev.id)); ev.status = 'aberto'; }
      abrirTransferencia(A?.id, L.id, itens);
    };
    const sug = await sugestaoMala(ev.id);
    if (!sug.eventos || !sug.unidades) return abrir();
    modal(`<div class="mh"><h2>Sugestão para a mala</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
      <p class="muted" style="margin-top:0">Com base no que vendeu nos últimos <b>${sug.eventos}</b> evento(s), com 25% de folga: <b>${num(sug.unidades)}</b> unidade(s) de ${Object.keys(sug.itens).length} produto(s).</p>
      <div class="list" style="max-height:260px;overflow:auto">${Object.entries(sug.itens).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<div class="li"><span class="grow">${esc(prod(id)?.nome || '')}</span><b>${n}</b></div>`).join('')}</div>
      ${sug.faltando.length ? `<p class="small" style="margin-top:10px">⚠️ Não tem o suficiente no estoque: ${sug.faltando.slice(0, 6).map(f => `${esc(f.p.nome)} (faltam ${f.faltam})`).join(', ')}${sug.faltando.length > 6 ? '…' : ''}. Veja <a href="#/produzir">O que produzir</a>.</p>` : ''}
      <p class="small muted">Na próxima tela dá para mudar as quantidades antes de confirmar.</p>
      <div class="grid g2"><button class="btn" id="usar">${ic('check')}Usar a sugestão</button><button class="btn sec" id="zero">Montar do zero</button></div>`, {
      onMount: (m, close) => {
        $('#usar', m).onclick = () => { close(); abrir(sug.itens); };
        $('#zero', m).onclick = () => { close(); abrir(); };
      },
    });
  };
  const cx = el.querySelector(`a[href="#/caixa/${L?.id}"]`);
  if (cx && ev.status === 'planejado') cx.addEventListener('click', () => { q(sb.from('eventos').update({ status: 'aberto' }).eq('id', ev.id)); ev.status = 'aberto'; });
  const fb = $('#fechar', el); if (fb) fb.onclick = async () => {
    if (!(await confirmar(`Fechar o evento? Tudo que sobrou na mala (<b>${unMala} un.</b>) volta para o <b>${esc(A?.nome || 'estoque principal')}</b>.`, { ok: 'Fechar evento' }))) return;
    try {
      await q(sb.rpc('fechar_evento', { p_evento: ev.id, p_destino: A.id }));
      await carregarTudo(); toast('Evento fechado! Bom trabalho ✨'); window.rotear();
    } catch (e) { toast(e.message, true); }
  };
  $('#del', el).onclick = async () => {
    if (vendas.length) { toast('Esse evento tem vendas registradas. Exclua as vendas primeiro (em Vendas).', true); return; }
    if (unMala) { toast('Ainda tem itens na mala. Feche o evento primeiro para devolvê-los.', true); return; }
    if (!(await confirmar(`Excluir o evento <b>${esc(ev.nome)}</b>?`, { ok: 'Excluir', perigo: true }))) return;
    try { await q(sb.from('eventos').delete().eq('id', ev.id)); await carregarTudo(); toast('Evento excluído'); location.hash = '#/eventos'; }
    catch (e) { toast(/foreign key|violates/i.test(e.message) ? 'Esse evento já teve movimentação de estoque e fica guardado no histórico.' : e.message, true); }
  };
}
