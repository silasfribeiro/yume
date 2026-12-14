// Guia do Yume: tour da primeira vez (destaca cada parte do app) e a página de ajuda.
import { ic, esc, cabecalho } from './ui.js';

const CHAVE = 'yume_tour_visto';

const PASSOS = [
  { titulo: 'Boas-vindas ao Yume! 🌿', texto: 'Um passeio rápido para mostrar onde fica cada coisa. Leva menos de 1 minuto.' },
  { alvo: 'nav.bottom a[data-k="inicio"]', titulo: 'Início', texto: 'O resumo do mês, as encomendas para entregar e os atalhos do dia a dia: <b>Vender com QR</b>, <b>Nova venda</b>, entrada de estoque e contagem do Box.' },
  { alvo: 'nav.bottom a[data-k="produtos"]', titulo: 'Produtos', texto: 'O catálogo e o estoque. Pelas abas no topo você chega em <b>Categorias, Coleções, Combos e Locais</b>. Cada produto já tem o seu QR code para imprimir a etiqueta.' },
  { alvo: 'nav.bottom a[data-k="vendas"]', titulo: 'Vendas', texto: 'Todas as vendas, as <b>Encomendas</b> e as <b>Despesas e lucro</b>, cada um na sua aba. É aqui que fica o resumo para mandar no WhatsApp.' },
  { alvo: 'nav.bottom a[data-k="box"]', titulo: 'Box', texto: 'O que está no Box e o que vende lá: contagem, venda avulsa, levar itens e os custos (aluguel e comissão).' },
  { alvo: 'nav.bottom a[data-k="eventos"]', titulo: 'Eventos', texto: 'A agenda das feiras. Em cada evento: <b>montar a mala</b> antes, <b>caixa rápido</b> ou <b>QR</b> durante e <b>fechar</b> no fim (o que sobrou volta para o estoque).' },
  { alvo: 'header.top a[href="#/movimentar"]', titulo: 'Movimentar estoque', texto: 'Dar entrada no que foi produzido, transferir entre locais e corrigir quantidades.' },
  { alvo: '#syncBtn', titulo: 'Nuvem', texto: 'Mostra se os dados estão guardados no Google Drive. Se aparecer um pontinho, toque para sincronizar.', opcional: true },
  { alvo: ['nav.bottom a[data-k="config"]', 'header.top a[href="#/config"]'], titulo: 'Configurações', texto: 'Google Drive e equipe, relatório em Excel, backup, lixeira e o <b>Guia do Yume</b>, que explica tudo isto de novo quando precisar.' },
  { titulo: 'Pronto!', texto: 'Dica: em qualquer tela, a ação principal fica no botão escuro do canto, e as outras no botão <b>⋯ Mais</b>.' },
];

function visivel(sel) {
  for (const s of [].concat(sel)) {
    for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden') return el;
    }
  }
  return null;
}

/** Começa o tour automaticamente só na primeira vez neste aparelho. */
export function tourPrimeiraVez() {
  if (localStorage.getItem(CHAVE)) return;
  setTimeout(() => { if (!document.querySelector('.modal-bg, .tour')) iniciarTour(); }, 700);
}

export function iniciarTour() {
  document.querySelector('.tour')?.remove();
  const passos = PASSOS.filter(p => !p.alvo || !p.opcional || visivel(p.alvo));
  const raiz = document.createElement('div');
  raiz.className = 'tour';
  raiz.innerHTML = '<div class="tour-fundo"></div><div class="tour-luz"></div><div class="tour-card" role="dialog" aria-live="polite"></div>';
  document.body.appendChild(raiz);
  const luz = raiz.querySelector('.tour-luz'), card = raiz.querySelector('.tour-card'), fundo = raiz.querySelector('.tour-fundo');
  let i = 0;

  const fechar = () => { localStorage.setItem(CHAVE, '1'); raiz.remove(); removeEventListener('resize', mostrar); document.removeEventListener('keydown', tecla); };
  const tecla = (e) => { if (e.key === 'Escape') fechar(); if (e.key === 'ArrowRight') ir(1); if (e.key === 'ArrowLeft') ir(-1); };
  const ir = (d) => { i += d; if (i >= passos.length) return fechar(); if (i < 0) i = 0; mostrar(); };

  function mostrar() {
    const p = passos[i];
    const alvo = p.alvo ? visivel(p.alvo) : null;
    const ultimo = i === passos.length - 1;
    card.innerHTML = `
      <div class="small muted">${i + 1} de ${passos.length}</div>
      <h3 style="margin:2px 0 6px">${p.titulo}</h3>
      <p class="small" style="margin:0 0 12px">${p.texto}</p>
      <div class="row" style="justify-content:space-between;align-items:center">
        ${ultimo ? '<span></span>' : '<button class="btn ghost sm" data-t="pular">Pular</button>'}
        <div class="row" style="gap:6px">
          ${i > 0 ? '<button class="btn sec sm" data-t="voltar">Voltar</button>' : ''}
          <button class="btn sm" data-t="prox">${ultimo ? 'Começar a usar' : i === 0 ? 'Vamos lá' : 'Próximo'}</button>
        </div></div>`;
    card.querySelector('[data-t="prox"]').onclick = () => ir(1);
    card.querySelector('[data-t="voltar"]')?.addEventListener('click', () => ir(-1));
    card.querySelector('[data-t="pular"]')?.addEventListener('click', fechar);
    card.querySelector('[data-t="prox"]').focus({ preventScroll: true });

    const vw = innerWidth, vh = innerHeight, cw = Math.min(340, vw - 24);
    card.style.width = cw + 'px';
    if (!alvo) {
      luz.style.display = 'none'; fundo.style.display = '';
      card.style.left = (vw - cw) / 2 + 'px';
      card.style.top = Math.max(12, (vh - card.offsetHeight) / 2) + 'px';
      return;
    }
    fundo.style.display = 'none'; luz.style.display = '';
    const r = alvo.getBoundingClientRect(), m = 6;
    Object.assign(luz.style, { left: r.left - m + 'px', top: r.top - m + 'px', width: r.width + m * 2 + 'px', height: r.height + m * 2 + 'px' });
    const h = card.offsetHeight;
    let top = r.top > vh / 2 ? r.top - m - 12 - h : r.bottom + m + 12;
    top = Math.max(12, Math.min(top, vh - h - 12));
    let left = r.left + r.width / 2 - cw / 2;
    if (r.right < vw * 0.3 && vw > 700) { left = r.right + m + 14; top = Math.max(12, Math.min(r.top + r.height / 2 - h / 2, vh - h - 12)); } // menu lateral do computador
    card.style.left = Math.max(12, Math.min(left, vw - cw - 12)) + 'px';
    card.style.top = top + 'px';
  }
  addEventListener('resize', mostrar);
  document.addEventListener('keydown', tecla);
  mostrar();
}

// ---------------------------------------------------------------- Página de ajuda
const ONDE = [
  ['Vender no dia a dia', 'Início › Nova venda, ou Vendas › Nova venda', '#/vendas'],
  ['Vender lendo QR code', 'Início › Vender com QR (a câmera fica aberta até finalizar)', '#/'],
  ['Cadastrar um produto', 'Produtos › Novo produto', '#/produtos'],
  ['Imprimir etiquetas com QR', 'Produtos › ⋯ Mais › Etiquetas com QR', '#/etiquetas'],
  ['Categorias, coleções, combos e locais', 'Produtos › abas no topo', '#/produtos/categorias'],
  ['Dar entrada no que produziu', 'Ícone ⇄ no topo, ou Produtos › ⋯ Mais › Entrada / transferência', '#/movimentar'],
  ['Corrigir uma quantidade', 'Abra o produto › Corrigir quantidade', '#/produtos'],
  ['O que precisa produzir', 'Produtos › ⋯ Mais › O que produzir', '#/produzir'],
  ['Encomendas', 'Vendas › aba Encomendas', '#/encomendas'],
  ['Despesas e lucro real', 'Vendas › aba Despesas e lucro', '#/despesas'],
  ['Resumo para o WhatsApp', 'Vendas › ⋯ Mais › Resumo para WhatsApp (ou dentro de um evento)', '#/vendas'],
  ['Contagem do Box', 'Box › aba Contagem', '#/box/contagem'],
  ['Aluguel e comissão do Box', 'Box › aba Custos', '#/box/custos'],
  ['Feiras e eventos', 'Eventos › Novo evento; dentro dele: mala, caixa rápido, QR e fechar', '#/eventos'],
  ['Relatório em Excel e backup', 'Configurações › Relatório e backup', '#/config'],
  ['Recuperar algo excluído', 'Configurações › Lixeira (guarda por 30 dias)', '#/lixeira'],
  ['Convidar outra pessoa', 'Configurações › Google Drive e equipe', '#/config'],
];

const TOPICOS = [
  ['Como o Yume guarda os dados', 'cloud', `
    <p>Não existe servidor: os dados ficam <b>no próprio celular</b> e uma cópia vai para o <b>Google Drive</b> de quem criou a equipe. Por isso o app funciona sem internet e sincroniza sozinho quando a conexão volta.</p>
    <p>O ícone de nuvem no topo mostra a situação. Com um pontinho, toque nele para sincronizar. Cada pessoa da equipe entra com a própria conta Google e vê os mesmos dados.</p>`],
  ['Primeiros passos', 'sparkle', `
    <ol><li>Em <b>Produtos › Locais</b>, confira os lugares onde o estoque fica (ateliê, Box…).</li>
    <li>Crie as <b>Categorias</b> (Boton, Adesivo…). Elas dão as letras do código de cada produto.</li>
    <li>Cadastre os <b>produtos</b> com preço, custo e estoque inicial. O QR code já sai pronto.</li>
    <li>Imprima as <b>etiquetas</b> e cole nos produtos.</li></ol>`],
  ['Vender', 'cart', `
    <p><b>Caixa rápido:</b> toque nos produtos, ajuste a quantidade e finalize. Ao finalizar, informe desconto e forma de pagamento.</p>
    <p><b>Com QR:</b> em <b>Vender com QR</b> a câmera fica aberta. Cada QR lido pergunta a quantidade. No fim, toque em <b>Finalizar venda</b>.</p>
    <p>A venda já dá baixa no estoque do local certo. Errou? Exclua a venda e o estoque volta.</p>`],
  ['Estoque', 'package', `
    <p><b>Entrada:</b> o que foi produzido. <b>Transferir:</b> levar do ateliê para o Box ou para a mala. <b>Corrigir:</b> quando a contagem não bate.</p>
    <p>Com o <b>estoque mínimo</b> preenchido, o app avisa quando um produto está acabando. A tela <b>O que produzir</b> sugere quantidades pelo ritmo de vendas.</p>`],
  ['Box', 'store', `
    <p>Mostra o que está no Box, o que vende e o que está parado. Na <b>Contagem</b>, conte as peças e o app calcula o que foi vendido. Em <b>Custos</b>, coloque o aluguel e a comissão para ver o lucro de verdade. Dá para ter mais de um Box.</p>`],
  ['Eventos', 'calendar', `
    <p><b>Antes:</b> crie o evento e monte a mala (transfere os produtos para ele). <b>Durante:</b> venda pelo caixa rápido ou pelo QR. <b>Depois:</b> feche o evento, e o que sobrou volta para o estoque. As despesas do evento (mesa, transporte) entram no lucro.</p>`],
  ['Dinheiro e relatórios', 'wallet', `
    <p>Em <b>Despesas e lucro</b>, lance os gastos do mês e veja o lucro real, já descontando material, mesas e Box. O <b>relatório em Excel</b> (Configurações) traz tudo em planilhas.</p>`],
  ['Segurança e backup', 'backup', `
    <p>O que for excluído fica <b>30 dias na Lixeira</b>. O app também guarda uma cópia por mês no Drive de cada pessoa, e você pode baixar um arquivo de backup completo em Configurações.</p>`],
  ['Instalar no celular', 'download', `
    <p><b>iPhone:</b> abra no Safari › Compartilhar › Adicionar à Tela de Início, e entre pelo ícone. O que fizer no Safari não aparece no app instalado. Se recebeu convite, use <b>Tenho um link de convite</b> dentro do app.</p>
    <p><b>Android:</b> baixe o app em Configurações, ou use o menu do Chrome › Instalar app.</p>`],
];

export function render(el) {
  el.innerHTML = `
    ${cabecalho({ voltar: { href: '#/config', texto: 'Configurações' }, titulo: 'Guia do Yume', sub: 'Como funciona e onde achar cada coisa',
      principal: { id: 'tour', icone: 'sparkle', texto: 'Fazer o tour' } })}
    <div class="grid g2 stack-sm" style="align-items:start">
      <div class="stack">
        ${TOPICOS.map(([t, i, html], n) => `<details class="card guia-topico"${n === 0 ? ' open' : ''}><summary><h3>${ic(i)} ${t}</h3></summary><div class="small guia-texto">${html}</div></details>`).join('')}
      </div>
      <div class="card">
        <h3>${ic('search')} Onde achar cada coisa</h3>
        <input class="in" id="busca" placeholder="Procurar: etiqueta, lucro, Box…" style="margin:8px 0">
        <div class="list" id="onde">${ONDE.map(([o, c, h]) => `<a class="li guia-onde" href="${h}" data-txt="${esc((o + ' ' + c).toLowerCase())}"><div class="grow"><b>${esc(o)}</b><div class="small muted">${esc(c)}</div></div><span class="muted">›</span></a>`).join('')}</div>
        <p class="small muted" id="nada" hidden>Nada encontrado. Tente outra palavra.</p>
      </div>
    </div>`;
  el.querySelector('#tour').onclick = () => { location.hash = '#/'; setTimeout(iniciarTour, 500); };
  const busca = el.querySelector('#busca');
  busca.oninput = () => {
    const t = busca.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    let n = 0;
    el.querySelectorAll('.guia-onde').forEach(a => {
      const ok = !t || a.dataset.txt.normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t);
      a.hidden = !ok; if (ok) n++;
    });
    el.querySelector('#nada').hidden = n > 0;
  };
}
