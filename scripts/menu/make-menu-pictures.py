"""The pictures behind the menu (public/assets/menu/) and its pointer, from screenshots of the game's own halls.

    <python with Pillow> scripts/menu/make-menu-pictures.py <folder with the screenshots, 1920x1080 PNG>

`hero-*` stand behind Play, one for each place, `tile-*` are its cards, `robot` stands behind Challenges. What only
lies dark behind a page (`bench`, `board`, `locker`) is softened here, so that the browser has nothing to blur.
Without a folder only the pointer is made.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/assets/menu"
POINTER = ROOT / "src/game/menu/pointer"

# the file here: the screenshot
HEROES = {"range": "hero-range", "bots": "hero-bots", "drones": "hero-drones", "lab": "hero-lab", "saltern": "sal-s1"}
TILES = {"range": "thumb-range", "bots": "thumb-bots", "drones": "drones2", "lab": "thumb-lab", "saltern": "salt-s1"}
SOFT = ("bench", "board", "locker")


def save(picture, name, size, quality):
    OUT.mkdir(parents=True, exist_ok=True)
    picture.resize(size, Image.LANCZOS).save(OUT / f"{name}.webp", "WEBP", quality=quality, method=6)


def pictures(folder):
    def read(name):
        return Image.open(folder / f"{name}.png").convert("RGB")
    for name, shot in HEROES.items():
        save(read(shot), f"hero-{name}", (1920, 1080), 74)
    for name, shot in TILES.items():
        save(read(shot), f"tile-{name}", (720, 405), 76)
    save(read("robot"), "robot", (1920, 1080), 74)
    for name in SOFT:
        # 7 px of 1600, as in the design, with room round it so that no edge gets dark.
        save(read(name).filter(ImageFilter.GaussianBlur(8.5)), name, (960, 540), 80)


def pointer():
    """A dot with four short arms, dark round it. Drawn eight times as large and shrunk."""
    def draw(size):
        by = size / 32 * 8
        big = Image.new("RGBA", (size * 8, size * 8))
        pen = ImageDraw.Draw(big)
        for color, wide in (((0, 0, 0, 255), 4), ((255, 255, 255, 255), 2)):
            for x0, y0, x1, y1 in ((16, 5, 16, 10), (16, 22, 16, 27), (5, 16, 10, 16), (22, 16, 27, 16)):
                pen.rounded_rectangle([(min(x0, x1) - wide / 2) * by, (min(y0, y1) - wide / 2) * by,
                                       (max(x0, x1) + wide / 2) * by, (max(y0, y1) + wide / 2) * by], wide / 2 * by, fill=color)
        for color, r in (((0, 0, 0, 255), 3.1), ((255, 91, 20, 255), 2.1)):
            pen.ellipse([(16 - r) * by, (16 - r) * by, (16 + r) * by, (16 + r) * by], fill=color)
        return big.resize((size, size), Image.LANCZOS)
    draw(32).save(POINTER / "pointer.png", optimize=True)
    draw(64).save(POINTER / "pointer-2x.png", optimize=True)


if len(sys.argv) > 1:
    pictures(Path(sys.argv[1]))
pointer()
