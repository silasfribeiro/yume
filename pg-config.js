import { sb, S, q, todos, carregarTudo, salvarConfig } from './db.js';
import { exportarBackup, fotosUsadas, fotoBlob, listaLixeira } from './localdb.js';
import { importarArquivo } from './backup.js';
import { googleConfigurado, conectado, configDrive, tokenValido, emailGoogle, entrarComGoogle, sairDoGoogle, sincronizar, statusSync,
  aoMudarStatus, convidar, linkDeConvite, listarEquipe, removerDaEquipe, desconectar } from './drive.js';
import { corBadge, ic, esc, toast, modal, confirmar, baixarArquivo, $, cabecalho } from './ui.js';

export async function render(el) {
  el.innerHTML = `
    ${cabecalho({ titulo: 'Configurações', sub: 'Nuvem, backup, lixeira e guia' })}
    <p class="small muted" style="margin-top:0">Categorias, coleções, combos e locais de estoque agora ficam em <a href="#/produtos/categorias">Produtos</a>.</p>
    <div class="grid g2 stack-sm" style="align-items:start">
      <div class="stack">
        <div class="card" id="nuvem"></div>
      </div>
      <div class="stack">
        <div class="card"><h3>${ic('download')} App para Android e iPhone</h3>
          <p class="small" style="margin-top:6px">Instale o Yume no celular como app, em tela cheia. Ele se atualiza sozinho. No iPhone: abra no Safari › Compartilhar › Adicionar à Tela de Início.</p>
          <a class="btn sec" href="android.html">${ic('download')}Baixar o app Android</a></div>
        <a class="card" href="#/ajuda" style="display:block;text-decoration:none;color:inherit"><div class="row between"><h3>${ic('sparkle')} Guia do Yume</h3><span class="small muted">abrir ›</span></div>
          <p class="small" style="margin:6px 0 0">Como o app funciona, onde achar cada coisa e o tour guiado de novo.</p></a>
        <a class="card" href="#/lixeira" style="display:block;text-decoration:none;color:inherit"><div class="row between"><h3>${ic('trash')} Lixeira</h3><span class="small muted">${listaLixeira().length ? listaLixeira().length + ' item(ns) ›' : 'vazia ›'}</span></div>
          <p class="small" style="margin:6px 0 0">Excluiu algo sem querer? O que vocês apagam fica 30 dias aqui e dá para restaurar.</p></a>
        <div class="card"><h3>${ic('backup')} Relatório e backup</h3>
          <p class="small" style="margin-top:6px">Planilha do Excel com resumo geral, estoque por local, vendas por produto e por mês, venda direta e online, Box, eventos e todas as vendas.</p>
          <button class="btn" id="rel">${ic('download')}Baixar relatório (Excel)</button>
          <p class="small muted" style="margin:14px 0 6px">Backup em arquivo: guarda tudo, com as fotos, num arquivo que serve para restaurar o app. Com o Google Drive ligado, o Yume já guarda uma cópia por mês sozinho.</p>
          <div class="row"><button class="btn sec sm" id="bkp">${ic('backup')}Baixar backup completo</button>
          <label class="btn sec sm" style="cursor:pointer">${ic('download')}Restaurar backup<input type="file" id="rest" accept=".json,application/json" style="display:none"></label></div></div>
      </div>
    </div>`;

  $('#rel', el).onclick = async () => {
    const b = $('#rel', el); b.disabled = true; b.textContent = 'Gerando planilha...';
    try { const { gerarRelatorio } = await import('./relatorio.js'); await gerarRelatorio(); toast('Relatório baixado 📊'); }
    catch (e) { console.error(e); toast(e.message, true); }
    b.disabled = false; b.innerHTML = `${ic('download')}Baixar relatório (Excel)`;
  };
  $('#bkp', el).onclick = async () => {
    const b = $('#bkp', el); b.disabled = true; b.textContent = 'Gerando...';
    try {
      const dados = exportarBackup();
      // As fotos vão junto (em texto), para o arquivo restaurar tudo sozinho.
      dados.fotos = {};
      for (const id of fotosUsadas()) {
        const blob = await fotoBlob(id);
        if (blob) dados.fotos[id] = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      }
      baixarArquivo(`backup-yume-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(dados), 'application/json');
      toast('Backup baixado 🌿');
    } catch (e) { toast(e.message, true); }
    b.disabled = false; b.innerHTML = `${ic('backup')}Baixar backup completo`;
  };
  $('#rest', el).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!(await confirmar('Trocar <b>todos</b> os dados pelos do arquivo? Se o Google Drive estiver ligado, a troca vale para toda a equipe.', { ok: 'Restaurar', perigo: true }))) { e.target.value = ''; return; }
    try {
      const r = await importarArquivo(await f.text());
      await carregarTudo(); toast(`Backup restaurado: ${r.produtos} produtos 🌿`); window.rotear();
    } catch (err) { toast(err.message, true); }
  };
  desenharNuvem($('#nuvem', el));
}

// ---------------------------------------------------------------- Google Drive e equipe
async function desenharNuvem(card) {
  if (!card) return;
  if (!googleConfigurado()) {
    card.innerHTML = `<h3>${ic('cloud')} Google Drive e equipe</h3><p class="small">O login com Google ainda não foi configurado. Enquanto isso, os dados ficam só neste aparelho: baixe o backup de vez em quando.</p>`;
    return;
  }
  if (!conectado()) {
    card.innerHTML = `<h3>${ic('cloud')} Google Drive e equipe</h3>
      <p class="small" style="margin-top:6px">Guarde os dados na sua conta Google: ficam seguros se o celular sumir, e você pode convidar outra pessoa para usar os mesmos dados.</p>
      <button class="btn" id="ligar">${ic('cloud')}Guardar no meu Google Drive</button>
      <p class="small muted" style="margin-bottom:0">O Yume só enxerga os arquivos que ele mesmo cria no seu Drive.</p>`;
    $('#ligar', card).onclick = () => entrarComGoogle({ volta: '#/config', acao: 'criar-equipe', escolherConta: true });
    return;
  }
  const c = configDrive();
  const st = statusSync();
  const quando = c.ultimaSync ? new Date(c.ultimaSync).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ainda não';
  const estado = { ok: `Sincronizado (${quando})`, sincronizando: 'Sincronizando…', entrar: 'Precisa entrar de novo para sincronizar', offline: 'Sem internet: salvo no aparelho', erro: `Erro: ${st.msg}` }[st.fase] || '';
  card.innerHTML = `<h3>${ic('cloud')} Google Drive e equipe</h3>
    <div class="list" style="margin-top:6px">
      <div class="li"><div class="grow"><b>${esc(emailGoogle() || c.email || '')}</b><div class="small muted">${esc(estado)}</div></div>
        <button class="btn sec sm" id="sync">${ic('sync')}${tokenValido() ? 'Sincronizar' : 'Entrar'}</button></div>
    </div>
    <h3 style="margin-top:16px">${ic('users')} Administradores</h3>
    <div id="equipe" class="small muted">${tokenValido() ? 'carregando…' : 'Entre para ver a equipe.'}</div>
    ${tokenValido() ? `<form id="fconv" class="row" style="margin-top:10px;flex-wrap:wrap">
      <input class="in" type="email" name="email" placeholder="e-mail Google da pessoa" required style="flex:1;min-width:180px">
      <button class="btn sm">${ic('plus')}Convidar</button></form>
      <p class="small muted">A pessoa convidada entra como Administrador, com acesso total e os mesmos dados.</p>` : ''}
    <p class="small muted" style="margin-bottom:0">Uma cópia por mês é guardada sozinha na pasta “Yume · backups” do seu Drive.
      <a href="#" id="desligar">Desligar este aparelho do Drive</a></p>`;
  aoMudarStatusUmaVez(() => desenharNuvem(document.getElementById('nuvem')));
  $('#sync', card).onclick = async () => {
    if (!tokenValido()) return entrarComGoogle({ volta: '#/config' });
    try { await sincronizar(); await carregarTudo(); toast('Sincronizado 🌿'); window.rotear(); } catch (e) { toast(e.message, true); }
  };
  $('#desligar', card).onclick = async (e) => {
    e.preventDefault();
    if (!(await confirmar('Parar de sincronizar <b>este aparelho</b>? Os dados continuam aqui e no Drive.', { ok: 'Desligar' }))) return;
    await desconectar(); sairDoGoogle(); window.rotear();
  };
  if (!tokenValido()) return;
  const lista = $('#equipe', card);
  try {
    const pessoas = await listarEquipe();
    const voce = emailGoogle();
    lista.innerHTML = `<div class="list">${pessoas.map(p => `<div class="li"><div class="grow"><b>${esc(p.displayName || p.emailAddress)}</b>
      <div class="small muted">${esc(p.emailAddress)} · ${p.role === 'owner' ? 'criou a equipe (os arquivos ficam no Drive dele/dela)' : 'Administrador'}${p.emailAddress === voce ? ' · você' : ''}</div></div>
      ${p.role !== 'owner' && c.dono ? `<button class="btn ghost icon-only" data-tirar="${p.id}" data-nome="${esc(p.emailAddress)}" title="Tirar acesso">${ic('trash')}</button>` : ''}</div>`).join('')}</div>`;
    lista.querySelectorAll('[data-tirar]').forEach(b => b.onclick = async () => {
      if (!(await confirmar(`Tirar o acesso de <b>${b.dataset.nome}</b>? A pessoa deixa de ver e alterar os dados.`, { ok: 'Tirar acesso', perigo: true }))) return;
      try { await removerDaEquipe(b.dataset.tirar); toast('Acesso removido'); desenharNuvem(card); } catch (e) { toast(e.message, true); }
    });
  } catch (e) { lista.textContent = 'Não consegui carregar a equipe agora.'; }
  $('#fconv', card).onsubmit = async (e) => {
    e.preventDefault();
    const email = new FormData(e.target).get('email').trim();
    const b = e.target.querySelector('button'); b.disabled = true;
    try {
      await convidar(email);
      const link = linkDeConvite();
      const texto = `Oi! Te convidei para usar o Yume com os mesmos dados. Abra este link no celular e entre com a sua conta Google (${email}):\n${link}`;
      modal(`<div class="mh"><h2>Convite enviado</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
        <p class="small">O Google avisou <b>${esc(email)}</b> por e-mail. Agora mande este link para a pessoa abrir no celular:</p>
        <textarea class="in" readonly style="height:110px">${esc(texto)}</textarea>
        <div class="row" style="margin-top:10px"><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">Mandar no WhatsApp</a>
        <button class="btn sec" id="copiar">${ic('copy')}Copiar</button></div>`, {
        onMount: (m) => { $('#copiar', m).onclick = async () => { try { await navigator.clipboard.writeText(texto); toast('Copiado'); } catch (_) { toast('Não deu para copiar', true); } }; },
      });
      desenharNuvem(card);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  };
}

let ouvindo = false;
function aoMudarStatusUmaVez(fn) {
  if (ouvindo) return;
  ouvindo = true;
  let ultimo = statusSync().fase;
  aoMudarStatus((st) => { if (st.fase !== ultimo) { ultimo = st.fase; fn(); } });
}
