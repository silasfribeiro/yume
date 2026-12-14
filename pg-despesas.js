// Despesas (material, embalagem, frete, transporte...) e o lucro real do período.
import { sb, S, q, vendasPeriodo, confNum, box, custosDoBox } from './db.js';
import { ic, esc, money, toast, modal, confirmar, vazio, parseNum, diaISO, baixarArquivo, csv, loading, $ } from './ui.js';
import { periodo, seletorPeriodo } from './pg-vendas.js';

export const CATEGORIAS_DESPESA = {
  material: 'Material / produção', embalagem: 'Embalagem', impressao: 'Impressão / gráfica', envio: 'Frete / envio',
  transporte: 'Transporte', estadia: 'Hospedagem / alimentação', taxas: 'Taxas (maquininha, site)', divulgacao: 'Divulgação',
  equipamento: 'Equipamento', outro: 'Outro',
};

const dataDe = (d) => d.data || (d.criado_em || '').slice(0, 10);

/** Despesas com data dentro de [ini, fim). */
export async function despesasPeriodo(ini, fim) {
  const a = diaISO(ini), b = diaISO(fim);
  return (await q(sb.from('despesas').select('*'))).filter(d => { const x = dataDe(d); return x >= a && x < b; })
    .sort((x, y) => dataDe(y).localeCompare(dataDe(x)));
}

/** Lucro de verdade: vendas − custo dos produtos − despesas − mesas de evento − custos do Box. */
export async function lucroReal(ini, fim, vendas = null) {
  vendas = vendas || await vendasPeriodo(ini, fim);
  const desp = await despesasPeriodo(ini, fim);
  const fat = vendas.reduce((s, v) => s + Number(v.total), 0);
  const custoProd = vendas.flatMap(v => v.venda_itens).reduce((s, i) => s + i.quantidade * Number(i.custo_unit), 0);
  const totDesp = desp.reduce((s, d) => s + Number(d.valor), 0);
  const a = diaISO(ini), b = diaISO(fim);
  const mesas = S.eventos.filter(e => e.data_inicio && e.data_inicio >= a && e.data_inicio < b).reduce((s, e) => s + Number(e.custo_mesa || 0), 0);
  // cada Box: aluguel por mês do calendário que o período toca (só os em funcionamento) + comissão sobre o que vendeu
  const ult = new Date(fim - 1);
  const meses = (ult.getFullYear() - ini.getFullYear()) * 12 + (ult.getMonth() - ini.getMonth()) + 1;
  const custoBox = S.locais.filter(l => l.tipo === 'box').reduce((s, B) => {
    const c = custosDoBox(B);
    const fatB = vendas.filter(v => v.local_id === B.id).reduce((t, v) => t + Number(v.total), 0);
    return s + (B.ativo !== false ? c.aluguel * Math.max(1, meses) : 0) + fatB * c.comissao / 100;
  }, 0);
  return { fat, custoProd, despesas: totDesp, mesas, custoBox, lucro: fat - custoProd - totDesp - mesas - custoBox, lista: desp };
}

const estado = { per: 'mes', ini: diaISO(new Date(Date.now() - 29 * 864e5)), fim: diaISO(), cat: '' };

export async function render(el, _, vivo) {
  el.innerHTML = `
    <div class="page-head"><div><a class="btn ghost sm" href="#/vendas">${ic('back')}Vendas</a><h1>Despesas e lucro</h1></div>
      <div class="row"><button class="btn sec sm" id="exp">${ic('download')}CSV</button><button class="btn sm" id="nova">${ic('plus')}Nova despesa</button></div></div>
    <div id="per"></div>
    <div id="res">${loading()}</div>`;
  let r = null;

  const carregar = async () => {
    const [ini, fim] = periodo(estado.per, estado.ini, estado.fim);
    r = await lucroReal(ini, fim);
    if (!vivo()) return;
    desenhar();
  };

  const desenhar = () => {
    const porCat = {};
    r.lista.forEach(d => porCat[d.categoria] = (porCat[d.categoria] || 0) + Number(d.valor));
    const lista = estado.cat ? r.lista.filter(d => d.categoria === estado.cat) : r.lista;
    $('#res', el).innerHTML = `
      <div class="grid g4">
        <div class="stat verde"><div class="lbl">Vendas</div><div class="num">${money(r.fat)}</div></div>
        <div class="stat"><div class="lbl">Custo dos produtos</div><div class="num">${money(r.custoProd)}</div></div>
        <div class="stat"><div class="lbl">Despesas + mesas + Box</div><div class="num">${money(r.despesas + r.mesas + r.custoBox)}</div>
          <div class="small">${[r.despesas && `despesas ${money(r.despesas)}`, r.mesas && `mesas ${money(r.mesas)}`, r.custoBox && `Box ${money(r.custoBox)}`].filter(Boolean).join(' · ') || '—'}</div></div>
        <div class="stat ${r.lucro >= 0 ? 'verde' : 'destaque'}"><div class="lbl">Lucro real</div><div class="num">${money(r.lucro)}</div>
          <div class="small">${r.fat ? Math.round(r.lucro / r.fat * 100) + '% das vendas' : ''}</div></div>
      </div>
      ${Object.keys(porCat).length ? `<div class="chips" style="margin:14px 0;flex-wrap:wrap"><button class="chip ${estado.cat ? '' : 'on'}" data-cat="">Todas</button>${Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) =>
        `<button class="chip ${estado.cat === k ? 'on' : ''}" data-cat="${k}">${CATEGORIAS_DESPESA[k] || k}: ${money(v)}</button>`).join('')}</div>` : ''}
      <div class="card" style="margin-top:12px">
        ${lista.length ? `<div class="list">${lista.map(d => `<div class="li" data-d="${d.id}" style="cursor:pointer">
          <div class="grow"><b>${esc(d.descricao || CATEGORIAS_DESPESA[d.categoria])}</b>
          <div class="small muted">${dataDe(d).split('-').reverse().join('/')} · ${CATEGORIAS_DESPESA[d.categoria] || d.categoria}${d.evento_id ? ` · ${esc(S.eventos.find(e => e.id === d.evento_id)?.nome || 'evento')}` : ''}${d.criado_por ? ` · ${esc(d.criado_por)}` : ''}</div></div>
          <b>${money(d.valor)}</b></div>`).join('')}</div>`
        : vazio('Nenhuma despesa nesse período.<br><span class="small">Lance material, embalagem, frete, transporte… para ver o lucro de verdade.</span>', 'wallet')}
      </div>`;
    $('#res', el).querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { estado.cat = b.dataset.cat; desenhar(); });
    $('#res', el).querySelectorAll('[data-d]').forEach(li => li.onclick = () => editarDespesa(r.lista.find(d => d.id === li.dataset.d), carregar));
  };

  const sp = seletorPeriodo(estado, carregar);
  $('#per', el).innerHTML = sp.html; sp.bind($('#per', el));
  $('#nova', el).onclick = () => editarDespesa(null, carregar);
  $('#exp', el).onclick = () => {
    const linhas = [['Data', 'Descrição', 'Categoria', 'Evento', 'Valor', 'Lançada por']];
    r.lista.forEach(d => linhas.push([dataDe(d).split('-').reverse().join('/'), d.descricao, CATEGORIAS_DESPESA[d.categoria] || d.categoria,
      S.eventos.find(e => e.id === d.evento_id)?.nome || '', String(d.valor).replace('.', ','), d.criado_por || '']));
    baixarArquivo(`despesas-yume-${diaISO()}.csv`, csv(linhas));
  };
  await carregar();
}

/** Formulário de despesa (também usado na tela do evento, com o evento já escolhido). */
export function editarDespesa(item, depois = () => {}, eventoId = null) {
  const d = item || { data: diaISO(), categoria: 'material', evento_id: eventoId };
  const eventos = S.eventos.filter(e => e.status !== 'fechado' || e.id === d.evento_id).slice(0, 30);
  modal(`<div class="mh"><h2>${item ? 'Editar despesa' : 'Nova despesa'}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fd">
      <div class="grid g2">
        <div class="field"><label class="f">Valor (R$)</label><input class="in" name="valor" inputmode="decimal" required placeholder="0,00" value="${item ? String(d.valor).replace('.', ',') : ''}"></div>
        <div class="field"><label class="f">Data</label><input class="in" name="data" type="date" required value="${dataDe(d)}"></div>
      </div>
      <label class="f">Categoria</label>
      <div class="chips field" id="dcat" style="flex-wrap:wrap">${Object.entries(CATEGORIAS_DESPESA).map(([k, n]) => `<button type="button" class="chip ${d.categoria === k ? 'on' : ''}" data-c="${k}">${n}</button>`).join('')}</div>
      <div class="field"><label class="f">Descrição (opcional)</label><input class="in" name="descricao" placeholder="Ex.: papel adesivo A4, 100 folhas" value="${esc(d.descricao || '')}"></div>
      <div class="field"><label class="f">Ligada a um evento? (opcional)</label><select class="in" name="evento_id"><option value="">Não</option>${eventos.map(e => `<option value="${e.id}" ${d.evento_id === e.id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select></div>
      <button class="btn full">${ic('check')}Salvar</button>
      ${item ? `<button type="button" class="btn ghost sm full" id="del" style="color:var(--erro);margin-top:8px">${ic('trash')}Excluir despesa</button>` : ''}
    </form>`, {
    onMount: (m, close) => {
      let categoria = d.categoria;
      $('#dcat', m).onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; categoria = b.dataset.c; $('#dcat', m).querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === b)); };
      $('#fd', m).onsubmit = async e => {
        e.preventDefault();
        const f = new FormData(e.target);
        const reg = { valor: parseNum(f.get('valor')), data: f.get('data'), categoria, descricao: f.get('descricao').trim() || null, evento_id: f.get('evento_id') || null };
        if (!(reg.valor > 0)) { toast('Informe o valor', true); return; }
        try {
          if (item) await q(sb.from('despesas').update(reg).eq('id', item.id)); else await q(sb.from('despesas').insert(reg));
          close(); toast('Despesa salva'); depois();
        } catch (err) { toast(err.message, true); }
      };
      const del = $('#del', m);
      if (del) del.onclick = async () => {
        if (!(await confirmar('Excluir esta despesa?', { ok: 'Excluir', perigo: true }))) return;
        await q(sb.from('despesas').delete().eq('id', item.id)); close(); toast('Despesa excluída'); depois();
      };
    },
  });
}
