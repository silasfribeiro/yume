// Banco de dados dentro do aparelho (IndexedDB), no lugar do Supabase.
//
// Responde com a mesma "cara" do cliente do Supabase (sb.from(...).select().eq()...,
// sb.rpc(...)), para as telas continuarem iguais. As regras que antes ficavam no
// banco (estoque calculado, venda completa, fechar evento, local do evento,
// exclusões em cascata) estão aqui.
//
// Cada linha guarda _m (quando mudou) e cada exclusão vira uma "lápide" (_del), para
// juntar os dados de dois aparelhos sem perder nada (ver merge()).

const DB_NAME = 'yume';
const TABELAS = ['categorias', 'colecoes', 'eventos', 'locais', 'produtos', 'vendas', 'venda_itens', 'movimentacoes', 'contagens', 'configuracoes', 'despesas', 'combos', 'lixeira', 'encomendas'];
// Sobe quando o formato dos dados muda. Um aparelho com app mais antigo não envia nada
// para o Drive se os dados de lá forem de uma versão mais nova (evita perder informação).
export const VERSAO_DADOS = 2;
const CHAVE = { configuracoes: 'chave' };
const UNICOS = { categorias: 'nome', colecoes: 'nome' };

const PADROES = {
  categorias: { cor: '#A6C969' },
  eventos: { custo_mesa: 0, status: 'planejado' },
  locais: { tipo: 'outro', evento_id: null, ativo: true },
  produtos: { preco: 0, custo: 0, estoque_minimo: 0, ativo: true },
  vendas: { canal: 'atelie', forma_pagamento: 'pix', desconto: 0, total: 0, origem: 'manual' },
  venda_itens: { preco_unit: 0, custo_unit: 0 },
  contagens: { itens_vendidos: 0, total: 0 },
  despesas: { valor: 0, categoria: 'material' },
  combos: { ativo: true, quantidade: 2, preco: 0, categoria_ids: [] },
  encomendas: { status: 'aberta', itens: [], sinal: 0 },
};

// Quem está usando o app (primeiro nome da conta Google), gravado em cada registro.
let autor = null;
export function definirAutor(nome) { autor = nome || null; }
export const autorAtual = () => autor;

let estado = vazio();
let ouvintes = [];

function vazio() {
  const t = {};
  for (const n of TABELAS) t[n] = {};
  return { t, del: {}, v: VERSAO_DADOS, criado_em: new Date().toISOString() };
}

const agora = () => Date.now();
const uuid = () => crypto.randomUUID();
const copia = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

// ---------------------------------------------------------------- IndexedDB
let _idb;
function idb() {
  if (_idb) return _idb;
  _idb = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('fotos');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return _idb;
}
async function idbGet(store, key) {
  const d = await idb();
  return new Promise((res, rej) => {
    const r = d.transaction(store).objectStore(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(store, key, val) {
  const d = await idb();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).put(val, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function idbKeys(store) {
  const d = await idb();
  return new Promise((res, rej) => {
    const r = d.transaction(store).objectStore(store).getAllKeys();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export const kvGet = (k) => idbGet('kv', k);
export const kvSet = (k, v) => idbPut('kv', k, v);

// Pede ao navegador para não apagar os dados (importante no iPhone).
export async function pedirArmazenamentoPersistente() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch (_) {}
  return false;
}

export async function abrir() {
  const s = await kvGet('estado');
  if (s && s.t) {
    for (const n of TABELAS) s.t[n] = s.t[n] || {};
    s.del = s.del || {};
    estado = s;
    limparLixeiraAntiga();
  }
  await carregarFotos();
  return temDados();
}

export const temDados = () => Object.keys(estado.t.produtos).length > 0 || Object.keys(estado.t.vendas).length > 0 || Object.keys(estado.t.locais).length > 0;

let salvando = null;
let pendenteSalvar = false;
function salvar() {
  pendenteSalvar = true;
  if (salvando) return salvando;
  salvando = (async () => {
    while (pendenteSalvar) {
      pendenteSalvar = false;
      await kvSet('estado', estado);
    }
    salvando = null;
  })();
  return salvando;
}

/** Avisado sempre que algo muda (a sincronização usa para enviar ao Drive). */
export function aoMudar(fn) { ouvintes.push(fn); }
function mudou() {
  salvar();
  for (const fn of ouvintes) try { fn(); } catch (e) { console.error(e); }
}

// ---------------------------------------------------------------- Linhas
const vivas = (t) => Object.values(estado.t[t]);

// Durante uma exclusão, guarda como cada linha estava antes (para a lixeira poder desfazer).
let lote = null;
function anotar(t, id) {
  if (!lote || t === 'lixeira') return;
  const k = t + '|' + id;
  if (!(k in lote)) lote[k] = { t, id, antes: estado.t[t][id] ? copia(estado.t[t][id]) : null };
}
function gravar(t, row) {
  anotar(t, row[CHAVE[t] || 'id']);
  row._m = agora();
  const id = row[CHAVE[t] || 'id'];
  estado.t[t][id] = row;
  if (estado.del[t]) delete estado.del[t][id];
}
function apagar(t, id) {
  anotar(t, id);
  delete estado.t[t][id];
  (estado.del[t] = estado.del[t] || {})[id] = agora();
}

class ErroBanco extends Error {}

function nomeDaVenda(r) {
  if (r.total == null) return '';
  return 'Venda de ' + Number(r.total).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) + ' em ' + new Date(r.data || r.criado_em).toLocaleDateString('pt-BR');
}

/** Desfaz uma exclusão guardada na lixeira. Só volta o que ninguém mexeu depois. */
export function restaurarDaLixeira(id) {
  const item = estado.t.lixeira[id];
  if (!item) throw new ErroBanco('Esse item não está mais na lixeira.');
  const u = UNICOS[item.tabela];
  const principal = item.linhas.find(x => x.t === item.tabela && x.antes && !estado.t[x.t][x.id]);
  if (u && principal && vivas(item.tabela).some(r => String(r[u]).toLowerCase() === String(principal.antes[u]).toLowerCase())) {
    throw new ErroBanco(`Já existe outro com o nome "${principal.antes[u]}". Renomeie ou exclua esse antes de restaurar.`);
  }
  for (const x of item.linhas) {
    if (!x.antes) continue;
    const atual = estado.t[x.t]?.[x.id];
    if (!atual) gravar(x.t, copia(x.antes));                       // foi apagado: volta
    else if ((atual._m ?? null) === x.depois) gravar(x.t, copia(x.antes)); // foi só ajustado e ninguém mexeu depois: volta como era
  }
  apagar('lixeira', id);
  mudou();
}
/** Tira da lixeira o que foi excluído há mais de 30 dias. */
export function limparLixeiraAntiga() {
  const limite = Date.now() - 30 * 864e5;
  let n = 0;
  for (const it of vivas('lixeira')) if (new Date(it.excluido_em).getTime() < limite) { apagar('lixeira', it.id); n++; }
  if (n) mudou();
}

function inserirLinha(t, dados) {
  const row = { ...(PADROES[t] || {}), ...copia(dados) };
  if (!CHAVE[t]) row.id = row.id || uuid();
  if (t !== 'configuracoes') row.criado_em = row.criado_em || new Date().toISOString();
  if (autor && !row.criado_por && t !== 'configuracoes') row.criado_por = autor;
  if (t === 'vendas') row.data = row.data || new Date().toISOString();
  if (t === 'produtos') row.foto_url = refDaFoto(row.foto_url);
  const u = UNICOS[t];
  if (u && vivas(t).some(r => String(r[u]).toLowerCase() === String(row[u]).toLowerCase() && r.id !== row.id)) {
    throw new ErroBanco(`duplicate key value (${u})`);
  }
  gravar(t, row);
  // Gatilho que existia no banco: cada evento ganha um local de estoque.
  if (t === 'eventos' && !vivas('locais').some(l => l.evento_id === row.id)) {
    gravar('locais', { id: uuid(), nome: 'Evento: ' + row.nome, tipo: 'evento', evento_id: row.id, ativo: true, criado_em: new Date().toISOString() });
  }
  return row;
}

function atualizarLinha(t, row, mud) {
  const novo = { ...row, ...copia(mud) };
  if (t === 'produtos' && 'foto_url' in mud) novo.foto_url = refDaFoto(novo.foto_url);
  if (autor && t !== 'configuracoes') novo.alterado_por = autor;
  const u = UNICOS[t];
  if (u && u in mud && vivas(t).some(r => r.id !== row.id && String(r[u]).toLowerCase() === String(novo[u]).toLowerCase())) {
    throw new ErroBanco(`duplicate key value (${u})`);
  }
  gravar(t, novo);
  if (t === 'eventos' && 'nome' in mud) {
    for (const l of vivas('locais').filter(l => l.evento_id === row.id)) gravar('locais', { ...l, nome: 'Evento: ' + novo.nome });
  }
  return novo;
}

// Exclusão com as mesmas regras de chave estrangeira do banco antigo.
function excluirLinha(t, row) {
  const id = row.id;
  const temMov = (localId) => vivas('movimentacoes').some(m => m.origem_id === localId || m.destino_id === localId);
  if (t === 'locais' && temMov(id)) throw new ErroBanco('violates foreign key constraint (movimentacoes)');
  if (t === 'eventos') {
    const locs = vivas('locais').filter(l => l.evento_id === id);
    if (locs.some(l => temMov(l.id))) throw new ErroBanco('violates foreign key constraint (movimentacoes)');
    for (const l of locs) excluirLinha('locais', l);
    for (const v of vivas('vendas').filter(v => v.evento_id === id)) gravar('vendas', { ...v, evento_id: null });
    for (const d of vivas('despesas').filter(d => d.evento_id === id)) gravar('despesas', { ...d, evento_id: null });
  }
  if (t === 'locais') {
    for (const c of vivas('contagens').filter(c => c.local_id === id)) apagar('contagens', c.id);
    for (const v of vivas('vendas').filter(v => v.local_id === id)) gravar('vendas', { ...v, local_id: null });
  }
  if (t === 'vendas') {
    for (const i of vivas('venda_itens').filter(i => i.venda_id === id)) apagar('venda_itens', i.id);
    for (const m of vivas('movimentacoes').filter(m => m.venda_id === id)) apagar('movimentacoes', m.id);
    for (const c of vivas('contagens').filter(c => c.venda_id === id)) gravar('contagens', { ...c, venda_id: null });
  }
  if (t === 'produtos') {
    for (const m of vivas('movimentacoes').filter(m => m.produto_id === id)) apagar('movimentacoes', m.id);
    for (const i of vivas('venda_itens').filter(i => i.produto_id === id)) gravar('venda_itens', { ...i, produto_id: null });
  }
  if (t === 'categorias') for (const p of vivas('produtos').filter(p => p.categoria_id === id)) gravar('produtos', { ...p, categoria_id: null });
  if (t === 'colecoes') for (const p of vivas('produtos').filter(p => p.colecao_id === id)) gravar('produtos', { ...p, colecao_id: null });
  apagar(t, row[CHAVE[t] || 'id']);
}

// ---------------------------------------------------------------- Estoque (antiga view estoque_atual)
function estoqueAtual() {
  const soma = new Map();
  const add = (p, l, q) => { const k = p + '|' + l; soma.set(k, (soma.get(k) || 0) + q); };
  for (const m of vivas('movimentacoes')) {
    if (m.destino_id) add(m.produto_id, m.destino_id, m.quantidade);
    if (m.origem_id) add(m.produto_id, m.origem_id, -m.quantidade);
  }
  return [...soma].map(([k, quantidade]) => { const [produto_id, local_id] = k.split('|'); return { produto_id, local_id, quantidade }; });
}

// ---------------------------------------------------------------- Consulta (imita o supabase-js)
function comparar(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'pt-BR');
}

class Consulta {
  constructor(t) {
    this.t = t; this.op = 'select'; this.filtros = []; this.ordens = []; this.lim = null; this.faixa = null;
    this.embeds = []; this.opts = {}; this.dados = null; this.retornar = false;
  }
  select(cols = '*', opts = {}) {
    if (this.op !== 'select') { this.retornar = true; return this; }
    this.opts = opts || {};
    for (const m of String(cols).matchAll(/(\w+)\(([^)]*)\)/g)) this.embeds.push(m[1]);
    return this;
  }
  insert(d) { this.op = 'insert'; this.dados = d; return this; }
  upsert(d) { this.op = 'upsert'; this.dados = d; return this; }
  update(d) { this.op = 'update'; this.dados = d; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.filtros.push(r => r[c] === v); return this; }
  neq(c, v) { this.filtros.push(r => r[c] !== v); return this; }
  in(c, vs) { const s = new Set(vs); this.filtros.push(r => s.has(r[c])); return this; }
  gte(c, v) { this.filtros.push(r => r[c] != null && r[c] >= v); return this; }
  gt(c, v) { this.filtros.push(r => r[c] != null && r[c] > v); return this; }
  lt(c, v) { this.filtros.push(r => r[c] != null && r[c] < v); return this; }
  lte(c, v) { this.filtros.push(r => r[c] != null && r[c] <= v); return this; }
  is(c, v) { this.filtros.push(r => (r[c] ?? null) === v); return this; }
  not(c, op, v) {
    if (op === 'is') this.filtros.push(r => (r[c] ?? null) !== v);
    else if (op === 'eq') this.filtros.push(r => r[c] !== v);
    return this;
  }
  order(c, { ascending = true, nullsFirst } = {}) { this.ordens.push({ c, asc: ascending, nullsFirst }); return this; }
  limit(n) { this.lim = n; return this; }
  range(a, b) { this.faixa = [a, b]; return this; }

  linhas() {
    let rs = this.t === 'estoque_atual' ? estoqueAtual() : vivas(this.t);
    for (const f of this.filtros) rs = rs.filter(f);
    return rs;
  }

  executar() {
    const t = this.t;
    if (this.op === 'insert' || this.op === 'upsert') {
      const lista = Array.isArray(this.dados) ? this.dados : [this.dados];
      const feitos = lista.map(d => {
        const k = CHAVE[t] || 'id';
        const existente = this.op === 'upsert' && d[k] != null ? estado.t[t][d[k]] : null;
        return existente ? atualizarLinha(t, existente, d) : inserirLinha(t, d);
      });
      mudou();
      return { data: this.retornar ? copia(feitos) : null, error: null };
    }
    if (this.op === 'update') {
      const feitos = this.linhas().map(r => atualizarLinha(t, r, this.dados));
      mudou();
      return { data: this.retornar ? copia(feitos) : null, error: null };
    }
    if (this.op === 'delete') {
      for (const r of this.linhas()) {
        if (t === 'lixeira') { excluirLinha(t, r); continue; }
        lote = {};
        try { excluirLinha(t, r); } catch (e) { lote = null; throw e; }
        const linhas = Object.values(lote).map(x => ({ ...x, depois: estado.t[x.t][x.id]?._m ?? null }));
        lote = null;
        inserirLinha('lixeira', { tabela: t, nome: r.nome || r.descricao || (r.cliente ? 'Encomenda de ' + r.cliente : '') || nomeDaVenda(r) || '', excluido_em: new Date().toISOString(), linhas });
      }
      mudou();
      return { data: null, error: null };
    }
    let rs = this.linhas();
    if (this.opts.head) return { data: null, count: rs.length, error: null };
    for (const o of [...this.ordens].reverse()) {
      rs = [...rs].sort((a, b) => {
        const va = a[o.c], vb = b[o.c];
        if ((va == null) !== (vb == null)) {
          const nullPrimeiro = o.nullsFirst ?? !o.asc;
          return (va == null ? -1 : 1) * (nullPrimeiro ? 1 : -1);
        }
        const r = comparar(va, vb);
        return o.asc ? r : -r;
      });
    }
    const total = rs.length;
    if (this.faixa) rs = rs.slice(this.faixa[0], this.faixa[1] + 1);
    if (this.lim != null) rs = rs.slice(0, this.lim);
    rs = copia(rs);
    for (const e of this.embeds) {
      if (t === 'vendas' && e === 'venda_itens') {
        const porVenda = new Map();
        for (const i of vivas('venda_itens')) (porVenda.get(i.venda_id) || porVenda.set(i.venda_id, []).get(i.venda_id)).push(i);
        for (const r of rs) r.venda_itens = copia(porVenda.get(r.id) || []);
      } else if (t === 'movimentacoes' && e === 'vendas') {
        for (const r of rs) r.vendas = r.venda_id ? copia(estado.t.vendas[r.venda_id] || null) : null;
      }
    }
    return { data: rs, count: this.opts.count ? total : undefined, error: null };
  }

  then(ok, falha) {
    let r;
    try { r = this.executar(); }
    catch (e) { r = { data: null, error: { message: e.message } }; }
    return Promise.resolve(r).then(ok, falha);
  }
}

// ---------------------------------------------------------------- Funções (antigas RPCs do banco)
const RPC = {
  // venda + itens + baixa de estoque, numa operação só
  registrar_venda({ p }) {
    const venda = inserirLinha('vendas', {
      data: p.data || new Date().toISOString(),
      local_id: p.local_id || null,
      canal: p.canal || 'atelie',
      evento_id: p.evento_id || null,
      forma_pagamento: p.forma_pagamento || 'pix',
      desconto: Number(p.desconto) || 0,
      desconto_combo: Number(p.desconto_combo) || 0,
      combos: p.combos || null,
      origem: p.origem || 'manual',
      observacao: p.observacao ?? null,
    });
    let total = 0;
    for (const it of p.itens || []) {
      const qtd = parseInt(it.quantidade, 10);
      if (!(qtd > 0)) continue;
      const prodRow = estado.t.produtos[it.produto_id];
      inserirLinha('venda_itens', { venda_id: venda.id, produto_id: it.produto_id, quantidade: qtd, preco_unit: Number(it.preco_unit) || 0, custo_unit: Number(prodRow?.custo) || 0 });
      inserirLinha('movimentacoes', { produto_id: it.produto_id, tipo: 'venda', quantidade: qtd, origem_id: venda.local_id, destino_id: null, venda_id: venda.id, observacao: null, criado_em: venda.data });
      total += qtd * (Number(it.preco_unit) || 0);
    }
    gravar('vendas', { ...estado.t.vendas[venda.id], total: Math.max(Math.round((total - (Number(p.desconto) || 0) - (Number(p.desconto_combo) || 0)) * 100) / 100, 0) });
    return venda.id;
  },
  registrar_movimentos({ p }) {
    let n = 0;
    for (const it of p.itens || []) {
      const qtd = parseInt(it.quantidade, 10);
      if (!(qtd > 0)) continue;
      inserirLinha('movimentacoes', { produto_id: it.produto_id, tipo: p.tipo, quantidade: qtd, origem_id: p.origem_id || null, destino_id: p.destino_id || null, venda_id: null, observacao: p.observacao ?? null });
      n++;
    }
    return n;
  },
  fechar_evento({ p_evento, p_destino }) {
    const local = vivas('locais').find(l => l.evento_id === p_evento);
    let n = 0;
    if (local) {
      for (const e of estoqueAtual().filter(e => e.local_id === local.id && e.quantidade > 0)) {
        inserirLinha('movimentacoes', { produto_id: e.produto_id, tipo: 'transferencia', quantidade: e.quantidade, origem_id: local.id, destino_id: p_destino, venda_id: null, observacao: 'Fechamento do evento' });
        n++;
      }
      gravar('locais', { ...local, ativo: false });
    }
    const ev = estado.t.eventos[p_evento];
    if (ev) gravar('eventos', { ...ev, status: 'fechado' });
    return n;
  },
};

export const sb = {
  from: (t) => new Consulta(t),
  rpc(nome, args) {
    return {
      then(ok, falha) {
        let r;
        try {
          if (!RPC[nome]) throw new Error(`Função ${nome} não existe mais nesta versão`);
          const data = RPC[nome](args || {});
          mudou();
          r = { data, error: null };
        } catch (e) { r = { data: null, error: { message: e.message } }; }
        return Promise.resolve(r).then(ok, falha);
      },
    };
  },
};

// ---------------------------------------------------------------- Dados iniciais (mesmos do schema.sql)
export function semear() {
  for (const [nome, cor] of [['Boton', '#A6C969'], ['Print', '#CADBB7'], ['Adesivo', '#FEE398'], ['Cartela de adesivos', '#FEE398'], ['Chaveiro', '#A6C969'], ['Ímã', '#CADBB7'],
    ['Marcador de página', '#FEE398'], ['Washi tape', '#A6C969'], ['Caneca', '#CADBB7'], ['Porta-copos', '#FEE398'], ['Outro', '#EFF2EE']]) {
    if (!vivas('categorias').some(c => c.nome === nome)) inserirLinha('categorias', { nome, cor });
  }
  if (!vivas('locais').some(l => l.tipo === 'atelie')) inserirLinha('locais', { nome: 'Estoque principal', tipo: 'atelie' });
  if (!vivas('locais').some(l => l.tipo === 'box')) inserirLinha('locais', { nome: 'Box Liberdade', tipo: 'box' });
  for (const [chave, valor] of [['box_aluguel', '0'], ['box_comissao_pct', '0'], ['encalhado_dias', '30']]) {
    if (!estado.t.configuracoes[chave]) inserirLinha('configuracoes', { chave, valor });
  }
  mudou();
}

// ---------------------------------------------------------------- Fotos
// As fotos ficam guardadas à parte (no aparelho e num arquivo próprio no Drive).
// No produto fica só a referência "foto:<id>"; na tela vira um endereço local.
const fotoUrl = new Map();   // ref -> blob: URL
const fotoRefPorUrl = new Map(); // blob: URL -> ref

async function carregarFotos() {
  for (const id of await idbKeys('fotos')) {
    const blob = await idbGet('fotos', id);
    if (blob) registrarFoto('foto:' + id, blob);
  }
}
function registrarFoto(ref, blob) {
  const antigo = fotoUrl.get(ref);
  if (antigo) { fotoRefPorUrl.delete(antigo); URL.revokeObjectURL(antigo); }
  const u = URL.createObjectURL(blob);
  fotoUrl.set(ref, u);
  fotoRefPorUrl.set(u, ref);
  return u;
}
/** Endereço para mostrar a foto (ou o próprio valor, se for um link antigo). */
export const fotoSrc = (ref) => (ref && ref.startsWith('foto:') ? fotoUrl.get(ref) || null : ref || null);
function refDaFoto(v) { return v ? fotoRefPorUrl.get(v) || v : null; }

/** Guarda uma foto nova e devolve o endereço para mostrar (vira referência ao salvar o produto). */
export async function guardarFoto(blob, id = uuid()) {
  await idbPut('fotos', id, blob);
  return registrarFoto('foto:' + id, blob);
}
export async function fotoBlob(id) { return idbGet('fotos', id); }
export async function idsDeFotos() { return idbKeys('fotos'); }
/** Fotos que algum produto usa (as outras não precisam ir para o Drive). */
export function fotosUsadas() {
  const daLixeira = vivas('lixeira').flatMap(it => it.linhas || []).filter(x => x.t === 'produtos' && x.antes).map(x => x.antes.foto_url);
  return new Set([...vivas('produtos').map(p => p.foto_url), ...daLixeira].filter(f => f && f.startsWith('foto:')).map(f => f.slice(5)));
}

// ---------------------------------------------------------------- Exportar, substituir e juntar
export const listaLixeira = () => copia(vivas('lixeira'));
export function exportar() { return copia(estado); }

/** Backup legível (mesmo formato do backup antigo, sem os campos internos). */
export function exportarBackup() {
  const out = { gerado_em: new Date().toISOString(), formato: 'yume-local-1' };
  for (const n of TABELAS) out[n] = vivas(n).map(r => { const { _m, ...resto } = r; return resto; });
  return out;
}

/** Troca tudo pelos dados de um backup (formato antigo do Supabase ou o novo). */
export async function substituirPorBackup(b) {
  const novo = vazio();
  const m = agora();
  for (const n of TABELAS) {
    for (const r of b[n] || []) {
      const row = { ...r, _m: m };
      novo.t[n][row[CHAVE[n] || 'id']] = row;
    }
    // O que existia e não está no backup vira exclusão, para valer também nos outros aparelhos.
    novo.del[n] = { ...(estado.del[n] || {}) };
    for (const id of Object.keys(estado.t[n])) if (!novo.t[n][id]) novo.del[n][id] = m;
  }
  estado = novo;
  await salvar();
  mudou();
}

export async function substituirEstado(e) {
  estado = e;
  for (const n of TABELAS) estado.t[n] = estado.t[n] || {};
  estado.del = estado.del || {};
  await salvar();
  for (const fn of ouvintes) try { fn({ remoto: true }); } catch (_) {}
}

/**
 * Junta dois estados: em cada linha vence a alteração mais recente; uma exclusão vence
 * as alterações feitas antes dela. Vendas e movimentações têm id próprio, então as
 * vendas dos dois aparelhos sempre se somam.
 */
const tabelasDe = (...es) => [...new Set([...TABELAS, ...es.flatMap(e => Object.keys(e?.t || {}))])];

export function merge(a, b) {
  const out = vazio();
  out.v = Math.max(a.v || 1, b.v || 1, VERSAO_DADOS);
  for (const n of tabelasDe(a, b)) {
    out.t[n] = out.t[n] || {};
    const delA = a.del?.[n] || {}, delB = b.del?.[n] || {};
    const dels = { ...delA };
    for (const [id, ts] of Object.entries(delB)) dels[id] = Math.max(dels[id] || 0, ts);
    const ids = new Set([...Object.keys(a.t?.[n] || {}), ...Object.keys(b.t?.[n] || {})]);
    for (const id of ids) {
      const ra = a.t?.[n]?.[id], rb = b.t?.[n]?.[id];
      const r = !ra ? rb : !rb ? ra : ((rb._m || 0) > (ra._m || 0) ? rb : ra);
      if (dels[id] && dels[id] >= (r._m || 0)) continue;
      out.t[n][id] = r;
    }
    for (const [id, ts] of Object.entries(dels)) if (!out.t[n][id]) (out.del[n] = out.del[n] || {})[id] = ts;
  }
  out.criado_em = a.criado_em || b.criado_em;
  return out;
}

/** true se [base] não tem alguma coisa que [local] tem (aí é preciso enviar). */
export function temNovidade(local, base) {
  if ((local.v || 1) > (base.v || 1)) return true;
  for (const n of tabelasDe(local)) {
    for (const [id, r] of Object.entries(local.t[n] || {})) {
      const o = base.t?.[n]?.[id];
      if (!o || (o._m || 0) < (r._m || 0)) return true;
    }
    for (const [id, ts] of Object.entries(local.del?.[n] || {})) {
      if (base.t?.[n]?.[id] || !(base.del?.[n]?.[id] >= ts)) return true;
    }
  }
  return false;
}

export { estado as _estadoParaTestes };
