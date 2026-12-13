"""Tạo bộ logo uSafe dạng SVG.

Hình ổ khoá dựng lại đúng tỉ lệ của chrome-extension/scripts/make-icons.py (icon đang dùng trong extension),
chữ "uSafe" lấy nét từ font Be Vietnam Pro ExtraBold (site/public/fonts) và đổi thành đường vẽ,
nên file SVG hiển thị giống nhau ở mọi nơi mà không cần cài font.

Chạy: python3 make-logo.py   (cần: pip install fonttools brotli)
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = Path(__file__).parent
FONT = HERE.parent.parent / "site/public/fonts/bvp-800-latin.woff2"

BLUE = "#2f6fde"   # màu chính (nền icon)
INK = "#13233f"    # chữ, nền tối
WHITE = "#ffffff"

# --- Ổ khoá trong ô 1024 x 1024, theo đúng tỉ lệ của make-icons.py ---
S = 1024
def f(v): return round(v * S, 2)

def lock_path():
    """Thân khoá có lỗ khoá đục thủng (evenodd) và quai khoá nửa vòng."""
    x0, x1, y0, y1 = f(.28), f(.72), f(.46), f(.80)
    body = f"M{x0} {y0}H{x1}V{y1}H{x0}Z"
    cx, cy, r = f(.5), f(.58), f(.055)
    sw, sy1 = f(.022), f(.70)
    # lỗ khoá: hình tròn nối với rãnh dọc, một đường kín
    import math
    a = math.asin(sw / r)
    lx, ly = cx - sw, cy + r * math.cos(a)
    rx_, ry_ = cx + sw, ly
    hole = (f"M{lx:.2f} {ly:.2f}A{r} {r} 0 1 1 {rx_:.2f} {ry_:.2f}"
            f"V{sy1}H{lx:.2f}Z")
    qy, ro, ri = f(.46), f(.20), f(.13)
    shackle = (f"M{cx - ro} {qy}A{ro} {ro} 0 0 1 {cx + ro} {qy}"
               f"H{cx + ri}A{ri} {ri} 0 0 0 {cx - ri} {qy}Z")
    return body + hole, shackle

BODY, SHACKLE = lock_path()
RADIUS = f(.22)

def icon_group(bg, fg, x=0, y=0, size=S):
    k = size / S
    bgrect = f'<rect width="{S}" height="{S}" rx="{RADIUS}" fill="{bg}"/>' if bg else ""
    return (f'<g transform="translate({x} {y}) scale({k:.5f})">{bgrect}'
            f'<path d="{BODY}" fill="{fg}" fill-rule="evenodd"/><path d="{SHACKLE}" fill="{fg}"/></g>')

# --- Chữ "uSafe" thành đường vẽ ---
def wordmark(text="uSafe", tracking=-0.01):
    font = TTFont(FONT)
    gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
    upm = font["head"].unitsPerEm
    paths, x = [], 0
    for ch in text:
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))  # lật trục y cho SVG
        paths.append(pen.getCommands())
        x += hmtx[g][0] + tracking * upm
    os2 = font["OS/2"]
    return " ".join(paths), x - tracking * upm, os2.sCapHeight, upm

WORD, WORD_W, CAP, UPM = wordmark()

def horizontal(bg_page, icon_bg, icon_fg, text_color, pad=0):
    """Logo ngang: icon + chữ. Chữ cao (cap height) bằng 46% icon, căn giữa theo chiều dọc."""
    icon = 256
    cap_px = icon * .46
    k = cap_px / CAP
    gap = icon * .26
    tw = WORD_W * k
    w, h = pad * 2 + icon + gap + tw, pad * 2 + icon
    base = pad + icon / 2 + cap_px / 2
    page = f'<rect width="{w:.0f}" height="{h:.0f}" fill="{bg_page}"/>' if bg_page else ""
    return svg(w, h, page + icon_group(icon_bg, icon_fg, pad, pad, icon) +
               f'<path transform="translate({pad + icon + gap:.2f} {base:.2f}) scale({k:.5f})" d="{WORD}" fill="{text_color}"/>')

def svg(w, h, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" width="{w:.0f}" height="{h:.0f}">'
            f'<title>uSafe</title>{body}</svg>\n')

OUT = {
    "usafe-icon.svg": svg(S, S, icon_group(BLUE, WHITE)),
    "usafe-icon-dark.svg": svg(S, S, icon_group(INK, WHITE)),
    "usafe-lock-blue.svg": svg(S, S, icon_group(None, BLUE)),
    "usafe-lock-white.svg": svg(S, S, icon_group(None, WHITE)),
    "usafe-logo.svg": horizontal(None, BLUE, WHITE, INK),
    "usafe-logo-white.svg": horizontal(None, BLUE, WHITE, WHITE),
    "usafe-logo-mono-ink.svg": horizontal(None, INK, WHITE, INK),
}
for name, content in OUT.items():
    (HERE / name).write_text(content, encoding="utf-8")
    print("đã ghi", name)
