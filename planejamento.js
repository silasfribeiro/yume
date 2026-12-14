// Sugestões: quanto levar na mala de um evento e o que produzir/repor.
import { sb, S, q, est, estTotal, atelie, localDoEvento, prod } from './db.js';

const hojeISO = () => new Date().toISOString().slice(0, 10);

/** Média de unidades vendidas por evento, nos últimos [n] eventos fechados (menos [exceto]). */
async function mediaPorEvento(exceto = null, n = 6) {
  const fechados = S.eventos.filter(e => e.status === 'fechado' && e.id !== exceto)
    .sort((a, b) => String(b.data_inicio || '').localeCompare(String(a.data_inicio || ''))).slice(0, n);
  if (!fechados.length) return { media: {}, eventos: 0 };
  const ids = new Set(fechados.map(e => e.id));
  const vendas = (await q(sb.from('vendas').select('*, venda_itens(*)'))).filter(v => ids.has(v.evento_id));
  const soma = {};
  vendas.forEach(v => v.venda_itens.forEach(i => { if (i.produto_id) soma[i.produto_id] = (soma[i.produto_id] || 0) + i.quantidade; }));
  const media = {};
  for (const [id, t] of Object.entries(soma)) media[id] = t / fechados.length;
  return { media, eventos: fechados.length };
}

/**
 * Sugestão de mala: média vendida por evento + 25% de folga, sem passar do que tem no
 * estoque principal e descontando o que já está na mala.
 */
export async function sugestaoMala(eventoId) {
  const { media, eventos } = await mediaPorEvento(eventoId);
  const A = atelie(), L = localDoEvento(eventoId);
  const itens = {}; const faltando = [];
  for (const [id, m] of Object.entries(media)) {
    const p = prod(id);
    if (!p || !p.ativo) continue;
    const quer = Math.max(1, Math.ceil(m * 1.25)) - (L ? est(id, L.id) : 0);
    if (quer <= 0) continue;
    const tem = A ? est(id, A.id) : 0;
    if (tem > 0) itens[id] = Math.min(quer, tem);
    if (tem < quer) faltando.push({ p, faltam: quer - Math.max(tem, 0) });
  }
  return { itens, eventos, faltando, unidades: Object.values(itens).reduce((s, x) => s + x, 0) };
}

/**
 * Lista do que produzir/repor: estoque abaixo do mínimo, que acaba em menos de 30 dias
 * no ritmo atual, ou que não dá para o próximo evento.
 */
export async function listaProduzir() {
  const desde = new Date(Date.now() - 60 * 864e5).toISOString();
  const vendas = await q(sb.from('vendas').select('*, venda_itens(*)').gte('data', desde));
  const vend60 = {};
  vendas.forEach(v => v.venda_itens.forEach(i => { if (i.produto_id) vend60[i.produto_id] = (vend60[i.produto_id] || 0) + i.quantidade; }));
  const proximo = S.eventos.filter(e => e.status !== 'fechado' && (!e.data_inicio || e.data_inicio >= hojeISO()))
    .sort((a, b) => String(a.data_inicio || '9999').localeCompare(String(b.data_inicio || '9999')))[0] || null;
  const { media } = proximo ? await mediaPorEvento(proximo.id) : { media: {} };

  const { reservasDeEncomendas } = await import('./pg-encomendas.js');
  const reservas = await reservasDeEncomendas();
  const linhas = [];
  for (const p of S.produtos.filter(p => p.ativo)) {
    const reservado = reservas[p.id] || 0;
    const total = estTotal(p.id) - reservado;
    const porDia = (vend60[p.id] || 0) / 60;
    const dias = porDia > 0 ? total / porDia : Infinity;
    const precisaEvento = proximo && media[p.id] ? Math.ceil(media[p.id] * 1.25) : 0;
    const motivos = [];
    if (reservado) motivos.push(`${reservado} reservado(s) para encomendas`);
    if (p.estoque_minimo && total <= p.estoque_minimo) motivos.push('abaixo do mínimo');
    if (dias < 30) motivos.push(total <= 0 ? 'esgotado' : `acaba em ~${Math.max(1, Math.round(dias))} dias`);
    if (precisaEvento && precisaEvento > total) motivos.push(`faltam para ${proximo.nome}`);
    if (!motivos.length || (motivos.length === 1 && reservado && total >= Math.max(0, p.estoque_minimo || 0) && dias >= 30)) continue;
    const alvo = Math.max((p.estoque_minimo || 0) * 2, Math.ceil(porDia * 45)) + precisaEvento;
    const produzir = Math.max(1, alvo - total);
    linhas.push({ p, total, vend60: vend60[p.id] || 0, motivos, produzir, urgencia: total <= 0 ? 0 : Math.min(dias, total / Math.max(1, p.estoque_minimo || 1) * 30) });
  }
  linhas.sort((a, b) => a.urgencia - b.urgencia || b.vend60 - a.vend60);
  return { linhas, proximo };
}
