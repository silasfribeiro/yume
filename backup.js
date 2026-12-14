// Restaura um arquivo de backup do Yume (com as fotos dentro).

import { substituirPorBackup, guardarFoto, pedirArmazenamentoPersistente } from './localdb.js';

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
  await substituirPorBackup(b);
  await pedirArmazenamentoPersistente();
  return { produtos: b.produtos.length, vendas: (b.vendas || []).length };
}

