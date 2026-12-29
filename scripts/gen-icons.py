"""Generate brand icons for desktop and Android from one vector-like routine."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BG = (23, 32, 27, 255)
ORANGE = (212, 67, 28, 255)


def draw_cube(draw: ImageDraw.ImageDraw, size: int, scale: float = 1.0, offset_y: float = 0.0):
    """Draw the wireframe cube mark centered in a square."""
    cx = size / 2
    cy = size / 2 + offset_y
    r = size * 0.30 * scale
    w = max(2, int(size * 0.045 * scale))
    # hexagon points
    top = (cx, cy - r)
    ur = (cx + r * 0.866, cy - r * 0.5)
    lr = (cx + r * 0.866, cy + r * 0.5)
    bottom = (cx, cy + r)
    ll = (cx - r * 0.866, cy + r * 0.5)
    ul = (cx - r * 0.866, cy - r * 0.5)
    center = (cx, cy)
    pts = [top, ur, lr, bottom, ll, ul, top]
    draw.line(pts, fill=ORANGE, width=w, joint="curve")
    # inner cube edges: the front corner joins the two top corners and the bottom
    draw.line([center, ul], fill=ORANGE, width=w)
    draw.line([center, ur], fill=ORANGE, width=w)
    draw.line([center, bottom], fill=ORANGE, width=w)
    # rounded caps
    cap = w / 2
    for p in [top, ur, lr, bottom, ll, ul, center]:
        draw.ellipse([p[0] - cap, p[1] - cap, p[0] + cap, p[1] + cap], fill=ORANGE)


def rounded_icon(size: int, round_mask: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if round_mask:
        d.ellipse([0, 0, size - 1, size - 1], fill=BG)
    else:
        radius = int(size * 0.23)
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=BG)
    draw_cube(d, size)
    return img


def foreground(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    draw_cube(d, size, scale=0.62)
    return img


def main():
    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    master = rounded_icon(1024)
    master.resize((512, 512), Image.LANCZOS).save(build / "icon.png")
    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    master.save(build / "icon.ico", format="ICO", sizes=[(s, s) for s in ico_sizes])

    tauri = ROOT / "src-tauri" / "icons"
    tauri.mkdir(parents=True, exist_ok=True)
    master.resize((32, 32), Image.LANCZOS).save(tauri / "32x32.png")
    master.resize((128, 128), Image.LANCZOS).save(tauri / "128x128.png")
    master.resize((256, 256), Image.LANCZOS).save(tauri / "128x128@2x.png")
    master.save(tauri / "icon.png")
    master.save(tauri / "icon.ico", format="ICO", sizes=[(s, s) for s in ico_sizes])

    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for name, legacy in densities.items():
        folder = ROOT / "android" / "app" / "src" / "main" / "res" / f"mipmap-{name}"
        rounded_icon(legacy).save(folder / "ic_launcher.png")
        rounded_icon(legacy, round_mask=True).save(folder / "ic_launcher_round.png")
        fg_size = int(legacy * 108 / 48)
        foreground(fg_size).save(folder / "ic_launcher_foreground.png")

    values = ROOT / "android" / "app" / "src" / "main" / "res" / "values" / "ic_launcher_background.xml"
    values.write_text(
        """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#17201B</color>
</resources>
""",
        encoding="utf-8",
    )
    print("icons generated")


if __name__ == "__main__":
    main()
