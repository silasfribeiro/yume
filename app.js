import { carregarTudo } from './db.js';
import { abrir, temDados, semear, aoMudar, pedirArmazenamentoPersistente } from './localdb.js';
import { iniciarDrive, tratarRetornoDoGoogle, entrarComGoogle, sairDoGoogle, sincronizar, statusSync, aoMudarStatus, conectado, tokenValido,
  googleConfigurado, emailGoogle, procurarDadosDaConta, conectarArquivos, criarEquipe, temAcesso, escolherArquivosDoConvite } from './drive.js';
import { sistemaAntigoDisponivel, temSessaoAntiga, entrarSistemaAntigo, migrarDoSistemaAntigo, importarArquivo } from './migrar.js';
import { ic, esc, toast, loading, confirmar } from './ui.js';
import * as inicio from './pg-inicio.js';
import * as produtos from './pg-produtos.js';
import * as movimentar from './pg-movimentar.js';
import * as vendas from './pg-vendas.js';
import * as caixa from './pg-caixa.js';
import * as boxPg from './pg-box.js';
import * as eventos from './pg-eventos.js';
import * as configPg from './pg-config.js';

const BRAND = (window.APP_CONFIG || {}).BRAND || 'Yume';
document.title = `${BRAND} · Estoque`;
const app = document.getElementById('app');

const rotas = [
  [/^\/?$/, inicio.render, 'inicio'],
  [/^\/produtos$/, produtos.renderLista, 'produtos'],
  [/^\/produto\/([\w-]+)$/, produtos.renderDetalhe, 'produtos'],
  [/^\/movimentar$/, movimentar.render, 'produtos'],
  [/^\/vendas$/, vendas.render, 'vendas'],
  [/^\/caixa\/([\w-]+)$/, caixa.render, 'vendas'],
  [/^\/box$/, boxPg.render, 'box'],
  [/^\/box\/contagem$/, boxPg.renderContagem, 'box'],
  [/^\/eventos$/, eventos.renderLista, 'eventos'],
  [/^\/evento\/([\w-]+)$/, eventos.renderDetalhe, 'eventos'],
  [/^\/config$/, configPg.render, 'config'],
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
      <a href="#/config" data-k="config" class="so-desktop" style="display:none"><span class="pill">${ic('sliders')}</span>Configurações</a>
    </nav>
    <main id="view"></main>`;
  if (matchMedia('(min-width:900px)').matches) app.querySelector('.so-desktop').style.display = '';
  document.getElementById('syncBtn').onclick = tocarSync;
}

let seq = 0;
async function rotear() {
  const view = document.getElementById('view');
  if (!view) return;
  const path = location.hash.replace(/^#/, '') || '/';
  const meu = ++seq;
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

// ---------------------------------------------------------------- Primeira vez neste aparelho
function telaBoasVindas(msg = '') {
  const antigo = sistemaAntigoDisponivel();
  app.innerHTML = `
    <div class="login-wrap"><div class="login card" style="max-width:440px">
      <div class="brand-big">${ic('leaf')}${esc(BRAND)}</div>
      <h1 style="margin-bottom:4px">Estoque e vendas</h1>
      <p class="muted" style="margin-top:0">Agora os dados ficam no seu aparelho e no seu Google Drive 🌿</p>
      ${msg ? `<p class="small" style="color:var(--erro,#b3261e)">${esc(msg)}</p>` : ''}
      <div class="stack" style="text-align:left;gap:10px">
        ${antigo ? `<button class="btn full" id="bMigrar">${ic('download')}Trazer meus dados do sistema antigo</button>
          <p class="small muted" style="margin:-4px 0 6px">Para a primeira pessoa: copia produtos, estoque, vendas, eventos e fotos.</p>` : ''}
        ${googleConfigurado() ? `<button class="btn sec full" id="bConta">${ic('cloud')}Já uso o Yume: entrar com Google</button>
          <p class="small muted" style="margin:-4px 0 6px">Recebeu um convite? Abra o link que mandaram para você.</p>` : ''}
        <label class="btn sec full" style="cursor:pointer">${ic('backup')}Restaurar um arquivo de backup<input type="file" id="bArq" accept=".json,application/json" style="display:none"></label>
        <button class="btn ghost full" id="bZero">Começar do zero</button>
      </div>
      <p class="small muted" id="prog" style="margin:12px 0 0"></p>
    </div></div>`;
  const prog = document.getElementById('prog');
  const ocupado = (sim) => app.querySelectorAll('button,label.btn').forEach(b => { b.disabled = sim; b.style.pointerEvents = sim ? 'none' : ''; });
  const concluir = (r) => {
    toast(`Pronto! ${r.produtos} produtos e ${r.vendas} vendas no aparelho 🌿`);
    if (r.semFoto) setTimeout(() => toast(`${r.semFoto} foto(s) não puderam ser copiadas`, true), 2500);
    location.hash = '#/config';
    abrirApp();
  };
  document.getElementById('bMigrar')?.addEventListener('click', async () => {
    if (!(await temSessaoAntiga())) return telaLoginAntigo();
    ocupado(true);
    try { concluir(await migrarDoSistemaAntigo(t => prog.textContent = t)); }
    catch (e) { ocupado(false); prog.textContent = ''; toast(e.message, true); }
  });
  document.getElementById('bConta')?.addEventListener('click', () => entrarComGoogle({ volta: '#/', acao: 'conectar-conta', escolherConta: true }));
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

function telaLoginAntigo() {
  app.innerHTML = `
    <div class="login-wrap"><div class="login card">
      <div class="brand-big">${ic('leaf')}${esc(BRAND)}</div>
      <h1 style="margin-bottom:4px">Sistema antigo</h1>
      <p class="muted" style="margin-top:0">Entre com o e-mail e a senha que você usava, só para copiar os dados.</p>
      <form id="flogin" style="text-align:left">
        <div class="field"><label class="f">E-mail</label><input class="in" type="email" name="email" autocomplete="username" required></div>
        <div class="field"><label class="f">Senha</label><input class="in" type="password" name="senha" autocomplete="current-password" required></div>
        <button class="btn full" type="submit">Entrar e copiar</button>
      </form>
      <p class="small muted" id="prog"></p>
      <p class="small"><a href="#" id="voltar">Voltar</a></p>
    </div></div>`;
  document.getElementById('voltar').onclick = (e) => { e.preventDefault(); telaBoasVindas(); };
  document.getElementById('flogin').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Copiando...';
    const prog = document.getElementById('prog');
    try {
      await entrarSistemaAntigo(f.get('email'), f.get('senha'));
      const r = await migrarDoSistemaAntigo(t => prog.textContent = t);
      toast(`Pronto! ${r.produtos} produtos e ${r.vendas} vendas no aparelho 🌿`);
      location.hash = '#/config';
      abrirApp();
    } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = 'Entrar e copiar'; prog.textContent = ''; }
  };
}

// ---------------------------------------------------------------- Convite (link mandado pelo WhatsApp)
function telaConvite(ids, msg = '') {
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
  rotear();
}

(async function boot() {
  const retorno = await tratarRetornoDoGoogle();
  const temLocal = await abrir();
  await iniciarDrive();
  const convite = location.hash.match(/^#\/convite\/([\w-]+)\.([\w-]+)/);
  if (convite) return telaConvite([convite[1], convite[2]], retorno?.erro ? 'O Google não autorizou. Tente de novo.' : '');

  if (retorno?.acao === 'conectar-conta') {
    app.innerHTML = loading();
    try {
      const achou = await procurarDadosDaConta();
      if (!achou) return telaBoasVindas(`Não achei dados do Yume no Drive de ${emailGoogle()}. Se você recebeu um convite, abra o link do convite.`);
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
