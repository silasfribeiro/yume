// Combos e promoções ("3 adesivos por R$ 10", "boton + print por R$ 25").
// Um combo vale para produtos de certas categorias e/ou produtos escolhidos.
// No caixa, o app junta sozinho os itens do carrinho no combo que dá mais desconto.

import { S, prod } from './db.js';

export const combosAtivos = () => (S.combos || []).filter(c => c.ativo);

function vale(combo, p) {
  const cats = combo.categoria_ids || [], prods = combo.produto_ids || [];
  if (!cats.length && !prods.length) return true;
  return prods.includes(p.id) || (p.categoria_id && cats.includes(p.categoria_id));
}

/**
 * [carrinho]: { produto_id: quantidade }. Devolve o desconto total dos combos e quais
 * foram usados. Cada unidade entra em no máximo um combo; o combo vale para as
 * unidades mais caras (o que dá mais desconto para quem compra).
 */
export function aplicarCombos(carrinho, combos = combosAtivos()) {
  const unidades = [];
  for (const [id, q] of Object.entries(carrinho)) {
    const p = prod(id);
    if (!p) continue;
    for (let i = 0; i < q; i++) unidades.push({ p, preco: Number(p.preco) || 0, usada: false });
  }
  unidades.sort((a, b) => b.preco - a.preco);
  const usados = new Map(); // combo.id -> { combo, vezes, economia }
  let desconto = 0;
  for (;;) {
    let melhor = null;
    for (const c of combos) {
      const n = Math.max(1, parseInt(c.quantidade, 10) || 1);
      const cand = unidades.filter(u => !u.usada && vale(c, u.p)).slice(0, n);
      if (cand.length < n) continue;
      const economia = cand.reduce((s, u) => s + u.preco, 0) - Number(c.preco || 0);
      if (economia > 0.004 && (!melhor || economia > melhor.economia)) melhor = { c, cand, economia };
    }
    if (!melhor) break;
    melhor.cand.forEach(u => (u.usada = true));
    desconto += melhor.economia;
    const r = usados.get(melhor.c.id) || { combo: melhor.c, vezes: 0, economia: 0 };
    r.vezes++; r.economia += melhor.economia;
    usados.set(melhor.c.id, r);
  }
  return { desconto: Math.round(desconto * 100) / 100, aplicados: [...usados.values()] };
}

export const textoCombos = (aplicados) => aplicados.map(a => `${a.combo.nome}${a.vezes > 1 ? ` ×${a.vezes}` : ''}`).join(', ');
