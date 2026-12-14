// QR code: gerar etiquetas e ler com a câmera.
// As bibliotecas ficam em lib/ (funcionam sem internet) e só carregam quando usadas.
import { S, prod } from './db.js';
import { ic, esc, toast, modal } from './ui.js';

const carregados = {};
function carregarScript(src) {
  return carregados[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => { delete carregados[src]; rej(new Error('Não consegui carregar o leitor de QR. Abra o app com internet uma vez.')); };
    document.head.appendChild(s);
  });
}

/** O que vai dentro do QR de um produto: o código (SKU) se tiver, senão o id interno. */
export const codigoQR = p => p.sku ? String(p.sku).trim() : 'yume:' + p.id;

/** Acha o produto a partir do texto lido (QR do Yume, SKU ou código de barras cadastrado como SKU). */
export function acharProduto(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  if (/^yume:/i.test(t)) return prod(t.slice(5)) || null;
  const low = t.toLowerCase();
  return S.produtos.find(p => p.sku && String(p.sku).trim().toLowerCase() === low) || prod(t) || null;
}

/** SVG do QR code. */
export async function svgQR(texto, celula = 4) {
  await carregarScript('lib/qrcode.js');
  const q = window.qrcode(0, 'M');
  q.addData(texto); q.make();
  return q.createSvgTag({ cellSize: celula, margin: 0, scalable: true });
}

/**
 * Abre a câmera e lê QR codes (e códigos de barras, quando o aparelho permite).
 * Fica lendo sem parar: cada leitura chama onLer(texto). Feche a janela para parar.
 */
export function lerQR(onLer, titulo = 'Aponte para o QR code', { aoAbrir } = {}) {
  let stream = null, parar = false, pausado = false, ultimo = '', ultimoEm = 0, ctl = null;
  modal(`<div class="mh"><h2>${esc(titulo)}</h2><button class="btn ghost icon-only" data-close>${ic('x')}</button></div>
    <div style="position:relative;border-radius:14px;overflow:hidden;background:#000;height:34vh;min-height:200px;margin:0 auto">
      <video id="cam" playsinline muted style="width:100%;height:100%;object-fit:cover"></video>
      <div style="position:absolute;inset:18%;border:3px solid var(--folha);border-radius:16px;box-shadow:0 0 0 999px #0006"></div>
    </div>
    <p class="small muted" id="qrMsg" style="text-align:center;margin:10px 0 0">Abrindo a câmera…</p>
    <div id="qrPainel"></div><div id="qrRodape"></div>`, {
    onClose: () => { parar = true; stream?.getTracks().forEach(t => t.stop()); },
    onMount: async (m, close) => {
      const video = m.querySelector('#cam'), msg = m.querySelector('#qrMsg');
      ctl = { close, painel: m.querySelector('#qrPainel'), rodape: m.querySelector('#qrRodape'), msg,
        pausar: () => { pausado = true; }, continuar: () => { pausado = false; ultimoEm = Date.now(); ctl.painel.innerHTML = ''; } };
      aoAbrir?.(ctl);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      } catch (e) {
        msg.innerHTML = 'Não consegui abrir a câmera. Permita o uso da câmera para o Yume nas configurações do navegador.';
        return;
      }
      if (parar) { stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = stream; await video.play().catch(() => {});
      msg.textContent = 'Aponte para o QR de um produto. Dá para ler vários, um depois do outro.';

      let detector = null;
      if ('BarcodeDetector' in window) {
        try { const fs = await window.BarcodeDetector.getSupportedFormats(); detector = new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'upc_a'].filter(f => fs.includes(f)) }); } catch { detector = null; }
      }
      if (!detector) { try { await carregarScript('lib/jsQR.js'); } catch (e) { msg.textContent = e.message; return; } }
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });

      const achou = texto => {
        const agora = Date.now();
        // o mesmo código só conta de novo depois de sair da frente da câmera por um instante
        if (texto === ultimo && agora - ultimoEm < 1500) { ultimoEm = agora; return; }
        ultimo = texto; ultimoEm = agora;
        navigator.vibrate?.(60);
        try { if (onLer(texto, ctl) === false) close(); } catch (e) { toast(e.message, true); }
      };
      const passo = async () => {
        if (parar) return;
        if (!pausado && video.readyState >= 2) {
          try {
            if (detector) {
              const r = await detector.detect(video);
              if (r[0]?.rawValue) achou(r[0].rawValue);
            } else {
              const w = 480, h = Math.round(480 * video.videoHeight / video.videoWidth) || 640;
              canvas.width = w; canvas.height = h; ctx.drawImage(video, 0, 0, w, h);
              const r = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
              if (r?.data) achou(r.data);
            }
          } catch { /* quadro ruim, tenta o próximo */ }
        }
        setTimeout(() => requestAnimationFrame(passo), 120);
      };
      passo();
    }
  });
}
