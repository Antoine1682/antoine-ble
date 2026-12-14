import { buildFromPixels, initLzo, normalizeName, zipFilename } from './build.js';
import { renderName } from './render.js';

const input = document.getElementById('name');
const button = document.getElementById('go');
const err = document.getElementById('err');
const status = document.getElementById('status');

function showError(message) {
  err.textContent = message || '';
}

const ready = (async () => {
  const [baseRes, wasmRes] = await Promise.all([
    fetch('assets/theme_base.bin'),
    fetch('js/lzo999.wasm'),
  ]);
  if (!baseRes.ok || !wasmRes.ok) throw new Error('Dateien konnten nicht geladen werden.');
  const [baseBuf, wasmBuf] = await Promise.all([baseRes.arrayBuffer(), wasmRes.arrayBuffer()]);
  await initLzo(wasmBuf);
  const face = new FontFace('Montserrat', 'url(assets/fonts/Montserrat-VariableFont_wght.ttf)', {
    weight: '100 900',
    style: 'normal',
  });
  await face.load();
  document.fonts.add(face);
  await document.fonts.load('700 60px Montserrat');
  await document.fonts.ready;
  return new Uint8Array(baseBuf);
})();

function download(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function create() {
  showError('');
  status.textContent = '';
  let name;
  try {
    name = normalizeName(input.value);
  } catch (e) {
    showError(e.message);
    return;
  }
  button.disabled = true;
  status.textContent = 'Bitte warten…';
  try {
    const base = await ready;
    const pixels = renderName(name);
    const built = buildFromPixels(base, pixels, 'lzo999');
    if (built.encLen >= 1900000) throw new Error('Datei ist zu groß.');
    download(built.zip, zipFilename(name));
    status.textContent = '';
  } catch (e) {
    status.textContent = '';
    showError(e && e.message ? e.message : 'Erstellen fehlgeschlagen.');
  } finally {
    button.disabled = false;
  }
}

button.addEventListener('click', create);
input.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') create();
});
