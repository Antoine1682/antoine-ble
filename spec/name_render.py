"""Render a bottom-label name into the 64x24 BGRA pixels used by the v7/v9 'Antoine' ZPI asset.
Reproduces the v7 pipeline (custom-out/v7/build_v7.py) exactly for the text 'Antoine'."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, S = 64, 24, 4
BASE_PX = 15          # font size at 1x
MIN_PX = 6            # smallest auto-shrink size (1x)
MAX_TEXT_W = W - 4    # v7 rule: text width <= 60 px

def _font(path, px):
    f = ImageFont.truetype(path, px * S)
    try:
        f.set_variation_by_axes([700])   # Montserrat Bold
    except Exception:
        pass
    return f

def choose_size(font_path, text):
    """Return (font_px, fits). Starts at 15 px and shrinks by 0.25 px steps until the text is <= 60 px wide."""
    dr = ImageDraw.Draw(Image.new('L', (1, 1)))
    px = BASE_PX * 4
    while px >= MIN_PX * 4:
        f = _font(font_path, px / 4)
        bb = dr.textbbox((0, 0), text, font=f)
        if bb[2] - bb[0] <= MAX_TEXT_W * S:
            return px / 4, True
        px -= 1
    return MIN_PX, False

def render_alpha(font_path, text):
    px, fits = choose_size(font_path, text)
    im = Image.new('L', (W * S, H * S), 0); dr = ImageDraw.Draw(im)
    f = _font(font_path, px)
    bb = dr.textbbox((0, 0), text, font=f); tw, th = bb[2] - bb[0], bb[3] - bb[1]
    dr.text(((W * S - tw) // 2 - bb[0], (H * S - th) // 2 - bb[1]), text, font=f, fill=255)
    return np.asarray(im.resize((W, H), Image.LANCZOS)).astype(np.float32) / 255, px, fits

def _gb(a, s):
    r = int(3 * s) + 1; x = np.arange(-r, r + 1); k = np.exp(-x * x / (2 * s * s)); k /= k.sum()
    a = np.pad(a, r)
    a = np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 1, a)
    return np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 0, a)

def render_bgra(font_path, text):
    """64x24x4 uint8 BGRA, white text with a faint light-grey glow (alpha = max(text, 0.30*glow))."""
    a_txt, px, fits = render_alpha(font_path, text)
    glow = np.clip(_gb(a_txt, 1.2) * 1.6, 0, 1)
    alpha = np.clip(np.maximum(a_txt, glow * 0.30), 0, 1)
    grey = np.array([200, 200, 200.]); white = np.array([255, 255, 255.])
    w = np.where(alpha > 0, a_txt / np.maximum(alpha, 1e-6), 0)[..., None]
    col = w * white + (1 - w) * grey
    bgra = np.dstack([col[..., 2], col[..., 1], col[..., 0], alpha * 255]).round().clip(0, 255).astype(np.uint8)
    return bgra, px, fits
