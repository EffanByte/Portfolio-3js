"""Convert the marquee's Tilt Neon glyphs to a small local Three.js font.

Run: python scripts/prepare-neon-font.py (requires fonttools).
Source font: assets/fonts/TiltNeon.ttf. License: SIL Open Font License 1.1.
"""

import hashlib
import json
from pathlib import Path

from fontTools.pens.basePen import BasePen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "fonts" / "TiltNeon.ttf"
OUTPUT = ROOT / "public" / "fonts" / "tilt-neon" / "portfolio-neon.typeface.json"


class ThreePen(BasePen):
    def __init__(self, glyph_set, scale):
        super().__init__(glyph_set)
        self.scale = scale
        self.commands = []
        self.start = None

    def point(self, point):
        return [format(float(value) * self.scale, ".3f").rstrip("0").rstrip(".") or "0" for value in point]

    def _moveTo(self, point):
        self.start = point
        self.commands.extend(["m", *self.point(point)])

    def _lineTo(self, point):
        self.commands.extend(["l", *self.point(point)])

    def _qCurveToOne(self, control, end):
        self.commands.extend(["q", *self.point(end), *self.point(control)])

    def _curveToOne(self, control1, control2, end):
        self.commands.extend(["b", *self.point(end), *self.point(control1), *self.point(control2)])

    def _closePath(self):
        if self.start is not None:
            self.commands.extend(["l", *self.point(self.start)])

    def _endPath(self):
        pass


font = TTFont(SOURCE)
glyph_set = font.getGlyphSet()
scale = 1000 / font["head"].unitsPerEm
cmap = font.getBestCmap()
glyphs = {}
for character in sorted(set("EFFAN'S PORTFOLIO?")):
    name = cmap[ord(character)]
    pen = ThreePen(glyph_set, scale)
    bounds_pen = BoundsPen(glyph_set)
    glyph_set[name].draw(pen)
    glyph_set[name].draw(bounds_pen)
    bounds = bounds_pen.bounds or (0, 0, 0, 0)
    glyphs[character] = {
        "ha": round(font["hmtx"].metrics[name][0] * scale, 3),
        "x_min": round(bounds[0] * scale, 3),
        "x_max": round(bounds[2] * scale, 3),
        "o": " ".join(pen.commands),
    }

data = {
    "glyphs": glyphs,
    "familyName": "Portfolio Neon",
    "ascender": round(font["hhea"].ascent * scale, 3),
    "descender": round(font["hhea"].descent * scale, 3),
    "underlinePosition": round(font["post"].underlinePosition * scale, 3),
    "underlineThickness": round(font["post"].underlineThickness * scale, 3),
    "boundingBox": {"yMin": round(font["head"].yMin * scale, 3), "yMax": round(font["head"].yMax * scale, 3)},
    "resolution": 1000,
    "original_font_information": {
        "family": "Tilt Neon",
        "designer": "Andy Clymer",
        "source": "https://github.com/google/fonts/tree/main/ofl/tiltneon",
        "sourceSha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "copyright": font["name"].getDebugName(0),
        "license": "SIL Open Font License 1.1",
        "licenseFile": "OFL.txt",
        "modification": "Default-axis outlines converted and subset for EFFAN'S PORTFOLIO",
    },
}
OUTPUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
print(json.dumps({"path": str(OUTPUT), "bytes": OUTPUT.stat().st_size, "glyphs": list(glyphs)}))
