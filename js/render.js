// Canvas recipe from spec/SPEC.md, plus the light-grey glow.

const W = 64;
const H = 24;
const S = 4;
export const FIT_ERROR = 'Der Name passt nicht in das Feld.';

function textWidth(ctx, name, px) {
  ctx.font = `700 ${px * S}px Montserrat`;
  const m = ctx.measureText(name);
  return m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
}

function boxTop(m) {
  return Number.isFinite(m.actualBoundingBoxTop) ? m.actualBoundingBoxTop : m.actualBoundingBoxAscent;
}

function boxBottom(m) {
  return Number.isFinite(m.actualBoundingBoxBottom) ? m.actualBoundingBoxBottom : m.actualBoundingBoxDescent;
}

function gaussian(src, w, h, sigma) {
  const r = Math.floor(3 * sigma) + 1;
  const k = new Float64Array(r * 2 + 1);
  let acc = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + r] = v;
    acc += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= acc;
  const tmp = new Float64Array(w * h);
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i;
        if (xx >= 0 && xx < w) s += src[y * w + xx] * k[i + r];
      }
      tmp[y * w + x] = s;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i;
        if (yy >= 0 && yy < h) s += tmp[yy * w + x] * k[i + r];
      }
      out[y * w + x] = s;
    }
  }
  return out;
}

export function renderName(name) {
  const big = new OffscreenCanvas(W * S, H * S);
  const b = big.getContext('2d', { willReadFrequently: true });
  let px = 15;
  while (px > 6 && textWidth(b, name, px) > 60 * S) px -= 0.25;
  if (textWidth(b, name, px) > 60 * S) throw new Error(FIT_ERROR);

  b.clearRect(0, 0, W * S, H * S);
  b.fillStyle = '#fff';
  b.textBaseline = 'alphabetic';
  b.textAlign = 'left';
  b.font = `700 ${px * S}px Montserrat`;
  const m = b.measureText(name);
  const top = boxTop(m);
  const bottom = boxBottom(m);
  const tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const th = top + bottom;
  b.fillText(name, (W * S - tw) / 2 + m.actualBoundingBoxLeft, (H * S - th) / 2 + top);

  const small = new OffscreenCanvas(W, H);
  const s = small.getContext('2d', { willReadFrequently: true });
  s.imageSmoothingEnabled = true;
  s.imageSmoothingQuality = 'high';
  s.drawImage(big, 0, 0, W, H);
  const data = s.getImageData(0, 0, W, H).data;
  const alpha = new Float64Array(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = data[i * 4 + 3] / 255;

  const blurred = gaussian(alpha, W, H, 1.2);
  const bgra = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const glow = Math.min(1, Math.max(0, blurred[i] * 1.6));
    const a = Math.min(1, Math.max(alpha[i], glow * 0.3));
    const wgt = a > 0 ? alpha[i] / Math.max(a, 1e-6) : 0;
    const col = Math.round(Math.min(255, Math.max(0, wgt * 255 + (1 - wgt) * 200)));
    const A = Math.round(Math.min(255, Math.max(0, a * 255)));
    const o = i * 4;
    bgra[o] = col;
    bgra[o + 1] = col;
    bgra[o + 2] = col;
    bgra[o + 3] = A;
  }
  return bgra;
}
