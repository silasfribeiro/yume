// Camada de dados: tudo fica no próprio aparelho (localdb.js) e é sincronizado
// com o Google Drive (drive.js). As telas continuam usando sb.from(...) como antes.
import { sb, fotoSrc, guardarFoto } from './localdb.js';
export { sb };

export const S = { categorias: [], colecoes: [], locais: [], produtos: [], estoque: [], eventos: [], combos: [], despesas: [], config: {} };

export async function q(p) {
  const { data, error } = await p;
  if (error) { console.error(error); throw new Error(error.message || 'Erro no banco de dados'); }
  return data;
}

// Busca todas as linhas (o Supabase devolve no máximo 1000 por vez)
export async function todos(build) {
  const out = []; const passo = 1000;
  for (let i = 0; ; i += passo) {
    const lote = await q(build().range(i, i + passo - 1));
    out.push(...lote);
    if (lote.length < passo) break;
  }
  return out;
}

export async function carregarTudo() {
  const [categorias, colecoes, locais, produtos, estoque, eventos, conf, combos] = await Promise.all([
    q(sb.from('categorias').select('*').order('nome')),
    q(sb.from('colecoes').select('*').order('nome')),
    q(sb.from('locais').select('*').order('criado_em')),
    todos(() => sb.from('produtos').select('*').order('nome')),
    todos(() => sb.from('estoque_atual').select('*')),
    q(sb.from('eventos').select('*').order('data_inicio', { ascending: false, nullsFirst: false })),
    q(sb.from('configuracoes').select('*')),
    q(sb.from('combos').select('*').order('nome')),
  ]);
  Object.assign(S, { categorias, colecoes, locais, produtos: comFotos(produtos), estoque, eventos, combos });
  S.config = Object.fromEntries(conf.map(c => [c.chave, c.valor]));
}
export async function recarregarEstoque() {
  S.estoque = await todos(() => sb.from('estoque_atual').select('*'));
}
export async function recarregarProdutos() {
  S.produtos = comFotos(await todos(() => sb.from('produtos').select('*').order('nome')));
}

// ---------- Consultas em memória ----------
export const cat = id => S.categorias.find(c => c.id === id);
export const col = id => S.colecoes.find(c => c.id === id);
export const loc = id => S.locais.find(l => l.id === id);
export const prod = id => S.produtos.find(p => p.id === id);
export const atelie = () => S.locais.find(l => l.tipo === 'atelie' && l.ativo !== false) || S.locais.find(l => l.tipo === 'atelie');
/** Todos os Box em funcionamento (os encerrados ficam de fora). */
export const boxes = () => S.locais.filter(l => l.tipo === 'box' && l.ativo !== false).sort((a, b) => String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
/** O Box que está aberto na tela do Box (escolhido por último neste aparelho). */
export const box = () => { const bs = boxes(); const id = localStorage.getItem('yume_box'); return bs.find(b => b.id === id) || bs[0] || null; };
export const escolherBox = id => localStorage.setItem('yume_box', id);
/** Aluguel mensal e comissão (%) de um Box. O primeiro Box herda os valores antigos, que eram únicos. */
export function custosDoBox(B) {
  if (!B) return { aluguel: 0, comissao: 0 };
  const todos = S.locais.filter(l => l.tipo === 'box').sort((a, b) => String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
  const primeiro = todos[0]?.id === B.id;
  const n = (v, k) => v != null && v !== '' ? Number(v) || 0 : primeiro ? confNum(k) : 0;
  return { aluguel: n(B.aluguel, 'box_aluguel'), comissao: n(B.comissao_pct, 'box_comissao_pct') };
}
export const locaisFixos = () => S.locais.filter(l => l.tipo !== 'evento' && l.ativo !== false);
export const localDoEvento = evId => S.locais.find(l => l.evento_id === evId);

export function est(produtoId, localId) {
  const r = S.estoque.find(e => e.produto_id === produtoId && e.local_id === localId);
  return r ? r.quantidade : 0;
}
export function estTotal(produtoId) {
  return S.estoque.filter(e => e.produto_id === produtoId).reduce((s, e) => s + e.quantidade, 0);
}
export function estPorLocal(produtoId) {
  return S.estoque.filter(e => e.produto_id === produtoId && e.quantidade !== 0)
    .map(e => ({ local: loc(e.local_id), quantidade: e.quantidade }))
    .filter(x => x.local);
}
// Produto com estoque baixo em algum local fixo (ou no total)
export function estoqueBaixo(p) {
  if (!p.ativo || !p.estoque_minimo) return false;
  return estTotal(p.id) <= p.estoque_minimo;
}
export function produtosNoLocal(localId) {
  return S.estoque.filter(e => e.local_id === localId && e.quantidade > 0).map(e => ({ p: prod(e.produto_id), q: e.quantidade })).filter(x => x.p);
}

// ---------- Vendas ----------
export async function vendasPeriodo(ini, fim, extra = (b) => b) {
  return todos(() => extra(sb.from('vendas').select('*, venda_itens(*)')
    .gte('data', ini.toISOString()).lt('data', fim.toISOString())
    .order('data', { ascending: false })));
}
export const canalNome = { atelie: 'Venda direta', box: 'Box', evento: 'Evento', online: 'Loja online', outro: 'Outro' };
export const pagNome = { pix: 'Pix', dinheiro: 'Dinheiro', credito: 'Crédito', debito: 'Débito', outro: 'Outro' };
export function canalDoLocal(l) {
  if (!l) return 'atelie';
  return l.tipo === 'box' ? 'box' : l.tipo === 'evento' ? 'evento' : l.tipo === 'atelie' ? 'atelie' : 'outro';
}

export async function salvarConfig(chave, valor) {
  await q(sb.from('configuracoes').upsert({ chave, valor }));
  S.config[chave] = valor;
}
export const confNum = (k, def = 0) => { const v = S.config[k]; const n = Number(v); return isNaN(n) ? def : n; };

// Na tela, a referência "foto:<id>" vira o endereço da foto guardada no aparelho.
const comFotos = (lista) => lista.map(p => ({ ...p, foto_url: fotoSrc(p.foto_url) }));

export async function uploadFoto(blob) {
  return guardarFoto(blob);
}
