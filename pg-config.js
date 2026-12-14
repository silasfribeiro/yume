import { sb, S, q, todos, carregarTudo, salvarConfig } from './db.js';
import { exportarBackup, fotosUsadas, fotoBlob } from './localdb.js';
import { importarArquivo } from './backup.js';
import { googleConfigurado, conectado, configDrive, tokenValido, emailGoogle, entrarComGoogle, sairDoGoogle, sincronizar, statusSync,
  aoMudarStatus, convidar, linkDeConvite, listarEquipe, removerDaEquipe, desconectar } from './drive.js';
import { corBadge, ic, esc, toast, modal, confirmar, baixarArquivo, $ } from './ui.js';
import { cartaoCombos, ligarCombos } from './pg-combos.js';

const CORES = ['#A6C969', '#CADBB7', '#FEE398', '#EFF2EE', '#F6F1DB', '#D9C2E0', '#F4C7C3', '#BFD8E8'];

function editar(tabela, item, campos) {
  const d = item || {};
  modal(`<div class="mh"><h2>${item ? 'Editar' : 'Adicionar'}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <form id="fx">
      <div class="field"><label class="f">Nome</label><input class="in" name="nome" required value="${esc(d.nome || '')}"></div>
      ${campos.includes('cor') ? `<label class="f">Cor da etiqueta</label><div class="row field" id="cores">${CORES.map(c => `<button type="button" data-c="${c}" title="${c}" style="width:34px;height:34px;border-radius:50%;background:${c};border:3px solid ${(d.cor || CORES[0]) === c ? 'var(--oliva)' : 'var(--borda-forte)'};cursor:pointer"></button>`).join('')}
        <label id="outraCor" title="Outra cor" style="position:relative;height:34px;padding:0 12px;border-radius:999px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:800;font-size:.85rem;border:3px solid ${d.cor && !CORES.includes(d.cor) ? 'var(--oliva)' : 'var(--borda-forte)'};${d.cor && !CORES.includes(d.cor) ? corBadge(d.cor) : 'background:conic-gradient(from 0deg,#F4C7C3,#FEE398,#A6C969,#BFD8E8,#D9C2E0,#F4C7C3)'}">
          <span>${ic('plus')}</span>Outras
          <input type="color" id="corIn" value="${d.cor && /^#[0-9a-f]{6}$/i.test(d.cor) ? d.cor : '#A6C969'}" style="position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;border:0;padding:0"></label></div>
      <div class="row field"><span class="small muted">Prévia:</span><span class="badge" id="previa" style="${corBadge(d.cor || CORES[0])}">${esc(d.nome || 'Etiqueta')}</span></div>` : ''}
      ${campos.includes('descricao') ? `<div class="field"><label class="f">Descrição</label><textarea class="in" name="descricao">${esc(d.descricao || '')}</textarea></div>` : ''}
      <button class="btn full">${ic('check')}Salvar</button></form>`, {
    onMount: (m, close) => {
      let cor = d.cor || CORES[0];
      const cs = $('#cores', m);
      const marcar = (el) => { cs.querySelectorAll('button,#outraCor').forEach(x => x.style.borderColor = x === el ? 'var(--oliva)' : 'var(--borda-forte)'); const p = $('#previa', m); p.setAttribute('style', corBadge(cor)); p.textContent = m.querySelector('[name=nome]').value || 'Etiqueta'; };
      if (cs) {
        cs.onclick = e => { const b = e.target.closest('button[data-c]'); if (!b) return; cor = b.dataset.c; marcar(b); };
        const ci = $('#corIn', m), oc = $('#outraCor', m);
        ci.oninput = () => { cor = ci.value; const [bg, fg] = corBadge(cor).split(';'); oc.style.background = bg.split(':')[1]; oc.style.color = fg.split(':')[1]; marcar(oc); };
        m.querySelector('[name=nome]').addEventListener('input', () => { $('#previa', m).textContent = m.querySelector('[name=nome]').value || 'Etiqueta'; });
      }
      $('#fx', m).onsubmit = async e => {
        e.preventDefault(); const f = new FormData(e.target);
        const reg = { nome: f.get('nome').trim() };
        if (campos.includes('cor')) reg.cor = cor;
        if (campos.includes('descricao')) reg.descricao = f.get('descricao').trim() || null;
        if (tabela === 'locais' && !item) reg.tipo = 'outro';
        try {
          if (item) await q(sb.from(tabela).update(reg).eq('id', item.id)); else await q(sb.from(tabela).insert(reg));
          await carregarTudo(); close(); toast('Salvo'); window.rotear();
        } catch (err) { toast(/duplicate/i.test(err.message) ? 'Já existe um com esse nome' : err.message, true); }
      };
    }
  });
}

export async function render(el) {
  const locais = S.locais.filter(l => l.tipo !== 'evento');
  const tipoNome = { atelie: 'Estoque principal', box: 'Box', outro: 'Outro' };
  const usados = (campo, id) => S.produtos.filter(p => p[campo] === id).length;

  el.innerHTML = `
    <div class="page-head"><h1>Configurações</h1></div>
    <div class="grid g2 stack-sm" style="align-items:start">
      <div class="card"><div class="row between"><h3>Categorias</h3><button class="btn sm" data-add="categorias">${ic('plus')}Nova</button></div>
        <div class="list">${S.categorias.map(c => `<div class="li"><span class="badge" style="${corBadge(c.cor)}">${esc(c.nome)}</span><span class="grow small muted">${usados('categoria_id', c.id)} produto(s)</span>
          <button class="btn ghost icon-only" data-ed="categorias" data-id="${c.id}">${ic('edit')}</button><button class="btn ghost icon-only" data-del="categorias" data-id="${c.id}">${ic('trash')}</button></div>`).join('')}</div></div>
      <div class="stack">
        <div class="card"><div class="row between"><h3>Coleções</h3><button class="btn sm" data-add="colecoes">${ic('plus')}Nova</button></div>
          ${S.colecoes.length ? `<div class="list">${S.colecoes.map(c => `<div class="li"><div class="grow"><b>${esc(c.nome)}</b><div class="small muted">${usados('colecao_id', c.id)} produto(s)</div></div>
            <button class="btn ghost icon-only" data-ed="colecoes" data-id="${c.id}">${ic('edit')}</button><button class="btn ghost icon-only" data-del="colecoes" data-id="${c.id}">${ic('trash')}</button></div>`).join('')}</div>` : '<p class="small muted">Ex.: "Poções & Feitiços", "Outono"...</p>'}</div>
        <div class="card"><div class="row between"><h3>Locais de estoque</h3><button class="btn sm" data-add="locais">${ic('plus')}Novo</button></div>
          <div class="list">${locais.map(l => `<div class="li"><div class="grow"><b>${esc(l.nome)}</b>${l.ativo === false ? ' <span class="badge nevoa">inativo</span>' : ''}<div class="small muted">${tipoNome[l.tipo]}</div></div>
            <button class="btn ghost icon-only" data-ed="locais" data-id="${l.id}">${ic('edit')}</button>${l.tipo === 'outro' ? `<button class="btn ghost icon-only" data-del="locais" data-id="${l.id}">${ic('trash')}</button>` : ''}</div>`).join('')}</div>
          <p class="small muted" style="margin-bottom:0">Os custos do Box (aluguel/comissão) ficam na tela do Box.</p></div>
        ${cartaoCombos()}
        <div class="card" id="nuvem"></div>
        <div class="card"><h3>📱 App para Android</h3>
          <p class="small" style="margin-top:6px">Instale o Yume no celular como app, em tela cheia. Ele se atualiza sozinho. No iPhone: abra no Safari › Compartilhar › Adicionar à Tela de Início.</p>
          <a class="btn sec" href="android.html">${ic('download')}Baixar o app Android</a></div>
        <div class="card"><h3>📊 Relatório e backup</h3>
          <p class="small" style="margin-top:6px">Planilha do Excel com resumo geral, estoque por local, vendas por produto e por mês, venda direta e online, Box, eventos e todas as vendas.</p>
          <button class="btn" id="rel">${ic('download')}Baixar relatório (Excel)</button>
          <p class="small muted" style="margin:14px 0 6px">Backup em arquivo: guarda tudo, com as fotos, num arquivo que serve para restaurar o app. Com o Google Drive ligado, o Yume já guarda uma cópia por mês sozinho.</p>
          <div class="row"><button class="btn sec sm" id="bkp">${ic('backup')}Baixar backup completo</button>
          <label class="btn sec sm" style="cursor:pointer">${ic('download')}Restaurar backup<input type="file" id="rest" accept=".json,application/json" style="display:none"></label></div></div>
      </div>
    </div>`;

  ligarCombos(el);
  const lista = t => t === 'categorias' ? S.categorias : t === 'colecoes' ? S.colecoes : S.locais;
  const campos = t => t === 'categorias' ? ['cor'] : t === 'colecoes' ? ['descricao'] : [];
  el.querySelectorAll('[data-add]').forEach(b => b.onclick = () => editar(b.dataset.add, null, campos(b.dataset.add)));
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => editar(b.dataset.ed, lista(b.dataset.ed).find(x => x.id === b.dataset.id), campos(b.dataset.ed)));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const t = b.dataset.del, item = lista(t).find(x => x.id === b.dataset.id);
    const extra = t === 'locais' ? '' : ' Os produtos dessa categoria/coleção ficam "sem".';
    if (!(await confirmar(`Excluir <b>${esc(item.nome)}</b>?${extra}`, { ok: 'Excluir', perigo: true }))) return;
    try { await q(sb.from(t).delete().eq('id', item.id)); await carregarTudo(); toast('Excluído'); window.rotear(); }
    catch (e) {
      if (t === 'locais' && /foreign key|violates/i.test(e.message)) {
        if (await confirmar('Esse local já tem histórico de estoque, então não dá pra excluir. Quer <b>desativar</b>? (Antes, transfira o que sobrou nele.)', { ok: 'Desativar' })) {
          await q(sb.from('locais').update({ ativo: false }).eq('id', item.id)); await carregarTudo(); window.rotear();
        }
      } else toast(e.message, true);
    }
  });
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
    card.innerHTML = `<h3>☁️ Google Drive e equipe</h3><p class="small">O login com Google ainda não foi configurado. Enquanto isso, os dados ficam só neste aparelho: baixe o backup de vez em quando.</p>`;
    return;
  }
  if (!conectado()) {
    card.innerHTML = `<h3>☁️ Google Drive e equipe</h3>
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
  card.innerHTML = `<h3>☁️ Google Drive e equipe</h3>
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
