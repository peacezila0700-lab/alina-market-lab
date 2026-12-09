#!/usr/bin/env python3
"""Pure-Pillow dark-mode visual PNG chart renderer & plain-Thai explainer for Telegram (Items #1-#6).

Zero matplotlib / heavy GUI deps required: uses `Pillow` + stdlib + DejaVu fonts cleanly on any
Linux / GitHub Actions runner and sends photos directly into Telegram via multipart `sendPhoto`.
"""
from __future__ import annotations

import json
import math
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
WEB_DASHBOARD_URL = "https://peacezila0700-lab.github.io/alina-market-lab/"
ICT_TZ = timezone(timedelta(hours=7))

BG = "#0b0f14"
CARD = "#141b24"
GRID = "#1f2a38"
FG = "#e8eef6"
MUTED = "#8fa2b8"
UP = "#2ecc71"
DOWN = "#ff5d5d"
WARN = "#f59e0b"
ACCENT = "#4cc9f0"
PURPLE = "#a78bfa"

_FONT_REG_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
)
_FONT_BOLD_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
)


def _load_font(size: int, bold: bool = False) -> Any:
    cands = _FONT_BOLD_CANDIDATES if bold else _FONT_REG_CANDIDATES
    for fp in cands:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size=size)
            except Exception:                                    # noqa: BLE001
                continue
    return ImageFont.load_default()


def _fmt_price(px: float) -> str:
    if px >= 1000:
        return f"{px:,.0f}"
    if px >= 20:
        return f"{px:,.2f}"
    return f"{px:.4f}"


def _draw_dashed_hline(draw: ImageDraw.ImageDraw, x0: int, x1: int, y: int, color: str, width: int = 2) -> None:
    x = x0
    while x < x1:
        draw.line([(x, y), (min(x1, x + 10), y)], fill=color, width=width)
        x += 18


def render_candlestick_png(
    symbol: str,
    df: pd.DataFrame,
    out_path: str | Path,
    levels: dict[str, Any] | None = None,
    flips: list[dict[str, Any]] | None = None,
    timeframe_label: str = "H1 Closed Bars",
    price_cone: dict[str, Any] | None = None,
) -> Path:
    """Render dark 1080x680 candlestick chart + EMA20/50 + S/R levels + volume strip + optional Conformal Cone."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = 1080, 680
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(26, bold=True)
    f_sub = _load_font(15, bold=False)
    f_axis = _load_font(13, bold=False)
    f_badge = _load_font(16, bold=True)

    tail = df.tail(72).copy()
    if len(tail) < 2:
        draw.rounded_rectangle([(30, 30), (W - 30, H - 30)], radius=14, fill=CARD, outline=GRID)
        draw.text((60, 120), f"ALINA CHART | {symbol} — Insufficient Bars", fill=FG, font=f_title)
        img.save(out, format="PNG")
        return out

    o = pd.to_numeric(tail["open"], errors="coerce").to_numpy(dtype=float)
    h = pd.to_numeric(tail["high"], errors="coerce").to_numpy(dtype=float)
    l = pd.to_numeric(tail["low"], errors="coerce").to_numpy(dtype=float)
    c = pd.to_numeric(tail["close"], errors="coerce").to_numpy(dtype=float)
    vol = pd.to_numeric(tail["volume"], errors="coerce").fillna(0.0).to_numpy(dtype=float) if "volume" in tail else np.zeros(len(tail))

    # Extract optional Conformal Cone 1d / 5d
    cone_hs = (price_cone.get("horizons") if isinstance(price_cone, dict) and "horizons" in price_cone else price_cone) or {}
    c1 = cone_hs.get("1d") if isinstance(cone_hs, dict) else None
    c5 = cone_hs.get("5d") if isinstance(cone_hs, dict) else None
    has_cone = bool((c1 and "low" in c1 and "high" in c1) or (c5 and "low" in c5 and "high" in c5))

    # Header bar
    draw.rounded_rectangle([(18, 16), (W - 18, 86)], radius=12, fill=CARD, outline=GRID)
    last_c = float(c[-1])
    prev_c = float(c[-2])
    chg_1 = (last_c / prev_c - 1.0) * 100.0 if prev_c > 0 else 0.0
    chg_win = (last_c / float(c[0]) - 1.0) * 100.0 if c[0] > 0 else 0.0
    chg_col = UP if chg_1 >= 0 else DOWN

    draw.text((34, 28), f"ALINA CHART | {symbol} ({timeframe_label})", fill=FG, font=f_title)
    draw.text(
        (34, 60),
        f"Close: {_fmt_price(last_c)}   Last bar: {chg_1:+.2f}%   Window: {chg_win:+.2f}%   |   PAPER / OBSERVATION ONLY",
        fill=MUTED,
        font=f_sub,
    )
    badge_txt = f"{'UP' if chg_1 >= 0 else 'DOWN'} {chg_1:+.2f}%"
    draw.rounded_rectangle([(W - 210, 30), (W - 34, 72)], radius=10, fill=chg_col)
    draw.text((W - 196, 41), badge_txt, fill="#081016", font=f_badge)

    # Chart bounding area
    cx0, cy0, cx1, cy1 = 26, 102, W - 120, 520
    cx_bars = cx0 + int((cx1 - cx0) * 0.84) if has_cone else cx1
    vx0, vy0, vx1, vy1 = 26, 535, cx_bars, 622
    draw.rounded_rectangle([(18, 96), (W - 18, 634)], radius=12, fill=CARD, outline=GRID)

    ema20 = pd.Series(c).ewm(span=20, adjust=False).mean().to_numpy(dtype=float)
    ema50 = pd.Series(c).ewm(span=50, adjust=False).mean().to_numpy(dtype=float)

    lo_px = float(np.nanmin([np.nanmin(l), np.nanmin(ema20), np.nanmin(ema50)]))
    hi_px = float(np.nanmax([np.nanmax(h), np.nanmax(ema20), np.nanmax(ema50)]))
    if levels:
        for k in ("pdl", "pdh", "pivot_s1", "pivot_r1"):
            val = levels.get(k)
            if val is not None and np.isfinite(float(val)):
                fv = float(val)
                if 0.85 * lo_px <= fv <= 1.15 * hi_px:
                    lo_px = min(lo_px, fv)
                    hi_px = max(hi_px, fv)
    if has_cone:
        for cb in (c1, c5):
            if cb and np.isfinite(float(cb.get("low", np.nan))) and np.isfinite(float(cb.get("high", np.nan))):
                lo_px = min(lo_px, float(cb["low"]))
                hi_px = max(hi_px, float(cb["high"]))

    span = max(hi_px - lo_px, max(1e-9, abs(last_c) * 1e-4))
    pad = 0.08 * span
    y_min, y_max = lo_px - pad, hi_px + pad

    def _y(px: float) -> int:
        frac = (px - y_min) / max(1e-12, y_max - y_min)
        return int(round(cy1 - frac * (cy1 - cy0)))

    n_bars = len(tail)
    step_x = (cx_bars - cx0) / max(1, n_bars)
    xs = [cx0 + (i + 0.5) * step_x for i in range(n_bars)]

    # Draw forecast cone fill behind grid/candles if enabled
    cone_pts_hi: list[tuple[float, float]] = []
    cone_pts_mid: list[tuple[float, float]] = []
    cone_pts_lo: list[tuple[float, float]] = []
    if has_cone:
        anchor_x = xs[-1]
        anchor_y = float(_y(last_c))
        cone_pts_hi.append((anchor_x, anchor_y))
        cone_pts_mid.append((anchor_x, anchor_y))
        cone_pts_lo.append((anchor_x, anchor_y))
        z_w = max(20.0, float(cx1 - anchor_x - 8))
        if c1 and c5:
            pts_cfg = ((c1, anchor_x + 0.36 * z_w), (c5, anchor_x + z_w))
        elif c1:
            pts_cfg = ((c1, anchor_x + z_w),)
        else:
            pts_cfg = ((c5, anchor_x + z_w),)
        for cb, px_x in pts_cfg:
            cone_pts_hi.append((px_x, float(_y(float(cb["high"])))))
            cone_pts_mid.append((px_x, float(_y(float(cb.get("mid", last_c))))))
            cone_pts_lo.append((px_x, float(_y(float(cb["low"])))))
        poly = cone_pts_hi + list(reversed(cone_pts_lo))
        if len(poly) >= 3:
            draw.polygon(poly, fill="#182b3f")

    # Horizontal grid + right-axis price ticks
    for g in range(5):
        gy = int(cy0 + g * (cy1 - cy0) / 4)
        gpx = y_max - g * (y_max - y_min) / 4
        draw.line([(cx0, gy), (cx1, gy)], fill=GRID, width=1)
        draw.text((cx1 + 8, gy - 7), _fmt_price(gpx), fill=MUTED, font=f_axis)

    # Support / Resistance horizontal lines
    if levels:
        for key, label, col in (
            ("pdh", "PDH", "#f59e0b"),
            ("pdl", "PDL", "#4cc9f0"),
            ("pivot_r1", "R1", "#ff5d5d"),
            ("pivot_s1", "S1", "#2ecc71"),
        ):
            val = levels.get(key)
            if val is None:
                continue
            fv = float(val)
            if y_min <= fv <= y_max:
                ly = _y(fv)
                _draw_dashed_hline(draw, cx0, cx1, ly, col, width=2)
                draw.rounded_rectangle([(cx1 + 4, ly - 9), (W - 22, ly + 9)], radius=4, fill=col)
                draw.text((cx1 + 8, ly - 7), f"{label} {_fmt_price(fv)}", fill="#061018", font=f_axis)

    # Candles
    body_w = max(3, int(step_x * 0.58))
    for i in range(n_bars):
        xc = xs[i]
        col = UP if c[i] >= o[i] else DOWN
        yh, yl = _y(h[i]), _y(l[i])
        yo, yc = _y(o[i]), _y(c[i])
        draw.line([(xc, yh), (xc, yl)], fill=col, width=2)
        top_b, bot_b = min(yo, yc), max(yo, yc)
        if bot_b - top_b < 2:
            bot_b = top_b + 2
        draw.rectangle([(xc - body_w / 2, top_b), (xc + body_w / 2, bot_b)], fill=col)

    # EMA20 (cyan) and EMA50 (amber)
    pts20 = [(xs[i], _y(float(ema20[i]))) for i in range(n_bars)]
    pts50 = [(xs[i], _y(float(ema50[i]))) for i in range(n_bars)]
    if len(pts50) >= 2:
        draw.line(pts50, fill=WARN, width=2)
    if len(pts20) >= 2:
        draw.line(pts20, fill=ACCENT, width=3)

    # Overlay sharp Conformal Forecast lines + end tags
    if has_cone and len(cone_pts_hi) >= 2:
        for dy in range(cy0, cy1, 12):
            draw.line([(xs[-1], dy), (xs[-1], min(cy1, dy + 6))], fill=MUTED, width=1)
        draw.line(cone_pts_hi, fill=UP, width=2)
        draw.line(cone_pts_mid, fill=PURPLE, width=2)
        draw.line(cone_pts_lo, fill=WARN, width=2)
        for px_x, px_y in cone_pts_hi[1:]:
            draw.ellipse([(px_x - 4, px_y - 4), (px_x + 4, px_y + 4)], fill=UP)
        for px_x, px_y in cone_pts_lo[1:]:
            draw.ellipse([(px_x - 4, px_y - 4), (px_x + 4, px_y + 4)], fill=WARN)
        end_cb = c5 or c1
        if end_cb:
            y_ch = _y(float(end_cb["high"]))
            y_cl = _y(float(end_cb["low"]))
            draw.rounded_rectangle([(cx1 + 4, y_ch - 9), (W - 22, y_ch + 9)], radius=4, fill=UP)
            draw.text((cx1 + 8, y_ch - 7), f"C5H {_fmt_price(float(end_cb['high']))}", fill="#061018", font=f_axis)
            draw.rounded_rectangle([(cx1 + 4, y_cl - 9), (W - 22, y_cl + 9)], radius=4, fill=WARN)
            draw.text((cx1 + 8, y_cl - 7), f"C5L {_fmt_price(float(end_cb['low']))}", fill="#061018", font=f_axis)

    # Flip marker on last bar if fresh flips exist
    if flips:
        net_fl = sum(1 if int(fl.get("signal", 0)) > 0 else (-1 if int(fl.get("signal", 0)) < 0 else 0) for fl in flips)
        lx = xs[-1]
        if net_fl > 0:
            my = min(cy1 - 12, _y(l[-1]) + 14)
            draw.polygon([(lx, my - 8), (lx - 7, my + 4), (lx + 7, my + 4)], fill=UP)
        elif net_fl < 0:
            my = max(cy0 + 12, _y(h[-1]) - 14)
            draw.polygon([(lx, my + 8), (lx - 7, my - 4), (lx + 7, my - 4)], fill=DOWN)

    # Volume or bar-range strip at bottom
    has_vol = bool(np.nanmax(vol) > 0)
    bar_vals = vol if has_vol else np.maximum(h - l, 1e-12)
    vmax = max(1e-12, float(np.nanmax(bar_vals)))
    draw.line([(vx0, vy0 - 4), (vx1, vy0 - 4)], fill=GRID, width=1)
    for i in range(n_bars):
        xc = xs[i]
        bh = int(round((bar_vals[i] / vmax) * (vy1 - vy0)))
        col = "#1f6b47" if c[i] >= o[i] else "#6e2932"
        draw.rectangle([(xc - body_w / 2, vy1 - bh), (xc + body_w / 2, vy1)], fill=col)
    draw.text((vx1 + 8, vy0 + 12), "VOLUME" if has_vol else "RANGE", fill=MUTED, font=f_axis)

    # Bottom footer & legend
    ts_start = str(tail.index[0])[:16]
    ts_end = str(tail.index[-1])[:16]
    cov_note = ""
    if has_cone:
        ref_cov = (c5 or c1 or {}).get("empirical_coverage_pct")
        cov_note = f"   |   Conformal 80% Cone (cov {ref_cov}%)" if ref_cov is not None else "   |   Conformal 80% Cone"
    draw.text(
        (22, H - 30),
        f"Range: {ts_start} -> {ts_end} UTC   |   Cyan: EMA20   Amber: EMA50{cov_note}   |   ALINA Market Lab",
        fill=MUTED,
        font=f_axis,
    )
    img.save(out, format="PNG")
    return out


def compute_risk_score(brief: dict[str, Any], risk_radar: dict[str, Any], intel: dict[str, Any] | None = None) -> tuple[int, str, str]:
    """Compute transparent 0..100 traffic-light safety score + zone label + color hex."""
    st = (brief or {}).get("state") or {}
    vix = float(st.get("vix") or 18.0)
    orc = str((risk_radar or {}).get("overall_risk_classification") or "MODERATE").upper()
    n_alerts = len((risk_radar or {}).get("active_alerts") or [])
    blackout_st = str(((intel or {}).get("blackout") or {}).get("status") or "CLEAR").upper()

    score = min(45.0, max(6.0, (vix - 10.0) * 1.55))
    if orc == "ELEVATED":
        score += 18.0
    elif orc == "HIGH":
        score += 36.0
    else:
        score += 6.0
    score += min(14.0, n_alerts * 5.0)
    if blackout_st == "RED_BLACKOUT_24H":
        score += 15.0
    elif blackout_st in ("YELLOW_CAUTION_72H", "HEADS_UP_7D"):
        score += 7.0

    val = int(round(max(0.0, min(100.0, score))))
    if val < 35:
        return val, "SAFE (CALM)", UP
    if val < 70:
        return val, "CAUTION (ELEVATED)", WARN
    return val, "DANGER (HIGH STRESS)", DOWN


def render_risk_gauge_png(
    brief: dict[str, Any],
    risk_radar: dict[str, Any],
    intel: dict[str, Any] | None,
    out_path: str | Path,
) -> Path:
    """Render 1000x600 Traffic-Light Speedometer Gauge PNG (Item #2)."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = 1000, 600
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(26, bold=True)
    f_big = _load_font(42, bold=True)
    f_sub = _load_font(16, bold=False)
    f_lbl = _load_font(15, bold=True)
    f_small = _load_font(13, bold=False)

    score, zone_lbl, zone_col = compute_risk_score(brief, risk_radar, intel)
    st = (brief or {}).get("state") or {}
    rr = risk_radar or {}
    blk = (intel or {}).get("blackout") or {}

    draw.text((34, 24), "ALINA MARKET SAFETY GAUGE (TRAFFIC LIGHT)", fill=FG, font=f_title)
    draw.text((34, 58), f"As of: {rr.get('run_date', (brief or {}).get('as_of', '?'))}   |   PAPER / OBSERVATION ONLY (Not Trading Advice)", fill=MUTED, font=f_small)

    # Semicircle arc centered at (500, 360), radius 220
    cx, cy, r_out, r_in = 500, 365, 225, 165
    bbox_out = [(cx - r_out, cy - r_out), (cx + r_out, cy + r_out)]
    # In PIL, 180 = left, 270 = top, 360 = right
    draw.arc(bbox_out, start=180, end=243, fill=UP, width=36)      # 0..35%
    draw.arc(bbox_out, start=244, end=306, fill=WARN, width=36)    # 35..70%
    draw.arc(bbox_out, start=307, end=360, fill=DOWN, width=36)    # 70..100%

    draw.text((220, 345), "SAFE", fill=UP, font=f_lbl)
    draw.text((468, 108), "CAUTION", fill=WARN, font=f_lbl)
    draw.text((738, 345), "DANGER", fill=DOWN, font=f_lbl)

    # Needle angle: score 0 -> 180 deg, score 100 -> 360 deg
    deg = 180.0 + (score / 100.0) * 180.0
    rad = math.radians(deg)
    nx = cx + (r_out - 28) * math.cos(rad)
    ny = cy + (r_out - 28) * math.sin(rad)
    draw.line([(cx, cy), (nx, ny)], fill=FG, width=7)
    draw.ellipse([(cx - 14, cy - 14), (cx + 14, cy + 14)], fill=FG, outline=zone_col, width=4)

    draw.text((cx - 95, cy - 88), f"{score} / 100", fill=zone_col, font=f_big)
    draw.text((cx - 125, cy + 28), zone_lbl, fill=zone_col, font=_load_font(22, bold=True))

    blk_map = {
        "RED_BLACKOUT_24H": "RED (24H)",
        "YELLOW_CAUTION_72H": "YELLOW (72H)",
        "HEADS_UP_7D": "HEADS UP",
        "CLEAR": "CLEAR",
    }
    blk_short = blk_map.get(str(blk.get("status", "CLEAR")), str(blk.get("status", "CLEAR"))[:12])
    cards = [
        ("FEAR INDEX (VIX)", f"{st.get('vix', '?')}", f"pct {st.get('vix_percentile_all_history', '?')}%"),
        ("RISK REGIME", f"{rr.get('overall_risk_classification', '?')}", f"alerts: {len(rr.get('active_alerts') or [])}"),
        ("DATA FRESHNESS", f"{rr.get('fresh_panels', '?')}/{rr.get('total_panels', '?')}", "panels OK"),
        ("EVENT BLACKOUT", blk_short, f"{blk.get('headline_event', 'None')[:20]}"),
    ]
    cw = 220
    gap = 18
    x_start = 34
    for i, (t1, v1, s1) in enumerate(cards):
        bx0 = x_start + i * (cw + gap)
        draw.rounded_rectangle([(bx0, 448), (bx0 + cw, 566)], radius=12, fill=CARD, outline=GRID)
        draw.text((bx0 + 14, 462), t1, fill=MUTED, font=f_small)
        draw.text((bx0 + 14, 492), str(v1)[:14], fill=FG, font=_load_font(20, bold=True))
        draw.text((bx0 + 14, 532), str(s1)[:24], fill=ACCENT, font=f_small)

    img.save(out, format="PNG")
    return out


def render_leaderboard_png(
    builtin_lb: dict[str, Any],
    famous_lb: dict[str, Any] | None,
    out_path: str | Path,
) -> Path:
    """Render 1080x720 horizontal comparison bar chart of Built-in vs Famous TV OOS Sharpe (Item #4)."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = 1080, 720
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(24, bold=True)
    f_sub = _load_font(14, bold=False)
    f_row = _load_font(15, bold=True)

    rows: list[dict[str, Any]] = []
    for r in (builtin_lb.get("leaderboard") or [])[:8]:
        rows.append({"label": f"[STD] {r['indicator']}", "val": float(r["mean_oos_sharpe"]), "best": r.get("best_asset", "?")})
    if famous_lb:
        for r in (famous_lb.get("leaderboard") or [])[:8]:
            rows.append({"label": f"[TV]  {r['indicator']}", "val": float(r["mean_oos_sharpe"]), "best": r.get("best_asset", "?")})
    rows.sort(key=lambda x: x["val"], reverse=True)
    rows = rows[:16]

    draw.text((28, 22), "ALINA INDICATOR LEADERBOARD (MEAN OOS NET SHARPE)", fill=FG, font=f_title)
    draw.text((28, 54), "Green = Survived real costs OOS   |   Red = Lost money after friction   |   PAPER / OBSERVATION ONLY", fill=MUTED, font=f_sub)
    draw.rounded_rectangle([(20, 84), (W - 20, H - 24)], radius=12, fill=CARD, outline=GRID)

    if not rows:
        draw.text((60, 140), "No leaderboard data available", fill=MUTED, font=f_title)
        img.save(out, format="PNG")
        return out

    x_zero = 430
    x_left, x_right = 270, W - 120
    max_abs = max(0.35, max(abs(r["val"]) for r in rows))
    draw.line([(x_zero, 102), (x_zero, H - 40)], fill=MUTED, width=2)

    row_h = (H - 138) / max(1, len(rows))
    for i, r in enumerate(rows):
        yc = int(108 + i * row_h + row_h * 0.5)
        draw.line([(32, yc + int(row_h * 0.45)), (W - 32, yc + int(row_h * 0.45))], fill=GRID, width=1)
        val = r["val"]
        is_pos = val >= 0.0
        col = UP if is_pos else DOWN
        bar_len = int(round((abs(val) / max_abs) * ((x_right - x_zero) if is_pos else (x_zero - x_left))))
        draw.text((34, yc - 9), r["label"][:25], fill=FG if "[STD]" in r["label"] else ACCENT, font=f_row)

        if is_pos:
            bx0, bx1 = x_zero, x_zero + max(3, bar_len)
            draw.rounded_rectangle([(bx0, yc - 10), (bx1, yc + 10)], radius=4, fill=col)
            draw.text((bx1 + 8, yc - 9), f"{val:+.3f} ({r['best']})", fill=UP, font=f_row)
        else:
            bx0, bx1 = x_zero - max(3, bar_len), x_zero
            draw.rounded_rectangle([(bx0, yc - 10), (bx1, yc + 10)], radius=4, fill=col)
            draw.text((x_zero + 10, yc - 9), f"{val:+.3f} ({r['best']})", fill=DOWN, font=f_row)

    img.save(out, format="PNG")
    return out


def render_paper_equity_png(
    paper_eq: dict[str, Any],
    intel: dict[str, Any] | None,
    out_path: str | Path,
) -> Path:
    """Render 1080x640 10,000 THB Paper Portfolio Equity Curve PNG (Item #5)."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = 1080, 640
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(24, bold=True)
    f_sub = _load_font(14, bold=False)
    f_lbl = _load_font(15, bold=True)
    f_axis = _load_font(13, bold=False)

    pp = paper_eq or {}
    curve = (intel or {}).get("oos_equity_curve_10k") or {}
    strat_vals = curve.get("strategy_thb") or []
    bh_vals = curve.get("bh_thb") or []
    dates = curve.get("dates") or []
    sym_label = curve.get("symbol", "SPY")

    draw.text((28, 22), "ALINA 10,000 THB PAPER PORTFOLIO SIMULATOR", fill=FG, font=f_title)
    draw.text(
        (28, 54),
        f"Live Open: {pp.get('n_open_positions', 0)} (Pending {pp.get('n_pending_next_open', 0)})  |  "
        f"Live Closed: {pp.get('n_closed_trades', 0)} ({pp.get('cum_closed_net_pct', 0.0):+.2f}%)  |  PAPER ONLY",
        fill=MUTED,
        font=f_sub,
    )
    draw.rounded_rectangle([(20, 88), (W - 20, H - 96)], radius=12, fill=CARD, outline=GRID)

    if len(strat_vals) < 2:
        strat_vals = [10000.0, 10000.0 * (1.0 + float(pp.get("cum_closed_net_pct") or 0.0) / 100.0)]
        bh_vals = [10000.0, 10000.0]
        dates = ["Start", "Latest"]

    all_v = list(strat_vals) + list(bh_vals) + [10000.0]
    vmin, vmax = float(min(all_v)), float(max(all_v))
    pad = max(250.0, 0.1 * (vmax - vmin))
    y_lo, y_hi = vmin - pad, vmax + pad
    cx0, cy0, cx1, cy1 = 44, 112, W - 120, H - 122

    def _y(v: float) -> int:
        return int(round(cy1 - ((v - y_lo) / max(1e-9, y_hi - y_lo)) * (cy1 - cy0)))

    for g in range(5):
        gy = int(cy0 + g * (cy1 - cy0) / 4)
        gv = y_hi - g * (y_hi - y_lo) / 4
        draw.line([(cx0, gy), (cx1, gy)], fill=GRID, width=1)
        draw.text((cx1 + 8, gy - 7), f"{gv:,.0f}", fill=MUTED, font=f_axis)

    _draw_dashed_hline(draw, cx0, cx1, _y(10000.0), MUTED, width=1)

    n = len(strat_vals)
    pts_s = [(cx0 + i * (cx1 - cx0) / max(1, n - 1), _y(float(strat_vals[i]))) for i in range(n)]
    if len(bh_vals) == n:
        pts_b = [(cx0 + i * (cx1 - cx0) / max(1, n - 1), _y(float(bh_vals[i]))) for i in range(n)]
        draw.line(pts_b, fill=WARN, width=2)
    draw.line(pts_s, fill=UP if strat_vals[-1] >= 10000.0 else DOWN, width=4)

    fin_s = float(strat_vals[-1])
    fin_b = float(bh_vals[-1]) if bh_vals else 10000.0
    pnl_s = fin_s - 10000.0
    draw.rounded_rectangle([(20, H - 82), (W - 20, H - 18)], radius=12, fill=CARD, outline=GRID)
    draw.text(
        (38, H - 64),
        f"Green: Top5 Strategy ({sym_label} OOS) = {fin_s:,.0f} THB ({pnl_s:+,.0f} THB)   |   "
        f"Amber: Buy&Hold = {fin_b:,.0f} THB   |   {dates[0] if dates else ''} -> {dates[-1] if dates else ''}",
        fill=FG,
        font=f_lbl,
    )
    img.save(out, format="PNG")
    return out


def render_price_cone_png(
    symbol: str,
    df: pd.DataFrame,
    cone_entry: dict[str, Any] | None,
    meta_entry: dict[str, Any] | None,
    ood_entry: dict[str, Any] | None,
    out_path: str | Path,
) -> Path:
    """Render 1080x680 dark PNG with 45 candles, 1d/5d 80% Conformal Forecast Cone & Alpha v2 cards."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = 1080, 680
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(24, bold=True)
    f_sub = _load_font(14, bold=False)
    f_card_t = _load_font(13, bold=False)
    f_card_v = _load_font(19, bold=True)
    f_axis = _load_font(13, bold=False)

    tail = df.tail(45).copy() if len(df) else pd.DataFrame()
    cone_hs = ((cone_entry or {}).get("horizons") if isinstance(cone_entry, dict) and "horizons" in (cone_entry or {}) else cone_entry) or {}
    c1 = cone_hs.get("1d") if isinstance(cone_hs, dict) else None
    c5 = cone_hs.get("5d") if isinstance(cone_hs, dict) else None

    draw.rounded_rectangle([(18, 16), (W - 18, 84)], radius=12, fill=CARD, outline=GRID)
    draw.text((34, 26), f"ALINA CALIBRATED FORECAST CONE | {symbol}", fill=FG, font=f_title)
    draw.text(
        (34, 58),
        "80% Split-Conformal Price Band + Walk-Forward Meta-Probability + FreqAI OOD Guard   |   PAPER ONLY",
        fill=MUTED,
        font=f_sub,
    )

    if len(tail) < 2:
        draw.rounded_rectangle([(18, 98), (W - 18, 520)], radius=12, fill=CARD, outline=GRID)
        draw.text((54, 160), f"Insufficient bars for {symbol} price cone", fill=WARN, font=f_title)
        img.save(out, format="PNG")
        return out

    o = pd.to_numeric(tail["open"], errors="coerce").to_numpy(dtype=float)
    h = pd.to_numeric(tail["high"], errors="coerce").to_numpy(dtype=float)
    l = pd.to_numeric(tail["low"], errors="coerce").to_numpy(dtype=float)
    c = pd.to_numeric(tail["close"], errors="coerce").to_numpy(dtype=float)
    last_c = float(c[-1])
    ema20 = pd.Series(c).ewm(span=20, adjust=False).mean().to_numpy(dtype=float)

    lo_px = float(np.nanmin([np.nanmin(l), np.nanmin(ema20)]))
    hi_px = float(np.nanmax([np.nanmax(h), np.nanmax(ema20)]))
    for cb in (c1, c5):
        if cb and np.isfinite(float(cb.get("low", np.nan))) and np.isfinite(float(cb.get("high", np.nan))):
            lo_px = min(lo_px, float(cb["low"]))
            hi_px = max(hi_px, float(cb["high"]))
    span = max(hi_px - lo_px, max(1e-9, abs(last_c) * 1e-4))
    pad = 0.10 * span
    y_min, y_max = lo_px - pad, hi_px + pad

    cx0, cy0, cx1, cy1 = 28, 106, W - 130, 502
    cx_hist = cx0 + int((cx1 - cx0) * 0.68)
    draw.rounded_rectangle([(18, 96), (W - 18, 522)], radius=12, fill=CARD, outline=GRID)

    def _y(px: float) -> int:
        return int(round(cy1 - ((px - y_min) / max(1e-12, y_max - y_min)) * (cy1 - cy0)))

    n_b = len(tail)
    step_x = (cx_hist - cx0) / max(1, n_b)
    xs = [cx0 + (i + 0.5) * step_x for i in range(n_b)]

    pts_hi: list[tuple[float, float]] = [(xs[-1], float(_y(last_c)))]
    pts_mid: list[tuple[float, float]] = [(xs[-1], float(_y(last_c)))]
    pts_lo: list[tuple[float, float]] = [(xs[-1], float(_y(last_c)))]
    x_zone = cx1 - xs[-1] - 10
    if c1 and c5:
        cfgs = (("1d", c1, xs[-1] + 0.35 * x_zone), ("5d", c5, xs[-1] + x_zone))
    elif c1:
        cfgs = (("1d", c1, xs[-1] + x_zone),)
    elif c5:
        cfgs = (("5d", c5, xs[-1] + x_zone),)
    else:
        cfgs = ()

    for _, cb, px_x in cfgs:
        pts_hi.append((px_x, float(_y(float(cb["high"])))))
        pts_mid.append((px_x, float(_y(float(cb.get("mid", last_c))))))
        pts_lo.append((px_x, float(_y(float(cb["low"])))))

    if len(pts_hi) >= 2:
        draw.polygon(pts_hi + list(reversed(pts_lo)), fill="#182b3f")

    for g in range(5):
        gy = int(cy0 + g * (cy1 - cy0) / 4)
        gpx = y_max - g * (y_max - y_min) / 4
        draw.line([(cx0, gy), (cx1, gy)], fill=GRID, width=1)
        draw.text((cx1 + 8, gy - 7), _fmt_price(gpx), fill=MUTED, font=f_axis)

    body_w = max(3, int(step_x * 0.58))
    for i in range(n_b):
        xc = xs[i]
        col = UP if c[i] >= o[i] else DOWN
        draw.line([(xc, _y(h[i])), (xc, _y(l[i]))], fill=col, width=2)
        yb0, yb1 = min(_y(o[i]), _y(c[i])), max(_y(o[i]), _y(c[i]))
        if yb1 - yb0 < 2:
            yb1 = yb0 + 2
        draw.rectangle([(xc - body_w / 2, yb0), (xc + body_w / 2, yb1)], fill=col)

    pts_e20 = [(xs[i], _y(float(ema20[i]))) for i in range(n_b)]
    if len(pts_e20) >= 2:
        draw.line(pts_e20, fill=ACCENT, width=2)

    if len(pts_hi) >= 2:
        for dy in range(cy0, cy1, 12):
            draw.line([(xs[-1], dy), (xs[-1], min(cy1, dy + 6))], fill=MUTED, width=1)
        draw.line(pts_hi, fill=UP, width=3)
        draw.line(pts_mid, fill=PURPLE, width=3)
        draw.line(pts_lo, fill=WARN, width=3)
        for lbl, cb, px_x in cfgs:
            yh, ym, yl = _y(float(cb["high"])), _y(float(cb.get("mid", last_c))), _y(float(cb["low"]))
            draw.ellipse([(px_x - 5, yh - 5), (px_x + 5, yh + 5)], fill=UP)
            draw.ellipse([(px_x - 4, ym - 4), (px_x + 4, ym + 4)], fill=PURPLE)
            draw.ellipse([(px_x - 5, yl - 5), (px_x + 5, yl + 5)], fill=WARN)
            draw.text((px_x - 28, max(cy0 + 4, yh - 20)), f"{lbl} {_fmt_price(float(cb['high']))}", fill=UP, font=f_axis)
            draw.text((px_x - 28, min(cy1 - 16, yl + 8)), f"{lbl} {_fmt_price(float(cb['low']))}", fill=WARN, font=f_axis)

    # Bottom 4 stat cards (Meta-Prob, OOS Calibration, FreqAI DI, Conformal Coverage)
    meta = meta_entry or {}
    ood = ood_entry or {}
    wp = meta.get("win_prob_pct")
    wp_s = f"{wp:.1f}% ({meta.get('direction', '?')})" if wp is not None else f"{meta.get('direction', 'FLAT')}"
    filt_hit = meta.get("filtered_hit_rate_pct")
    filt_s = f"Filt {filt_hit:.1f}%" if filt_hit is not None else "Filt n=0"
    cov1 = c1.get("empirical_coverage_pct") if c1 else None
    cov5 = c5.get("empirical_coverage_pct") if c5 else None
    cov_s = f"1d:{cov1 if cov1 is not None else '?'}% | 5d:{cov5 if cov5 is not None else '?'}%"
    di_st = ood.get("status", "NORMAL")

    cards = [
        ("META-PROBABILITY", wp_s, "Filter >=55%: PASS" if meta.get("pass_filter") else "Wait / <55% or FLAT", UP if meta.get("pass_filter") else WARN),
        ("OOS HIT & CALIBRATION", f"Base {meta.get('baseline_hit_rate_pct', '?')}%", f"{filt_s} | ECE {meta.get('ece_pct', '?')}%", ACCENT),
        ("FREQAI OOD GUARD", f"DI {ood.get('di', '?')} ({di_st})", str(ood.get("top_driver_th", "—"))[:26], DOWN if di_st == "OUTLIER_BLOCK" else (WARN if di_st == "ELEVATED" else UP)),
        ("CONFORMAL 80% CONE", cov_s, f"5d mid {_fmt_price(float(c5['mid'])) if c5 else '?'}", PURPLE),
    ]
    cw, gap, x0 = 247, 18, 18
    for idx_c, (t1, v1, s1, col_c) in enumerate(cards):
        bx0 = x0 + idx_c * (cw + gap)
        draw.rounded_rectangle([(bx0, 538), (bx0 + cw, 658)], radius=12, fill=CARD, outline=GRID)
        draw.text((bx0 + 14, 552), t1, fill=MUTED, font=f_card_t)
        draw.text((bx0 + 14, 580), str(v1)[:22], fill=col_c, font=f_card_v)
        draw.text((bx0 + 14, 622), str(s1)[:28], fill=FG, font=f_axis)

    img.save(out, format="PNG")
    return out


def format_simple_thai_report(root: Path = ROOT) -> str:
    """Zero-jargon Plain-Thai market & system summary for non-traders (Items #3, #10, #13, #17)."""
    def _rj(rel: str) -> dict[str, Any]:
        p = root / rel
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}

    brief = _rj("briefs/latest.json")
    rr = _rj("data/risk_radar/latest.json")
    hr = _rj("data/indicator_alerts/hourly_snapshot.json")
    dl = _rj("data/indicator_alerts/latest_snapshot.json")
    intel = _rj("data/indicator_alerts/intelligence_latest.json")

    score, _, _ = compute_risk_score(brief, rr, intel)
    if score < 35:
        light = "🟢 ตลาดค่อนข้างสงบ — ผันผวนต่ำ"
    elif score < 70:
        light = "🟡 ระวังตัวปานกลาง — ตลาดเริ่มแกว่งแรงกว่าปกติ"
    else:
        light = "🔴 เตือนภัยความเสี่ยงสูง — ตลาดผันผวน/มีข่าวใหญ่"

    blk = intel.get("blackout") or {}
    blk_txt = blk.get("thai_note") or "ช่วง 7 วันนี้ยังไม่มีวันประชุมธนาคารกลางใหญ่"

    lines = [
        "🧸 สรุปภาษาคนเข้าใจง่าย (ไม่ต้องเป็นเซียนหุ้น)",
        "⚠️ ข้อมูลฝึกดูแนวโน้มเท่านั้น — ไม่ใช่คำแนะนำให้ซื้อขาย",
        "",
        f"🚦 ความปลอดภัยตลาดวันนี้ ({score}/100): {light}",
        f"📅 เตือนข่าวใหญ่ล่วงหน้า: {blk_txt}",
        "",
        "🎯 สรุป 5 สินทรัพย์หลัก (เกรดความชัดของสัญญาณ):",
    ]

    grades = intel.get("confidence_grades") or {}
    h_syms = hr.get("symbols") or {}
    d_syms = dl.get("scan_by_symbol") or {}
    for sym, label_th in (
        ("GOLD", "ทองคำ"),
        ("BTC", "บิตคอยน์"),
        ("ETH", "อีเธอเรียม"),
        ("USDTHB", "เงินบาท/ดอลลาร์"),
        ("SPY", "หุ้นสหรัฐ S&P500"),
        ("EURUSD", "ค่าเงินยูโร"),
    ):
        g = grades.get(sym)
        hs = h_syms.get(sym)
        ds = d_syms.get(sym)
        if not (g or hs or ds):
            continue
        px = (hs or ds or {}).get("close", "?")
        px_s = _fmt_price(float(px)) if isinstance(px, (int, float)) else str(px)
        bias = (g or {}).get("direction") or (hs or ds or {}).get("bias", "MIXED")
        dir_th = "โน้มขึ้น" if bias == "BULL" else ("โน้มลง" if bias == "BEAR" else "ออกข้าง/ไม่ชัด")
        grade_s = f"เกรด {g['grade']} ({g['score']} คะแนน)" if g else f"{dir_th}"
        lines.append(f"• {label_th} ({sym} @ {px_s}): {dir_th} · {grade_s}")

    news = intel.get("news_digest_th") or []
    if news:
        lines.append("")
        lines.append("📰 ข่าวเด่นคัดสั้น 3 ข้อ:")
        for item in news[:3]:
            lines.append(f"• [{item.get('tag_th', 'ข่าวตลาด')}] {item.get('title', '')[:110]}")

    lines.append("")
    lines.append(f"🌐 ดูกราฟสวย ๆ บนเว็บมือถือ: {WEB_DASHBOARD_URL}")
    lines.append("🖼️ อยากดูรูปกราฟกด: /chart BTC หรือ /gauge หรือ /equity")
    return "\n".join(lines)


def send_telegram_photo(
    token: str,
    chat_id: str,
    image_path: str | Path,
    caption: str = "",
    reply_markup: dict[str, Any] | None = None,
    disable_notification: bool = False,
) -> dict[str, Any]:
    """Send PNG photo to Telegram using pure stdlib multipart POST (`/sendPhoto`)."""
    p = Path(image_path)
    boundary = uuid.uuid4().hex
    parts: list[bytes] = [
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n{chat_id}\r\n".encode("utf-8"),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"disable_notification\"\r\n\r\n{'true' if disable_notification else 'false'}\r\n".encode("utf-8"),
    ]
    if caption:
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"caption\"\r\n\r\n{caption[:950]}\r\n".encode("utf-8")
        )
    if reply_markup is not None:
        rm_json = json.dumps(reply_markup)
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"reply_markup\"\r\n\r\n{rm_json}\r\n".encode("utf-8")
        )
    parts.append(
        (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"{p.name}\"\r\n"
            "Content-Type: image/png\r\n\r\n"
        ).encode("utf-8")
        + p.read_bytes()
        + f"\r\n--{boundary}--\r\n".encode("utf-8")
    )
    body = b"".join(parts)
    url = f"https://api.telegram.org/bot{token}/sendPhoto"
    req = urllib.request.Request(url, data=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))
