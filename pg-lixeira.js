// Lixeira: o que foi excluído nos últimos 30 dias, com botão para desfazer.
import { S, carregarTudo } from './db.js';
import { listaLixeira, restaurarDaLixeira } from './localdb.js';
import { ic, esc, toast, vazio, $, cabecalho } from './ui.js';

const TIPO = {
  produtos: 'Produto', vendas: 'Venda', eventos: 'Evento', despesas: 'Despesa', categorias: 'Categoria',
  colecoes: 'Coleção', combos: 'Combo', locais: 'Local de estoque', encomendas: 'Encomenda',
};

export const itensLixeira = () => listaLixeira().sort((a, b) => String(b.excluido_em).localeCompare(String(a.excluido_em)));

export function render(el) {
  const itens = itensLixeira();
  const dias = it => Math.max(0, 30 - Math.floor((Date.now() - new Date(it.excluido_em)) / 864e5));
  el.innerHTML = `
    ${cabecalho({ voltar: { href: '#/config', texto: 'Configurações' }, titulo: 'Lixeira', sub: 'Excluídos nos últimos 30 dias' })}
    <p class="small muted" style="margin-top:0">O que vocês excluírem fica aqui por 30 dias. Restaurar traz de volta do jeito que estava, inclusive o estoque de uma venda.</p>
    <div class="card">${itens.length ? `<div class="list">${itens.map(it => `
      <div class="li"><div class="grow"><b>${esc(it.nome || TIPO[it.tabela] || it.tabela)}</b>
        <div class="small muted">${TIPO[it.tabela] || it.tabela} · excluído em ${new Date(it.excluido_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${it.criado_por ? ' por ' + esc(it.criado_por) : ''} · some em ${dias(it)} dia(s)</div></div>
        <button class="btn sec sm" data-rest="${it.id}">${ic('back')}Restaurar</button></div>`).join('')}</div>`
      : vazio('A lixeira está vazia.', 'trash')}</div>`;
  el.querySelectorAll('[data-rest]').forEach(b => b.onclick = async () => {
    try { restaurarDaLixeira(b.dataset.rest); await carregarTudo(); toast('Restaurado'); render(el); }
    catch (e) { toast(e.message, true); }
  });
}
