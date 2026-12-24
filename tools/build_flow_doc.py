"""Build docs/SoilGuard_Data_Flow.docx: flow diagrams of where each dataset comes from,
where it is calculated and how the results reach the screen (run from the repo root or tools/)."""
from datetime import date
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "docs" / "img"
DOCX = ROOT / "docs" / "SoilGuard_Data_Flow.docx"

FONT, MONO = "Segoe UI", "Consolas"
DPI = 600  # PNG for the Word document; the SVG next to it (for GitHub) is sharp at any zoom
# text as outlines, so the SVG needs no fonts; a fixed salt and no date, so an unchanged figure gives an unchanged file
plt.rcParams.update({"font.family": FONT, "font.size": 10.5, "svg.fonttype": "path", "svg.hashsalt": "soilguard"})

INK, INK2, MUTED, LINE = "#1F2933", "#3E4C59", "#616E7C", "#52606D"
PAL = {  # fill, border
    "user": ("#F1F3F5", "#5F6B76"),
    "soil": ("#F7EFE5", "#A0672D"),
    "wx": ("#E8F1FB", "#2C6CB0"),
    "built": ("#F1ECF8", "#6B4FA0"),
    "calc": ("#E6F4EA", "#2F7D4F"),
    "comb": ("#FFF2E2", "#C26A12"),
    "out": ("#EEF0F2", "#323F4B"),
    "warn": ("#FDECEC", "#B83A3A"),
    "svc": ("#E4F5F7", "#0E8A96"),  # the Field plan's review service: the app's own server (Cloudflare Worker, D1)
    "panel": ("#FAFBFC", "#CBD2D9"),
}
DASH = (0, (4, 2.5))


class Box:
    def __init__(self, x, y, w, h):
        self.x, self.y, self.w, self.h = x, y, w, h

    @property
    def top(self): return self.y + self.h

    @property
    def right(self): return self.x + self.w

    @property
    def cx(self): return self.x + self.w / 2

    @property
    def cy(self): return self.y + self.h / 2


class Sheet:
    """A matplotlib canvas measured in inches (1 data unit = 1 inch)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.fig = plt.figure(figsize=(w, h), dpi=DPI)
        self.ax = self.fig.add_axes([0, 0, 1, 1])
        self.ax.set_xlim(0, w)
        self.ax.set_ylim(0, h)
        self.ax.axis("off")
        self.fits = []  # (text, right limit) checked before saving

    def text(self, x, y, s, fs=10.5, color=INK2, weight="normal", ha="left", va="top", family=None,
             style="normal", limit=None, bg=None, z=4):
        t = self.ax.text(x, y, s, fontsize=fs, color=color, fontweight=weight, ha=ha, va=va, zorder=z,
                         family=family or FONT, style=style,
                         bbox=dict(fc=bg, ec="none", pad=1.2) if bg else None)
        if limit is not None:
            self.fits.append((t, limit))
        return t

    def box(self, x, top, w, h, kind, title, lines=(), module=None, dashed=False, fs=10.5, tfs=12, lh=0.215,
            lw=1.5):
        fc, ec = PAL[kind]
        b = Box(x, top - h, w, h)
        self.ax.add_patch(FancyBboxPatch((b.x, b.y), w, h, boxstyle="round,pad=0,rounding_size=0.09",
                                         fc=fc, ec=ec, lw=lw, ls=DASH if dashed else "-", zorder=2))
        tx, ty = x + 0.14, top - 0.11
        self.text(tx, ty, title, fs=tfs, color=INK, weight="semibold", limit=b.right - 0.08)
        ty -= tfs / 72 * 1.38
        if module:
            self.text(tx, ty + 0.01, module, fs=fs - 1.2, color=ec, family=MONO, limit=b.right - 0.08)
            ty -= (fs - 1) / 72 * 1.45
        for ln in lines:
            self.text(tx, ty, ln, fs=fs, limit=b.right - 0.08)
            ty -= lh
        if ty < b.y - 0.02:
            print(f"  ! text runs past the bottom of box '{title}' by {b.y - ty:.2f} in")
        return b

    def panel(self, x, top, w, h, title=None):
        fc, ec = PAL["panel"]
        self.ax.add_patch(FancyBboxPatch((x, top - h), w, h, boxstyle="round,pad=0,rounding_size=0.12",
                                         fc=fc, ec=ec, lw=1, zorder=1))
        if title:
            self.text(x + 0.12, top - 0.1, title, fs=10, color=MUTED, weight="semibold")

    def path(self, pts, color=LINE, dashed=False, lw=1.4, head=True):
        ls = DASH if dashed else "-"
        if len(pts) > 2:
            xs, ys = zip(*pts[:-1])
            self.ax.add_line(Line2D(xs, ys, color=color, lw=lw, ls=ls, zorder=3, solid_capstyle="butt"))
        self.ax.add_patch(FancyArrowPatch(pts[-2], pts[-1], arrowstyle="-|>" if head else "-", mutation_scale=13,
                                          color=color, lw=lw, ls=ls, shrinkA=0, shrinkB=0, zorder=3))

    def label(self, x, y, s, ha="center", va="bottom", color=MUTED, fs=9, bg="white"):
        return self.text(x, y, s, fs=fs, color=color, ha=ha, va=va, style="italic", bg=bg, z=5)

    def legend_swatch(self, x, y, kind, s, dashed=False):
        fc, ec = PAL[kind]
        self.ax.add_patch(FancyBboxPatch((x, y - 0.09), 0.3, 0.2, boxstyle="round,pad=0,rounding_size=0.04",
                                         fc=fc, ec=ec, lw=1.3, ls=DASH if dashed else "-", zorder=2))
        t = self.text(x + 0.38, y + 0.01, s, fs=9.5, color=INK2, va="center")
        self.fig.canvas.draw()
        return x + 0.38 + t.get_window_extent().width / self.fig.dpi + 0.32

    def save(self, name):
        self.fig.canvas.draw()
        for t, limit in self.fits:
            right = self.ax.transData.inverted().transform(t.get_window_extent().get_points())[1][0]
            if right > limit:
                print(f"  ! '{t.get_text()}' overflows its box by {right - limit:.2f} in")
        IMG.mkdir(parents=True, exist_ok=True)
        out = IMG / name
        self.fig.savefig(out, dpi=DPI, facecolor="white")
        self.fig.savefig(out.with_suffix(".svg"), facecolor="white", metadata={"Date": None})
        plt.close(self.fig)
        Image.open(out).convert("RGB").save(out, optimize=True, dpi=(DPI, DPI))
        print("wrote", out.relative_to(ROOT), "and", out.with_suffix(".svg").name)
        return out


# --------------------------------------------------------------------------------------------
# Figure 1: the whole app, left to right
# --------------------------------------------------------------------------------------------
def fig_overview():
    W, H = 15.1, 11.65
    o = H - 11.3  # the top part is written as on the 11.3-in sheet it had before the Field plan's two rows, moved up by o
    s = Sheet(W, H)
    SX, SW = 0.45, 3.5
    EX, EW = SX + SW + 0.65, 3.2
    KX, KW = EX + EW + 0.85, 2.7
    RX, RW = KX + KW + 0.85, 2.75

    for x, w, t in [(SX, SW, "1   WHERE THE DATA COMES FROM"), (EX, EW, "2   CALCULATED IN YOUR BROWSER"),
                    (KX, KW, "3   COMBINED"), (RX, RW, "4   WHAT YOU SEE")]:
        s.text(x, 11.08 + o, t, fs=11, color=INK, weight="bold")
        s.ax.add_line(Line2D([x, x + w], [10.8 + o, 10.8 + o], color="#9AA5B1", lw=1.2))

    # top row: the point in Texas and the location check (js/config.js: live ["TX"], the one state a visitor can choose)
    U = s.box(SX, 10.62 + o, SW, 0.9, "user", "You pick a point in Texas",
              ["the map shows Texas alone", "map tap · search · GPS · lat, lon"])
    L = s.box(EX, 10.62 + o, EW, 0.98, "calc", "Location check", ["in Texas; not on a", "building, road or water?"],
              module="app.js · inRegion, ensureState")
    M = s.box(RX, 10.62 + o, RW, 1.2, "warn", "Refused", ["a point outside Texas (tapped,", "searched, by GPS or typed),",
                                                           "or a tap on a building, road", "or water"])
    s.path([(U.right, U.cy), (L.x, U.cy)])
    s.path([(L.right, L.cy), (M.x, L.cy)], color=PAL["warn"][1], dashed=True)
    s.label((L.right + M.x) / 2, L.cy + 0.05, "no: nothing is downloaded", color=PAL["warn"][1])

    # ten rows: the eight of the wind-erosion path, then the Field plan's PRISM and review service (rows 8 and 9)
    bus_y, chan_y, top0, pitch, bh = 9.5 + o, 9.3 + o, 9.13 + o, 0.86, 0.77
    bx = EX + 0.7
    s.path([(bx, L.y), (bx, bus_y)], head=False)
    s.label(bx + 0.08, (L.y + bus_y) / 2 - 0.01, "yes: Texas's files and the sources below", ha="left", va="center")
    rows = [top0 - i * pitch for i in range(10)]
    mid = [r - bh / 2 for r in rows]
    # the point goes to every source but the review service, which is sent no location
    s.path([(bx, bus_y), (0.2, bus_y), (0.2, mid[8])], head=False)
    s.label((0.2 + EX) / 2 + 0.2, bus_y + 0.03, "your point (lat, lon) goes to every service at once")

    src = [
        ("soil", "USDA-NRCS SSURGO soil survey", ["Soil Data Access; else the app's copy", "map unit, horizons, WEG, I, T, factor C"], False),
        ("soil", "USGS 3DEP elevation", ["3DEP elevation image service", "5 points in one request → slope, aspect"], False),
        ("soil", "Land cover", ["NLCD 2021 (MRLC); when blocked,", "Sentinel-2 10 m (Esri / Impact Obs.)"], False),
        ("wx", "gridMET daily weather", ["Univ. of Idaho THREDDS server, 4 km", "rain, grass reference ET₀, Tmax/Tmin"], False),
        ("wx", "NASA MERRA-2 hourly wind (default)", ["NASA POWER API, ~50 km cell", "10 m speed and direction"], False),
        ("wx", "ECMWF hourly wind (backup)", ["Open-Meteo archive: re-hosted copy", "if NASA fails or > 20 s, or chosen"], True),
        ("wx", "NOAA airport records (GHCNh)", ["NCEI data service; IEM copy as backup", "hourly wind and gusts at the airport"], False),
        ("built", "Texas's files (built in)", ["outline, airports ≤ 150 km, maps, county C;", "the Field plan's lists and guides"], False),
        ("wx", "PRISM through ACIS (NOAA RCC)", ["this season's daily highs and lows, 4 km;", "1991–2020 normals, for crop stages"], False),
        ("svc", "Field plan review service", ["the app's own: Cloudflare Worker, D1;", "approved values (GET /live); no location"], False),
    ]
    S = []
    for i, (kind, title, lines, dashed) in enumerate(src):
        S.append(s.box(SX, rows[i], SW, bh, kind, title, lines, dashed=dashed))
        if i < 9:
            s.path([(0.2, mid[i]), (SX, mid[i])], lw=1.2)

    E1 = s.box(EX, rows[0], EW, bh + pitch, "calc", "Soil engine",
               ["dominant component, surface layer", "texture class → WEG and index I", "Saxton & Rawls water retention",
                "RWEQ EF and SCF (cross-check)", "profile parameters, .SOL export"], module="soil.js")
    E2 = s.box(EX, rows[3], EW, bh + 4 * pitch, "calc", "Wind & climate engine",
               ["nearest airport, quality-checked", "calibrate model to the airport", "(monthly quantile mapping)",
                "erosive hours: wind ≥ 8 m/s", "erosive energy Σ u²(u − 8)", "dryness = (ET₀ − P) / ET₀",
                "monthly risk = energy × dryness", "red month: ≥ 10 % of annual risk", "wind rose, direction, drift",
                "trend test, FAO index, gust days", "", "no airport with ≥ 60 % of hours:", "   model only, uncalibrated"],
               module="wind.js")
    K1 = s.box(KX, rows[0], KW, bh + pitch, "comb", "Erosion-risk model",
               ["E = I × C / 100   (t/ac/yr)", "EI = E / T", "C: SSURGO, else Texas's", "county table; class Low … Extreme"],
               module="app.js · riskModel")
    K2 = s.box(KX, rows[2], KW, bh + 2 * pitch, "comb", "Practice planner",
               ["land use and your answers", "Texas rules: NRCS Texas FOTG,", "AgriLife and other cited guides",
                "region (MLRA), soil group, risk", "→ NRCS practices, timing, species"], module="practices.js")
    R_soil = s.box(RX, rows[0], RW, bh, "out", "Soil and Soil maps tabs", ["Soil: surface layer, WEG, I", "Soil maps: horizons, .SOL"], lw=2)
    R_over = s.box(RX, rows[1], RW, bh + pitch, "out", "Overview tab",
                   ["risk class, E and EI", "erosive hours, red months,", "prevailing direction",
                    "(wind values from wind engine)"], lw=2)
    R_prac = s.box(RX, rows[3], RW, bh + pitch, "out", "Practices tab",
                   ["NRCS practice codes and specs", "timing calendar", "cover-crop and native species"], lw=2)
    R_wind = s.box(RX, rows[5], RW, bh + pitch, "out", "Wind tab",
                   ["seasonal hours, red months", "wind rose, moisture, trend", "airport vs model comparison"], lw=2)
    s.box(RX, rows[7], RW, bh, "out", "Methods sheet", ["sources used at this point,", "every equation and reference"], lw=2)
    s.box(KX, rows[6] + 0.2, KW, rows[6] + 0.2 - (rows[7] - bh), "out", "Other map themes",
          ["Drought & weather (Fig. 6): live", "layers, Drought Monitor week by", "week, drought indices, PRISM's",
           "record, the forecast; downloads", "Soil maps (Figs. 7–9): pH, CEC,", "OM, salinity, sodicity, totals;",
           "basins, soil moisture"], fs=9.5, lh=0.2, lw=2)

    for i in (0, 1):
        s.path([(S[i].right, mid[i]), (EX, mid[i])])
    s.path([(S[2].right, mid[2]), (KX, mid[2])])
    s.label(EX + EW / 2, mid[2] + 0.05, "land-cover class → default land use")
    for i in range(3, 8):
        s.path([(S[i].right, mid[i]), (EX, mid[i])])

    y = (mid[0] + mid[1]) / 2
    s.path([(E1.right, y), (KX, y)])
    s.label((E1.right + KX) / 2, y + 0.05, "I, WEG, T, C")
    cx = E1.right - 0.45
    s.path([(cx, E1.top), (cx, chan_y), (R_soil.cx, chan_y), (R_soil.cx, R_soil.top)])
    s.label(KX + KW / 2, chan_y + 0.03, "soil profile and derived properties")
    s.path([(K1.cx, K1.y), (K2.cx, K2.top)])
    y = (mid[3] + mid[4]) / 2
    xs = E1.right + 0.16  # the soil's way down to the Field plan, between the second and third columns
    s.path([(E2.right, y), (KX, y)])
    s.label((xs + KX) / 2, y + 0.05, "windy\nmonths")
    s.path([(K1.right, mid[1]), (RX, mid[1])])
    s.label((K1.right + RX) / 2, mid[1] + 0.05, "E, EI, class")
    s.path([(K2.right, y), (RX, y)])
    s.label((K2.right + RX) / 2, y + 0.05, "plan")
    s.path([(E2.right, mid[5]), (RX, mid[5])])
    s.label(KX + KW / 2, mid[5] + 0.05, "hourly and monthly statistics")

    # the Field plan (Figure 10): the soil engine's dominant soil, wind.js's daily weather, Texas's files, PRISM and the
    # review service's approved values, worked out in js/fieldplan.js; its three tabs
    F = s.box(EX, rows[8], KX + KW - EX, bh + pitch, "calc", "Field plan engine", [], module="fieldplan.js")
    left = ["soil from the soil engine; daily weather", "(gridMET, else NASA POWER) from wind.js",
            "crops grown here first; the planting date", "water balance, 30 seasons (FAO-56)"]
    right = ["crop stages by heat units (GDD)", "N, P₂O₅, K₂O: Texas A&M's soil lab",
             "fertigation: the N split by stage", "revised values: approved, then yours"]
    for col, x0, lim in [(left, EX + 0.14, EX + 3.45), (right, EX + 3.6, F.right - 0.08)]:
        for i, t in enumerate(col):
            s.text(x0, rows[8] - 0.53 - i * 0.215, t, limit=lim)
    s.path([(E2.cx, E2.y), (E2.cx, F.top)])
    s.path([(E1.right, E1.y + 0.18), (xs, E1.y + 0.18), (xs, F.top)])
    s.label(xs + 0.05, rows[7] - 0.2, "soil", ha="left", va="center", fs=8.5)
    xj = (SX + SW + EX) / 2
    s.path([(xj, mid[7]), (xj, rows[8] - 0.13), (EX, rows[8] - 0.13)])
    for i in (8, 9):
        s.path([(S[i].right, mid[i]), (EX, mid[i])])
    s.box(RX, rows[8], RW, bh + pitch, "out", "Field plan tabs (Fig. 10)",
          ["Fertilizer: rates, products to buy", "Irrigation: water, crop stages", "Fertigation: N by stage, irrigated",
           "Recommend Revised Values"], lw=2)
    y = (mid[8] + mid[9]) / 2
    s.path([(F.right, y), (RX, y)])
    s.label((F.right + RX) / 2, y + 0.05, "plan")

    x = SX
    for kind, t in [("user", "You"), ("soil", "Soil and land data"), ("wx", "Weather and wind data"),
                    ("built", "Built into the app"), ("calc", "Calculated in your browser"), ("comb", "Combined"),
                    ("out", "On screen"), ("warn", "Refused"), ("svc", "The app's review service")]:
        x = s.legend_swatch(x, 0.62, kind, t)
    x = s.legend_swatch(SX, 0.24, "panel", "solid border: read directly from the agency that produces it")
    x = s.legend_swatch(x, 0.24, "panel", "dashed border: re-hosted copy", dashed=True)
    s.text(x, 0.35, "Pre-built offline: Texas's maps and county C. Also: area tool and boundary uploads Fig. 4 ·",
           fs=9.5, color=MUTED, va="center")
    s.text(x, 0.14, "model files and your files Fig. 5 · Drought & weather Fig. 6 · Soil maps Figs. 7–9 · Field plan Fig. 10.",
           fs=9.5, color=MUTED, va="center")
    return s.save("flow_overview.png")


# --------------------------------------------------------------------------------------------
# Figure 2: wind and climate pipeline, with every fallback
# --------------------------------------------------------------------------------------------
def fig_wind():
    W, H = 8.6, 10.75
    s = Sheet(W, H)
    kw = dict(fs=10, tfs=11, lh=0.2)
    LW, xs = 2.7, [0.1, 2.95, 5.8]
    bw = LW - 0.24
    ptop = 10.62

    def chain(x0, items, top):
        """Stacked boxes inside a lane; items = (kind, title, lines, h, dashed, arrow-to-next label, dashed arrow)."""
        boxes, y = [], top
        for kind, title, lines, h, dashed, note, alt in items:
            b = s.box(x0 + 0.12, y, bw, h, kind, title, lines, dashed=dashed, **kw)
            if boxes:
                s.path([(b.cx, boxes[-1][0].y), (b.cx, b.top)], dashed=boxes[-1][1][1])
                if boxes[-1][1][0]:
                    s.label(b.cx, (boxes[-1][0].y + b.top) / 2, boxes[-1][1][0], va="center", fs=8.5)
            boxes.append((b, (note, alt)))
            y = b.y - 0.42
        return [b for b, _ in boxes]

    for x, t, h in [(xs[0], "A   Gridded hourly wind", 3.15), (xs[1], "B   Airport wind, for calibration", 5.65),
                    (xs[2], "C   Daily moisture", 3.95)]:
        s.panel(x, ptop, LW, h, t)
    A = chain(xs[0], [
        ("wx", "NASA MERRA-2 (default)", ["NASA POWER API · direct", "0.5° × 0.625° · 2001 on",
                                        "no gusts: daily max wind used"], 1.05, False, "error, or no answer in 20 s", True),
        ("wx", "ECMWF via Open-Meteo", ["backup copy · 9 km (ERA5 earlier)", "hourly speed, direction; daily gust",
                                       "also used when you choose it"], 1.05, True, None, False),
    ], ptop - 0.42)
    B = chain(xs[1], [
        ("built", "Pick the station", ["6 nearest within 150 km", "record covers the period", "ASOS ranked ahead of AWOS"],
         1.0, False, None, False),
        ("wx", "NOAA NCEI GHCNh", ["routine (FM-15) reports", "drop QC flags 2, 3, 6, 7", "wind ≤ 40, gust ≤ 55 m/s",
                                  "nearest report to each hour"], 1.22, False, "coverage < 60 %", True),
        ("wx", "IEM ASOS copy", ["still < 60 %: next station"], 0.68, True, None, False),
        ("wx", "Model at the station's cell", ["same model, same years", "(NASA POWER or Open-Meteo)"], 0.88, False, None, False),
    ], ptop - 0.42)
    C = chain(xs[2], [
        ("wx", "gridMET (Univ. of Idaho)", ["direct · 4 km · daily", "rain, grass ET₀ (ASCE PM),", "Tmax and Tmin"],
         1.05, False, "fails, or < 80 % of days", True),
        ("wx", "NASA POWER daily", ["direct · rain, temp., dew point,", "wind, sun → Penman–Monteith ET₀"], 0.88, False,
         "fails", True),
        ("wx", "Open-Meteo daily (ECMWF)", ["backup copy · rain, FAO-56 ET₀"], 0.68, True, None, False),
    ], ptop - 0.42)

    q_top = 4.55
    Q = s.box(0.1, q_top, 5.55, 1.27, "calc", "Calibrate to the airport (monthly quantile mapping)",
              ["for each month, rank model-at-station and station hours (101 quantiles)",
               "map each model hour at your point to the station value of equal rank",
               "gusts the same way; no usable airport → model only, uncalibrated"],
              module="wind.js · hourlyMappers, calibrate", **kw)
    pa, pb, pc = ptop - 3.15, ptop - 5.65, ptop - 3.95
    s.path([(xs[0] + LW / 2, pa), (xs[0] + LW / 2, Q.top)])
    s.label(xs[0] + LW / 2, (pa + Q.top) / 2, "first source that answers:\nhourly wind at your point", va="center", fs=8.5)
    s.path([(xs[1] + LW / 2, pb), (xs[1] + LW / 2, Q.top)])
    s.label(xs[1] + LW / 2 + 0.06, (pb + Q.top) / 2, "station + model at station", va="center", fs=8.5)

    an_top = 2.85
    s.path([(xs[2] + LW / 2, pc), (xs[2] + LW / 2, an_top)])
    s.label(xs[2] + LW / 2, (pc + an_top) / 2 + 0.6, "first source that answers:\ndaily rain, ET₀, temperature",
            va="center", fs=8.5)
    s.path([(Q.cx, Q.y), (Q.cx, an_top)])
    s.label(Q.cx, (Q.y + an_top) / 2, "calibrated hourly wind", va="center", fs=8.5)
    An = s.box(0.1, an_top, 8.4, 1.72, "calc", "Monthly analysis", [], module="wind.js · analyze", **kw)
    left = ["erosive hours: wind ≥ 8 m/s (adjustable)", "erosive energy: Σ u²(u − 8) per month",
            "dryness D = (ET₀ − P) / ET₀, from 0 to 1", "risk index = energy × D; share of the year",
            "red ≥ 10 % of the year, amber ≥ 6.7 %"]
    right = ["erosive wind rose, 16 sectors", "prevailing and resultant transport direction",
             "Fryberger drift potential DP and RDP", "FAO climatic index C",
             "linear trend with significance test", "gust days: daily gust ≥ 17.9 m/s"]
    for col, x in [(left, 0.24), (right, 4.4)]:
        for i, t in enumerate(col):
            s.text(x, an_top - 0.53 - i * 0.2, t, fs=10, limit=(4.3 if x < 1 else 8.42))

    ow, gap = 2.7, (8.4 - 3 * 2.7) / 2
    outs = [("out", "Wind tab", ["charts, rose, moisture, trend"]),
            ("out", "Overview tab", ["erosive hours, red months"]),
            ("comb", "Practice planner", ["calendar against windy months"])]
    for i, (kind, t, lines) in enumerate(outs):
        x = 0.1 + i * (ow + gap)
        b = s.box(x, 0.78, ow, 0.68, kind, t, lines, lw=2 if kind == "out" else 1.5, **kw)
        s.path([(b.cx, An.y), (b.cx, b.top)])
    return s.save("flow_wind.png")


# --------------------------------------------------------------------------------------------
# Figure 3: soil survey to erosion risk
# --------------------------------------------------------------------------------------------
def fig_soil():
    W, H = 8.6, 10.35
    s = Sheet(W, H)
    kw = dict(fs=10, tfs=11, lh=0.2)
    MX, MW = 0.1, 4.5
    SX, SW, chan = 4.95, 3.3, 8.45

    P1 = s.box(MX, 10.25, MW, 0.5, "user", "Your point (in Texas)", **kw)
    P2 = s.box(MX, 9.4, MW, 0.95, "soil", "SSURGO: soil map unit at the point",
               ["Soil Data Access, direct; else this app's 30 m copy"], module="SDA_Get_Mukey_from_intersection_with_WktWgs84", **kw)
    P3 = s.box(MX, 8.05, MW, 1.15, "soil", "8 tables, in the same request",
               ["map unit, components, horizons, special areas", "(climatic factor C, rainfall R, MLRA),",
                "ecological site, crop yields, plants, restrictions"], **kw)
    P4 = s.box(MX, 6.5, MW, 0.82, "calc", "Dominant component → surface layer",
               ["sand, silt, clay, OM, CaCO₃, rock fragments"], module="soil.js", **kw)
    P5 = s.box(MX, 5.3, MW, 1.12, "calc", "Texture class → WEG and index I",
               ["USDA texture triangle; NRCS WEG rules: texture,", "clay, CaCO₃ ≥ 5 %, OM ≥ 20 %, stones",
                "I from the WEG table (t/ac/yr)"], module="soil.js · wegFromSurface", **kw)
    P6 = s.box(MX, 3.8, MW, 1.12, "comb", "Bare-soil erosion potential",
               ["E = I × C / 100   (t/ac/yr)", "C: the map unit's SSURGO factor; else Texas's",
                "county table (NRCS); else 0.9 × FAO C"], module="app.js · riskModel, tableC", **kw)
    P7 = s.box(MX, 2.3, MW, 1.0, "comb", "Erodibility index and risk class",
               ["EI = E / T   (T = soil-loss tolerance, SSURGO)", "Low < 10 · Moderate 10–40 · High 40–80",
                "Very high 80–150 · Extreme ≥ 150 t/ac/yr"], **kw)
    P8 = s.box(MX, 1.02, MW, 0.92, "comb", "Practice planner", ["+ land use, answers, region, windy months;", "the Texas rules built into the app"],
               module="practices.js", **kw)
    chain = [P1, P2, P3, P4, P5, P6, P7, P8]
    notes = [None, "map unit key", "components and horizons", "surface layer", "I, WEG", "E", "risk, WEG"]
    for a, b, n in zip(chain, chain[1:], notes):
        s.path([(a.cx - 1.2, a.y), (a.cx - 1.2, b.top)])
        if n:
            s.label(a.cx - 1.1, (a.y + b.top) / 2, n, ha="left", va="center", fs=8.5)

    Q1 = s.box(SX, 9.4, SW, 0.95, "soil", "USGS 3DEP elevation", ["5 points: center + 4 at ~100 m", "→ slope %, aspect"], **kw)
    Q2 = s.box(SX, 8.05, SW, 1.15, "calc", "Profile parameters",
               ["all horizons: LL, DUL, SAT, AWC, Ksat,", "root growth, runoff CN, SLU1, SLDR"],
               module="soil.js · profileLayers, siteParams", **kw)
    Q3 = s.box(SX, 6.5, SW, 1.0, "user", "Your edits", ["sand, silt, clay, OM, CaCO₃ (Soil tab);", "pH (Soil maps › Soil tab)"], **kw)
    Q4 = s.box(SX, 5.3, SW, 1.12, "calc", "Edited-layer properties",
               ["Saxton & Rawls 2006 water retention", "RWEQ EF and SCF (cross-check)", "flags soils outside RWEQ range"],
               module="soil.js · saxtonRawls, rweq", **kw)
    Q5 = s.box(SX, 3.8, SW, 1.12, "out", "Soil and Soil maps tabs", ["Soil: surface layer, WEG and I;", "Soil maps: horizons, CSV, .SOL"], lw=2, **kw)
    Q6 = s.box(SX, 2.3, SW, 1.0, "out", "Overview tab", ["risk card and 12-month strip", "WEG, C, EI"], lw=2, **kw)
    Q7 = s.box(SX, 0.88, SW, 0.78, "out", "Practices tab", ["NRCS practices, specs, timing"], lw=2, **kw)

    s.path([(Q1.cx, Q1.y), (Q1.cx, Q2.top)])
    s.path([(P3.right, P3.cy), (Q2.x, P3.cy)])
    s.label((P3.right + Q2.x) / 2, P3.cy + 0.05, "horizons", fs=8.5)
    s.path([(Q3.x, Q3.cy), (P4.right, Q3.cy)])
    s.label((P4.right + Q3.x) / 2, Q3.cy + 0.05, "replaces", fs=8.5)
    s.path([(P5.right, P5.cy), (Q4.x, P5.cy)])
    s.label((P5.right + Q4.x) / 2, P5.cy + 0.05, "texture", fs=8.5)
    s.path([(Q4.cx, Q4.y), (Q4.cx, Q5.top)])
    s.path([(Q2.right, Q2.cy), (chan, Q2.cy), (chan, Q5.cy), (Q5.right, Q5.cy)])
    s.path([(P7.right, P7.cy), (Q6.x, P7.cy)])
    s.path([(P8.right, P8.cy), (Q7.x, P8.cy)])
    return s.save("flow_soil.png")


# --------------------------------------------------------------------------------------------
# Figure 4: field or area analysis
# --------------------------------------------------------------------------------------------
def fig_area():
    W, H = 8.6, 9.1
    s = Sheet(W, H)
    kw = dict(fs=10, tfs=11, lh=0.2)
    D1 = s.box(0.1, 9.0, 4.1, 0.62, "user", "Draw on the map", ["tap the corners; tap the first one to close"], **kw)
    D2 = s.box(4.4, 9.0, 4.1, 0.62, "user", "Upload a boundary file", [".zip shapefile, .shp + .dbf + .prj, .kml, .kmz, .geojson"], **kw)
    B = s.box(0.1, 7.95, 8.4, 0.85, "calc", "Boundary polygon",
              ["read in the browser (shpjs reprojects with the .prj; togeojson, JSZip) · any size, large ones in tiles · acres from the polygon"],
              module="area.js · analyse", **kw)
    for d in (D1, D2):
        s.path([(d.cx, d.y), (d.cx, B.top)])
    bw, gap, top = 2.0, (8.4 - 4 * 2.0) / 3, 6.25
    srcs = [("soil", "SSURGO soil polygons", ["Soil Data Access clips", "map units to the boundary", "+ components, C"]),
            ("soil", "USA Structures", ["FEMA / ORNL", "building footprints"]),
            ("soil", "Census TIGER roads", ["centrelines widened", "by road class (MTFCC)"]),
            ("soil", "USGS NHD water", ["lakes, reservoirs, marshes", "Esri copy if NHD is slow", "+ SSURGO Water units"])]
    S = []
    bus = B.y - 0.25
    s.path([(B.cx, B.y), (B.cx, bus)], head=False)
    s.path([(0.1 + bw / 2, bus), (0.1 + 3 * (bw + gap) + bw / 2, bus)], head=False)
    for i, (kind, t, lines) in enumerate(srcs):
        x = 0.1 + i * (bw + gap)
        b = s.box(x, top, bw, 1.02, kind, t, lines, **kw)
        s.path([(b.cx, bus), (b.cx, b.top)])
        S.append(b)
    s.label(B.cx + 0.08, (B.y + bus) / 2, "all four at once", ha="left", va="center", fs=8.5)
    P = s.box(0.1, 4.55, 8.4, 1.2, "calc", "Sample the area",
              ["about 20,000 stratified random points inside the boundary (seeded: same area, same answer)",
               "left out: points on a building, within a road's half-width, in water, outside Texas, without soil",
               "each kept point is split among its map unit's components by their percentages"], module="area.js", **kw)
    for b in S:
        s.path([(b.cx, b.y), (b.cx, P.top)])
    Q = s.box(0.1, 2.9, 8.4, 0.85, "comb", "Shares and means",
              ["share and acres in each Wind Erodibility Group and risk class, E = I × C / 100 (C per map unit)",
               "area-weighted mean I and E · map units by share · components without a WEG reported apart"], **kw)
    s.path([(P.cx, P.y), (P.cx, Q.top)])
    ow, og = 2.7, (8.4 - 3 * 2.7) / 2
    for i, (t, lines) in enumerate([("Area panel", ["acres, bars, map-unit table"]), ("Map", ["soils by WEG, left-out features"]),
                                    ("CSV file", ["shares, acres, map units"])]):
        x = 0.1 + i * (ow + og)
        b = s.box(x, 1.45, ow, 0.68, "out", t, lines, lw=2, **kw)
        s.path([(b.cx, Q.y), (b.cx, b.top)])
    s.text(0.1, 0.45, "Map clicks use the same three layers: a point inside a building or water body, or within a road's\n"
           "half-width, is refused before anything is downloaded.", fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_area.png")


# --------------------------------------------------------------------------------------------
# Figure 5: model files from the data sheet, with your own weather and soil files
# --------------------------------------------------------------------------------------------
def fig_models():
    W, H = 8.6, 10.0
    s = Sheet(W, H)
    kw = dict(fs=10, tfs=11, lh=0.2)
    LX, RX, CW = 0.25, 4.45, 3.9
    s.text(LX, 9.85, "WEATHER: ONE SOURCE, CHOSEN IN THE SHEET", fs=10, color=INK, weight="bold")
    s.text(RX, 9.85, "SOIL: THE SURVEY'S OR YOURS", fs=10, color=INK, weight="bold")
    wx = [s.box(LX, 9.55, CW, 0.72, "wx", "gridMET (University of Idaho)", ["THREDDS OPeNDAP, 4 km, 1979 on", "9 daily variables (direct)"], **kw),
          s.box(LX, 8.7, CW, 0.72, "wx", "PRISM (Oregon State University)", ["rain, Tmax, Tmin through ACIS GridData,", "4 km, 1981 on; the rest from gridMET"], **kw),
          s.box(LX, 7.85, CW, 0.52, "wx", "NASA POWER daily", ["0.5°, 1981 on (direct)"], **kw),
          s.box(LX, 7.2, CW, 0.72, "user", "Your weather file (upload)", ["CSV, text or Excel, read in the browser;", "columns found by name, units converted"], **kw)]
    so = [s.box(RX, 9.55, CW, 0.52, "soil", "SSURGO soil at the point", ["the profile on the Soil tab"], **kw),
          s.box(RX, 8.9, CW, 0.72, "user", "Your soil profile (upload or type)", ["a CSV read in the browser, or typed layers;", "blanks estimated (Saxton & Rawls 2006)"], **kw),
          s.box(RX, 8.05, CW, 0.72, "built", "Templates and CO₂ (built in)", ["the layout of your own files to download;", "NOAA GML CO₂ for APSIM"], **kw)]
    for col, x in ((wx, LX - 0.13), (so, RX - 0.13)):
        s.path([(x, col[0].cy), (x, 6.05)], head=False)
        for b in col:
            s.path([(x, b.cy), (b.x, b.cy)], head=False, lw=1.2)
    C1 = s.box(0.12, 5.85, 8.36, 0.95, "calc", "Read, clean and fill the weather",
               ["dates cut to the source's record · values no station reports become missing",
                "your file: missing days from gridMET, ET₀ by FAO-56 · a gap-free copy where a model needs one"],
               module="wind.js · dailyWeather; models.js · parseWeatherCSV, fillGaps; writers.js", **kw)
    s.path([(LX - 0.13, 6.05), (2.0, 6.05), (2.0, C1.top)])
    C2 = s.box(0.12, 4.65, 8.36, 0.95, "calc", "Climate statistics and soil layers",
               ["TAV and AMP, weather-generator statistics · each model's layers, the horizons as they are, or your depths",
                "(thickness-weighted; OM, C, CaCO₃ and N by mass; harmonic Ksat) · stops at bedrock"],
               module="writers.js · tavAmp, wp1Stats; models.js · relayer", **kw)
    s.path([(4.3, C1.y), (4.3, C2.top)])
    s.path([(RX - 0.13, 6.05), (8.55, 6.05), (8.55, C2.cy), (C2.right, C2.cy)])  # the soil, round the weather step
    s.label(8.5, 6.1, "soil", ha="right", va="bottom", fs=8.5)
    O1 = s.box(0.12, 3.35, 4.0, 0.72, "out", "Preview", ["charts and tables of what the zip will hold;", "nothing is saved"], lw=2, **kw)
    O2 = s.box(4.48, 3.35, 4.0, 0.92, "out", "One zip", ["DSSAT · SWAT+ · EPIC · APEX · APSIM", "AquaCrop · CENTURY · DayCent · CSV,", "a README in each folder"], lw=2, **kw)
    for b in (O1, O2):
        s.path([(b.cx, C2.y), (b.cx, b.top)])
    G = s.box(0.12, 2.05, 8.36, 0.95, "calc", "Area grid (from the area tool, Figure 4)",
              ["cells from 20 cm up inside the boundary · soil from the map units and C as the area panel uses it,",
               "weather per weather cell · model files once per soil and per weather cell, joined by run_id"], module="grid.js; gridfiles.js", **kw)
    O3 = s.box(0.12, 0.85, 8.36, 0.52, "out", "GeoTIFF, shapefile, GeoJSON and CSV, and model folders", ["the columns you choose, in the chosen projection; models/runs.csv joins cells to files"], lw=2, **kw)
    s.path([(G.cx, G.y), (G.cx, O3.top)])
    s.text(0.12, 0.12, "Uploads are read in your browser and never leave it; the sheet's Preview draws everything before a download.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_models.png")


# --------------------------------------------------------------------------------------------
# Figure 6: the Drought & weather theme: its layers, its tabs, the map on a past date and the downloads
# --------------------------------------------------------------------------------------------
def fig_drought():
    W, H = 8.6, 9.75
    T = H - 0.25  # the column titles; every height below is measured down from them
    s = Sheet(W, H)
    kw = dict(fs=9.5, tfs=10.5, lh=0.19)
    SX, SW, KX, KW, RX, RW = 0.1, 2.75, 3.0, 2.6, 5.75, 2.75
    gx = (SX + SW + KX) / 2  # the gap between the first two columns
    for x, t in [(SX, "WHERE IT COMES FROM"), (KX, "IN YOUR BROWSER"), (RX, "WHAT YOU SEE")]:
        s.text(x, T, t, fs=10, color=INK, weight="bold")

    # the parts, top to bottom (js/weather.js, js/timemap.js, js/timeslider.js, js/datasheet.js, js/grid.js): each a
    # calculation and what it shows; the Overview and History tabs share one box, fed by the third and fourth parts
    top, gap = T - 0.35, 0.17
    parts = [
        (("Live layers", "weather.js", ["drawn by each agency's server;", "gridMET's index recoloured to", "the Monitor's classes"]),
         ("Drought & weather map", ["three groups: Drought, Rain,", "Temperature; one layer at a", "time, each with its legend"])),
        (("Past-date frames", "timemap.js · timeslider.js", ["PRISM over Texas on a date;", "the Monitor's dated maps;", "gridMET's index; play, GIF"]),
         ("Map on a past date", ["rain, highs, lows; the Monitor", "any week since 2000; an index", "any 5-day step since 1980"])),
        (("Drought at the point", "weather.js · usdmAt, metRead", ["the Monitor's class this week;", "4 indices, the latest and since", "1980; the drought outlooks"]), None),
        (("Drought Monitor, week by week", "weather.js · usdmRange", ["the Living Atlas at the point;", "NDMC's maps for weeks it lacks;", "weeks kept in the browser"]), None),
        (("Period, steps, average, normal", "weather.js · periodTab", ["PRISM, or gridMET if chosen;", "one year a request, 4 at a time;", "day, week, month or year steps"]),
         ("Rain and Temperature tabs", ["totals and means against the", "average and the normal;", "year against year"])),
        (("Forecast parts", "weather.js", ["each drawn when its source", "answers; days in local time"]),
         ("Forecast tab", ["7 days in words; highs, lows", "and rain by day; outlooks"])),
        (("Drought Monitor downloads", "datasheet.js · grid.js", ["weekly classes at the point;", "grid cells classed by the", "map's colour"]),
         ("Data sheet and area grid", ["drought_monitor_weekly.csv;", "dm_* columns and", "drought/weeks.csv"])),
    ]
    K, y = [], top
    for (kt, km, kl), r in parts:
        h = 0.85 if len(kl) == 2 else 1.05
        k = s.box(KX, y, KW, h, "calc", kt, kl, module=km, **kw)
        K.append(k)
        if r:
            s.box(RX, y, RW, h, "out", r[0], r[1], lw=2, **kw)
            s.path([(k.right, k.cy), (RX, k.cy)])
        y = k.y - gap
    s.box(RX, K[2].top, RW, K[2].top - K[3].y, "out", "Overview and History tabs",
          ["Overview: this week, or the", "map's date: the Monitor's", "class, “In short”, 4 indices,", "the drought outlooks", "",
           "History: the Monitor week by", "week since 2000; the indices", "between years since 1980"], lw=2, **kw)
    for k in K[2:4]:
        s.path([(k.right, k.cy), (RX, k.cy)])

    # the sources, spread down the parts' height; one line to every part, as each reads only the sources it needs
    src = [("wx", "U.S. Drought Monitor (NDMC)", ["WMS: this week, any week since", "2000; GetFeatureInfo; GetMap"], False),
           ("wx", "Esri Living Atlas (USDM copy)", ["U.S. Drought Intensity: the", "weekly polygons, 2000 on"], True),
           ("wx", "NOAA CPC outlooks", ["drought: WMS, REST at the point;", "6–10 and 8–14 day: REST"], False),
           ("wx", "gridMET Drought", ["Univ. of Idaho THREDDS: maps by", "date; the cell's series (OPeNDAP)"], False),
           ("wx", "Radar, rain and temperature", ["NOAA MRMS (nowCOAST); NWS", "QPE, QPF and NDFD: live WMS"], False),
           ("wx", "PRISM through ACIS (NOAA RCC)", ["daily rain, Tmax, Tmin, 4 km,", "1981 on; 1991–2020 normals"], False),
           ("wx", "gridMET daily weather", ["Univ. of Idaho THREDDS: rain,", "highs and lows, if chosen"], False),
           ("wx", "NWS API (api.weather.gov)", ["the 7-day forecast at the point:", "words and the forecast grid"], False)]
    pitch = (top - K[-1].y - 0.72) / (len(src) - 1)
    S = [s.box(SX, top - i * pitch, SW, 0.72, k, t, l, dashed=d, **kw) for i, (k, t, l, d) in enumerate(src)]
    s.path([(gx, S[0].cy), (gx, S[-1].cy)], head=False)
    for b in S:
        s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
    for k in K:
        s.path([(gx, k.cy), (k.x, k.cy)])

    s.text(SX, K[-1].y - 0.3, "Each part reads only the sources it needs. Wind erosion is in Figures 1–4, Soil maps in 7–9, the Field plan in 10.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, K[-1].y - 0.55, "Live layers are asked again while shown: radar every 5 minutes, rain every 30 to 60 minutes, temperature every 30.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, K[-1].y - 0.8, "Dashed: a re-hosted copy.", fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_drought.png")


# --------------------------------------------------------------------------------------------
# Figure 7: the Soil maps theme and tab
# --------------------------------------------------------------------------------------------
def fig_soilmaps():
    W, H = 8.6, 7.1
    T = H - 0.25  # the column titles; every height below is measured down from them
    s = Sheet(W, H)
    kw = dict(fs=9.5, tfs=10.5, lh=0.19)
    SX, SW, KX, KW, RX, RW = 0.1, 2.75, 3.0, 2.6, 5.75, 2.75
    gx = (SX + SW + KX) / 2  # the gap between the first two columns
    for x, t in [(SX, "WHERE IT COMES FROM"), (KX, "IN YOUR BROWSER"), (RX, "WHAT YOU SEE")]:
        s.text(x, T, t, fs=10, color=INK, weight="bold")

    s.text(SX, T - 0.27, "Map layers: one at a time", fs=9, color=MUTED, weight="semibold")
    src = [("soil", "USFS gNATSGO 30 m (CC0)", "pH, CEC, OM; 4 depths to 100 cm"),
           ("built", "Salinity, sodicity (built in)", "SoilWeb 800 m EC, SAR → Texas PNGs"),
           ("soil", "USGS DS-801 soils WMS", "total P, K, Ca … Na; top 5 cm, A, C"),
           ("soil", "ISRIC SoilGrids 2.0 WMS", "total N, 250 m, 6 depths (model)")]
    L = [s.box(SX, T - 0.5 - i * 0.6, SW, 0.5, k, t, [l], **kw) for i, (k, t, l) in enumerate(src)]
    K1 = s.box(KX, T - 0.9, KW, 1.5, "calc", "Layer, depth, legend",
               ["one layer at a time; depth,", "element and horizon chosen", "(kept on the device); classes",
                "drawn by the USFS server or", "from soilchem_legend.json"], module="soilmaps.js", **kw)
    R1 = s.box(RX, T - 0.9, RW, 1.5, "out", "Soil maps theme",
               ["pH, CEC, organic matter,", "salinity, sodicity, total", "nutrients, total N; each with", "its legend, units, depth", "and credit"], lw=2, **kw)
    s.path([(gx, L[0].cy), (gx, L[-1].cy)], head=False)
    for b in L:
        s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
    s.path([(gx, K1.cy), (K1.x, K1.cy)])
    s.path([(K1.right, K1.cy), (R1.x, K1.cy)])

    s.text(SX, T - 3.02, "The Soil tab, at the point", fs=9, color=MUTED, weight="semibold")
    tab = [("SSURGO by Soil Data Access", "the major components' horizons"),
           ("USFS gNATSGO getSamples", "pH, CEC, OM at the 4 depths"),
           ("ISRIC SoilGrids REST", "total N: mean, 5–95 % range"),
           ("USGS DS-801 sites", "WFS, then site JSON: 3 nearest"),
           ("NRCS KSSL lab data", "SDA lab tables: 8 nearest pedons")]
    P = [s.box(SX, T - 3.25 - i * 0.6, SW, 0.5, "soil", t, [l], **kw) for i, (t, l) in enumerate(tab)]
    K2 = s.box(KX, T - 3.25, KW, 1.1, "calc", "Depth-weighting, classes",
               ["0–15, 0–30 cm by thickness; map", "unit by component share; reaction,", "salinity, sodic or saline"],
               module="soilmaps.js · over, reaction", **kw)
    K3 = s.box(KX, T - 4.55, KW, 1.6, "calc", "Values at the point",
               ["the 30 m values; SoilGrids N;", "USGS totals here: the 3 nearest", "sites by inverse distance², the",
                "US median beside; KSSL pedons:", "Ca * where calcareous"], module="soilmaps.js", **kw)
    R2 = s.box(RX, T - 3.25, RW, 2.9, "out", "Soil tab",
               ["at a glance: reaction, salinity,", "sodic or saline at 0–15 cm;", "tables by depth and horizon;",
                "the 30 m values; SoilGrids N;", "USGS totals here and at the", "3 nearest sites; 8 lab pedons;",
                "a CSV of each table, or all;", "Land cover card (NLCD 2021):", "shares of Texas or your boundary",
                "", "Overview tab: a pH headline and", "At a glance rows from the same", "reads, each → to its card"], lw=2, **kw)
    s.path([(P[0].right, P[0].cy), (K2.x, P[0].cy)])
    s.path([(gx, P[1].cy), (gx, P[-1].cy)], head=False)
    for b in P[1:]:
        s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
    s.path([(gx, K3.cy), (K3.x, K3.cy)])
    for k in (K2, K3):
        s.path([(k.right, k.cy), (R2.x, k.cy)])
    s.text(SX, P[-1].y - 0.3, "Labels: survey (SSURGO, USFS), model (SoilGrids), total (USGS, SoilGrids N: not plant-available), lab (KSSL).",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, P[-1].y - 0.55, "No US-wide map of soil-test N, P, K, Ca, Mg or S or DTPA micronutrients; boron and P survey data are limited. The tab says so.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_soilmaps.png")


# --------------------------------------------------------------------------------------------
# Figure 8: basins in the Soil maps theme, Basin tab: runoff and soil loss for the HU12 at the point
# --------------------------------------------------------------------------------------------
def fig_basins():
    W, H = 8.6, 6.9
    T = H - 0.25  # the column titles; every height below is measured down from them
    s = Sheet(W, H)
    kw = dict(fs=9.5, tfs=10.5, lh=0.19)
    SX, SW, KX, KW, RX, RW = 0.1, 2.75, 3.0, 2.6, 5.75, 2.75
    gx = (SX + SW + KX) / 2  # the gap between the first two columns
    for x, t in [(SX, "WHERE IT COMES FROM"), (KX, "IN YOUR BROWSER"), (RX, "WHAT YOU SEE")]:
        s.text(x, T, t, fs=10, color=INK, weight="bold")

    s.text(SX, T - 0.27, "For the HU12 that holds the point", fs=9, color=MUTED, weight="semibold")
    src = [(0.5, "soil", "USGS WBD MapServer", "HU12 at the point; HU8–HU12 map"),
           (1.1, "soil", "USGS NHDPlus HR MapServer", "flowlines, sinks; catchments by id"),
           (1.85, "built", "Atlas 14 (built in)", "2-, 10-, 100-yr 24 h → atlas14.json"),
           (2.45, "soil", "MRLC NLCD 2021 WCS", "30 m classes in the HU12"),
           (3.05, "soil", "SSURGO by Soil Data Access", "groups, K, slope, λ, T in the HU12"),
           (3.8, "built", "R factor (built in)", "RF7100 per COMID → rfactor.json"),
           (4.4, "soil", "USGS NLDI", "COMID at the point; upstream basin"),
           (5.15, "soil", "EPA EnviroAtlas", "soil loss of the HUC12 (RUSLE, 30 m)")]
    S = [s.box(SX, T - d, SW, 0.5, k, t, [l], **kw) for d, k, t, l in src]
    K1 = s.box(KX, T - 0.5, KW, 1.3, "calc", "Catchments and runoff",
               ["893.6 × qincrama ÷ area,", "each catchment; HU12 mean;", "upstream by hydroseq; the", "NLDI basin on request"],
               module="basins.js · network", **kw)
    K2 = s.box(KX, T - 1.9, KW, 1.1, "calc", "Curve number",
               ["TR-55 CN by class and soil", "group; Q per pair, averaged;", "volume over the land"], module="basins.js · cnModel", **kw)
    K3 = s.box(KX, T - 3.1, KW, 1.8, "calc", "RUSLE",
               ["A = R K LS C P; K × LS per", "component; McCool S, L by", "slope class; C by land cover;", "A against T, tons a year"],
               module="basins.js · drawRusle", **kw)
    R1 = s.box(RX, T - 0.5, RW, 0.92, "out", "Soil maps theme",
               ["watershed boundaries; streams;", "HU12 catchments coloured by", "runoff; the point's, upstream"], lw=2, **kw)
    R2 = s.box(RX, T - 1.52, RW, 4.13, "out", "Basin tab",
               ["HU12 runoff and the point's", "catchment, flow, drainage area;", "storm runoff and volume;",
                "soil loss: EnviroAtlas's for the", "HUC12, then yours by RUSLE", "against T, tons a year;", "a CSV of each table"], lw=2, **kw)
    # WBD and NHDPlus HR feed the network; Atlas 14 the storm; NLCD and SSURGO both methods; R and the COMID RUSLE;
    # EnviroAtlas's soil loss is shown as published
    s.path([(gx, S[0].cy), (gx, S[1].cy)], head=False)
    for b in S[:2]:
        s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
    s.path([(gx, K1.cy), (K1.x, K1.cy)])
    s.path([(S[2].right, S[2].cy), (K2.x, S[2].cy)])
    s.path([(gx, S[3].cy), (gx, S[4].cy)], head=False)
    for b in S[3:5]:
        s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
    s.path([(gx, K2.y + 0.15), (K2.x, K2.y + 0.15)])
    s.path([(gx, K3.top - 0.15), (K3.x, K3.top - 0.15)])
    for b in S[5:7]:
        s.path([(b.right, b.cy), (K3.x, b.cy)])
    s.path([(S[7].right, S[7].cy), (R2.x, S[7].cy)])
    s.label(KX + KW / 2, S[7].cy + 0.05, "as published", fs=8.5)
    s.path([(K1.right, R1.cy), (R1.x, R1.cy)])
    s.path([(K1.right, K1.y + 0.13), (R2.x, K1.y + 0.13)])
    for k in (K2, K3):
        s.path([(k.right, k.cy), (R2.x, k.cy)])
    s.text(SX, S[-1].y - 0.3, "Labels: model (EROM runoff, the curve number, RUSLE, EnviroAtlas), survey (SSURGO), map (NLCD 2021).",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, S[-1].y - 0.55, "When The National Map does not answer: the HU12 from Esri's Living Atlas copy of WBD (else the USGS",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, S[-1].y - 0.8, "water data server's), the streams from NHDPlus V2. Built in for Texas: Atlas 14 Volume 11 and RF7100's R.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_basins.png")


# --------------------------------------------------------------------------------------------
# Figure 9: soil moisture by depth in the Soil maps theme and tab
# --------------------------------------------------------------------------------------------
def fig_moisture():
    W, H = 8.6, 7.0
    T = H - 0.25  # the column titles; every height below is measured down from them
    s = Sheet(W, H)
    kw = dict(fs=9.5, tfs=10.5, lh=0.19)
    SX, SW, KX, KW, RX, RW = 0.1, 2.75, 3.0, 2.6, 5.75, 2.75
    gx = (SX + SW + KX) / 2  # the gap between the first two columns
    for x, t in [(SX, "WHERE IT COMES FROM"), (KX, "IN YOUR BROWSER"), (RX, "WHAT YOU SEE")]:
        s.text(x, T, t, fs=10, color=INK, weight="bold")

    def group(top, title, items):
        s.text(SX, T - top + 0.23, title, fs=9, color=MUTED, weight="semibold")
        return [s.box(SX, T - top - i * 0.6, SW, 0.5, k, t, [l], dashed=d, **kw) for i, (k, t, l, d) in enumerate(items)]

    def bus(boxes, k, y=None):
        s.path([(gx, boxes[0].cy), (gx, boxes[-1].cy)], head=False)
        for b in boxes:
            s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
        s.path([(gx, k.cy if y is None else y), (k.x, k.cy if y is None else y)])

    G1 = group(0.5, "Map layers: one at a time",
               [("soil", "NASA GIBS: SMAP L4", "0–5, 0–100 cm; any day since 2015", False),
                ("soil", "NOAA NWM WMS", "0–40 cm saturation, latest hour", False),
                ("soil", "NOAA NIDIS tiles", "SPoRT-LIS, GRACE-DA percentiles", False)])
    G2 = group(2.65, "Stations: on the map and in the tab",
               [("built", "Station list (built in)", "SCAN, SNOTEL, USCRN → JSON", False),
                ("soil", "NRCS AWDB, NCEI USCRN", "hourly and daily readings", False)])
    G3 = group(4.35, "The Soil moisture tab, at the point",
               [("soil", "Open-Meteo (a copy)", "ERA5-Land, ECMWF IFS, 4 depths", True),
                ("soil", "USDA Crop-CASMA", "SMAP L4 at the 9 km cell", False),
                ("soil", "NWM files on AWS", "4 layers, on request (byte ranges)", False)])
    K1 = s.box(KX, T - 0.5, KW, 1.7, "calc", "Layer, day, legend",
               ["one layer at a time; SMAP's", "day chosen under the legend", "(GIBS lists the days it has);",
                "NWM tiles asked again each", "half hour while it is on"], module="soilmoisture.js · LAYERS", **kw)
    K3 = s.box(KX, T - 2.6, KW, 1.3, "calc", "Nearest stations",
               ["dots from the list; the 3", "nearest within 400 km; % ÷ 100;", "latest hour, daily means"],
               module="soilmoisture.js · readStations", **kw)
    K2 = s.box(KX, T - 4.35, KW, 1.7, "calc", "Series by depth",
               ["ERA5-Land and IFS at 4 depths,", "local-day means; SMAP at its", "9 km cell; the NWM's 1 km", "cell by byte ranges; m³/m³"],
               module="soilmoisture.js · era5At, ifsAt", **kw)
    R1 = s.box(RX, T - 0.5, RW, 2.55, "out", "Soil maps theme",
               ["SMAP surface or root zone on", "any day since 2015; NWM", "saturation this hour; SPoRT", "and GRACE percentiles;",
                "station dots: tap one"], lw=2, **kw)
    R2 = s.box(RX, T - 3.15, RW, 2.9, "out", "Soil moisture tab",
               ["models by depth: today and", "your period; SMAP and the NWM", "at the point; the 3 nearest",
                "stations' latest readings and", "daily means; charts;", "a CSV of each table"], lw=2, **kw)
    bus(G1, K1)
    bus(G2, K3)
    bus(G3, K2)
    s.path([(K1.right, K1.cy), (R1.x, K1.cy)])
    s.path([(K3.right, K3.top - 0.18), (R1.x, K3.top - 0.18)])
    s.path([(K3.right, K3.y + 0.25), (R2.x, K3.y + 0.25)])
    s.path([(K2.right, K2.cy), (R2.x, K2.cy)])
    s.text(SX, G3[-1].y - 0.3, "Labels: model (ERA5-Land, IFS, NWM, SPoRT), satellite + model (SMAP L4, GRACE-DA), station (SCAN, SNOTEL, USCRN).",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, G3[-1].y - 0.55, "Compare changes more than levels: a model's soil is not the field's. Dashed: a re-hosted copy.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_moisture.png")


# --------------------------------------------------------------------------------------------
# Figure 10: the Field plan theme and its tabs: Fertilizer, Irrigation and Fertigation
# --------------------------------------------------------------------------------------------
def fig_fieldplan():
    W, H = 8.6, 12.85
    T = H - 0.25  # the column titles; every height below is measured down from them
    s = Sheet(W, H)
    kw = dict(fs=9.5, tfs=10.5, lh=0.19)
    SX, SW, KX, KW, RX, RW = 0.1, 2.7, 3.0, 2.55, 5.75, 2.75
    gx = (SX + SW + KX) / 2  # the gap between the first two columns
    gap = 0.32  # between the parts
    for x, t in [(SX, "WHERE IT COMES FROM"), (KX, "IN YOUR BROWSER"), (RX, "WHAT YOU SEE")]:
        s.text(x, T, t, fs=10, color=INK, weight="bold")

    def stack(top, items):
        """source boxes down the first column, (kind, title, lines, dashed, the space above it): 0.5 in with one line,
        0.69 with two"""
        out, y = [], top
        for k, t, lines, d, *sp in items:
            y -= sp[0] - 0.1 if sp else 0
            h = 0.31 + 0.19 * len(lines)
            out.append(s.box(SX, y, SW, h, k, t, lines, dashed=d, **kw))
            y -= h + 0.1
        return out

    def bus(boxes, k):
        """each source box to the gap, then one arrow into the calculation k"""
        ys = [b.cy for b in boxes] + [k.cy]
        s.path([(gx, max(ys)), (gx, min(ys))], head=False)
        for b in boxes:
            s.path([(b.right, b.cy), (gx, b.cy)], head=False, lw=1.2)
        s.path([(gx, k.cy), (k.x, k.cy)])

    def show(k, r):
        s.path([(k.right, r.cy), (r.x, r.cy)])

    def down(a, b, text, up=False):
        """a calculation's result to the next part's: an arrow between two boxes of the middle column"""
        x = KX + 0.45
        s.path([(x, a.top), (x, b.y)] if up else [(x, a.y), (x, b.top)])
        lo, hi = (b.top, a.y) if not up else (a.top, b.y)
        s.label(x + 0.08, (lo + hi) / 2, text, ha="left", va="center", fs=8.5)

    # revised values, the bar at the top of the plan: the review service's approved values and your own, laid over the
    # files; suggestions and the Reviewer's decisions go back to the service
    fT = T - 0.62
    SF = stack(fT, [("svc", "Field plan review service", ["the app's own: Cloudflare Worker, D1;", "approved values, GET /live (8 s)"], False),
                    ("user", "Your revised values", ["kept in this browser"], False)])
    KF = s.box(KX, fT, KW, 1.25, "calc", "Revised values", ["the guide's value, then the", "approved, then yours; the most",
                                                             "specific place wins; laid over", "the files the boxes below read"],
               module="applyRevisions", **kw)
    RF = s.box(RX, fT, RW, 0.9, "out", "Recommend Revised Values", ["Use for my plan: this browser;", "Suggest for everyone… (sent);",
                                                                     "Reviewer: accept or reject"], lw=2, **kw)
    bus(SF, KF)
    show(KF, RF)
    yr = T - 0.4
    s.path([(RF.cx, RF.top), (RF.cx, yr), (SF[0].cx, yr), (SF[0].cx, SF[0].top)])
    s.label(KX + KW / 2, yr + 0.03, "suggestions; the Reviewer's decisions (POST)", fs=8.5)

    # the place and the crop: Your field and the choices 1 to 3, on every tab
    aT = SF[-1].y - gap
    SA = stack(aT, [("user", "Your choices, for every part", ["crop; water: dryland or irrigated;", "planting date; soil test; units"], False),
                    ("soil", "Census TIGERweb", ["the county at the point (15 s)"], False),
                    ("built", "Texas's lists (built in)", ["county crops (USDA NASS); AgriLife", "windows; insurance dates (RMA)"], False)])
    KA = s.box(KX, aT, KW, 1.25, "calc", "Crop list, planting date", ["the county's crops first, by", "acres; date: the middle of the",
                                                                       "guide's best dates, else of the", "insurance dates"],
               module="place, cropList, defaultPlant", **kw)
    RA = s.box(RX, aT, RW, 1.08, "out", "Your field; choices 1 to 3", ["county, soil, water it holds,", "freezes; crop, water, date;",
                                                                        "windows and insurance dates", "(on the Fertilizer tab)"], lw=2, **kw)
    bus(SA, KA)
    show(KA, RA)
    down(KF, KA, "the files as revised")

    # the water: 30 seasons of daily weather at the point (Irrigation tab)
    bT = SA[-1].y - gap
    SB = stack(bT, [("soil", "SSURGO, as read for the soil", ["dominant soil: water held, depth"], False),
                    ("wx", "gridMET (Univ. of Idaho)", ["THREDDS: rain, ET₀, lows, RH, wind"], False),
                    ("wx", "NASA POWER daily", ["0.5°, 1981 on; ET₀ worked out here"], False, 0.36),
                    ("built", "Crop table and values", ["FAO-56 crops; systems (params)"], False)])
    KB = s.box(KX, bT, KW, 1.44, "calc", "Water balance, each season", ["ETc = Kc × ET₀; runoff by the", "curve number; irrigated: refill",
                                                                         "at p × TAW; typical = median,", "dry year 8 in 10; pumped =",
                                                                         "net ÷ the system's efficiency"],
               module="runSeason, seasons", **kw)
    RB = s.box(RX, bT, RW, 1.08, "out", "Irrigation tab: the water", ["irrigation needed and pumped,", "or the share rain meets; dry",
                                                                       "year; peak gpm; when water", "matters most"], lw=2, **kw)
    bus(SB, KB)
    show(KB, RB)
    s.path([(SX + 0.45, SB[1].y), (SX + 0.45, SB[2].top)], dashed=True)  # the fallback, as in Figure 2
    s.label(SX + 0.55, (SB[1].y + SB[2].top) / 2, "THREDDS does not answer", ha="left", va="center", fs=8.5)

    # the fertilizer (Fertilizer tab): the Texas A&M AgriLife soil lab's lines (swftl.json) and N guidance (n_guidance.json)
    cT = SB[-1].y - gap
    SC = stack(cT, [("built", "Texas's guide (built in)", ["the Texas A&M soil lab's lines;", "AgriLife's N guidance"], False),
                    ("built", "Products (params.json)", ["grades; a liquid's lb a gallon"], False)])
    KC = s.box(KX, cT, KW, 1.25, "calc", "Fertilizer", ["N, P₂O₅, K₂O from your soil test", "and goal, less the credits;",
                                                        "the products' amounts, liquids", "in gallons too"],
               module="fertilize, allocate", **kw)
    RC = s.box(RX, cT, RW, 0.9, "out", "Fertilizer tab", ["soil test; N, P₂O₅, K₂O; how and", "when; fertilizer to buy, its",
                                                            "cost (CSV, print)"], lw=2, **kw)
    bus(SC, KC)
    show(KC, RC)
    down(KB, KC, "typical irrigation (the water's nitrate credit)")

    # N through the water (Fertigation tab, irrigated fields)
    dT = SC[-1].y - gap
    SD = stack(dT, [("built", "Texas's fertigation file", ["corn, sorghum, wheat, cotton:", "splits, UAN, chemigation rules"], False)])
    KD = s.box(KX, dT, KW, 1.25, "calc", "Fertigation split", ["the season's N by the guide's", "shares, dated by the stages;",
                                                               "UAN 32 about 3.5 lb N a gallon,", "UAN 28 about 3.0"],
               module="drawFertig, fertigCard", **kw)
    RD = s.box(RX, dT, RW, 0.7, "out", "Fertigation tab", ["irrigated only: N by stage,", "UAN gallons, Texas's rules"], lw=2, **kw)
    bus(SD, KD)
    show(KD, RD)
    down(KC, KD, "the season's N")

    # crop stages by heat units (Irrigation tab), and the Fertigation tab's dates
    eT = min(KD.y, SD[-1].y) - gap
    SE = stack(eT, [("wx", "PRISM through ACIS (NOAA RCC)", ["this season (or gridMET, as chosen);", "1991–2020 normals"], False),
                    ("built", "Crop stage table (built in)", ["the guides' GDD to each stage"], False)])
    KE = s.box(KX, eT, KW, 1.25, "calc", "Crop stages", ["a day's GDD from its capped high", "and low; this season's days,",
                                                         "then normal days; a stage: the", "first day its GDD is reached"],
               module="seasonWx, stageRun", **kw)
    RE = s.box(RX, eT, RW, 0.9, "out", "Irrigation tab: crop stages", ["each stage reached or expected;", "maturity; the hybrid set for",
                                                                        "this place"], lw=2, **kw)
    bus(SE, KE)
    show(KE, RE)
    down(KE, KD, "stage dates", up=True)

    y = SE[-1].y - 0.3
    s.text(SX, y, "DOWNLOAD, the last tab, opens the data sheet (Figure 5). The map: crops grown in 2025 and 2024 (USDA NASS CDL).",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    s.text(SX, y - 0.25, "Dashed: a fallback. A planning estimate: your county Extension agent and your district's rules come first.",
           fs=9.5, color=MUTED, va="center", limit=W - 0.05)
    return s.save("flow_fieldplan.png")


# --------------------------------------------------------------------------------------------
# The Word document
# --------------------------------------------------------------------------------------------
# the sources as the code reads them on 21 December 2026 (v=164): js/*.js, data/, and js/methods.js's own catalog
SOURCES = [
    # the soil at the point as js/soil.js reads it: one Soil Data Access request (40 s), else the backup copy (backupAt)
    ("Soil survey: map unit, components, horizons, WEG, I, T, climatic factor C, rainfall R, MLRA, yields, plants",
     "USDA-NRCS SSURGO", "Soil Data Access SQL web service: one request reads the map unit and its 8 tables (direct), 40 s",
     "survey polygons, mapped at 1:12,000–1:24,000", "this app's backup copy of SSURGO FY2027 for Texas on GitHub Pages "
     "(barsa1ly.github.io/soildata: a 30 m map-unit grid), read when Soil Data Access does not answer; else the Soil tabs "
     "show the error and no risk is worked out"),
    # elevation as js/app.js fetchElevation reads it: the 5 points in one getSamples request, 3DEP waited for 4 s
    # (ELEV_WAIT), its request limited to 15 s (review of 2026-12-21)
    ("Elevation, slope and aspect", "USGS 3DEP", "The National Map's 3DEP elevation image service, getSamples: the 5 "
     "points in one request (direct)", "best available 3DEP: 1 m lidar where flown, else 3 m (1/9″) or 10 m (1/3″)",
     "Copernicus 90 m elevation via Open-Meteo, asked at the same time: used when 3DEP fails or has not answered within "
     "4 s, and replaced by 3DEP's answer if that comes later (3DEP's limit is 15 s)"),
    ("Land cover", "MRLC NLCD 2021; Esri / Impact Observatory", "WMS GetFeatureInfo, 8 s; ImageServer identify (direct)",
     "30 m; Sentinel-2 10 m", "Sentinel-2 when NLCD is blocked (currently always: MRLC refuses web-page requests)"),
    ("Land cover by year (time slider on the land cover map)", "USGS Annual NLCD, Collection 1", "USGS EROS map server "
     "(WMS), one year a frame (direct)", "30 m, yearly, 1985 on", "NLCD 2021 stays on the map"),
    ("Land cover shares (Soil maps › Soil, Land cover card)", "MRLC NLCD 2021", "Texas: counted in advance from MRLC's "
     "WCS (data/states/landcover.json, tools/build_landcover.py); a drawn or uploaded boundary: counted live in the "
     "browser from the same WCS (direct)", "Texas sampled at 270 m; a boundary at 30 m, coarser above 3.6 million cells",
     "Texas's shares, with a note"),
    ("Daily rain, grass reference ET₀, Tmax, Tmin", "University of Idaho gridMET", "THREDDS OPeNDAP, one cell (direct); "
     "its check gets up to 15 s to start answering, and after a failure THREDDS is not waited for during 6 h. Its file "
     "server, which has sent no CORS header since mid-November 2026, is checked once a visit (8 bytes) and left alone for "
     "a day after a failure", "4 km, daily, 1979 on; about 2 days behind", "NASA POWER daily with Penman–Monteith ET₀ "
     "computed in the app (the field plan's at once while THREDDS is remembered down), then Open-Meteo daily (ECMWF)"),
    ("Hourly 10 m wind speed and direction (default)", "NASA GMAO MERRA-2", "NASA POWER hourly API (direct)",
     "0.5° × 0.625° (~50 km), 2001 on; no gust variable", "ECMWF via Open-Meteo if NASA POWER errors or has not answered within 20 s"),
    ("Hourly 10 m wind, daily max gust (backup, or when chosen)", "ECMWF: IFS analysis from 2017, ERA5 before",
     "Open-Meteo archive (re-hosted copy)", "9 km from 2017; 0.25° (~28 km) before", "NASA MERRA-2"),
    ("Airport hourly wind and gusts (for calibration)", "NOAA NCEI GHCNh", "NCEI Access Data Service, one request per year, 6 at a time (direct)",
     "station, hourly", "Iowa Environmental Mesonet ASOS copy; then the next station"),
    ("Airport station list", "Iowa Environmental Mesonet networks + NOAA ISD and GHCNh lists",
     "built into Texas's file (data/states/TX.json)", "414 airports within about 150 km of Texas", "—"),
    ("Soil polygons inside a drawn or uploaded area", "USDA-NRCS SSURGO", "Soil Data Access spatial query, clipped to "
     "the boundary (direct)", "map units, 1:12,000–1:24,000", "—"),
    ("Building footprints (area tool, map clicks)", "FEMA / ORNL USA Structures", "ArcGIS feature service (direct)",
     "footprint polygons", "not removed; the panel says so"),
    ("Roads (area tool, map clicks)", "U.S. Census Bureau TIGER/Line", "TIGERweb map service (direct); widened by road class",
     "road centrelines", "not removed; the panel says so"),
    ("Water bodies (area tool, map clicks)", "USGS NHD (lakes, reservoirs, marshes; playas stay in) + SSURGO Water units",
     "NHD map service (direct)", "1:24,000 polygons", "Esri's copy of NHD after 5 s (3 s for a click)"),
    ("Boundary files", "your shapefile, KML/KMZ or GeoJSON", "read in the browser with shpjs, togeojson, JSZip",
     "as drawn", "—"),
    ("Place and ZIP code suggestions", "U.S. Census Bureau 2020 Gazetteer, 2024 population estimates; 2020 ZIP Code "
     "Tabulation Areas", "pre-built lists (data/places.txt, data/zips), matched while typing: no server asked",
     "each place's inside point", "—"),
    ("Streets, addresses and other searches; a point's place name", "OpenStreetMap contributors", "Photon (komoot) while "
     "typing, from 4 characters; Nominatim on Enter, at most one request a second, and its reverse search at 0.01° for a "
     "tapped point's name (direct); a place found outside Texas is refused", "—",
     "Photon not answering: Enter still searches with Nominatim; or type coordinates"),
    ("Statewide map layers", "SSURGO WEG/I (UC Davis SoilWeb), NRCS county C, NASA POWER wind; built offline",
     "Texas's file and PNG overlays (data/states/TX/)", "1 km statewide grid", "display only"),
    ("County climatic factor C", "SSURGO county overlaps (NRCS's C; every Texas county has one)",
     "Texas's file (data/states/TX.json)", "county or soil survey area", "—"),
    ("County at the point (wind erosion)", "U.S. Census TIGERweb (Census 2020 counties)", "map service query (direct), 6 s",
     "county", "the map unit's county with the most acres"),
    ("Practice recommendations", "NRCS Texas FOTG standards, Texas A&M AgriLife, TxDOT, WAFWA, published trials",
     "built into js/practices.js from docs/RESEARCH.md", "Texas, by region (MLRA); every statement cited", "—"),
    ("Base maps, names and lines", "Esri World Imagery (Satellite, the default) and World Transportation (roads, off at "
     "first); USGS The National Map (Topographic; rivers and lakes); U.S. Census TIGERweb county lines; SSURGO map-unit "
     "lines", "map tiles (direct); county lines drawn per tile; map-unit lines from Soil Data Access's map server from "
     "zoom 13; place and county names drawn by the app (data/names)", "to about 0.5 m", "switch base map"),
    ("Daily weather for model files (data sheet)", "University of Idaho gridMET; PRISM (Oregon State University); NASA POWER; or your own daily file",
     "THREDDS OPeNDAP, 9 variables (direct); PRISM's rain and temperature through ACIS GridData (NOAA RCC), the rest from gridMET; POWER daily API (direct); your CSV, text or Excel file read in the browser",
     "4 km, 1979 on; 4 km, 1981 on; 0.5°, 1981 on; your station", "NASA POWER; gaps in your file can be filled from gridMET"),
    # js/grid.js wxElev: read only when the grid writes model files that take the weather (wxLinked)
    ("Elevation of the area grid's weather cells (when the grid writes model files with weather)", "Copernicus 90 m DEM",
     "Open-Meteo elevation API (re-hosted copy), all the cells in one request, 15 s", "90 m",
     "the survey's elevation of the main soils there, weighted by their cells; else none"),
    ("Radar now (Drought & weather map: Rain)", "NOAA MRMS reflectivity mosaic", "nowCOAST WMS (direct), asked every 5 min while shown",
     "1 km, a few minutes", "the last frame loaded"),
    ("Observed and forecast rain (Drought & weather map: Rain)", "NWS RFC multi-sensor QPE; NWS WPC QPF", "NWS map "
     "services, WMS (direct), asked every 30–60 min while shown", "about 4 km; QPE 24 h to since 1 January, QPF day 1 to 7 days", "—"),
    ("Forecast highs and lows (Drought & weather map: Temperature)", "NWS NDFD", "NWS map service, WMS (direct), asked "
     "every 30 min while shown", "2.5 km; highs days 1–3, lows nights 1–2", "—"),
    ("Drought Monitor (Drought & weather map and Overview)", "National Drought Mitigation Center (USDM)", "NDMC MapServer "
     "WMS: this week, a year and five years before, and any week since 2000; GetFeatureInfo on a ±0.0001° box at the "
     "point, on this week's dated map (direct)", "weekly polygons", "the Overview says it could not be read, with a reload"),
    ("Drought Monitor week by week (History tab, data sheet table)", "Esri Living Atlas, U.S. Drought Intensity (a copy of "
     "the USDM's weekly polygons)", "FeatureServer layer 2, point query in pages of 260 (re-hosted copy); the weeks read "
     "kept in this browser (the last 60 points)", "weekly, 2000 on",
     "NDMC GetFeatureInfo on each week's map, 4 at a time, for the weeks it lacks or all"),
    ("Drought Monitor in the area grid", "National Drought Mitigation Center (USDM)", "WMS GetMap PNG of each week, read by "
     "colour (direct); dated maps kept in the browser 15 days", "about 0.001° a pixel", "a week not read is left out and named"),
    ("Drought outlooks (Drought & weather map and Overview)", "NOAA Climate Prediction Center", "NWS map services: WMS "
     "layers 5 and 2; REST query of layers 1 and 4 at the point (direct)", "monthly; seasonal",
     "the Overview says it could not be read"),
    ("Drought indices (Overview and History tabs)", "University of Idaho gridMET Drought: SPI, SPEI, PDSI", "THREDDS "
     "OPeNDAP, the cell's values (direct): its header up to 15 s to start answering (3 s once the file server has passed "
     "its check); not waited for during 6 h after THREDDS failed; a cell's answer kept in this browser 6 h",
     "4 km, every 5 days, 1980 on; about a week behind", "the same NetCDF-4 files on its file server "
     "(www.northwestknowledge.net/metdata/data), read by byte ranges, only the chunks that hold the cell, when a page can "
     "read it: none has since mid-November 2026, as it sends no CORS header, so a page checks it once a visit and leaves "
     "it alone for a day after a failure. Else the cards say so, with a reload button"),
    ("Drought index on a date (Drought & weather map)", "University of Idaho gridMET Drought: SPI, SPEI, EDDI, PDSI",
     "THREDDS WMS, a map for any 5-day step (direct), in grey bands redrawn here in the Drought Monitor's colours",
     "4 km, every 5 days, 1980 on", "the map stays empty and its legend says so"),
    ("Rain and temperature record and normals (Rain and Temperature tabs; map on a past date)", "PRISM (Oregon State "
     "University); or gridMET (University of Idaho) when chosen on the Period card", "ACIS GridData (NOAA Regional Climate "
     "Centers): the point a year a request, 4 at a time; the 1991–2020 normals; Texas's box for the map (direct)",
     "4 km daily, 1981 on; the last six months provisional", "the part says which years or normals could not be read"),
    ("Forecast at the point; outlooks (Forecast tab)", "National Weather Service API; NOAA CPC 6–10 and 8–14 day outlooks",
     "api.weather.gov; CPC map services, REST at the point (direct)", "2.5 km cell, about 7.7 days; CPC regions",
     "each part drawn on its own; the tab says why"),
    ("Soil pH, CEC, organic matter (Soil maps)", "USDA Forest Service, gNATSGO 2022 from SSURGO (CC0)", "ImageServer "
     "exportImage for the map, getSamples at the point (direct)", "30 m; 0–5, 5–25, 25–50, 50–100 cm",
     "the layer or tab part says it could not be read"),
    ("Salinity EC, sodicity SAR (Soil maps)", "UC Davis SoilWeb 800 m grids from SSURGO", "pre-built Texas PNGs "
     "(data/states/TX/layer_soil_ec.png, layer_soil_sar.png; tools/build_soilmaps.py)", "800 m, shown at 1 km", "—"),
    ("Total P, K, Ca, Mg, S, Zn, Fe, Mn, Cu, Na (Soil maps)", "USGS DS-801 (Smith et al. 2013): total, not plant-available",
     "USGS soils WMS; the 3 nearest sites by WFS and site JSON (direct), and their values interpolated at the point",
     "about one site per 1,600 km²", "the tab says it could not be read"),
    ("Total N (Soil maps)", "ISRIC SoilGrids 2.0 (CC BY 4.0): a model", "WMS for the map, REST at the point (direct), "
     "kept in this browser 15 days", "250 m, 6 depths to 200 cm", "built-up land and water have no value; the tab says so"),
    ("Chemistry by depth and horizon (Soil tab)", "USDA-NRCS SSURGO, the map unit's major components", "the survey read "
     "for the wind erosion (the same Soil Data Access request)", "map units, 1:12,000–1:24,000", "the tab says it could not be read"),
    ("Lab pedons (Soil tab)", "USDA-NRCS Kellogg Soil Survey Laboratory (KSSL)", "Soil Data Access lab tables (direct)",
     "the 8 nearest pedons", "the tab says it could not be read"),
    ("Watershed boundaries, streams (Soil maps)", "USGS WBD; USGS NHDPlus HR (public domain)", "MapServer export tiles, "
     "the app's own symbols (direct)", "HU8–HU12; flowlines from zoom 12", "the layers stay empty while The National "
     "Map's server is down (the Basin tab reads copies)"),
    ("Basin runoff (Basin tab)", "NHDPlus HR EROM step A (a model); USGS NLDI", "HU12 by point query, 12 s; flowlines "
     "and sinks by its polygon, 15 s; catchments by id, 500 a request (direct)", "HR catchments; HU12 40–250 km²",
     "Esri's Living Atlas copy of WBD, else the USGS water data server's (January 2025); NHDPlus V2 from the USGS water "
     "data server; a part that failed is remembered 3 hours; else the card says it could not be read"),
    ("Design-storm runoff (Basin tab)", "NOAA Atlas 14 Volume 11 (Texas); NLCD 2021; SSURGO", "pre-built "
     "data/states/TX/atlas14.json (tools/build_basins.py); MRLC WCS; Soil Data Access", "0.05°; 30 m; map units",
     "your own depth; the HU12's soil groups from the backup copy of SSURGO (30 m) when Soil Data Access does not answer"),
    ("Soil loss, RUSLE (Basin tab)", "USGS RF7100 (Wieczorek & LaMotte 2010); SSURGO; NLCD 2021", "pre-built "
     "data/states/TX/rfactor.json (tools/build_basins.py); COMID from NLDI", "NHDPlus V2 catchment", "the nearest "
     "catchment's R where the point's has none; a typed R; the HU12's soils from the backup copy when Soil Data Access "
     "does not answer"),
    ("Soil loss (Soil maps Overview, Basin tab)", "U.S. EPA EnviroAtlas: RUSLE for every 30 m cell (2011 land cover, P = 1), "
     "summed by HUC12", "EPA's ArcGIS Online services: the HUC12 at the point, then its soil loss (direct)",
     "HUC12; a 30 m model", "the Basin tab's own RUSLE estimate"),
    ("Soil moisture maps (Soil maps)", "NASA SMAP L4; NOAA NWM 3.0; NASA SPoRT-LIS, GRACE-DA", "NASA GIBS WMTS; NOAA WMS; "
     "NOAA NIDIS tiles (direct)", "9 km daily since 2015; 1 km hourly; 3 km; 0.125° weekly", "—"),
    ("Soil moisture at the point (Soil moisture tab)", "ERA5-Land, ECMWF IFS (Open-Meteo, CC BY 4.0); SMAP L4 (Crop-CASMA); "
     "NWM (AWS)", "Open-Meteo APIs (re-hosted copy), one retry; Crop-CASMA WPS GET and NWM NetCDF by byte ranges, on "
     "request (direct)", "0.1°; 9 km; 1 km", "the card names a source that did not answer"),
    ("Soil moisture stations (Soil moisture tab)", "USDA NRCS SCAN, SNOTEL; NOAA USCRN", "list pre-built "
     "(tools/build_moisture.py); AWDB REST, NCEI USCRN files (direct)", "the 3 nearest within 400 km, hourly",
     "the station's block says why"),
    ("Atmospheric CO₂ (APSIM files)", "NOAA GML Mauna Loa annual means", "built into the app", "1959–2025, +2.5 ppm a year after, the 1959 value before",
     "—"),
    ("Your soil profile (data sheet)", "your lab results or edits", "typed into the sheet or read from a CSV in the browser",
     "your layers", "blanks estimated with Saxton & Rawls (2006)"),
    # the Field plan (js/fieldplan.js), as it reads each source: countyAt, place, weather, seasonWx, WG.weather.normals, liveData
    ("Field plan: county at the point", "U.S. Census TIGERweb (counties)", "map service point query (direct), 15 s", "county",
     "the soil survey's county for the map unit"),
    ("Field plan: crops grown in each county, their acres, yields and irrigated share", "USDA NASS Quick Stats: the survey "
     "years, else the 2022 Census of Agriculture", "built in: data/fieldplan/TX/county_crops.json (tools/build_county_crops.py; "
     "read 2 December 2026)", "county, NASS crop district, Texas", "Your field says a file could not be read, with a reload; "
     "the crop table's full list"),
    ("Field plan: planting windows", "Texas A&M AgriLife Extension guides", "built in: data/fieldplan/TX/agrilife_windows.json, "
     "typed in from the guides (tools/build_agrilife_windows.py)", "NASS crop district or county",
     "the middle of the insurance dates, else the crop table's FAO-56 month"),
    ("Field plan: crop insurance dates", "USDA Risk Management Agency, Actuarial Data Master, 2027 crop year", "built in: "
     "data/fieldplan/TX/rma_dates.json (tools/build_rma_dates.py; read 7 December 2026)", "county", "not shown"),
    ("Field plan: crop table and the plan's values", "FAO-56 (Allen et al. 1998), NRCS NEH 652 and 623, TR-55, Texas A&M "
     "AgriLife B-6113, Extension guides", "built in: data/fieldplan/crops.json (tools/build_crop_table.py) and params.json, each "
     "value with its source", "per crop; Texas's own rows where they differ", "the plan says it could not be read, with a reload"),
    ("Field plan: 30 seasons of daily weather (the water, the freezes)", "University of Idaho gridMET; NASA POWER", "gridMET's "
     "THREDDS OPeNDAP, 5 variables, 45 s each, while the visit's check chose THREDDS (direct); else NASA POWER's daily API "
     "(direct), 90 s", "4 km, 1979 on; 0.5°, 1981 on", "NASA POWER, at once while THREDDS is remembered down (6 h); both "
     "failing: the water part says so, with a reload"),
    ("Field plan: this season's daily highs and lows (crop stages)", "PRISM (Oregon State University), or gridMET when chosen "
     "with Data", "ACIS GridData (NOAA Regional Climate Centers), one request for the last 400 days (direct), 120 s",
     "4 km, daily", "every stage dated from the normals; the card says so, with a reload"),
    ("Field plan: 1991–2020 normal highs and lows (crop stages)", "PRISM (Oregon State University)", "ACIS GridData, the 30 "
     "years' monthly values (direct), 90 s; at least 25 years a month", "4 km", "the stages after the last day read are not "
     "dated; the card says so, with a reload"),
    ("Field plan: crop stages by heat units", "land-grant Extension guides", "built in: data/fieldplan/gdd_stages.json, typed "
     "in, each value with its source", "per crop; hybrid or variety choices", "the card says the table could not be read, "
     "with a reload"),
    ("Field plan: fertilizer from a soil test", "Texas A&M AgriLife Soil, Water and Forage Testing Laboratory (its 2012 "
     "tables, its 2023 calculator); AgriLife's Cotton N Calculator and N guidance", "built in: data/fieldplan/TX/swftl.json "
     "and n_guidance.json (tools/build_swftl.py, tools/build_n_guidance.py)", "per acre, crop and yield goal",
     "Your field says a file could not be read, with a reload"),
    ("Field plan: fertigation splits and rules", "Texas A&M AgriLife guides; 16 TAC 76.107 (TDLR) and NRCS Texas 590 on "
     "chemigation", "built in: data/fieldplan/TX/fertigation.json, typed in from the research table (21 December 2026; "
     "cotton on subsurface drip 22 December)",
     "per crop (corn, sorghum, winter wheat, cotton) and system, by crop stage", "a crop the file lacks: a line saying "
     "so; a file not read: a line with a reload"),
    ("Field plan: approved revised values", "values suggested with a source and approved by the app's moderators",
     "the Field plan's review service (a Cloudflare Worker with a D1 database): "
     "GET /live once a page (direct), 8 s; data/fieldplan/revisions.json (none at present)",
     "county, crop district or Texas; or every place (the crop table and the plan's values)", "the files alone"),
    ("Field plan map: crops grown in 2025 and 2024", "USDA NASS Cropland Data Layer", "CropScape WMS (direct), off until "
     "turned on in Layers; the legend's shares built in (data/fieldplan/cdl/TX.json, tools/build_cdl_stats.py)",
     "field by field; shares for Texas and each county", "the map stays empty"),
    ("Ask box: the AI helper", "the model Gemma 4 on Cloudflare Workers AI", "the app's own Cloudflare Worker (askApi in "
     "js/config.js), POST of the typed question, only after the reader agrees and when the page's script is not sure; 9 s",
     "a topic of the app's list, choices and words of the question; no number", "the box asks “Did you mean”"),
    ("Visitor counts", "Cloudflare Web Analytics", "js/stats.js loads Cloudflare's beacon on the published site only; the "
     "page views shown come from the review service, which reads them from Cloudflare", "—", "no number shown"),
]

WIND_CALC = [
    ("Period", "the last 5, 10 or 20 complete years, or your dates (30 days or more inside the model's record, 20 or more "
     "in one month); a month needs 480 hours; months weighted so an uneven period does not tilt the year",
     "choice → dates, months", "wind.js · `resolvePeriod`"),
    ("Pick the station", "6 nearest within 150 km whose record covers the period; AWOS ranked as if 100 km farther",
     "station list → candidates", "wind.js · `nearestStations`"),
    ("Clean the airport record", "routine FM-15 reports only; drop quality flags 2, 3, 6, 7; wind ≤ 40 m/s, gust ≤ 55 m/s; "
     "keep the report nearest each whole hour; need ≥ 60 % of hours", "NOAA reports → hourly series, coverage",
     "wind.js · `toHourly`, `ghcnhObs`"),
    ("Calibrate the model", "monthly empirical quantile mapping, 101 quantiles from 0.1 to 99.9 %; beyond the ends, scale "
     "by the end ratio; gusts the same way (MERRA-2: daily max wind)", "model at station + station, same years → mapping "
     "applied at your point", "wind.js · `hourlyMappers`, `gustMappers`, `calibrate`"),
    ("Erosive hours", "hours with u ≥ uₜ (default 8 m/s, adjustable), scaled to a full month", "hourly wind → hours/month",
     "wind.js · `analyze`"),
    ("Erosive energy", "Σ u² (u − uₜ) over erosive hours", "hourly wind → energy/month", "`analyze`"),
    ("Dryness", "D = (ET₀ − P) / ET₀, limited to 0–1", "monthly rain, ET₀ → D", "`analyze`"),
    ("Monthly risk and red months", "index = energy × D; share = month ÷ year; red ≥ 10 %, amber ≥ 6.7 %; ranked only "
     "when the period covers all 12 months", "energy, D → 12-month strip", "`analyze`"),
    ("Wind rose and directions", "16 sectors; prevailing = sector with most erosive energy (neighbours weighted ½); "
     "resultant = vector sum of energy toward downwind", "speed, direction → rose, directions", "`analyze`"),
    ("Drift potential", "Fryberger: Σ V² (V − 12 kn) for V > 12 kn; RDP = vector sum; RDP/DP", "hourly wind → DP, RDP",
     "`analyze`"),
    ("FAO climatic index", "C = Σ u₂³ · D · days / 100, with u₂ = 0.748 u₁₀ (FAO-56 log law)", "monthly wind, D → C",
     "`analyze`"),
    ("Gust days", "days with daily max gust ≥ 17.9 m/s (40 mph)", "daily gust → days/month", "`analyze`"),
    ("Trend", "least-squares slope of yearly erosive hours and mean wind, with significance test", "yearly totals → trend",
     "util.js · `linreg`"),
    ("Reference ET when gridMET fails", "FAO-56 Penman–Monteith from NASA POWER Tmax, Tmin, dew point, 2 m wind and solar "
     "radiation (Rn = 0.77 Rs − Rnl, G = 0); Hargreaves 0.0023 Ra (T + 17.8) √(Tmax − Tmin) on days missing an input",
     "NASA POWER daily → ET₀",
     "wind.js · `powerDaily`"),
]

SOIL_CALC = [
    ("Find the map unit", "`SDA_Get_Mukey_from_intersection_with_WktWgs84` at the point, in the same request as its 8 "
     "tables; when Soil Data Access does not answer, the backup copy's 30 m map-unit grid", "lat, lon → map unit key",
     "soil.js · `tablesAt`, `backupAt`"),
    ("Dominant component, surface layer", "component with the largest percentage; its top horizon", "components, horizons → "
     "sand, silt, clay, OM, CaCO₃", "soil.js"),
    ("Texture class", "USDA texture triangle, refined by sand size", "sand, silt, clay → class",
     "soil.js · `textureClass`, `refineCode`"),
    ("Wind Erodibility Group and I", "NRCS rules: texture family, clay ≤ 5 %, CaCO₃ ≥ 5 %, OM ≥ 20 %, stones; I from the WEG table",
     "surface layer → WEG 1–8, I (t/ac/yr)", "soil.js · `wegFromSurface`"),
    ("Climatic factor C", "the map unit's SSURGO climate-factor areas (acre-weighted); else the county's or survey area's "
     "NRCS value from Texas's file; else 0.9 × FAO index C (≤ 300) from the wind series",
     "SSURGO, county table or wind engine → C", "app.js · `tableC`, `cFactor`"),
    ("Bare-soil erosion potential", "E = I × C / 100", "I, C → E (t/ac/yr)", "app.js · `riskModel`"),
    ("Erodibility index", "EI = E / T", "E, T → EI", "`riskModel`"),
    ("Risk class", "Low < 10, Moderate 10–40, High 40–80, Very high 80–150, Extreme ≥ 150 t/ac/yr; the exact E is "
     "classed in every display unit", "E → class", "`riskModel`; units.js · `cls`"),
    ("Water retention", "Saxton & Rawls (2006) pedotransfer equations", "sand, clay, OM → LL, DUL, SAT, AWC, Ksat",
     "soil.js · `saxtonRawls`"),
    ("RWEQ erodible fraction", "EF = (29.09 + 0.31 Sa + 0.17 Si + 0.33 Sa/Cl − 2.59 OM − 0.95 CaCO₃) / 100",
     "surface layer → EF (cross-check)", "soil.js · `rweq`"),
    ("RWEQ crust factor", "SCF = 1 / (1 + 0.0066 Cl² + 0.021 OM²)", "clay, OM → SCF (cross-check)", "soil.js · `rweq`"),
    ("Slope and aspect", "finite differences on the centre and four neighbours ~100 m away", "5 elevations → slope %, aspect",
     "app.js · `fetchElevation`"),
    ("Profile parameters", "SLU1, SLDR, runoff curve number, root growth factor, albedo per crop-model .SOL format",
     "all horizons → DSSAT .SOL file", "soil.js · `profileLayers`, `siteParams`; writers.js · `dssatSol`"),
]

MODEL_CALC = [
    ("Read the weather", "gridMET 9 variables, PRISM through ACIS with gridMET's other variables (each calendar day holds PRISM's next date), NASA POWER daily, or your file (columns found by name, units converted, wind "
     "moved to 10 and 2 m by the log law); dates cut to the source's record", "dates → daily series",
     "wind.js · `dailyWeather`; models.js · `parseWeatherCSV`"),
    ("Fill your file's gaps (optional)", "missing days taken from gridMET for the same days, not its ET₀; then ET₀ by "
     "FAO-56 from your columns", "your series + gridMET → filled series", "models.js · `fillGaps`; datasheet.js"),
    ("Clean", "values no station reports (rain or wind < 0, solar > 50 MJ/m², T outside −60…60 °C, Tmax = Tmin = 0) "
     "become missing", "series → cleaned series", "writers.js · `clean`"),
    ("Gap-free copy (DSSAT, APSIM, AquaCrop)", "first to last day with Tmax and Tmin; linear Tmax, Tmin, wind; Hargreaves "
     "solar; rain 0; ET₀ FAO-56", "cleaned series → complete series", "writers.js · `complete`"),
    ("Climate statistics", "TAV, AMP from 12 monthly means; generator statistics per month; 10 complete years read when "
     "the dates lack a month or a variable", "series → .WTH header, .met, .WP1, weather-wgn.cli",
     "writers.js · `tavAmp`, `wp1Stats`, `swatWgn`"),
    ("Soil layers", "each model's usual layers, the horizons as they are, or your depths (thickness-weighted means, "
     "OM, OC, CaCO3 and N by mass, harmonic Ksat); stops at bedrock", "profile → model layers", "models.js · `relayer`; writers.js"),
    ("Write and pack", "each model's fixed-width or JSON layout, a README per folder, NOT_WRITTEN.txt where a model "
     "cannot be made; one zip", "series, soil → zip", "writers.js; datasheet.js · `build`"),
]

AREA_CALC = [
    ("Read the boundary", "drawn corners, or a file: shpjs (reprojects with the .prj), togeojson (KML), JSZip (KMZ), GeoJSON; "
     "all polygons kept, no size limit (tiles over 500 km²)", "file → polygons, acres", "area.js · `parseFiles`, `polysArea`"),
    ("Clip the soils", "`mupolygongeo.STIntersection(boundary)` on Soil Data Access (boundary simplified to ≤ 600 vertices); "
     "over 500 km² tile by tile (about 20 km, 3 at a time, retried, then split; outlines thinned with `Reduce` over 1,500 km²); "
     "components with WEG, I, %; climate-factor areas and counties per map unit", "boundary → soil polygons", "area.js · `soils`"),
    ("Left-out features", "USA Structures footprints; TIGER roads as bands (S1100 15 m, S1200 9 m, S1400 5 m … half-widths); "
     "NHD lakes, reservoirs, marshes, estuaries; SSURGO Water units; over 500 km² per tile up to a feature budget, "
     "with any part not read named in the panel", "boundary box → features", "area.js · `exclusions`"),
    ("Sample", "≈ 20,000 stratified random points (up to 70,000 on large areas; one per grid cell, seeded) inside the boundary; drop left-out, "
     "outside-Texas and no-soil points", "points → kept points", "area.js · `samples`, `hitAt`"),
    ("Shares", "share = Σ points Σ components (pct/100)·[class] ÷ Σ points Σ components (pct/100); E = I × C / 100; "
     "± 0.7 points at 95 %", "kept points → % and acres", "area.js · `analyse`"),
    ("Map-click check", "same layers in a ~180 m box; inside a building or water, or within a road half-width → refused; "
     "accepted if the services take > 3.5 s", "click → accept or refuse", "area.js · `excludedAt`; app.js · `pickSite`"),
]

DROUGHT_CALC = [
    ("Drought indices at the point", "gridMET Drought's value at the 4 km cell = raw × scale_factor + add_offset, read "
     "from each file; SPI and SPEI classed by the Drought Monitor's SPI ranges (D0 −0.5 … D4 −2.0 or less), PDSI by "
     "Palmer's classes; a past date: the 5-day step on or before it", "lat, lon → SPI, SPEI, PDSI and their classes",
     "weather.js · `metRead`, `metOn`"),
    ("Weeks of a range", "the Tuesday maps whose weeks hold the dates, from 4 January 2000 to the last map (NDMC's, else the "
     "Living Atlas's last week)", "dates → weeks", "weather.js · `usdmRange`, `usdmLast`"),
    ("Week by week at a point", "Living Atlas point query, pages of 260 sorted by date and OBJECTID; a week absent is no class; "
     "on a class line the worse class; weeks after its last, or all when it fails, from NDMC GetFeatureInfo (±0.0001°), "
     "4 at a time", "point → class per week (−1 none, 0–4)", "weather.js · `laWeeks`, `usdmAt`"),
    ("Kept weeks", "one character a week in browser storage, under the point to 0.0001° (about 10 m), the last 60 points",
     "class per week → a later visit reads only what it lacks", "weather.js · `usdmRange`"),
    ("Data sheet table", "map date, valid to, class code, class, name, in drought (D1–D4); each day's class in the daily "
     "table when both are ticked", "weeks → tables/drought_monitor_weekly.csv", "datasheet.js; weather.js · `usdmTable`"),
    ("Grid: map images", "GetMap PNG per week over the cells' box, 0.001° a pixel (≤ 4,096 a side); must be image/png; "
     "alpha < 128 none, else the nearest of the five map colours", "weekly maps → class per pixel", "grid.js · `dmGeo`, `dmRead`"),
    ("Grid: columns", "dm_now; dm_d0p … dm_d4p = % of weeks read in that class or worse; dm_max; dm_run = longest run of "
     "D1–D4 weeks; a week not read is left out", "classes per pixel → cell columns, drought/weeks.csv", "grid.js · `dmBands`"),
    ("Rain and Temperature: steps", "PRISM's daily values at the cell, each calendar day holding PRISM's next date; steps "
     "daily to 120 days, weekly to 2 years, calendar months to 10 years, years beyond, or as chosen; a step missing more "
     "than a tenth of its days is left out", "dates → totals or means by step", "weather.js · `periodTab`, `agg`"),
    ("Average and normal", "average: the same calendar days over the chosen years (5, 10, 15 or 20 before the period, or "
     "chosen); normal: PRISM's 1991–2020 monthly totals and means at the cell (at least 25 of the years), a day's rain "
     "the month's ÷ its days, highs and lows in straight lines between mid-months", "years, normals → average, normal by step",
     "weather.js · `avgDay`, `normalTemp`"),
    ("Forecast by day", "each interval's amount spread evenly over its hours; each hour to the local day it starts in; the "
     "day's high the largest, the low the smallest, the chance of rain the largest", "NWS grid → days", "weather.js · `perDay`"),
]

SOILMAP_CALC = [
    ("Map layer", "USFS exportImage for the view at the chosen depth, the classes drawn by the server; Texas's PNGs "
     "near the view; the USGS and SoilGrids WMS", "choice → image and legend", "soilmaps.js · `layers`, `legendOf`"),
    ("Survey at the point", "the map unit's major components and horizons from Soil Data Access", "lat, lon → horizons",
     "soilmaps.js · `surveyAt`"),
    ("Depth-weighting", "thickness-weighted mean over 0–15 and 0–30 cm of the horizons with a value; map unit by "
     "component share", "horizons → pH, EC, SAR, ESP, CEC, base saturation, OM, CaCO₃, gypsum", "soilmaps.js · `over`"),
    ("Classes", "reaction and salinity by the Soil Survey Manual; sodic at SAR ≥ 13 or ESP ≥ 15, saline at EC ≥ 4 "
     "(Handbook 60)", "values → classes", "soilmaps.js · `reaction`, `salinity`, `sodicity`"),
    ("Nearest sites and pedons", "USGS DS-801: 3 nearest by WFS, then site JSON; KSSL: 8 nearest surface layers from the "
     "lab tables; boxes widened once", "lat, lon → sites, pedons with distance", "soilmaps.js · `usgsNearAt`, `ksslAt`"),
    ("Totals at the point", "inverse distance squared over the nearest USGS sites, top 5 cm and A horizon; a value below "
     "the detection limit counts as half of it", "site values → the value here", "soilmaps.js · `dsHere`"),
    ("USGS legend (offline)", "the national deciles of the DS-801 site values, censored values at their detection limit",
     "DS-801 CSV → data/soilchem_legend.json", "tools/build_soilmaps.py"),
]

BASIN_CALC = [
    ("HU12 and its network", "WBD point query; NHDPlus HR flowlines and sinks by the HU12 polygon; catchments by id; "
     "inside = centroid of the largest ring; when The National Map does not answer, a copy of WBD and NHDPlus V2",
     "lat, lon → HU12, catchments", "basins.js · `hu12At`, `hrIn`"),
    ("EROM runoff, upstream", "893.6 × qincrama / area; HU12 = 893.6 Σq / ΣA; upstream by hydroseq inside the HU12",
     "catchments → mm/yr, upstream set", "basins.js · `network`"),
    ("Soils and land cover in the HU12", "SDA intersects the HU12 with map units on its server; NLCD 2021 counted in 30 m "
     "cells from the MRLC WCS", "HU12 → components, class areas", "basins.js · `soilsIn`; landcover.js · `boundaryShares`"),
    ("Curve number runoff", "TR-55 Table 2-2 CN per class and group; Q = (P − 0.2S)²/(P + 0.8S) per pair, averaged; "
     "P from Atlas 14 (2-, 10- or 100-year) or your own depth", "groups, classes, P → CN, Q, volume", "basins.js · `cnModel`, `a14At`, `scsQ`"),
    ("RUSLE", "R from rfactor.json by NLDI COMID (else the nearest catchment's); K, LS (McCool S, L by slope class), T per "
     "component; C by class; A = R K LS C P", "→ t/ac/yr, t/ha/yr, × T, tons/yr", "basins.js · `rAt`, `rNear`, `ls`, `drawRusle`"),
    ("EnviroAtlas soil loss", "EPA's HUC12 at the point, then that HUC12's RUSLE soil loss, shown as published (2011 land "
     "cover, P = 1)", "lat, lon → t/ac/yr", "basins.js · `eaAt`"),
    ("R and Atlas 14 lookups (offline)", "RF7100 for Texas's catchments (StreamCat COMIDs), delta and base-32 coded; Atlas 14's "
     "regional 30″ grids to 0.05° means over Texas", "national and regional files → data/states/TX/rfactor.json, atlas14.json",
     "tools/build_basins.py"),
]

MOISTURE_CALC = [
    ("Map layers", "GIBS WMTS by day (DescribeDomains lists the days); NWM WMS asked again each half hour while on; "
     "NIDIS tiles; station dots from the list", "choice, day → tiles and legend", "soilmoisture.js · `LAYERS`, `drawLegend`"),
    ("Models by depth", "ERA5-Land daily means (42 days asked); IFS hourly → local-day means; four layers to 255 cm; "
     "one retry", "lat, lon → series over the period", "soilmoisture.js · `era5At`, `ifsAt`"),
    ("SMAP at the cell", "Crop-CASMA GetProfileByDate at the EPSG:5070 cell, TOP and SUB", "lat, lon → daily m³/m³",
     "soilmoisture.js · `smapAt`"),
    ("NWM on request", "latest analysis_assim land file on AWS; LCC cell; SOIL_M (4 layers), SOILSAT_TOP read by byte "
     "ranges", "lat, lon → 4 layers + saturation", "soilmoisture.js · `nwmAt`; h5range.js"),
    ("Nearest stations", "3 nearest within 400 km; AWDB daily SMV/SMS and hourly SMS (% ÷ 100); USCRN daily file and "
     "hourly tail", "lat, lon → latest and daily means per depth", "soilmoisture.js · `nearest`, `readStations`"),
    ("Station list (offline)", "AWDB stations reporting hourly SMS with live sensor depths; USCRN stations with recent "
     "soil moisture", "→ data/soilmoisture_stations.json", "tools/build_moisture.py"),
]

FIELDPLAN_CALC = [
    ("County and files", "TIGERweb point query, else the soil survey's county; Texas's files that "
     "data/fieldplan/files.json lists, 30 s each; the approved values (GET /live, 8 s)", "lat, lon → county, crop lists, "
     "dates, guides", "fieldplan.js · `place`, `countyAt`, `liveData`"),
    ("Revised values", "the guide's value, then the approved rows, then yours; within each, the most specific place wins "
     "(field > county > district > Texas > every place); an approved value outside the range for everyone is skipped",
     "files + rows → patched copies", "`applyRevisions`, `withLive`"),
    ("Crop list", "crops grown in the county by acres (NASS), then those the soil survey rates for this soil, then the rest",
     "county, soil → list", "`cropList`"),
    ("Default planting date", "the middle of AgriLife's best dates (or window) for the water chosen, else of RMA's earliest "
     "and final dates, else the crop table's month; hay: the typical last spring freeze", "windows, insurance dates → "
     "month, day", "`defaultPlant`, `windows`"),
    ("30 seasons of weather", "gridMET pr, pet, tmmn, rmin and vs from THREDDS; else NASA POWER daily, ET₀ by FAO-56 "
     "Penman–Monteith (Hargreaves on days missing an input)", "lat, lon → daily series", "`weather`; wind.js · `dailyWeather`"),
    ("Root-zone water", "TAW = Σ available water × thickness, down to the depth roots reach (the survey's restriction or "
     "its last horizon); a loam's 0.15 in/in where the survey gives none", "dominant soil → mm of water", "`soilSurvey`, "
     "`soilModel`"),
    ("Water balance", "FAO-56 ch. 8, day by day: ETc = Kc × ET₀ (Kc mid and end adjusted for wind and RH min, Eq. 62, 65); "
     "runoff Q = (P − 0.2S)² ÷ (P + 0.8S), S = 25,400 ÷ CN − 254 mm; Ks below the readily available water p × TAW; "
     "irrigated: refilled when the depletion passes p × TAW", "a season → crop water use, rain used, net irrigation",
     "`runSeason`"),
    ("Typical and dry year", "the middle season; irrigated: the net irrigation 8 seasons in 10 need no more than; dryland: "
     "the share met that 2 in 10 fall below; pumped = net ÷ efficiency; peak: the highest 7-day mean use; gpm an acre = "
     "in/day ÷ efficiency × 18.857", "30 seasons → headline and table", "`seasons`, `drawOut`"),
    ("Freeze dates", "each year's last day at or below 0 °C (32 °F) to 31 July and its first after; the middle year and "
     "1 year in 10", "daily lows → spring and fall dates", "`freezes`, `drawPlace`"),
    ("Crop stages", "a day's GDD = (high + low) ÷ 2 − base, in °F, each capped or floored as the guide says; summed from "
     "planting (rice: emergence): this season's days, then normal days; a stage's date is the first day the sum reaches "
     "its GDD", "highs, lows → stage dates", "`gddDay`, `stageRun`, `seasonWx`"),
    ("Fertilizer (the Texas A&M soil lab)", "N = n0 − nSlope × 2 × nitrate-N, less nitrate deeper down and in the "
     "irrigation water (ppm × 0.23 × inches); P₂O₅ = p0 − pSlope × P; K₂O = k0 − kSlope × K (Mehlich III); 0 at or above "
     "the critical level; rounded down to 5 lb; cotton: 50 lb N a bale less the credits", "soil test, goal → lb/ac",
     "`fertilize`"),
    ("Fertilizer to buy", "phosphate and potash products first (their N, S and Cl counted), then the N still needed, then "
     "the rest; two products ticked for one nutrient share it; rounded to 5 lb (Zn, Mn, B 0.1 lb; lime 100 lb); gallons = "
     "lb ÷ lb a gallon", "rates, products → amounts", "`allocate`, `drawBuy`"),
    ("Fertigation split", "the season's N × the guide's shares, then its pounds (no more than is left), then the rest; "
     "rounded so the rows add up; a dose every day = the step's N ÷ its days (cotton on subsurface drip); "
     "gallons = lb N ÷ lb N a gallon (UAN 32 3.5, UAN 28 3.0); L/ha = gal/ac × 9.354",
     "N, stage dates → lb and gallons by stage", "`fertigCard`"),
]

RESULTS = [
    ("Risk class and E (Overview)", "E = I × C / 100", "SSURGO: WEG → I; climatic factor C (SSURGO or Texas's county table)"),
    ("Erodibility index EI", "E / T", "SSURGO soil-loss tolerance T"),
    ("Erosive hours, mean wind", "count of hours ≥ threshold; mean", "NASA MERRA-2 (ECMWF via Open-Meteo as backup), calibrated to the NOAA airport"),
    ("Red and amber months", "energy × dryness, share of the year", "calibrated wind + gridMET rain and ET₀"),
    ("Prevailing erosive direction", "sector with most erosive energy", "calibrated wind direction"),
    ("Wind Erodibility Group, C, land cover", "read as published (WEG recomputed if you edit)", "SSURGO; NLCD or Sentinel-2"),
    ("Soil profile, water properties", "Saxton & Rawls for edited layers", "SSURGO horizons (or the app's backup copy)"),
    ("Slope", "finite differences", "USGS 3DEP (Copernicus via Open-Meteo as backup)"),
    ("Moisture chart", "monthly sums", "gridMET (or its fallbacks)"),
    ("Airport vs model card", "same-hour comparison", "NOAA GHCNh and the model at the station's cell"),
    ("Practice plan", "the Texas rules in practices.js", "land use and answers, MLRA region, WEG, risk, windy months"),
    ("Area panel: WEG and risk-class shares, mean I and E", "sampled shares, components weighted by %",
     "SSURGO polygons and components; USA Structures, TIGER and NHD left out"),
    ("Statewide map colours", "pre-computed offline", "SSURGO WEG/I (UC Davis SoilWeb rasters), NRCS C, NASA POWER monthly wind"),
    ("Model files (data sheet zip)", "each model's layout, gaps filled where the model needs it",
     "gridMET, PRISM, NASA POWER or your file; the survey soil or yours"),
    ("Drought & weather Overview: this week", "the Monitor's class at the point; each index's latest value and class; "
     "the outlooks at the point", "NDMC; gridMET Drought; NOAA CPC"),
    ("History: Drought Monitor week by week, indices between years", "class per week; each index's 5-day values, by year",
     "Esri Living Atlas copy, NDMC weekly maps; gridMET Drought"),
    ("Rain and Temperature tabs", "totals and means by step against the average and the 1991–2020 normal",
     "PRISM through ACIS (or gridMET); PRISM's normals"),
    ("Forecast tab", "the NWS grid's intervals by local day; the outlooks' most likely category", "NWS API; NOAA CPC"),
    ("Drought Monitor weekly table, grid columns", "class per week; shares and runs of weeks",
     "Esri Living Atlas copy, NDMC weekly maps"),
    ("Soil maps layers", "drawn by the source; classes from the survey manual or the USGS deciles",
     "USFS gNATSGO, SoilWeb, USGS DS-801, SoilGrids"),
    ("Soil tab", "depth-weighted means and classes; USGS totals interpolated here; nearest sites and pedons",
     "SSURGO, USFS getSamples, SoilGrids, USGS DS-801, NRCS KSSL"),
    ("Basin: HU12 and catchment runoff", "893.6 × qincrama ÷ area (EROM step A, a model); upstream by hydroseq",
     "NHDPlus HR (or V2), WBD (or a copy), USGS NLDI"),
    ("Design-storm runoff, soil loss", "TR-55 curve number; RUSLE A = R K LS C P; EnviroAtlas's as published",
     "NOAA Atlas 14 Volume 11 or your depth; NLCD 2021; SSURGO; USGS RF7100; EPA EnviroAtlas"),
    ("Soil moisture by depth", "daily means in m³/m³; the 3 nearest stations",
     "ERA5-Land, ECMWF IFS (Open-Meteo); SMAP L4 (Crop-CASMA); National Water Model; SCAN, SNOTEL, USCRN"),
    ("Field plan: Your field (county, soil, water held, freezes)", "the water to the roots' depth; freezes: the middle "
     "year and 1 in 10", "Census TIGERweb; SSURGO dominant soil; gridMET or NASA POWER, 30 seasons"),
    ("Field plan: crop list, planting date, windows, insurance dates", "county acres first; the middle of AgriLife's best "
     "dates, else of RMA's dates", "USDA NASS; Texas A&M AgriLife; USDA RMA 2027"),
    ("Fertilizer tab: N, P₂O₅, K₂O and the rest", "the Texas A&M soil lab's lines, less the credits",
     "your soil test and goal; swftl.json and n_guidance.json"),
    ("Fertilizer to buy", "the products' grades shared out and rounded; gallons from the weight a gallon",
     "params.json products (UAN 32 11.05 lb, UAN 28 10.7 lb, 10-34-0 11.6 lb a gallon)"),
    ("Irrigation tab: water use, irrigation, dry year, peak", "FAO-56 daily water balance, 30 seasons; the middle season; "
     "8 in 10; pumped = net ÷ efficiency", "gridMET (NASA POWER as backup); SSURGO; crops.json and params.json"),
    ("Irrigation tab: crop stage dates and maturity", "GDD sums: this season's days, then the normals",
     "PRISM through ACIS (or gridMET); PRISM 1991–2020 normals; gdd_stages.json"),
    ("Fertigation tab: N by stage, UAN gallons", "the guides' shares of the season's N, dated by the stages; lb N ÷ lb N "
     "a gallon", "Texas's fertigation.json; the Fertilizer tab's N"),
    ("Field plan values marked “revised”", "the guide's value, then the approved, then yours", "the review service "
     "(GET /live), revisions.json, this browser"),
    ("Figure and table downloads", "charts redrawn at the chosen size and DPI; CSV with units", "the results above, in the "
     "units chosen"),
]

CODE = [
    ("index.html, css/app.css", "page layout, tabs, sheets and the phone layout"),
    ("js/config.js", "the copy's name, the one state a visitor can choose (`live`: Texas) and the Field plan's review "
     "service (`reviewApi`); loaded first"),
    ("js/util.js", "downloads with time limits (`fetchJSON`, `fetchText`, `fetchQ`): at most 6 open to one server, asked "
     "again after a busy or failing answer, a failing server left alone for 2 minutes, answers kept 15 days; statistics helpers"),
    ("js/units.js", "the units table: quantities, conversions, metric and US presets, risk classes in every unit"),
    ("js/export.js", "PNG, JPEG and TIFF files with their DPI, CSV, saving files"),
    ("js/soil.js", "the SSURGO request and the backup copy, texture, WEG and I, Saxton & Rawls, RWEQ, profile layers, CSV export"),
    ("js/wind.js", "wind and moisture downloads with fallbacks, periods, station choice and QC, calibration, monthly "
     "analysis, daily weather for model files and the Field plan; which gridMET server a visit reads"),
    ("js/app.js", "map, Texas's files, location check, search, loading sequence, risk model, elevation and land cover, "
     "rendering of every tab; the theme bar's order (Field plan first) and the Field plan's three tabs over one panel "
     "(Fertigation only while irrigated)"),
    ("js/places.js, js/maplabels.js", "place suggestions while typing; the place and county names drawn on the map"),
    ("js/charts.js", "Chart.js charts, drawn on screen or off screen for downloads"),
    ("js/downloads.js", "the units sheet, figure sheet (size, DPI, format) and CSV tables"),
    ("js/models.js", "weather and soil structures for model files, your weather and soil files, soil re-layering, zip"),
    ("js/writers.js", "DSSAT, SWAT+, EPIC, APEX, APSIM, AquaCrop and plain CSV writers"),
    ("js/century.js", "CENTURY 4.0 and 4.5: monthly weather and the site file for each version"),
    ("js/datasheet.js", "the data sheet: weather source, dates, soil, layers, models; builds the zip"),
    ("js/preview.js", "the data sheet's preview: charts and tables of what a download will hold, before it is saved"),
    ("js/templates.js", "the layout of your own weather and soil files: tick the columns, choose units, download a template"),
    ("js/grid.js, js/gridfiles.js", "the area grid: cells from 20 cm up with soil and weather in each; projections, GeoTIFF and shapefile writers"),
    ("js/weather.js", "the Drought & weather theme and its tabs (Overview, History, Rain, Temperature, Forecast): live "
     "layers, the Drought Monitor at the point and week by week, drought indices, periods, averages and normals (the "
     "normals the Field plan's crop stages use too)"),
    ("js/timemap.js, js/timeslider.js", "the map on a past date (PRISM over Texas, Drought Monitor weeks) and the time "
     "slider at the map's foot: frames, play, GIF"),
    ("js/h5range.js", "a small HDF5 reader over byte ranges: gridMET's file server, the National Water Model's files"),
    ("js/landcover.js, js/shares.js", "land cover: its legend, the shares of Texas or your boundary, Annual NLCD by "
     "year; each legend class's % of the area"),
    ("js/mapimage.js, js/fold.js", "the map saved as an image with its legend; the cards' long notes folded under More"),
    ("js/soilmaps.js", "the Soil maps theme, its Overview and Soil tabs: map layers and legends, survey chemistry by depth, "
     "the 30 m values, SoilGrids N, USGS totals here and the nearest sites, KSSL pedons, CSV"),
    ("js/basins.js", "basins in the Soil maps theme, Basin tab: WBD and NHDPlus HR layers, the HU12 and its catchments "
     "(or their copies), EROM runoff, curve-number storm runoff, EPA EnviroAtlas and RUSLE soil loss, CSV"),
    ("js/soilmoisture.js", "soil moisture in the Soil maps theme, Soil moisture tab: SMAP, NWM, SPoRT and GRACE layers, stations, "
     "models by depth, SMAP at the cell, NWM on request, nearest stations, charts, CSV"),
    ("js/daycent.js", "DayCent weather and site files"),
    ("js/askparse.js, js/askwords.js, js/ask_plan.js, js/ask_place.js, js/ask.js", "the Ask box, loaded on its first use: what a question "
     "asks, the Field plan's answers, the soil, wind, weather and help answers, and the window with the AI helper's offer"),
    ("js/stats.js", "visitor counting (Cloudflare Web Analytics), only on the published site; the page views shown come "
     "from the Field plan's review service"),
    ("js/practices.js", "practice planner: the Texas rules, questions, specifications, species tables"),
    ("js/area.js", "field or area analysis: drawing, boundary files, clipped soils, left-out features, sampling, panel, CSV; "
     "map-click check"),
    ("js/methods.js", "Methods sheet: sources used at the point, source catalog, equations; its Reviewer button opens the "
     "Field plan's Reviewer page"),
    ("js/fieldplan.js", "the Field plan theme and its Fertilizer, Irrigation and Fertigation tabs: the place, crop list and "
     "planting date; the 30-season water balance; crop stages by heat units; the Texas soil lab's fertilizer and "
     "fertilizer to buy; the fertigation split; revised values, Recommend Revised Values and the Reviewer page; the crop map"),
    ("data/states.js, data/states/TX.json, data/states/TX/*.png", "the state list; Texas's outline, airports, statewide "
     "layers and county C (made by tools/build_states.py and tools/build_layers.py)"),
    ("data/states/TX/layer_soil_*.png, data/soilchem_legend.json", "the salinity and sodicity maps and the USGS legend "
     "(made by tools/build_soilmaps.py)"),
    ("data/states/TX/rfactor.json, data/states/TX/atlas14.json", "the R factor per NHDPlus V2 catchment and the "
     "Atlas 14 depths for Texas (made by tools/build_basins.py)"),
    ("data/states/landcover.json", "the land cover shares counted in advance (made by tools/build_landcover.py)"),
    ("data/soilmoisture_stations.json", "the soil moisture stations and their sensor depths (made by tools/build_moisture.py)"),
    ("data/places.txt, data/zips/, data/names/", "the place and ZIP code lists for the search box and the names drawn on "
     "the map (made by tools/build_places.py, build_zips.py and build_names.py)"),
    ("data/fieldplan/crops.json, params.json, gdd_stages.json, revisions.json, files.json", "the crop table (FAO-56), "
     "the plan's values (systems, curve numbers, products, Texas N credits), the crop stages, the approved revised values "
     "(none at present) and the files Texas has (crops.json by tools/build_crop_table.py, files.json by "
     "tools/fieldplan_files.py; params.json and gdd_stages.json typed in)"),
    ("data/fieldplan/TX/", "Texas's county crops (tools/build_county_crops.py), insurance dates (tools/build_rma_dates.py), "
     "AgriLife planting windows (tools/build_agrilife_windows.py), the soil lab's lines (tools/build_swftl.py), N guidance "
     "(tools/build_n_guidance.py) and fertigation file (typed in)"),
    ("data/fieldplan/cdl/", "the Cropland Data Layer's acres by class in Texas and its counties, for the crop map's legend "
     "(tools/build_cdl_stats.py), and NASS's accuracy check of the layer (tools/build_cdl_accuracy.py)"),
    ("tools/*.py, .github/workflows/data-services.yml", "offline builders, run by hand, never by the app; "
     "tools/build_flow_doc.py makes this document; tools/fieldplan_files.py --check compares files.json with the folders; "
     "tools/check_services.py, run every day by the workflow, asks each data service the pages use"),
]

STEPS = [
    ("Location check.", " The map shows Texas alone: js/config.js opens Texas only. Its file loads (outline, airports, "
     "statewide layers, county C), and everything outside it is covered. The point is tested against Texas's outline "
     "(U.S. Census 1:5,000,000, simplified). A point outside Texas is refused, whether it is tapped, searched, found by GPS "
     "or typed as coordinates. A map tap or pin drag is also checked against building footprints (USA Structures), roads "
     "(Census TIGER) and water bodies (USGS NHD). If it fails, the app says why and downloads nothing."),
    ("Soil.", " One Soil Data Access request finds the SSURGO map unit under the point and reads its 8 tables (40 s "
     "limit). When Soil Data Access does not answer, the app reads its own copy of SSURGO for Texas instead (a 30 m "
     "map-unit grid on GitHub Pages). The soil engine derives texture, WEG, I and water properties, and the risk card can "
     "show E as soon as the soil arrives."),
    ("Elevation and land cover, at the same time.", " Five USGS 3DEP elevations, one request to The National Map's 3DEP "
     "elevation image service, give slope and aspect; if they fail or have not come within 4 s, Copernicus elevations "
     "via Open-Meteo, asked at the same time, are used instead, and replaced by 3DEP's if those come later. Land cover "
     "comes from NLCD (8 s limit) or the Sentinel-2 10 m map."),
    ("Gridded wind and moisture, at the same time.", " Hourly wind for the chosen period comes straight from NASA "
     "(MERRA-2 through NASA POWER, usually 1–3 s). If NASA errors or has not answered within 20 s, the app switches to "
     "ECMWF through Open-Meteo. Daily rain and ET₀ come from gridMET's THREDDS server, else NASA POWER, else Open-Meteo. "
     "The Wind tab first shows the model, uncalibrated."),
    ("Airport calibration, in the background.", " The app takes up to 6 nearby airports from Texas's file (the airports "
     "within about 150 km of Texas), downloads hourly records from NOAA one year per request, keeps the first station with "
     "at least 60 % of hours, downloads the same model at that station's cell, trains the monthly quantile mapping and "
     "redraws every result as calibrated."),
    ("Practices.", " When you choose a land use (the default comes from land cover) and answer 2–5 questions, the "
     "planner builds the plan from the risk, soil group, region and windy months, by the Texas rules built into "
     "js/practices.js."),
    ("Field plan.", " The app opens on it by default. While one of its tabs is on show, it reads the county at the point "
     "(Census TIGERweb), Texas's Field plan files and the approved revised values (its review service); then, at the "
     "same time, 30 years of daily weather for the water (gridMET, else NASA POWER) and this season's highs and lows with "
     "the 1991–2020 normals for the crop stages (PRISM through ACIS). The soil is the survey read above. A new crop, "
     "water, planting date or soil test redraws the plan with no new downloads (section 13, Figure 10)."),
    ("Changes.", " Editing the soil layer, the threshold or the units recalculates in the browser with no new downloads. "
     "Changing the period, the model or the calibration station downloads again."),
    ("Downloads.", " Every chart can be saved as PNG, TIFF or JPEG at a chosen size and DPI, or as CSV. The data sheet "
     "has tabs for weather files, soil files or both: it reads daily weather for the chosen dates (gridMET, PRISM, NASA POWER or "
     "your file), takes the survey soil or yours, and writes files for DSSAT, SWAT+, EPIC, APEX, APSIM, AquaCrop, CENTURY and "
     "DayCent into one zip (section 8, Figure 5). Its Preview button draws all of that as charts and tables first, with nothing saved. "
     "It can add the Drought Monitor week by week as a table, and the area grid its weekly classes (Figure 6)."),
]

LIMITS = [
    ("Texas only.", " The map shows Texas alone, and a point outside it is refused. The outline is the Census "
     "1:5,000,000 boundary, kept within about 0.2 km of that source; a point a few hundred metres from the state line can "
     "land on the wrong side. Every Texas county has an NRCS climatic factor C, so none is estimated."),
    ("Open-Meteo is a backup.", " Every default source is direct, except the soil moisture models by depth (ERA5-Land, "
     "ECMWF IFS), which only Open-Meteo's copy serves without a personal key, the elevation of the area grid's weather "
     "cells (the Copernicus 90 m DEM, through Open-Meteo) and the Drought Monitor's week-by-week record, from Esri's "
     "Living Atlas copy. Otherwise Open-Meteo steps in for wind when NASA POWER errors or has not "
     "answered within 20 s, for daily weather when gridMET and NASA POWER both fail, for elevation when USGS 3DEP fails or "
     "has not answered within 4 s, and when you choose ECMWF (Copernicus's own store needs each user's key and a queued "
     "job). After calibration both models give 1,291–1,295 erosive h/yr at Lubbock."),
    ("NLCD is blocked.", " MRLC's server refuses requests from web pages, so land cover currently always comes from the "
     "Sentinel-2 10 m map."),
    ("MERRA-2 has no gusts.", " Its daily maximum hourly wind stands in for gusts during calibration; without an airport, "
     "gust days show n/a."),
    ("gridMET lags a few days.", " Its newest days (about 2) are not yet published; a point with less than 80 % of days "
     "falls back to NASA POWER and then Open-Meteo."),
    ("gridMET has one server a page can read.", " Since 21 December 2026 (v=163) gridMET is read from THREDDS, which gets "
     "up to 15 s to start answering (it took 0.3 s to over 20 s that day); after a failure it is not waited for during "
     "6 hours (checked again quietly, at most every 30 minutes), and the field plan takes NASA POWER at once. Its file "
     "server (www.northwestknowledge.net/metdata/data) has sent no CORS header for any file since mid-November 2026, so a "
     "page checks it once a visit (8 bytes) and leaves it alone for a day after a failure. When THREDDS cannot be read "
     "either, the drought indices say they could not be read, with a reload button."),
    ("Busy servers.", " A page keeps at most 6 requests open to one server; the rest wait in line, and the wait does not "
     "count against their time limits. A busy or failing answer (HTTP 429 or 503, or 502 or 504 within 8 s) is asked "
     "again at most twice, after about 1 s and 3 s, or as the server's Retry-After asks (up to 20 s). A request that does "
     "not get through at all is asked again once, and not at all while its server is cut off (2 such failures in a row "
     "in the visit). After 3 failures in a row a server is left alone for 2 minutes, and the cards say so, with a reload "
     "button. Answers that stay the same for days are kept in the browser for 15 days."),
    ("Station rules.", " A station needs at least 60 % of hours in the period (20 % if you pick it yourself). AWOS sites are "
     "ranked as if 100 km farther, because several West Texas AWOS anemometers read 40–60 % fewer erosive hours than "
     "nearby ASOS sites."),
    ("RWEQ values are cross-checks.", " EF and SCF are not used in the risk; they get an asterisk when the soil is "
     "outside the range the equations were fitted on."),
    ("Area results are estimates.", " Shares come from about 20,000 sample points (± 0.7 percentage points at 95 %) and "
     "from SSURGO components, which are not mapped separately inside a map unit. Buildings, roads and water are only as "
     "complete as USA Structures, TIGER and NHD; if one of them does not answer, the panel says it was not removed."),
    ("Statewide layers are fixed.", " The map colours are pre-computed and do not change with the point you pick."),
    ("The backup soil copy is coarser.", " It is SSURGO FY2027 on a 30 m grid, so a small map unit can be missed, and "
     "the Soil and Basin cards say when it was used."),
    ("Soil maps are not a soil test.", " Survey values describe the mapped soil; USGS and SoilGrids values are total, "
     "not plant-available; KSSL pedons are sparse and often decades old. No map covers the US for soil-test (plant-available) "
     "N, P, K, Ca, Mg or S, or DTPA micronutrients; boron and phosphorus survey data is also limited for the US."),
    ("Basins are models.", " Mean annual runoff is NHDPlus HR's EROM model (1971–2000 climate), not a gauge; other "
     "models can differ by a factor of two. The curve number is an event method on average wetness. RUSLE gives gross "
     "sheet-and-rill erosion, with LS from survey slopes and C from land-cover classes, not gullies or the sediment that "
     "leaves the HU12; EPA EnviroAtlas's figure is a national estimate with 2011 land cover and no support practice."),
    ("Soil moisture sources differ.", " Models, SMAP L4 and stations often differ by 0.1 m³/m³ or more, as a model's "
     "soil is not the field's; compare changes more than levels. A station reads its own soil, often tens of km away."),
    ("Drought Monitor weeks.", " The Living Atlas copy agreed with NDMC's own maps in 258 of 261 weeks at Austin "
     "(2021–2026); the others lie within about 100 m of a class line. In the area grid a cell on a class edge can take "
     "the class next door, as the map images are about 100 m a pixel."),
    ("The Field plan is a planning estimate.", " It comes from published methods, the soil survey and 30 years of weather "
     "here. Your county Extension agent, your crop adviser and your groundwater district's rules come first. Crop stages "
     "move with the variety, the weather and the planting date: heat units count only the air's warmth, so the stage and "
     "fertigation dates are a guide, not a forecast."),
    ("Field plan weather.", " gridMET is read only from THREDDS, and only while the visit's check chose it; a THREDDS that "
     "failed less than 6 hours ago in this browser is not waited for, and the plan takes NASA POWER at once. NASA POWER's "
     "cell is 0.5° and it has no daily minimum humidity, so the crop coefficients are adjusted to the wind alone. A season "
     "with more than a tenth of its days without ET₀ is left out; with fewer than 10 whole seasons for the planting date "
     "there is no water answer."),
    ("Fertigation: Texas's four crops, irrigated fields.", " Texas's file covers corn, sorghum, winter wheat and cotton; "
     "the tab shows only while Water is Irrigated. Another crop, or wheat grazed before grain, gets a line instead of a "
     "split. The guides' splits are for center pivots and, for cotton, LEPA and subsurface drip (the High Plains guides). "
     "With another system no split is shown: a line names the systems the splits are for, and a fold under it gives the "
     "guides' own lines for that system and the UAN figures, with the Texas rules in another. Check the "
     "crop's stage in the field before each injection, and calibrate the injector."),
    ("Revised values.", " Your own values stay in this browser and are not sent. A suggestion goes to the review service only "
     "with Suggest for everyone…, at most 20 a day from one address, 300 a day in all, and 500 waiting; it may hold no "
     "location, field name or email address. An approved value outside the range for everyone is not used. When GET /live "
     "does not answer within 8 s, the plan uses the files alone."),
    ("Checks.", " tools/fieldplan_files.py --check fails when data/fieldplan/files.json and the folders disagree. Every day "
     "the data-services workflow runs tools/check_services.py, which asks each service the pages use a small question at a "
     "Texas point."),
    ("Two servers of the app's own.", " GitHub Pages delivers the files, and your browser sends the point's coordinates (and "
     "any place name you search for) straight to each data service listed above; the review service is sent no location, "
     "and Cloudflare's visitor count logs no query string, so not the point in the page's address. The map, chart and "
     "file libraries come from cdnjs and jsDelivr, and the font from Google Fonts. The Field plan's review service, a "
     "Cloudflare Worker with a D1 database that the app's owner runs, keeps the suggested revised values and the "
     "moderators' decisions, serves the approved values and gives the page-view count. The Ask box's AI helper, another "
     "Worker, gets a typed question only after the reader agrees, gives back a topic, and keeps a count and no question. "
     "Their code is kept outside this repository. No server keeps the point; your choices and your own values stay in "
     "your browser."),
]


# the Field plan section (13), as js/fieldplan.js, js/app.js, js/wind.js, js/weather.js and data/fieldplan have it on
# 21 December 2026 (v=164)
FIELDPLAN = [
    ("The place.", " Your field names the county (Census TIGERweb, a point query with 15 s to answer; else the soil survey's "
     "county), the USDA NASS crop district, the soil survey's dominant soil and the water it holds for a crop, and the "
     "last spring and first fall freeze (32 °F, from the 30 seasons of weather below). Texas's files come from "
     "data/fieldplan/TX/, 30 s each: those data/fieldplan/files.json lists (county crops, insurance dates, AgriLife's "
     "planting windows, the soil lab's lines, the N guidance and the fertigation file). When one cannot be read, Your "
     "field says so, with a reload."),
    ("What you choose.", " 1. The crop: the county's crops first, most acres first (USDA NASS survey years, else the 2022 "
     "Census of Agriculture), then those the soil survey rates for this soil, then the rest of the crop table. "
     "2. The water: Dryland (rain only) or Irrigated, with the irrigation system; every place and visit starts at dryland, "
     "and rice is always flooded. 3. The target planting date, a month and a day. 4. The soil test (nitrate-N at 0–6 in "
     "and deeper, P and K, pH, DTPA zinc) and the yield goal (left empty: a yield for this soil or county, from the soil "
     "survey or USDA NASS); with No soil test, N for the goal and the most P and K the crop could need. The units follow "
     "the app's Units sheet (US field with the soil lab in SI, all metric, or all US): depths of water, rates, gallons or "
     "litres. Heat units are in °F unless °C is chosen. The crop, the irrigation system, the hybrid or variety, the "
     "products and their prices are kept on this device; the water and the soil test values are not."),
    ("Planting dates.", " The date starts at the middle of Texas A&M AgriLife's best dates (or its window) for the water "
     "chosen, else at the middle of USDA RMA's earliest and final planting dates for the county, else at the crop table's "
     "FAO-56 month. A hay crop starts at this place's typical last spring freeze. The Fertilizer tab shows AgriLife's "
     "windows (plant from, best yields, latest; by NASS crop district or county) and the county's crop insurance dates (earliest, "
     "final, late planting to; RMA's Actuarial Data Master for 2027). Insurance dates say when a crop can still be "
     "insured, not when it yields best. The Irrigation and Fertigation tabs show the date alone."),
    ("Fertilizer tab.", " The rates are the Texas A&M AgriLife Soil, Water and Forage Testing Laboratory's: N, P₂O₅ and "
     "K₂O an acre for the crop and yield goal from its lines (data/fieldplan/TX/swftl.json; P and K from its Mehlich III "
     "test), with AgriLife's Cotton N Calculator for cotton and AgriLife's guidance on timing, lime and zinc "
     "(n_guidance.json). The credits: the soil's nitrate at 0–6 in and below 6 in, and the irrigation water's nitrate "
     "(ppm × 0.23 × the inches pumped in a typical year, from the Irrigation tab); AgriLife's soil-test rates give no "
     "legume credit. With another lab's P and K test, the card points to that lab's own recommendation and still gives "
     "N. Fertilizer to buy turns the rates into amounts of the products you tick, rounded to 5 lb (zinc, manganese and "
     "boron to 0.1 lb, lime to 100 lb). Liquids show gallons an acre too (UAN 32 11.05 lb, UAN 28 10.7 lb, 10-34-0 11.6 lb a gallon), or litres a hectare in "
     "metric. Your own products, prices, rates and field size stay on this device."),
    ("Irrigation tab: the water.", " FAO-56's daily water balance of the root zone (single crop coefficient) runs on each "
     "of the last 30 seasons at the point, for the crop and planting date. The crop uses Kc × grass reference ET₀, FAO-56's "
     "Kc with its mid and late values adjusted to each season's wind and dryness. Rain runs off by the SCS curve number "
     "(TR-55, by the soil's hydrologic group). The water the roots can reach comes from the soil survey's dominant soil, "
     "or a loam's 0.15 in/in where the survey gives none. Irrigated, the root zone is refilled whenever the crop has used "
     "its allowed share (p). The typical year is the middle season, and the dry year the one 8 seasons in 10 need no more "
     "than. Pumped = net irrigation ÷ the system's efficiency (60 to 95 %, data/fieldplan/params.json); the peak week "
     "gives the gpm an acre. Dryland, the tab gives the share of the crop's water that the rain and the soil's stored "
     "water meet. TexasET's crop curve (corn, sorghum, cotton) can be chosen for the visit."),
    ("Weather for the water.", " gridMET (University of Idaho, 4 km) gives the daily rain, grass reference ET₀, low "
     "temperature, minimum humidity and wind, from its THREDDS server: one OPeNDAP request a variable, 45 s each with 15 s "
     "to start. The plan reads gridMET only when js/wind.js has chosen THREDDS for the visit. Its check, rain's .dds file, "
     "has 15 s to start (2.5 s when gridMET's file server can be read instead; no web page can read it since mid-November "
     "2026). A THREDDS that answered less than a day ago is read at once; one that failed less than 6 hours ago is not "
     "waited for. Otherwise, or when the read fails, the plan asks NASA POWER's daily API (0.5°; one request, from 1 "
     "January 32 years back, now 1994, to 8 days ago; 90 s, 30 s to start) and works out ET₀ by FAO-56 Penman–Monteith. "
     "NASA POWER has no daily minimum humidity, so Kc is adjusted to the wind alone. The same 30 seasons give the freeze dates."),
    ("Crop stages.", " The Irrigation tab's Crop stages part dates the crop's stages by growing degree days (GDD) from the "
     "land-grant guides (data/fieldplan/gdd_stages.json: each crop's base, caps and the GDD to each stage, from planting; "
     "rice from emergence). The days are this season's highs and lows at the point: PRISM through ACIS GridData (NOAA "
     "Regional Climate Centers, grid 21, 4 km), one request for the last 400 days to yesterday, 120 s with 90 s to start; "
     "or gridMET, when chosen with Data on the Rain and Temperature tabs. After the latest day out, and for a season not "
     "started, each day takes the 1991–2020 normal high and low: PRISM's monthly values at the cell through ACIS (90 s; at "
     "least 25 of the 30 years), in straight lines between mid-months. A stage's date is the first day the sum reaches its "
     "GDD. Corn's hybrid rating is set for the place: the longest, up to the guide's own, that reaches black layer about 3 "
     "weeks before the typical first fall freeze (the shortest if none does); your own choice is kept on this device. If "
     "this season's days cannot be read, every date comes from the normals; if the normals cannot be read, no stage after "
     "the last day read is dated. The card says so, with a Reload."),
    ("Fertigation tab.", " It shows only while Water is Irrigated (rice counts, as it is flooded); a link to it opens "
     "Fertilizer, as every visit starts at dryland. It splits the season's N from the Fertilizer tab, after its credits, as "
     "Texas A&M AgriLife's guides do (data/fieldplan/TX/fertigation.json): a part before or at planting, then the steps at "
     "the stages the guides name. Each step is dated at this field by the crop stage table's heat units, as the Crop "
     "stages part dates them (the same season, hybrid, weather and normals); stages the table lacks, such as corn's V8, "
     "come from the fertigation file, and winter wheat's step goes by the crop's stage alone (no Texas guide gives the "
     "heat units to growing point differentiation). Each step's N is "
     "rounded so the rows add up. Through the water it is also in gallons of UAN 32 (about 3.5 lb N a gallon) and UAN 28 "
     "(about 3.0), or litres a hectare in metric; for cotton on subsurface drip, whose N goes on every day for 45 days "
     "from first square, the N and gallons of each day. The rest is folded under the table, closed at first: how the "
     "guide splits it (dates, systems, gallons, the guide's words), Texas's rules for putting fertilizer through "
     "irrigation water (16 TAC 76.107; NRCS Texas 590), and the sources. The file covers corn, sorghum, winter wheat and "
     "cotton."),
    ("Revised values.", " Recommend Revised Values, at the top of the plan, opens a form: where (this field, its county, its "
     "crop district or Texas), the crop, what, your value and why. Use for my plan keeps the values in this browser "
     "and draws the plan again; they are not sent. Suggest for everyone… asks for a source: a "
     "publication's title with its DOI or a link, or, from Extension, faculty or research staff, their own judgement with "
     "a link to their staff or ORCID page. It also asks for the contributor's name and institution and a yes to show them "
     "in the app. It sends the suggestion (POST /suggest) to the Field plan's review service, a Cloudflare Worker with a D1 "
     "database (fieldplan-review.fieldplan-tx.workers.dev). A suggestion never holds the field's location or name, or an "
     "email address: the service refuses one. When the service cannot be reached, the suggestion is saved as a file for "
     "the app's owner. The plan uses the guide's value, then the approved values, then your own; the most specific place "
     "wins (field, county, crop district, Texas, then every place). Show original turns every revised value off."),
    ("Reviewer.", " The Reviewer button, in the Methods window (and on the plan's bar after a link with ?reviewer=1), lists "
     "the suggestions waiting. A moderator signs in with a name and pass code (kept as salted PBKDF2 hashes; after 10 "
     "wrong tries in a day from one address, no one can sign in from it until the next day, UTC), accepts or rejects each "
     "value (a rejected one needs a note) and saves the decisions (POST /review/decide). Any moderator can approve Texas's "
     "fertilizer values (the soil lab's lines, the N credits, lime, zinc and pH, and the advice). An approval retires the "
     "value approved before for the same place and item, and an undo brings it back. Every page reads the approved values "
     "(GET /live) once, when its Field plan first opens, with 8 s to answer; the answer is at most a minute old, and the "
     "Reviewer's page reads them again after a save. The app's file data/fieldplan/revisions.json can hold approved rows "
     "too (none at present)."),
    ("DOWNLOAD.", " The last tab of the row, as in every theme, opens the data sheet (section 8, Figure 5). The Field plan's "
     "own files: the Fertilizer to buy table as CSV, or printed or saved as a PDF; your revised values exported as a file; "
     "a suggestion saved as a file when it is not sent. Printing prints the tab on show; on the Irrigation tab the crop "
     "stages open for the print."),
    ("The map.", " The theme's layers are the crops grown in 2025 and 2024, USDA NASS's Cropland Data Layer from its "
     "CropScape map service, off until turned on in Layers. The legend's share of each crop comes from NASS's own acres "
     "for Texas and each county, built in (data/fieldplan/cdl/TX.json, tools/build_cdl_stats.py); for a drawn boundary it "
     "is estimated from the counties under it (Census TIGERweb)."),
]


def build_docx(figs, commit):
    from docx import Document
    from docx.enum.section import WD_ORIENT, WD_SECTION
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Inches, Pt, RGBColor

    built = date.today()  # the date printed under the title: the day the document is built, as "13 November 2026"
    ink, accent, muted = RGBColor(0x1F, 0x29, 0x33), RGBColor(0x2F, 0x7D, 0x4F), RGBColor(0x61, 0x6E, 0x7C)
    doc = Document()

    st = doc.styles
    st["Normal"].font.name, st["Normal"].font.size = "Calibri", Pt(10.5)
    st["Normal"].paragraph_format.space_after = Pt(5)
    st["Normal"].paragraph_format.line_spacing = 1.1
    for name, size, color, before in [("Title", 24, ink, 0), ("Heading 1", 15, accent, 16), ("Heading 2", 12, ink, 10)]:
        f = st[name].font
        f.name, f.size, f.color.rgb, f.bold = "Calibri", Pt(size), color, True
        rf = st[name].element.get_or_add_rPr().get_or_add_rFonts()  # drop theme fonts so Calibri applies
        for a in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
            rf.attrib.pop(qn(a), None)
        rf.set(qn("w:ascii"), "Calibri")
        rf.set(qn("w:hAnsi"), "Calibri")
        st[name].paragraph_format.space_before = Pt(before)
        st[name].paragraph_format.space_after = Pt(4)
    st["Caption"].font.size, st["Caption"].font.color.rgb, st["Caption"].font.italic = Pt(9), muted, True

    def page(section, landscape=False, margin=0.75):
        w, h = Inches(8.5), Inches(11)
        section.orientation = WD_ORIENT.LANDSCAPE if landscape else WD_ORIENT.PORTRAIT
        section.page_width, section.page_height = (h, w) if landscape else (w, h)
        for side in ("left_margin", "right_margin"):
            setattr(section, side, Inches(margin))
        section.top_margin = section.bottom_margin = Inches(0.45 if landscape else 0.75)
        section.footer_distance = Inches(0.25)

    def runs(p, text, size=None):
        """Plain text with `code` spans in Consolas."""
        for i, part in enumerate(text.split("`")):
            if not part:
                continue
            r = p.add_run(part)
            if i % 2:
                r.font.name = "Consolas"
                r.font.size = Pt((size or 10.5) - 1)
            elif size:
                r.font.size = Pt(size)
        return p

    def para(text, style=None, size=None, color=None, align=None, after=None):
        p = doc.add_paragraph(style=style)
        runs(p, text, size)
        if color is not None:
            for r in p.runs:
                r.font.color.rgb = color
        if align is not None:
            p.alignment = align
        if after is not None:
            p.paragraph_format.space_after = Pt(after)
        return p

    def lead_list(items, style):
        for lead, rest in items:
            p = doc.add_paragraph(style=style)
            p.add_run(lead).bold = True
            runs(p, rest)
            p.paragraph_format.space_after = Pt(3)

    def figure(path, width, caption):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.0  # Normal's 1.1 would add a tenth of the picture's height above it
        p.add_run().add_picture(str(path), width=Inches(width))
        para(caption, style="Caption", align=WD_ALIGN_PARAGRAPH.CENTER, after=8)

    def shade(cell, fill):
        pr = cell._tc.get_or_add_tcPr()
        shd = OxmlElement("w:shd")
        for k, v in (("w:val", "clear"), ("w:color", "auto"), ("w:fill", fill)):
            shd.set(qn(k), v)
        pr.append(shd)

    def table(headers, rows, widths, size=9):
        t = doc.add_table(rows=1, cols=len(headers))
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        t.autofit = False
        tblPr = t._tbl.tblPr
        borders = OxmlElement("w:tblBorders")
        for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
            e = OxmlElement(f"w:{edge}")
            for k, v in (("w:val", "single"), ("w:sz", "4"), ("w:space", "0"), ("w:color", "C9D1D9")):
                e.set(qn(k), v)
            borders.append(e)
        tblPr.insert_element_before(borders, "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook", "w:tblCaption",
                                    "w:tblDescription")  # schema order matters to Word
        grid = t._tbl.tblGrid
        for gc, w in zip(grid.findall(qn("w:gridCol")), widths):
            gc.set(qn("w:w"), str(int(w * 1440)))
        hdr = t.rows[0]
        trPr = hdr._tr.get_or_add_trPr()
        rep = OxmlElement("w:tblHeader")
        rep.set(qn("w:val"), "true")
        trPr.append(rep)
        for c, h, w in zip(hdr.cells, headers, widths):
            c.width = Inches(w)
            shade(c, "323F4B")
            p = c.paragraphs[0]
            r = p.add_run(h)
            r.bold, r.font.size, r.font.color.rgb = True, Pt(size), RGBColor(0xFF, 0xFF, 0xFF)
        for k, row in enumerate(rows):
            tr = t.add_row()
            tr._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))  # keep each row on one page
            cells = tr.cells
            for j, (c, v, w) in enumerate(zip(cells, row, widths)):
                c.width = Inches(w)
                if k % 2:
                    shade(c, "F5F7FA")
                p = c.paragraphs[0]
                p.paragraph_format.space_after = Pt(0)
                p.paragraph_format.line_spacing = 1.0
                runs(p, v, size)
                if j == 0:
                    for r in p.runs:
                        r.bold = True
        spacer = doc.add_paragraph()
        spacer.paragraph_format.space_after = Pt(2)
        return spacer

    # ---- page 1 ----
    sec = doc.sections[0]
    page(sec)
    footer = sec.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = footer.add_run("SoilGuard · data flow · page ")
    r.font.size, r.font.color.rgb = Pt(8.5), muted
    # PAGE as a complex field (begin / instruction / separate / result / end); Word stalls exporting a fldSimple here
    for kind, text in (("begin", None), (None, " PAGE "), ("separate", None), (None, "1"), ("end", None)):
        r = footer.add_run()
        r.font.size, r.font.color.rgb = Pt(8.5), muted
        if kind:
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), kind)
            r._r.append(fc)
        elif text.strip() == "PAGE":
            it = OxmlElement("w:instrText")
            it.set(qn("xml:space"), "preserve")
            it.text = text
            r._r.append(it)
        else:
            r.text = text

    doc.add_heading("SoilGuard: data flow", level=0)
    para("Where each dataset comes from, where it is calculated, and how the results reach the screen",
         size=13, color=muted, after=2)
    code = f" (commit {commit})" if commit != "unknown" else ""
    para(f"App: barsa1ly.github.io/soilguard   ·   Code: github.com/barsa1ly/soilguard{code}   ·   "
         f"{built.day} {built:%B %Y}", size=9, color=muted, after=10)

    doc.add_heading("1. In one paragraph", level=1)
    para("SoilGuard is a static web page for Texas. When you pick a point in Texas, your browser asks each agency's web "
         "service for the data at that point, all at the same time. Every calculation then runs in your browser, in the "
         "JavaScript files under js/. GitHub Pages delivers the files; the app's one server of its own is the Field plan's "
         "review service, which keeps the revised values people suggest and moderators approve (section 13). The Field "
         "plan, the first theme in the bar, plans a crop at the point: its fertilizer from the Texas A&M soil lab's lines "
         "and your soil test, its planting date, the irrigation it needs on top of the rain over 30 years of weather, its "
         "stages by heat units, and the N through the irrigation water. The soil survey gives the erodibility (I) and the "
         "climatic factor (C), which combine into the bare-soil erosion potential E = I × C / 100. Hourly wind, calibrated "
         "to the nearest airport and weighted by how dry each month is, decides which months are risky. The practice "
         "planner turns both into a plan. The Drought & weather and Soil maps themes (sections 9–12) give drought, rain, "
         "temperature and the forecast, the soil's chemistry by depth, runoff and soil loss in the small watershed around "
         "the point, and soil moisture by depth.")

    doc.add_heading("2. How to read the diagrams", level=1)
    lead_list([
        ("Columns, left to right:", " where the data comes from, what the browser calculates, what is combined, and "
         "what you see."),
        ("Colours:", " brown = soil and land data, blue = weather and wind data, purple = built into the app, "
         "green = calculated in your browser, orange = combined, dark grey = results on screen, red = refused, teal = "
         "the Field plan's review service, the app's own server."),
        ("Borders:", " a solid border means the app reads the data directly from the agency that produces it; a "
         "dashed border means a re-hosted copy (Open-Meteo, Iowa Environmental Mesonet, Esri's Living Atlas copy of the "
         "Drought Monitor)."),
        ("Arrows:", " solid arrows carry data; dashed arrows are fallbacks, taken only when the source above fails, "
         "with the condition written beside them."),
    ], "List Bullet")

    doc.add_heading("3. What happens when you pick a point", level=1)
    lead_list(STEPS, "List Number")

    # ---- figure 1, landscape ----
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    page(sec, landscape=True, margin=0.5)
    doc.add_heading("4. The whole picture", level=1).paragraph_format.space_before = Pt(0)
    figure(figs[0], 8.9, "Figure 1. Data sources (left), calculations in the browser (middle) and results on screen "
                         "(right) for one point.")

    # ---- detail pages ----
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    page(sec)
    doc.add_heading("5. Wind and climate: three sources to monthly risk", level=1).paragraph_format.space_before = Pt(0)
    para("Three lanes run at the same time. Each lane is a priority list: the app uses the first source that answers. "
         "Lane B only exists to calibrate lane A; if no airport qualifies, the model is used uncalibrated.")
    figure(figs[1], 5.9, "Figure 2. Wind and moisture pipeline with every fallback.")

    h = doc.add_heading("6. Soil survey to erosion risk", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("The main column is the path to the risk class. The right column holds the profile, your edits (sand to CaCO₃ "
         "on Wind erosion › Soil, pH on Soil maps › Soil) and the result boxes. Your edits replace the surveyed "
         "surface layer, so every value below them is recalculated. When Soil Data Access does not answer, the same "
         "path runs on the app's own copy of the survey for Texas.")
    figure(figs[2], 6.2, "Figure 3. Soil and erosion-risk pipeline.")

    h = doc.add_heading("7. Field or area analysis", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("The area tool (polygon button on the map) works on a whole field or ranch instead of one point. Four sources "
         "are read at once for the boundary; sample points then give the share of the open land in each Wind "
         "Erodibility Group and risk class.")
    figure(figs[3], 5.9, "Figure 4. Field or area analysis, and the map-click check.")

    h = doc.add_heading("8. Model files, with your own weather and soil", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("The data sheet (DOWNLOAD tab) writes files for crop and watershed models. Its weather comes from one source you "
         "choose, or from your own daily file; its soil is the survey's profile or yours. Your files are read in the browser "
         "and never sent anywhere. The area tool's grid uses the same sources and writes the same model files once for each "
         "soil and each weather cell, with an index (models/runs.csv) that joins every cell to its files.")
    figure(figs[4], 5.9, "Figure 5. Model files from the data sheet, with your own files, and the area grid.")

    h = doc.add_heading("9. Drought & weather theme", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("Drought & weather is one theme. Its map layers come in three groups, drought, rain and temperature. Each live "
         "layer is drawn by the agency's own server with its own legend; PRISM's past dates are drawn here from ACIS, and "
         "gridMET's drought index on a date is redrawn in the Drought Monitor's colours. Its tabs: Overview, then History, "
         "Rain, Temperature and Forecast, which the Overview's last card brings out. The Overview gives this week's Drought "
         "Monitor class at the point, the latest drought indices and the drought outlooks. History gives the Monitor's "
         "class week by week since 2000, from Esri's Living Atlas copy with NDMC's own maps for any week it lacks, and the "
         "indices between years since 1980. Rain and Temperature read PRISM's daily record at the point through ACIS (or "
         "gridMET, when chosen), against an average of earlier years and PRISM's 1991–2020 normal. Forecast gives the "
         "National Weather Service's seven days and NOAA CPC's outlooks. The map can also show a past date: PRISM's rain, "
         "highs or lows over Texas, the Monitor any week, or an index any 5-day step, stepped through on the time slider. "
         "The data sheet writes the Monitor's weeks as a table, and the area grid reads NDMC's weekly map images by colour.")
    # 5.6 in wide: the figure (9.75 in tall as drawn), the paragraph above and the caption fit one page
    figure(figs[5], 5.6, "Figure 6. Drought & weather: live layers, tabs, the map on a past date and the Drought "
                         "Monitor downloads.")

    h = doc.add_heading("10. Soil maps theme and its tabs", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("The Soil maps theme shows one soil chemistry layer at a time: pH, CEC and organic matter from the USDA Forest "
         "Service's 30 m maps of the soil survey, salinity and sodicity pre-built from UC Davis SoilWeb, total elements "
         "from the USGS, and total N from ISRIC SoilGrids; its layers are buttons in three groups (soil and land: the "
         "chemistry layers and the land cover; soil moisture; and water: basins). By default it comes second in the bar, "
         "after the Field plan, and has four tabs. Overview gives a headline coloured by the survey's pH group and an At a "
         "glance table of soil moisture, soil chemistry and the basin, each row with a → to its card; it draws the Soil and "
         "Basin tabs once, out of sight, and fills its rows from their reads. The Soil tab gives the dominant soil's "
         "horizons and site parameters from the survey read for the wind erosion (Figure 3), the survey's chemistry by "
         "depth with its classes, the 30 m values, SoilGrids N, the USGS totals interpolated at the point from the 3 "
         "nearest sites with those sites, and the 8 nearest NRCS lab pedons, with a CSV of each table or all of them; a "
         "site or pedon shows on the map when its name is clicked. Its Land cover card gives each NLCD class's share of "
         "Texas, or of your boundary. The Basin and Soil moisture tabs follow (Figures 8 and 9). USGS and SoilGrids "
         "values are total, not plant-available; no map covers the US for soil-test nutrients; boron and phosphorus "
         "survey data is limited.")
    figure(figs[6], 5.9, "Figure 7. Soil maps: the map layers and the tab at the point.")

    h = doc.add_heading("11. Basins: runoff and soil loss", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("The Soil maps theme's Basin tab works on the small watershed (HU12) that holds the point. USGS map servers give "
         "its outline and its NHDPlus High Resolution catchments; their mean annual runoff comes from NHDPlus HR's EROM "
         "model. When The National Map's server does not answer, the HU12 comes from a copy of WBD (Esri's Living Atlas, "
         "else the USGS water data server) and the streams from NHDPlus V2; the card says which. A design storm's runoff is "
         "worked out by the curve number (TR-55) from the HU12's land cover and soil groups, with NOAA Atlas 14 Volume 11 "
         "depths built in for Texas, or your own depth. The soil loss comes first from EPA EnviroAtlas for the HUC12, then "
         "by RUSLE for your own crop and practice, with R built in from USGS RF7100 for Texas's NHDPlus V2 catchments. The "
         "point's own land cover, soil group and curve number are shown beside the storm's runoff, and P comes from the "
         "support practice you choose. All are models, and the tab says so.")
    figure(figs[7], 5.9, "Figure 8. Basins: the HU12 and its catchments, runoff by EROM and by the curve number, and "
                         "soil loss by EnviroAtlas and RUSLE.")

    h = doc.add_heading("12. Soil moisture by depth", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("Soil moisture comes from three kinds of source, each labelled: models (ERA5-Land and ECMWF IFS through "
         "Open-Meteo, the National Water Model), a satellite analysis (NASA SMAP L4, merged into a model) and stations "
         "(USDA SCAN and SNOTEL, NOAA USCRN). The map shows SMAP on any day since 2015, the National Water Model's "
         "saturation this hour, drought.gov's percentiles and the stations; the Soil moisture tab gives each source by depth at "
         "the point over a period you choose, against an average of earlier years. Values are in m³/m³; compare their changes more than their levels.")
    figure(figs[8], 5.9, "Figure 9. Soil moisture: the map layers and the tab at the point.")

    h = doc.add_heading("13. Field plan theme and its tabs", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("The Field plan is the first theme in the bar. For a crop at the point it gives the fertilizer, the planting date, "
         "the water and the irrigation, the crop's stages and, when irrigated, the N through the water, from Texas's guides "
         "and data. Its three tabs show parts of one plan (js/fieldplan.js), so a choice made on one holds on the others.")
    figure(figs[9], 5.3, "Figure 10. The Field plan: sources, calculations in the browser, tabs, and the review service.")
    lead_list(FIELDPLAN, "List Bullet")

    h = doc.add_heading("14. Calculations, step by step", level=1)
    h.paragraph_format.page_break_before, h.paragraph_format.space_before = True, Pt(0)
    para("“Where” names the file and function in the app's code, so each step can be checked against the source. "
         "The same equations, with their terms and references, are in the app's Methods sheet and in docs/METHODS.md.")
    doc.add_heading("Wind and climate (Figure 2)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], WIND_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Soil and erosion risk (Figure 3)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], SOIL_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Field or area analysis (Figure 4)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], AREA_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Model files (data sheet)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], MODEL_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Drought & weather (Figure 6)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], DROUGHT_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Soil maps (Figure 7)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], SOILMAP_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Basins (Figure 8)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], BASIN_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Soil moisture (Figure 9)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], MOISTURE_CALC, [1.35, 3.0, 1.55, 1.1])
    doc.add_heading("Field plan (Figure 10)", level=2)
    table(["Step", "Rule or equation", "Inputs → output", "Where"], FIELDPLAN_CALC, [1.35, 3.0, 1.55, 1.1])

    doc.add_heading("15. Data sources", level=1)
    table(["Data", "Producer", "How the app reads it", "Resolution", "If it fails"], SOURCES, [1.6, 1.45, 1.45, 1.2, 1.3],
          size=8.5)

    doc.add_heading("16. Where each number on screen comes from", level=1)
    table(["Result on screen", "Calculation", "Data behind it"], RESULTS, [2.0, 2.2, 2.8])

    doc.add_heading("17. Fallbacks, limits and checks", level=1)
    lead_list(LIMITS, "List Bullet")

    doc.add_heading("18. Code map", level=1)
    end = table(["File", "What it does"], CODE, [1.9, 5.1])
    end.paragraph_format.space_after = Pt(0)  # Word needs a paragraph after the last table; keep it 1 pt tall
    mark = OxmlElement("w:rPr")
    sz = OxmlElement("w:sz")
    sz.set(qn("w:val"), "2")
    mark.append(sz)
    end._p.get_or_add_pPr().append(mark)

    zoom = doc.settings.element.find(qn("w:zoom"))  # python-docx's template omits the required percent
    if zoom is not None and zoom.get(qn("w:percent")) is None:
        zoom.set(qn("w:percent"), "100")
    doc.core_properties.title = "SoilGuard: data flow"
    doc.core_properties.subject = "Data sources, calculations and results"
    doc.core_properties.author = "SoilGuard"
    doc.save(DOCX)
    print("wrote", DOCX.relative_to(ROOT))


if __name__ == "__main__":
    import subprocess

    commit = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True,
                            text=True).stdout.strip() or "unknown"
    build_docx([fig_overview(), fig_wind(), fig_soil(), fig_area(), fig_models(), fig_drought(), fig_soilmaps(),
                fig_basins(), fig_moisture(), fig_fieldplan()], commit)
