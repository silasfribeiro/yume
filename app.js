import { carregarTudo } from './db.js';
import { abrir, temDados, semear, aoMudar, pedirArmazenamentoPersistente } from './localdb.js';
import { renovarAcessoSeVenceu } from './drive.js';
import { iniciarDrive, tratarRetornoDoGoogle, entrarComGoogle, sairDoGoogle, sincronizar, statusSync, aoMudarStatus, conectado, tokenValido,
  googleConfigurado, emailGoogle, procurarDadosDaConta, conectarArquivos, criarEquipe, temAcesso, escolherArquivosDoConvite } from './drive.js';
import { importarArquivo } from './backup.js';
import { ic, esc, toast, loading, confirmar, modal } from './ui.js';
import * as inicio from './pg-inicio.js';
import * as produtos from './pg-produtos.js';
import * as movimentar from './pg-movimentar.js';
import * as vendas from './pg-vendas.js';
import * as caixa from './pg-caixa.js';
import * as boxPg from './pg-box.js';
import * as eventos from './pg-eventos.js';
import * as configPg from './pg-config.js';
import * as despesas from './pg-despesas.js';
import * as produzir from './pg-produzir.js';
import * as cadastros from './pg-cadastros.js';
import * as lixeira from './pg-lixeira.js';
import * as encomendas from './pg-encomendas.js';
import * as etiquetas from './pg-etiquetas.js';
import * as guia from './guia.js';

const BRAND = (window.APP_CONFIG || {}).BRAND || 'Yume';
document.title = `${BRAND} · Estoque`;
const app = document.getElementById('app');

const rotas = [
  [/^\/?$/, inicio.render, 'inicio'],
  [/^\/produtos$/, produtos.renderLista, 'produtos'],
  [/^\/produtos\/categorias$/, cadastros.renderCategorias, 'produtos'],
  [/^\/produtos\/colecoes$/, cadastros.renderColecoes, 'produtos'],
  [/^\/produtos\/combos$/, cadastros.renderCombos, 'produtos'],
  [/^\/produtos\/locais$/, cadastros.renderLocais, 'produtos'],
  [/^\/lixeira$/, lixeira.render, 'config'],
  [/^\/ajuda$/, guia.render, 'config'],
  [/^\/encomendas$/, encomendas.render, 'vendas'],
  [/^\/etiquetas$/, etiquetas.render, 'produtos'],
  [/^\/produto\/([\w-]+)$/, produtos.renderDetalhe, 'produtos'],
  [/^\/movimentar$/, movimentar.render, 'produtos'],
  [/^\/vendas$/, vendas.render, 'vendas'],
  [/^\/caixa\/([\w-]+)$/, caixa.render, 'vendas'],
  [/^\/box$/, boxPg.render, 'box'],
  [/^\/box\/contagem$/, boxPg.renderContagem, 'box'],
  [/^\/box\/vender$/, boxPg.renderVender, 'box'],
  [/^\/box\/levar$/, boxPg.renderLevar, 'box'],
  [/^\/box\/custos$/, boxPg.renderCustos, 'box'],
  [/^\/eventos$/, eventos.renderLista, 'eventos'],
  [/^\/evento\/([\w-]+)$/, eventos.renderDetalhe, 'eventos'],
  [/^\/config$/, configPg.render, 'config'],
  [/^\/despesas$/, despesas.render, 'vendas'],
  [/^\/produzir$/, produzir.render, 'produtos'],
];

const nav = [
  ['inicio', '#/', 'home', 'Início'],
  ['produtos', '#/produtos', 'package', 'Produtos'],
  ['vendas', '#/vendas', 'receipt', 'Vendas'],
  ['box', '#/box', 'store', 'Box'],
  ['eventos', '#/eventos', 'calendar', 'Eventos'],
];

function logoHTML() {
  return `<span class="brand">${ic('leaf')}${esc(BRAND)}</span>`;
}

function shell() {
  app.innerHTML = `
    <header class="top">
      <a href="#/" style="text-decoration:none;display:flex;align-items:center">${logoHTML()}</a>
      <div class="spacer"></div>
      <button class="btn ghost icon-only sync-btn" id="syncBtn" style="display:none" title="Sincronização"></button>
      <a class="btn ghost icon-only" href="#/movimentar" title="Movimentar estoque">${ic('swap')}</a>
      <a class="btn ghost icon-only" href="#/config" title="Configurações">${ic('sliders')}</a>
    </header>
    <nav class="bottom">${nav.map(([k, h, i, t]) => `<a href="${h}" data-k="${k}"><span class="pill">${ic(i)}</span>${t}</a>`).join('')}
      <a href="#/config" data-k="config" class="so-desktop"><span class="pill">${ic('sliders')}</span>Configurações</a>
    </nav>
    <main id="view"></main>`;
  document.getElementById('syncBtn').onclick = tocarSync;
}

let seq = 0;
async function rotear() {
  const view = document.getElementById('view');
  if (!view) return;
  const path = location.hash.replace(/^#/, '') || '/';
  const meu = ++seq;
  window.yumeTelas = (window.yumeTelas || 0) + 1; // quantas telas já abriu (para o botão Voltar)
  for (const [re, fn, k] of rotas) {
    const m = path.match(re);
    if (m) {
      document.querySelectorAll('nav.bottom a').forEach(a => a.classList.toggle('ativo', a.dataset.k === k));
      document.querySelectorAll('.cart-bar,.fab,.modal-bg').forEach(e => e.remove());
      document.body.style.overflow = '';
      view.innerHTML = loading();
      window.scrollTo(0, 0);
      try {
        await fn(view, m[1], () => meu === seq);
      } catch (e) {
        console.error(e);
        if (meu === seq) view.innerHTML = `<div class="card"><h2>Ops!</h2><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`;
      }
      return;
    }
  }
  location.hash = '#/';
}
window.addEventListener('hashchange', rotear);
window.rotear = rotear;

// ---------------------------------------------------------------- Sincronização (ícone no topo)
function desenharSync() {
  const b = document.getElementById('syncBtn');
  if (!b) return;
  if (!conectado()) { b.style.display = 'none'; return; }
  b.style.display = '';
  const st = statusSync();
  const icone = { ok: 'cloud', sincronizando: 'sync', entrar: 'cloudOff', erro: 'cloudOff', offline: 'cloudOff', local: 'cloudOff' }[st.fase] || 'cloud';
  const titulo = {
    ok: 'Sincronizado com o Google Drive', sincronizando: 'Sincronizando…', entrar: 'Toque para sincronizar',
    erro: 'Erro ao sincronizar. Toque para tentar de novo', offline: 'Sem internet: os dados estão salvos no aparelho',
  }[st.fase] || '';
  b.innerHTML = ic(icone, st.fase === 'sincronizando' ? 'girando' : '') + (st.fase === 'entrar' || st.fase === 'erro' ? '<span class="ponto"></span>' : '');
  b.title = titulo;
  b.classList.toggle('alerta', st.fase === 'entrar' || st.fase === 'erro');
}

async function tocarSync() {
  const st = statusSync();
  if (st.fase === 'entrar' || !tokenValido()) return entrarComGoogle();
  try { await sincronizar(); toast('Sincronizado com o Drive 🌿'); recarregarTela(); }
  catch (e) { toast(e.message, true); }
}

// Quando chegam dados do outro aparelho, recarrega a tela (se não houver nada aberto).
let recarregando = false;
async function recarregarTela() {
  if (recarregando || document.querySelector('.modal-bg')) return;
  recarregando = true;
  try { await carregarTudo(); rotear(); } finally { recarregando = false; }
}

// ---------------------------------------------------------------- iPhone
// No iPhone, o app da tela de início guarda os dados separados do Safari, e links
// (como o convite do WhatsApp) sempre abrem no Safari. Por isso o caminho certo é:
// instalar primeiro e, dentro do app, colar o link do convite.
const ehIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const noSafariDoIphone = () => ehIOS && !instalado();
const passosInstalar = (fim) => `<ol class="small passos-ios">
    <li>Toque em <b>Compartilhar</b> ${ic('share')} na barra do Safari.</li>
    <li>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</li>
    <li>${fim}</li></ol>`;

/** Lê um link (ou código) de convite colado e devolve [dadosId, fotosId]. */
function lerConvite(txt) {
  const m = String(txt || '').match(/convite\/([\w-]+)\.([\w-]+)/) || String(txt || '').trim().match(/^([\w-]{10,})\.([\w-]{10,})$/);
  return m ? [m[1], m[2]] : null;
}
function colarConvite() {
  modal(`<h2>Tenho um convite</h2>
    <p class="small muted">Copie o link do convite que mandaram no WhatsApp e cole aqui.</p>
    <input class="in" id="lnk" placeholder="Cole o link aqui" autocomplete="off" autocapitalize="off">
    <p class="small" id="lnkErro" style="color:var(--erro);min-height:1em;margin:6px 0 0"></p>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>Cancelar</button><button class="btn" id="lnkOk">Continuar</button></div>`, {
    onMount: (el, close) => {
      const inp = el.querySelector('#lnk');
      el.querySelector('#lnkOk').onclick = () => {
        const ids = lerConvite(inp.value);
        if (!ids) { el.querySelector('#lnkErro').textContent = 'Esse link não parece ser um convite do Yume.'; return; }
        close();
        history.replaceState(null, '', location.pathname + location.search + '#/convite/' + ids.join('.'));
        telaConvite(ids);
      };
      setTimeout(() => inp.focus(), 50);
    } });
}

// ---------------------------------------------------------------- Primeira vez neste aparelho
function telaBoasVindas(msg = '') {
  app.innerHTML = `
    <div class="login-wrap"><div class="login card" style="max-width:440px">
      <div class="brand-big">${ic('leaf')}${esc(BRAND)}</div>
      <h1 style="margin-bottom:4px">Estoque e vendas</h1>
      <p class="muted" style="margin-top:0">Agora os dados ficam no seu aparelho e no seu Google Drive 🌿</p>
      ${msg ? `<p class="small" style="color:var(--erro,#b3261e)">${esc(msg)}</p>` : ''}
      ${noSafariDoIphone() ? `<div class="aviso-ios"><b>No iPhone, instale o app antes de entrar</b>
        ${passosInstalar('Abra o <b>Yume</b> pela tela de início e entre por lá.')}
        <p class="small muted" style="margin:0">O que for feito aqui no Safari não aparece no app instalado.</p></div>` : ''}
      <div class="stack" style="text-align:left;gap:10px">
        ${googleConfigurado() ? `<button class="btn full" id="bConta">${ic('cloud')}Entrar com Google</button>
          <button class="btn sec full" id="bConvite">${ic('users')}Tenho um link de convite</button>` : ''}
        <label class="btn sec full" style="cursor:pointer">${ic('backup')}Restaurar um arquivo de backup<input type="file" id="bArq" accept=".json,application/json" style="display:none"></label>
        <button class="btn ghost full" id="bZero">Usar sem Google (só neste aparelho)</button>
      </div>
      <p class="small muted" id="prog" style="margin:12px 0 0"></p>
    </div></div>`;
  const prog = document.getElementById('prog');
  const ocupado = (sim) => app.querySelectorAll('button,label.btn').forEach(b => { b.disabled = sim; b.style.pointerEvents = sim ? 'none' : ''; });
  const concluir = (r) => {
    toast(`Pronto! ${r.produtos} produtos e ${r.vendas} vendas no aparelho 🌿`);
    location.hash = '#/config';
    abrirApp();
  };
  document.getElementById('bConta')?.addEventListener('click', () => entrarComGoogle({ volta: '#/', acao: 'conectar-conta', escolherConta: true }));
  document.getElementById('bConvite')?.addEventListener('click', colarConvite);
  document.getElementById('bArq').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    ocupado(true);
    try { concluir(await importarArquivo(await f.text(), t => prog.textContent = t)); }
    catch (err) { ocupado(false); prog.textContent = ''; toast(err.message, true); }
  });
  document.getElementById('bZero').addEventListener('click', async () => {
    if (!(await confirmar('Começar com o app vazio neste aparelho?', { ok: 'Começar' }))) return;
    semear(); pedirArmazenamentoPersistente(); abrirApp();
  });
}



// Entrou com Google e não há dados do Yume nesse Drive.
function telaPrimeiraVez() {
  app.innerHTML = `
    <div class="login-wrap"><div class="login card" style="max-width:440px">
      <div class="brand-big">${ic('leaf')}${esc(BRAND)}</div>
      <h1 style="margin-bottom:4px">Primeira vez?</h1>
      <p class="muted" style="margin-top:0">Não achei dados do Yume no Drive de <b>${esc(emailGoogle())}</b>.</p>
      <div class="stack" style="text-align:left;gap:10px">
        <button class="btn full" id="bCriar">${ic('cloud')}Começar e guardar no meu Drive</button>
        <p class="small muted" style="margin:-4px 0 6px">Para quem vai criar a equipe. Depois é só convidar a outra pessoa em Configurações.</p>
        <p class="small" style="margin-bottom:0"><b>Recebeu um convite?</b> Não toque acima:</p>
        <button class="btn sec full" id="bConvite">${ic('users')}Tenho um link de convite</button>
        <button class="btn ghost full" id="bOutra">Usar outra conta Google</button>
      </div>
    </div></div>`;
  document.getElementById('bOutra').onclick = () => { sairDoGoogle(); entrarComGoogle({ volta: '#/', acao: 'conectar-conta', escolherConta: true }); };
  document.getElementById('bConvite').onclick = colarConvite;
  document.getElementById('bCriar').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Criando...';
    try {
      if (!temDados()) semear();
      await criarEquipe();
      await pedirArmazenamentoPersistente();
      toast('Pronto! Os dados ficam guardados no seu Google Drive 🌿');
      location.hash = '#/config';
      abrirApp();
    } catch (err) { toast(err.message, true); e.target.disabled = false; e.target.textContent = 'Começar e guardar no meu Drive'; }
  };
}
// ---------------------------------------------------------------- Convite (link mandado pelo WhatsApp)
function telaConvite(ids, msg = '', aquiMesmo = false) {
  if (noSafariDoIphone() && !aquiMesmo && !tokenValido()) return telaConviteInstalar(ids);
  const logado = tokenValido();
  app.innerHTML = `
    <div class="login-wrap"><div class="login card" style="max-width:440px">
      <div class="brand-big">${ic('leaf')}${esc(BRAND)}</div>
      <h1 style="margin-bottom:4px">Convite para o ${esc(BRAND)}</h1>
      <p class="muted" style="margin-top:0">Você foi convidado(a) para usar os mesmos dados de estoque e vendas.</p>
      ${msg ? `<p class="small" style="color:var(--erro,#b3261e)">${esc(msg)}</p>` : ''}
      ${!googleConfigurado() ? '<p>O login com Google ainda não foi configurado neste app.</p>' : !logado
        ? `<p class="small" style="text-align:left">1. Entre com a <b>sua</b> conta Google (a mesma do e-mail que recebeu o convite).<br>2. Na janela do Google, toque nos <b>2 arquivos do Yume</b> e em <b>Selecionar</b>.</p>
           <button class="btn full" id="bEntrar">${ic('cloud')}Entrar com Google</button>`
        : `<p class="small">Conectado como <b>${esc(emailGoogle())}</b>.</p>
           <p class="small" style="text-align:left">Na janela do Google, toque nos <b>2 arquivos do Yume</b> e em <b>Selecionar</b>.</p>
           <button class="btn full" id="bAbrir">${ic('check')}Abrir os dados do convite</button>
           <p class="small"><a href="#" id="bOutra">Usar outra conta Google</a></p>`}
      <p class="small muted" id="prog"></p>
      ${temDados() ? '<p class="small muted">Atenção: os dados que estão neste aparelho serão trocados pelos dados do convite.</p>' : ''}
    </div></div>`;
  const [dadosId, fotosId] = ids;
  document.getElementById('bEntrar')?.addEventListener('click', () => entrarComGoogle({ volta: location.hash, escolherConta: true }));
  document.getElementById('bOutra')?.addEventListener('click', (e) => { e.preventDefault(); sairDoGoogle(); entrarComGoogle({ volta: location.hash, escolherConta: true }); });
  document.getElementById('bAbrir')?.addEventListener('click', async () => {
    const prog = document.getElementById('prog');
    try {
      if (!(await temAcesso(dadosId)) || !(await temAcesso(fotosId))) {
        const escolhidos = await escolherArquivosDoConvite([dadosId, fotosId]);
        if (!escolhidos) return;
        if (!escolhidos.includes(dadosId) || !escolhidos.includes(fotosId)) {
          return telaConvite(ids, 'Escolha os 2 arquivos (yume-dados e yume-fotos) e toque em Selecionar.');
        }
      }
      prog.textContent = 'Baixando os dados…';
      await conectarArquivos({ dadosId, fotosId });
      await pedirArmazenamentoPersistente();
      toast('Pronto! Você está usando os mesmos dados 🌿');
      location.hash = '#/';
      abrirApp();
    } catch (e) {
      prog.textContent = '';
      telaConvite(ids, /404|not found/i.test(e.message) ? 'Não encontrei os arquivos. Confira se o convite foi para este e-mail.' : e.message);
    }
  });
}

function telaConviteInstalar(ids) {
  const link = location.origin + location.pathname + '#/convite/' + ids.join('.');
  app.innerHTML = `
    <div class="login-wrap"><div class="login card" style="max-width:440px">
      <div class="brand-big">${ic('leaf')}${esc(BRAND)}</div>
      <h1 style="margin-bottom:4px">Convite para o ${esc(BRAND)}</h1>
      <p class="muted" style="margin-top:0">No iPhone são 3 passos rápidos:</p>
      <div class="stack" style="text-align:left;gap:12px">
        <div><b>1. Copie o convite</b>
          <button class="btn full" id="bCopiar" style="margin-top:6px">${ic('copy')}Copiar link do convite</button></div>
        <div><b>2. Instale o app</b>${passosInstalar('Abra o <b>Yume</b> pela tela de início.')}</div>
        <div><b>3. No app</b>, toque em <b>Tenho um link de convite</b> e cole.</div>
        <p class="small muted" style="margin:0">Assim os dados ficam no app instalado. Se continuar aqui no Safari, eles não aparecem no app.</p>
        <button class="btn ghost full" id="bAqui">Continuar aqui no Safari mesmo</button>
      </div>
    </div></div>`;
  document.getElementById('bCopiar').onclick = async (e) => {
    try { await navigator.clipboard.writeText(link); e.currentTarget.innerHTML = ic('check') + 'Copiado! Agora instale o app'; }
    catch (_) { prompt('Copie o link do convite:', link); }
  };
  document.getElementById('bAqui').onclick = () => telaConvite(ids, '', true);
}

// ---------------------------------------------------------------- Início
let aberto = false;
async function abrirApp() {
  if (!aberto) {
    aberto = true;
    shell();
    aoMudarStatus(desenharSync);
    aoMudar((info) => { if (info?.remoto) recarregarTela(); });
  }
  desenharSync();
  document.getElementById('view').innerHTML = loading();
  await carregarTudo();
  await rotear();
  guia.tourPrimeiraVez();
}

(async function boot() {
  const retorno = await tratarRetornoDoGoogle();
  const temLocal = await abrir();
  await iniciarDrive();
  if (!retorno && renovarAcessoSeVenceu()) return; // vai ao Google e volta sozinho
  const convite = location.hash.match(/^#\/convite\/([\w-]+)\.([\w-]+)/);
  if (convite) return telaConvite([convite[1], convite[2]], retorno?.erro ? 'O Google não autorizou. Tente de novo.' : '');

  if (retorno?.acao === 'conectar-conta') {
    app.innerHTML = loading();
    try {
      const achou = await procurarDadosDaConta();
      if (!achou) return telaPrimeiraVez();
      await conectarArquivos(achou);
      toast('Dados do Drive carregados 🌿');
      return abrirApp();
    } catch (e) { return telaBoasVindas(e.message); }
  }
  if (retorno?.acao === 'criar-equipe' && temLocal && !conectado()) {
    try { await criarEquipe(); toast('Dados guardados no seu Google Drive 🌿'); }
    catch (e) { toast(e.message, true); }
  }
  if (retorno?.erro) toast('O Google não autorizou o acesso.', true);

  if (!temLocal && !conectado()) return telaBoasVindas();
  abrirApp();
})();

// Offline e instalação na tela de início.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Fileiras de botões de filtro que rolam para o lado ganham uma setinha no fim
// (e no começo, depois de rolar), para mostrar que tem mais opções escondidas.
function corDeFundo(el) {
  for (let e = el.parentElement; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return getComputedStyle(document.body).backgroundColor;
}
function prepararSetinhas() {
  document.querySelectorAll('.chips').forEach(ch => {
    if (ch.parentElement.classList.contains('chips-wrap')) return;
    const w = document.createElement('div');
    w.className = 'chips-wrap';
    ch.parentNode.insertBefore(w, ch); w.appendChild(ch);
    const dir = document.createElement('button'); dir.type = 'button'; dir.className = 'chips-seta dir'; dir.textContent = '›'; dir.setAttribute('aria-label', 'Ver mais');
    const esq = document.createElement('button'); esq.type = 'button'; esq.className = 'chips-seta esq'; esq.textContent = '‹'; esq.setAttribute('aria-label', 'Voltar');
    w.append(esq, dir);
    w.style.setProperty('--fundo-seta', corDeFundo(w));
    const atualizar = () => {
      const max = ch.scrollWidth - ch.clientWidth;
      dir.hidden = max <= 2 || ch.scrollLeft >= max - 2;
      esq.hidden = ch.scrollLeft <= 2;
    };
    dir.onclick = () => ch.scrollBy({ left: ch.clientWidth * 0.7 });
    esq.onclick = () => ch.scrollBy({ left: -ch.clientWidth * 0.7 });
    ch.addEventListener('scroll', atualizar, { passive: true });
    new ResizeObserver(atualizar).observe(ch);
    atualizar();
  });
}
let esperaSetinhas = null;
new MutationObserver(() => { clearTimeout(esperaSetinhas); esperaSetinhas = setTimeout(prepararSetinhas, 50); })
  .observe(document.body, { childList: true, subtree: true });
