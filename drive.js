// Login com a conta Google e sincronização com o Google Drive. Não existe servidor:
// os dados ficam numa pasta "Yume · dados" no Drive de quem criou a equipe, e cada
// pessoa convidada (Administrador) tem acesso a esses arquivos pela própria conta.
//
// Permissão pedida: drive.file — o Yume só enxerga os arquivos que ele mesmo criou
// ou que a pessoa escolheu na janela do Google. O resto do Drive fica invisível.
//
// Arquivos no Drive:
//   yume-dados.json  → produtos, estoque, vendas, eventos… (pequeno, muda sempre)
//   yume-fotos.json  → fotos dos produtos (maior, muda pouco)
//   Yume · backups/  → uma cópia por mês, no Drive de cada pessoa

import { exportar, exportarBackup, merge, temNovidade, substituirEstado, aoMudar, kvGet, kvSet,
  fotosUsadas, idsDeFotos, fotoBlob, guardarFoto, VERSAO_DADOS, definirAutor } from './localdb.js';

const cfgApp = window.APP_CONFIG || {};
const CLIENT_ID = cfgApp.GOOGLE_CLIENT_ID || '';
const API_KEY = cfgApp.GOOGLE_API_KEY || '';
const APP_ID = cfgApp.GOOGLE_APP_ID || '';
const ESCOPOS = 'https://www.googleapis.com/auth/drive.file openid email profile';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export const googleConfigurado = () => CLIENT_ID.endsWith('.apps.googleusercontent.com');

// ---------------------------------------------------------------- Estado da sincronização
let cfg = null; // { dadosId, fotosId, dono, versao, versaoFotos, email, nome, ultimoBackup, pastaBackupId }
let sujo = false;
let status = { fase: 'local', msg: '' }; // local | ok | sincronizando | entrar | erro | offline
const ouvintesStatus = [];

export const configDrive = () => cfg;
export const conectado = () => !!cfg?.dadosId;
export const statusSync = () => status;
export function aoMudarStatus(fn) { ouvintesStatus.push(fn); }
function setStatus(fase, msg = '') {
  status = { fase, msg, quando: Date.now() };
  for (const fn of ouvintesStatus) try { fn(status); } catch (_) {}
}
async function salvarCfg() { await kvSet('drive', cfg); }

let ligado = false;
export async function iniciarDrive() {
  if (!cfg) cfg = (await kvGet('drive')) || null;
  atualizarAutor();
  sujo = !!(await kvGet('sujo'));
  if (!ligado) {
    ligado = true;
    aoMudar((info) => {
      if (info?.remoto) return;
      sujo = true; kvSet('sujo', true);
      agendar(4000);
    });
    setInterval(() => agendar(0), 2 * 60 * 1000);
    let escondidoEm = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { escondidoEm = Date.now(); return; }
      if (escondidoEm && Date.now() - escondidoEm > 3 * 60e3 && renovarAcessoSeVenceu()) return;
      agendar(300);
    });
    window.addEventListener('online', () => agendar(300));
  }
  if (conectado()) {
    setStatus(tokenValido() ? 'ok' : 'entrar', tokenValido() ? '' : 'Toque para sincronizar');
    agendar(500);
  }
}

// ---------------------------------------------------------------- Login (redirecionamento, funciona no iPhone)
// O token vale ~1 hora. Usamos o redirecionamento do Google (não janela pop-up), que
// funciona também no app instalado na tela de início do iPhone.
const TOKEN_KEY = 'yume_google_token';

function lerToken() {
  try { return JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null'); } catch (_) { return null; }
}
export function tokenValido() {
  const t = lerToken();
  return !!(t && t.exp > Date.now() + 60_000);
}
const token = () => lerToken()?.t;
export const emailGoogle = () => lerToken()?.email || cfg?.email || '';
/** Primeiro nome de quem está usando (aparece em "quem fez"). */
export function nomeUsuario() {
  const n = lerToken()?.nome || cfg?.nome || localStorage.getItem('yume_nome') || '';
  if (n) return n.split(' ')[0];
  const e = emailGoogle();
  return e ? e.split('@')[0] : '';
}
function atualizarAutor() {
  const t = lerToken();
  if (t?.nome) localStorage.setItem('yume_nome', t.nome);
  definirAutor(nomeUsuario() || null);
}

/** Chame no início do app: se voltou do Google com o token, guarda e devolve para onde estava. */
export async function tratarRetornoDoGoogle() {
  const h = location.hash;
  if (!/access_token=|error=/.test(h)) return null;
  const p = new URLSearchParams(h.replace(/^#/, ''));
  let volta = '#/';
  try { const st = JSON.parse(atob(p.get('state') || '')); volta = st.volta || '#/'; } catch (_) {}
  history.replaceState(null, '', location.pathname + location.search + volta);
  let silencioso = false; try { silencioso = !!JSON.parse(atob(p.get('state') || '')).silencioso; } catch (_) {}
  if (p.get('error')) {
    // Renovação automática que não deu (ex.: saiu da conta Google): espera um tempo antes de tentar de novo
    if (silencioso) { localStorage.setItem('yume_renovar_falhou', String(Date.now())); return { volta, silencioso: true }; }
    return { erro: p.get('error'), volta };
  }
  localStorage.removeItem('yume_renovar_falhou');
  const t = { t: p.get('access_token'), exp: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000 };
  localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
  try {
    const u = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + t.t } })).json();
    t.email = u.email; t.nome = u.name;
    localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
    if (u.name) localStorage.setItem('yume_nome', u.name);
  } catch (_) {}
  return { ok: true, volta, acao: (() => { try { return JSON.parse(atob(p.get('state'))).acao; } catch (_) { return null; } })() };
}

/** Vai para a tela do Google e volta para [volta] (rota do app). [acao] é lembrada para depois. */
export function entrarComGoogle({ volta = location.hash || '#/', acao = null, escolherConta = false, silencioso = false } = {}) {
  const redirect = location.origin + location.pathname;
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'token',
    scope: ESCOPOS,
    include_granted_scopes: 'true',
    state: btoa(JSON.stringify({ volta, acao, silencioso })),
  });
  const email = emailGoogle();
  if (email && !escolherConta) q.set('login_hint', email);
  if (escolherConta) q.set('prompt', 'select_account');
  else if (silencioso) q.set('prompt', 'none'); // volta na hora, sem mostrar nada, se a conta já está conectada
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + q;
}

/**
 * O acesso ao Google vale 1 hora. Quando vence, o app vai ao Google e volta sozinho
 * (em menos de um segundo, sem pedir nada), em vez de mostrar "Toque para sincronizar".
 * Só faz isso em momentos seguros: ao abrir o app ou ao voltar para ele, sem nada aberto na tela.
 */
export function renovarAcessoSeVenceu() {
  if (!conectado() || tokenValido() || !navigator.onLine || !lerToken()) return false;
  const agora = Date.now();
  if (agora - Number(localStorage.getItem('yume_renovar_falhou') || 0) < 6 * 3600e3) return false; // não deu da última vez
  if (agora - Number(sessionStorage.getItem('yume_renovar_tentou') || 0) < 2 * 60e3) return false;  // evita ficar em volta
  if (document.querySelector('.modal-bg, .cart-bar')) return false; // tem algo sendo feito na tela
  sessionStorage.setItem('yume_renovar_tentou', String(agora));
  entrarComGoogle({ volta: location.hash || '#/', silencioso: true });
  return true;
}

export function sairDoGoogle() {
  const t = token();
  localStorage.removeItem(TOKEN_KEY);
  if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }).catch(() => {});
}

// ---------------------------------------------------------------- Drive (REST)
class SemLogin extends Error {}

async function api(url, opts = {}) {
  if (!tokenValido()) throw new SemLogin('Entre com a conta Google para sincronizar.');
  const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token(), ...(opts.headers || {}) } });
  if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); throw new SemLogin('O acesso ao Google expirou. Toque para entrar de novo.'); }
  if (!r.ok) {
    let det = ''; try { det = (await r.json()).error?.message || ''; } catch (_) {}
    const e = new Error(`Google Drive respondeu ${r.status}${det ? ': ' + det : ''}`); e.status = r.status; throw e;
  }
  return r;
}
const json = (r) => r.json();

async function meta(id, campos = 'id,name,version,modifiedTime') {
  return json(await api(`${API}/files/${id}?fields=${campos}&supportsAllDrives=true`));
}
async function baixar(id) {
  return json(await api(`${API}/files/${id}?alt=media&supportsAllDrives=true`));
}
async function enviar(id, conteudo) {
  const r = await api(`${UPLOAD}/files/${id}?uploadType=media&fields=version&supportsAllDrives=true`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(conteudo),
  });
  return (await r.json()).version;
}
async function criarArquivo(nome, conteudo, pai, mime = 'application/json') {
  const fronteira = 'yume' + Math.random().toString(36).slice(2);
  const metaDados = { name: nome, mimeType: mime, ...(pai ? { parents: [pai] } : {}) };
  const corpo = `--${fronteira}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaDados)}\r\n` +
    `--${fronteira}\r\nContent-Type: ${mime}\r\n\r\n${conteudo == null ? '' : JSON.stringify(conteudo)}\r\n--${fronteira}--`;
  const r = await api(`${UPLOAD}/files?uploadType=multipart&fields=id,version`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${fronteira}` }, body: corpo,
  });
  return r.json();
}
async function criarPasta(nome, pai) {
  const r = await api(`${API}/files?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder', ...(pai ? { parents: [pai] } : {}) }),
  });
  return (await r.json()).id;
}
async function procurar(nome) {
  const q = encodeURIComponent(`name = '${nome}' and trashed = false`);
  const r = await json(await api(`${API}/files?q=${q}&fields=files(id,name,owners(emailAddress),modifiedTime)&orderBy=modifiedTime desc&includeItemsFromAllDrives=true&supportsAllDrives=true`));
  return r.files || [];
}

// ---------------------------------------------------------------- Fotos <-> arquivo do Drive
const blobParaBase64 = (b) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(b); });
const base64ParaBlob = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: 'image/jpeg' }); };

async function pacoteDeFotos(ids) {
  const out = {};
  for (const id of ids) { const b = await fotoBlob(id); if (b) out[id] = await blobParaBase64(b); }
  return out;
}

async function sincronizarFotos() {
  const usadas = fotosUsadas();
  const locais = new Set(await idsDeFotos());
  const m = await meta(cfg.fotosId, 'version');
  let remotas = null;
  if (String(m.version) !== String(cfg.versaoFotos)) {
    remotas = await baixar(cfg.fotosId);
    for (const [id, b64] of Object.entries(remotas || {})) {
      if (!locais.has(id)) { await guardarFoto(base64ParaBlob(b64), id); locais.add(id); }
    }
    cfg.versaoFotos = m.version;
  }
  // Envia se alguma foto em uso ainda não está no Drive.
  const noDrive = remotas ? new Set(Object.keys(remotas)) : new Set(cfg.fotosNoDrive || []);
  const faltam = [...usadas].filter(id => !noDrive.has(id) && locais.has(id));
  if (faltam.length) {
    const todas = remotas || (await baixar(cfg.fotosId)) || {};
    const pacote = { ...todas, ...(await pacoteDeFotos(faltam)) };
    // Só mantém fotos que algum produto ainda usa (o arquivo não cresce à toa).
    for (const id of Object.keys(pacote)) if (!usadas.has(id)) delete pacote[id];
    cfg.versaoFotos = await enviar(cfg.fotosId, pacote);
    cfg.fotosNoDrive = Object.keys(pacote);
  } else if (remotas) {
    cfg.fotosNoDrive = Object.keys(remotas);
  }
}

// ---------------------------------------------------------------- Sincronizar
let timer = null;
let rodando = null;
function agendar(ms) {
  if (!conectado()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { sincronizar().catch(() => {}); }, ms);
}

export async function sincronizar() {
  if (!conectado()) return;
  if (rodando) return rodando;
  rodando = (async () => {
    if (!navigator.onLine) { setStatus('offline', 'Sem internet. Os dados estão salvos no aparelho.'); return; }
    if (!tokenValido()) { if (document.visibilityState === 'visible' && location.hash.replace(/^#/, '').split('/')[1] !== 'caixa' && renovarAcessoSeVenceu()) return; setStatus('entrar', 'Toque para sincronizar'); return; }
    setStatus('sincronizando');
    try {
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        const m = await meta(cfg.dadosId, 'version');
        let precisaEnviar = sujo;
        if (String(m.version) !== String(cfg.versao)) {
          const remoto = await baixar(cfg.dadosId);
          if ((remoto?.v || 1) > VERSAO_DADOS) {
            setStatus('erro', 'Existe uma versão nova do Yume. Feche e abra o app para atualizar.');
            return;
          }
          const local = exportar();
          const junto = merge(local, remoto);
          if (temNovidade(junto, local)) await substituirEstado(junto);
          precisaEnviar = temNovidade(junto, remoto);
          cfg.versao = m.version;
        }
        if (precisaEnviar) {
          // Alguém mudou o arquivo enquanto juntávamos? Junta de novo antes de enviar.
          const m2 = await meta(cfg.dadosId, 'version');
          if (String(m2.version) !== String(cfg.versao)) continue;
          sujo = false; await kvSet('sujo', false);
          cfg.versao = await enviar(cfg.dadosId, exportar());
        }
        break;
      }
      await sincronizarFotos();
      await backupMensal();
      cfg.ultimaSync = Date.now();
      await salvarCfg();
      setStatus('ok');
    } catch (e) {
      console.error(e);
      if (e instanceof SemLogin) setStatus('entrar', e.message);
      else if (!navigator.onLine) setStatus('offline', 'Sem internet. Os dados estão salvos no aparelho.');
      else setStatus('erro', e.message);
      throw e;
    } finally {
      rodando = null;
    }
  })();
  return rodando;
}

// Uma cópia por mês no Drive de quem está usando (cada Administrador tem a sua).
async function backupMensal() {
  const mes = new Date().toISOString().slice(0, 7);
  if (cfg.ultimoBackup === mes) return;
  if (!cfg.pastaBackupId) cfg.pastaBackupId = await criarPasta('Yume · backups');
  await criarArquivo(`Yume backup ${mes}.json`, exportarBackup(), cfg.pastaBackupId);
  cfg.ultimoBackup = mes;
}

// ---------------------------------------------------------------- Equipe
/** Primeira pessoa: cria a pasta e os arquivos no próprio Drive com os dados do aparelho. */
export async function criarEquipe() {
  const pasta = await criarPasta('Yume · dados');
  const dados = await criarArquivo('yume-dados.json', exportar(), pasta);
  const fotos = await criarArquivo('yume-fotos.json', await pacoteDeFotos([...fotosUsadas()]), pasta);
  cfg = { dadosId: dados.id, fotosId: fotos.id, pastaId: pasta, dono: true, versao: dados.version, versaoFotos: fotos.version,
    fotosNoDrive: [...fotosUsadas()], email: emailGoogle() };
  sujo = false; await kvSet('sujo', false);
  await salvarCfg();
  setStatus('ok');
  iniciarDrive();
}

/** Mesma conta em outro aparelho: acha os arquivos que o Yume criou nesse Drive. */
export async function procurarDadosDaConta() {
  const [d] = await procurar('yume-dados.json');
  const [f] = await procurar('yume-fotos.json');
  return d && f ? { dadosId: d.id, fotosId: f.id } : null;
}

/** Liga este aparelho a arquivos já existentes (troca os dados locais pelos do Drive). */
export async function conectarArquivos({ dadosId, fotosId }) {
  const m = await meta(dadosId, 'version,owners(emailAddress),capabilities(canShare)');
  const remoto = await baixar(dadosId);
  await substituirEstado(remoto);
  cfg = { dadosId, fotosId, dono: (m.owners || []).some(o => o.emailAddress === emailGoogle()), versao: m.version, versaoFotos: null, email: emailGoogle() };
  sujo = false; await kvSet('sujo', false);
  await sincronizarFotos();
  await salvarCfg();
  setStatus('ok');
  iniciarDrive();
}

/** Link para mandar ao convidado (abre o Yume já na tela do convite). */
export function linkDeConvite() {
  return `${location.origin}${location.pathname}#/convite/${cfg.dadosId}.${cfg.fotosId}`;
}

/** Dá acesso de edição aos dois arquivos para o e-mail (o Google também avisa por e-mail). */
export async function convidar(email) {
  const corpo = JSON.stringify({ type: 'user', role: 'writer', emailAddress: email.trim() });
  const msg = encodeURIComponent('Convite para usar o Yume (estoque e vendas). Abra o link que vou te mandar no WhatsApp.');
  for (const id of [cfg.dadosId, cfg.fotosId]) {
    await api(`${API}/files/${id}/permissions?sendNotificationEmail=true&emailMessage=${msg}&supportsAllDrives=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo,
    });
  }
}

export async function listarEquipe() {
  const r = await json(await api(`${API}/files/${cfg.dadosId}/permissions?fields=permissions(id,emailAddress,displayName,role)&supportsAllDrives=true`));
  return (r.permissions || []).filter(p => p.emailAddress);
}

export async function removerDaEquipe(permId) {
  for (const id of [cfg.dadosId, cfg.fotosId]) {
    try { await api(`${API}/files/${id}/permissions/${permId}?supportsAllDrives=true`, { method: 'DELETE' }); }
    catch (e) { if (e.status !== 404) throw e; }
  }
}

/** Desliga este aparelho do Drive (os dados continuam no aparelho e no Drive). */
export async function desconectar() {
  cfg = null; await kvSet('drive', null);
  setStatus('local');
}

// ---------------------------------------------------------------- Janela do Google para escolher os arquivos do convite
function carregarScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Não consegui carregar o Google. Confira a internet.'));
    document.head.appendChild(s);
  });
}

/**
 * Com a permissão drive.file, o convidado precisa "abrir" os arquivos uma vez pela janela
 * do Google. A janela já mostra só os dois arquivos do Yume: é tocar nos dois e confirmar.
 */
export async function escolherArquivosDoConvite(ids) {
  await carregarScript('https://apis.google.com/js/api.js');
  await new Promise((res) => window.gapi.load('picker', res));
  const g = window.google.picker;
  return new Promise((res) => {
    const view = new g.DocsView(g.ViewId.DOCS).setFileIds(ids.join(',')).setMode(g.DocsViewMode.LIST);
    const p = new g.PickerBuilder()
      .addView(view)
      .enableFeature(g.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token())
      .setDeveloperKey(API_KEY)
      .setAppId(APP_ID)
      .setTitle('Toque nos 2 arquivos do Yume e em "Selecionar"')
      .setCallback((d) => {
        if (d.action === g.Action.PICKED) res((d.docs || []).map(x => x.id));
        else if (d.action === g.Action.CANCEL) res(null);
      })
      .build();
    p.setVisible(true);
  });
}

/** Já tem acesso aos arquivos (ex.: o dono, ou quem já escolheu antes)? */
export async function temAcesso(id) {
  try { await meta(id, 'id'); return true; } catch (e) { if (e instanceof SemLogin) throw e; return false; }
}
