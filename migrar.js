// Traz os dados do sistema antigo (Supabase) para o aparelho, uma vez só.
// Usa o login que já estava salvo neste navegador; se não houver, pede e-mail e senha.
// As fotos são baixadas e guardadas no aparelho (depois vão para o Drive).

import { substituirPorBackup, guardarFoto, pedirArmazenamentoPersistente } from './localdb.js';

const TABELAS = ['categorias', 'colecoes', 'locais', 'eventos', 'produtos', 'vendas', 'venda_itens', 'movimentacoes', 'contagens', 'configuracoes'];

const cfg = window.APP_CONFIG || {};
export const sistemaAntigoDisponivel = () => /^https:\/\//.test(cfg.SUPABASE_URL || '') && (cfg.SUPABASE_ANON_KEY || '').length > 20;

let cliente = null;
async function supa() {
  if (cliente) return cliente;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  cliente = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  return cliente;
}

/** Já tem login do sistema antigo neste navegador? */
export async function temSessaoAntiga() {
  if (!sistemaAntigoDisponivel()) return false;
  try { const { data } = await (await supa()).auth.getSession(); return !!data.session; } catch (_) { return false; }
}

export async function entrarSistemaAntigo(email, senha) {
  const { error } = await (await supa()).auth.signInWithPassword({ email, password: senha });
  if (error) throw new Error('E-mail ou senha incorretos');
}

async function todos(sb, t) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from(t).select('*').range(i, i + 999);
    if (error) throw new Error(`${t}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

/** Copia tudo. [progresso](texto) recebe o andamento. */
export async function migrarDoSistemaAntigo(progresso = () => {}) {
  const sb = await supa();
  const backup = {};
  for (const t of TABELAS) {
    progresso(`Copiando ${t.replace('_', ' ')}…`);
    backup[t] = await todos(sb, t);
  }
  const semFoto = await trazerFotos(backup, progresso);
  progresso('Guardando no aparelho…');
  await substituirPorBackup(backup);
  await pedirArmazenamentoPersistente();
  return { produtos: backup.produtos.length, vendas: backup.vendas.length, semFoto };
}

/** Restaura um arquivo de backup (do sistema antigo ou do novo). */
export async function importarArquivo(texto, progresso = () => {}) {
  const b = JSON.parse(texto);
  if (!Array.isArray(b.produtos) || !Array.isArray(b.locais)) throw new Error('Esse arquivo não parece um backup do Yume.');
  // Backup novo: as fotos vêm dentro do arquivo.
  for (const [id, b64] of Object.entries(b.fotos || {})) {
    const bin = atob(b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await guardarFoto(new Blob([u], { type: 'image/jpeg' }), id);
  }
  const semFoto = await trazerFotos(b, progresso);
  await substituirPorBackup(b);
  await pedirArmazenamentoPersistente();
  return { produtos: b.produtos.length, vendas: (b.vendas || []).length, semFoto };
}

// Fotos que ainda são links da internet (Supabase) viram fotos guardadas no aparelho.
async function trazerFotos(b, progresso) {
  const comLink = (b.produtos || []).filter(p => /^https?:\/\//.test(p.foto_url || ''));
  let n = 0, falhas = 0;
  for (const p of comLink) {
    progresso(`Baixando fotos… ${++n} de ${comLink.length}`);
    try {
      const r = await fetch(p.foto_url);
      if (!r.ok) throw new Error(r.status);
      const id = crypto.randomUUID();
      await guardarFoto(await r.blob(), id);
      p.foto_url = 'foto:' + id;
    } catch (_) {
      falhas++;
    }
  }
  return falhas;
}
