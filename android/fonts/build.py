"""Makes the app's fonts from the web interface's (ui/fonts): `pip install fonttools brotli`, then run from the repo root.

One file per weight holds Latin and Arabic, so mixed lines never change typeface. The result is a modified version, so
under the SIL Open Font License it carries another name than the originals.
"""
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SRC, OUT = "ui/fonts/", "android/app/src/main/res/font/"


def rename(f, family):
    for r in f["name"].names:
        if r.nameID in (1, 3, 4, 6, 16):
            r.string = family.replace(" ", "") if r.nameID == 6 else family


for w in (400, 600):
    latin = TTFont(SRC + "plex-sans-latin.woff2")
    axes = {a.axisTag: (w if a.axisTag == "wght" else a.defaultValue) for a in latin["fvar"].axes}
    latin = instantiateVariableFont(latin, axes)
    latin.flavor = None
    latin.save("/tmp/latin.ttf")
    arabic = TTFont(SRC + f"plex-arabic-{w}.woff2")
    arabic.flavor = None
    arabic.save("/tmp/arabic.ttf")
    m = Merger().merge(["/tmp/latin.ttf", "/tmp/arabic.ttf"])
    # Room for Arabic marks above and below, as in the Arabic original.
    a = TTFont("/tmp/arabic.ttf")
    for k in ("ascent", "descent", "lineGap"):
        setattr(m["hhea"], k, getattr(a["hhea"], k))
    rename(m, f"Vara Sans {w}")
    m.save(OUT + f"vara_sans_{w}.ttf")

for w in (400, 500):
    f = TTFont(SRC + f"plex-mono-{w}.woff2")
    f.flavor = None
    rename(f, f"Vara Mono {w}")
    f.save(OUT + f"vara_mono_{w}.ttf")
