"""Generates assets/icon.ico from scratch (no external art needed)."""
import os

from PIL import Image, ImageDraw

PRIMARY = (79, 70, 229, 255)  # #4f46e5, matches web/style.css --primary
WHITE = (255, 255, 255, 255)

SIZES = [16, 24, 32, 48, 64, 128, 256]


def draw_mark(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = round(size * 0.08)
    radius = round(size * 0.22)
    d.rounded_rectangle([pad, pad, size - pad, size - pad], radius=radius, fill=PRIMARY)

    # Simple "document with folded corner + pen stroke" glyph.
    m = size * 0.28
    doc_w = size * 0.34
    doc_h = size * 0.46
    doc_x0, doc_y0 = m, size * 0.24
    doc_x1, doc_y1 = doc_x0 + doc_w, doc_y0 + doc_h
    fold = doc_w * 0.32
    d.polygon(
        [
            (doc_x0, doc_y0), (doc_x1 - fold, doc_y0),
            (doc_x1, doc_y0 + fold), (doc_x1, doc_y1),
            (doc_x0, doc_y1),
        ],
        fill=WHITE,
    )
    d.polygon([(doc_x1 - fold, doc_y0), (doc_x1, doc_y0 + fold), (doc_x1 - fold, doc_y0 + fold)], fill=PRIMARY)

    line_w = max(1, round(size * 0.02))
    for i in range(3):
        ly = doc_y0 + doc_h * (0.42 + i * 0.18)
        d.line([(doc_x0 + doc_w * 0.16, ly), (doc_x1 - doc_w * 0.22, ly)], fill=PRIMARY, width=line_w)

    # Pen stroke crossing the bottom-right corner.
    pen_w = max(2, round(size * 0.06))
    p0 = (size * 0.42, size * 0.82)
    p1 = (size * 0.86, size * 0.38)
    d.line([p0, p1], fill=WHITE, width=pen_w)
    tip = [
        (p1[0] - pen_w * 0.9, p1[1] + pen_w * 0.2),
        (p1[0] + pen_w * 0.6, p1[1] - pen_w * 0.6),
        (size * 0.90, size * 0.28),
    ]
    d.polygon(tip, fill=WHITE)
    return img


def main() -> None:
    out_dir = os.path.dirname(os.path.abspath(__file__))
    base = draw_mark(256)
    icons = [base.resize((s, s), Image.LANCZOS) if s != 256 else base for s in SIZES]
    icons[-1].save(
        os.path.join(out_dir, "icon.ico"),
        format="ICO",
        sizes=[(s, s) for s in SIZES],
    )
    base.save(os.path.join(out_dir, "icon.png"))
    print("Wrote assets/icon.ico and assets/icon.png")


if __name__ == "__main__":
    main()
