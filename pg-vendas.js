import { mostrarResumo } from './resumo.js';
import { sb, S, q, loc, prod, cat, vendasPeriodo, canalNome, pagNome, recarregarEstoque, locaisFixos } from './db.js';
import { ic, esc, money, num, toast, modal, confirmar, vazio, dataHoraBR, diaISO, baixarArquivo, csv, loading, $, cabecalho } from './ui.js';

export function periodo(chave, ini, fim) {
  const h = new Date(); h.setHours(0, 0, 0, 0);
  const amanha = new Date(h); amanha.setDate(h.getDate() + 1);
  switch (chave) {
    case 'hoje': return [h, amanha];
    case '7d': { const a = new Date(h); a.setDate(h.getDate() - 6); return [a, amanha]; }
    case '30d': { const a = new Date(h); a.setDate(h.getDate() - 29); return [a, amanha]; }
    case 'mes': return [new Date(h.getFullYear(), h.getMonth(), 1), amanha];
    case 'mespassado': return [new Date(h.getFullYear(), h.getMonth() - 1, 1), new Date(h.getFullYear(), h.getMonth(), 1)];
    case 'ano': return [new Date(h.getFullYear(), 0, 1), amanha];
    case 'custom': { const a = new Date(ini + 'T00:00'); const b = new Date(fim + 'T00:00'); b.setDate(b.getDate() + 1); return [a, b]; }
  }
  return [new Date(h.getFullYear(), h.getMonth(), 1), amanha];
}
export const periodoNomes = { hoje: 'Hoje', '7d': '7 dias', '30d': '30 dias', mes: 'Este mês', mespassado: 'Mês passado', ano: 'Este ano', custom: 'Escolher datas' };

export function seletorPeriodo(estado, onChange) {
  const html = `<div class="row field" style="align-items:flex-end">
    <div><label class="f">Período</label><select class="in" data-per style="min-width:150px">${Object.entries(periodoNomes).map(([k, n]) => `<option value="${k}" ${estado.per === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div data-custom class="row ${estado.per === 'custom' ? '' : 'hidden'}">
      <div><label class="f">De</label><input class="in" type="date" data-ini value="${estado.ini}"></div>
      <div><label class="f">Até</label><input class="in" type="date" data-fim value="${estado.fim}"></div>
    </div></div>`;
  const bind = (root) => {
    const s = root.querySelector('[data-per]'), c = root.querySelector('[data-custom]');
    s.onchange = () => { estado.per = s.value; c.classList.toggle('hidden', s.value !== 'custom'); onChange(); };
    root.querySelector('[data-ini]').onchange = e => { estado.ini = e.target.value; onChange(); };
    root.querySelector('[data-fim]').onchange = e => { estado.fim = e.target.value; onChange(); };
  };
  return { html, bind };
}

const estado = { per: 'mes', ini: diaISO(new Date(Date.now() - 6 * 864e5)), fim: diaISO(), canal: '', pag: '' };

/** Vender lendo QR: escolhe o local (evento em andamento primeiro) e já abre a câmera. */
export async function venderComQRAqui() {
  const { venderComQR } = await import('./pg-caixa.js');
  // eventos: em andamento, acontecendo hoje ou com a mala já montada
  const hoje = diaISO();
  const naMala = l => S.estoque.some(x => x.local_id === l.id && x.quantidade > 0);
  const evs = S.eventos.filter(e => e.status !== 'fechado').map(e => ({ e, l: S.locais.find(l => l.evento_id === e.id) })).filter(x => x.l)
    .filter(({ e, l }) => e.status === 'aberto' || naMala(l) || (e.data_inicio && e.data_inicio <= hoje && (e.data_fim || e.data_inicio) >= hoje))
    .sort((a, b) => (b.e.status === 'aberto') - (a.e.status === 'aberto') || String(a.e.data_inicio || '').localeCompare(String(b.e.data_inicio || '')));
  const fixos = S.locais.filter(l => l.ativo !== false && l.tipo !== 'evento');
  const ls = [...evs.map(x => x.l), ...fixos];
  const ir = async (lid) => {
    const ev = evs.find(x => x.l.id === lid)?.e;
    if (ev && ev.status === 'planejado') { await q(sb.from('eventos').update({ status: 'aberto' }).eq('id', ev.id)); ev.status = 'aberto'; }
    venderComQR(lid);
  };
  if (ls.length === 1) return ir(ls[0].id);
  const etiqueta = l => { const x = evs.find(v => v.l.id === l.id); if (!x) return ''; return x.e.status === 'aberto' ? '<span class="badge">em andamento</span>' : x.e.data_inicio === hoje ? '<span class="badge">hoje</span>' : '<span class="badge manteiga">mala pronta</span>'; };
  const nome = l => { const x = evs.find(v => v.l.id === l.id); return x ? x.e.nome : l.nome; };
  modal(`<div class="mh"><h2>Vender com QR: de onde saem os produtos?</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <div class="list">${ls.map(l => `<button type="button" class="li" data-l="${l.id}" style="width:100%;text-align:left;background:none;border:0;cursor:pointer">${ic(l.tipo === 'box' ? 'store' : l.tipo === 'evento' ? 'calendar' : 'home')}<b class="grow">${esc(nome(l))}</b>${etiqueta(l)}${ic('qr')}</button>`).join('')}</div>
    ${evs.length ? '' : '<p class="small muted" style="margin:12px 0 0">Vai vender num evento? Ele aparece aqui no dia do evento ou depois de montar a mala (Eventos › o evento › Montar a mala).</p>'}`, {
    onMount: (m, close) => m.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { close(); ir(b.dataset.l); })
  });
}

/** Abas da área de Vendas (iguais nas três telas). */
export function abasVendas(ativa) {
  const abas = [['', 'Vendas'], ['encomendas', 'Encomendas'], ['despesas', 'Despesas e lucro']];
  return `<div class="tabs">${abas.map(([k, n]) => `<button type="button" class="${k === ativa ? 'on' : ''}" onclick="location.hash='#/${k || 'vendas'}'">${n}</button>`).join('')}</div>`;
}

export function escolherLocalVenda() {
  const ls = S.locais.filter(l => l.ativo !== false);
  modal(`<div class="mh"><h2>Nova venda: onde?</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <div class="list">${ls.map(l => `<a class="li" href="#/caixa/${l.id}" data-close style="text-decoration:none">${ic(l.tipo === 'box' ? 'store' : l.tipo === 'evento' ? 'calendar' : 'home')}<b class="grow">${esc(l.nome)}</b>${ic('cart')}</a>`).join('')}</div>`);
}

export async function render(el, _, vivo) {
  el.innerHTML = `
    ${cabecalho({ titulo: 'Vendas', sub: 'Faturamento e lucro', principal: { id: 'nova', icone: 'plus', texto: 'Nova venda' },
      mais: [{ id: 'qrV', icone: 'qr', texto: 'Vender com QR' }, { id: 'zapR', icone: 'share', texto: 'Resumo para WhatsApp' }, { id: 'exp', icone: 'download', texto: 'Baixar planilha (CSV)' }] })}
    ${abasVendas('')}
    <div class="row filtros-linha" style="align-items:flex-end;gap:10px">
      <div id="per"></div>
      <select class="in" id="fcanal" style="max-width:200px"><option value="">Canal</option>${Object.entries(canalNome).map(([k, n]) => `<option value="${k}" ${estado.canal === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <select class="in" id="fpag" style="max-width:200px"><option value="">Pagamento</option>${Object.entries(pagNome).map(([k, n]) => `<option value="${k}" ${estado.pag === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    </div>
    <div id="res">${loading()}</div>`;
  let vendas = [];

  const carregar = async () => {
    $('#res', el).innerHTML = loading();
    const [a, b] = periodo(estado.per, estado.ini, estado.fim);
    vendas = await vendasPeriodo(a, b, x => {
      if (estado.canal) x = x.eq('canal', estado.canal);
      if (estado.pag) x = x.eq('forma_pagamento', estado.pag);
      return x;
    });
    if (!vivo()) return;
    desenhar();
  };

  const desenhar = () => {
    const total = vendas.reduce((s, v) => s + Number(v.total), 0);
    const itens = vendas.flatMap(v => v.venda_itens);
    const un = itens.reduce((s, i) => s + i.quantidade, 0);
    const custo = itens.reduce((s, i) => s + i.quantidade * Number(i.custo_unit), 0);
    const porPag = {};
    vendas.forEach(v => porPag[v.forma_pagamento] = (porPag[v.forma_pagamento] || 0) + Number(v.total));
    $('#res', el).innerHTML = `
      <div class="grid g4">
        <div class="stat verde"><div class="lbl">Faturamento</div><div class="num">${money(total)}</div></div>
        <div class="stat"><div class="lbl">Lucro bruto</div><div class="num">${money(total - custo)}</div></div>
        <div class="stat"><div class="lbl">Vendas · itens</div><div class="num">${vendas.length} · ${num(un)}</div></div>
        <div class="stat"><div class="lbl">Ticket médio</div><div class="num">${money(vendas.length ? total / vendas.length : 0)}</div></div>
      </div>
      ${Object.keys(porPag).length ? `<div class="row" style="margin:12px 0">${Object.entries(porPag).map(([k, v]) => `<span class="badge nevoa">${pagNome[k] || k}: ${money(v)}</span>`).join('')}</div>` : ''}
      <div class="card" style="margin-top:12px">
        ${vendas.length ? `<div class="list">${vendas.map(v => {
          const qtd = v.venda_itens.reduce((s, i) => s + i.quantidade, 0);
          return `<div class="li" data-v="${v.id}" style="cursor:pointer">
            <div class="grow"><div class="row" style="gap:6px"><b>${money(v.total)}</b><span class="badge ${v.canal === 'box' ? 'oliva' : v.canal === 'evento' ? '' : 'manteiga'}">${esc(loc(v.local_id)?.nome || canalNome[v.canal])}${v.canal === 'online' ? ' · online' : ''}</span>${v.origem === 'contagem' ? '<span class="badge nevoa">contagem</span>' : ''}</div>
            <div class="small muted">${dataHoraBR(v.data)} · ${qtd} item(ns) · ${pagNome[v.forma_pagamento] || v.forma_pagamento || ''}${v.criado_por ? ` · ${esc(v.criado_por)}` : ''}</div></div>${ic('receipt')}</div>`;
        }).join('')}</div>` : vazio('Nenhuma venda nesse período.', 'receipt')}
      </div>`;
    $('#res', el).querySelectorAll('[data-v]').forEach(li => li.onclick = () => detalhe(vendas.find(v => v.id === li.dataset.v)));
  };

  const detalhe = (v) => {
    modal(`<div class="mh"><h2>Venda</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
      <p class="muted" style="margin-top:0">${dataHoraBR(v.data)} · ${esc(loc(v.local_id)?.nome || canalNome[v.canal])} · ${pagNome[v.forma_pagamento] || ''}${v.criado_por ? `<br>Registrada por <b>${esc(v.criado_por)}</b>` : ''}</p>
      <table class="t"><thead><tr><th>Produto</th><th class="r">Qtd</th><th class="r">Preço</th><th class="r">Subtotal</th></tr></thead><tbody>
      ${v.venda_itens.map(i => `<tr><td>${esc(prod(i.produto_id)?.nome || '(produto excluído)')}</td><td class="r">${i.quantidade}</td><td class="r">${money(i.preco_unit)}</td><td class="r">${money(i.quantidade * i.preco_unit)}</td></tr>`).join('')}
      </tbody></table>
      ${Number(v.desconto_combo) ? `<p class="r" style="text-align:right">Combo${v.combos ? ` (${esc(v.combos)})` : ''}: −${money(v.desconto_combo)}</p>` : ''}
      ${Number(v.desconto) ? `<p class="r" style="text-align:right">Desconto: −${money(v.desconto)}</p>` : ''}
      <div class="row between" style="margin:12px 0"><span class="muted">Total</span><span class="num" style="font-size:1.4rem">${money(v.total)}</span></div>
      ${v.observacao ? `<p class="small">${esc(v.observacao)}</p>` : ''}
      <button class="btn ghost sm" id="del" style="color:var(--erro)">${ic('trash')}Excluir venda (devolve os itens ao estoque)</button>`, {
      onMount: (m, close) => {
        $('#del', m).onclick = async () => {
          if (!(await confirmar('Excluir esta venda? Os itens voltam para o estoque do local.', { ok: 'Excluir', perigo: true }))) return;
          try { await q(sb.from('vendas').delete().eq('id', v.id)); await recarregarEstoque(); close(); toast('Venda excluída'); carregar(); }
          catch (e) { toast(e.message, true); }
        };
      }
    });
  };

  const sp = seletorPeriodo(estado, carregar);
  $('#per', el).innerHTML = sp.html; sp.bind($('#per', el));
  $('#fcanal', el).onchange = e => { estado.canal = e.target.value; carregar(); };
  $('#fpag', el).onchange = e => { estado.pag = e.target.value; carregar(); };
  $('#nova', el).onclick = escolherLocalVenda;
  $('#qrV', el).onclick = venderComQRAqui;
  $('#zapR', el).onclick = () => {
    const [a, b] = periodo(estado.per, estado.ini, estado.fim);
    const fimInc = new Date(b - 1);
    const quando = a.toDateString() === fimInc.toDateString() ? a.toLocaleDateString('pt-BR') : a.toLocaleDateString('pt-BR') + ' a ' + fimInc.toLocaleDateString('pt-BR');
    mostrarResumo('Vendas · ' + (periodoNomes[estado.per] || '') + ' (' + quando + ')' + (estado.canal ? ' · ' + canalNome[estado.canal] : ''), vendas);
  };
  $('#exp', el).onclick = () => {
    const linhas = [['Data', 'Local', 'Canal', 'Pagamento', 'Produto', 'Categoria', 'Qtd', 'Preço unit.', 'Subtotal', 'Custo unit.', 'Desconto da venda', 'Total da venda', 'Origem', 'Registrada por']];
    vendas.forEach(v => v.venda_itens.forEach(i => {
      const p = prod(i.produto_id);
      linhas.push([dataHoraBR(v.data), loc(v.local_id)?.nome, canalNome[v.canal], pagNome[v.forma_pagamento], p?.nome, cat(p?.categoria_id)?.nome, i.quantidade,
        String(i.preco_unit).replace('.', ','), (i.quantidade * i.preco_unit).toFixed(2).replace('.', ','), String(i.custo_unit).replace('.', ','),
        String((Number(v.desconto) || 0) + (Number(v.desconto_combo) || 0)).replace('.', ','), String(v.total).replace('.', ','), v.origem, v.criado_por || '']);
    }));
    baixarArquivo(`vendas-yume-${diaISO()}.csv`, csv(linhas));
  };
  await carregar();
}
