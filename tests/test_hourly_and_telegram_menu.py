"""Isolated CI tests for Hourly Closed-H1 Pulse and Clickable Telegram Menus/Keypads."""
from __future__ import annotations

import importlib.util
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.indicators import BUILTIN_REAL  # noqa: E402


def _load_script(name: str):
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"test_mod_{name}", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _make_synth_h1(end_utc: datetime, n_hours: int = 220, seed: int = 33) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range(end=end_utc, periods=n_hours, freq="1h", tz=timezone.utc)
    rets = rng.normal(0.0002, 0.006, size=n_hours)
    c = 100.0 * np.exp(np.cumsum(rets))
    o = np.concatenate([[100.0], c[:-1]])
    hi = np.maximum(o, c) * (1.0 + np.abs(rng.normal(0.002, 0.001, size=n_hours)))
    lo = np.minimum(o, c) * (1.0 - np.abs(rng.normal(0.002, 0.001, size=n_hours)))
    vol = rng.uniform(1e4, 5e4, size=n_hours)
    return pd.DataFrame({"open": o, "high": hi, "low": lo, "close": c, "volume": vol}, index=idx)


def test_hourly_menu_syntax_and_invariants() -> None:
    assert len(BUILTIN_REAL) == 20
    for fp in (
        ROOT / "scripts" / "hourly_pulse.py",
        ROOT / "scripts" / "telegram_bot.py",
        ROOT / "scripts" / "notify_telegram.py",
        ROOT / "scripts" / "telegram_recap_vault.py",
    ):
        compile(fp.read_text(encoding="utf-8"), str(fp), "exec")


def test_filter_closed_h1_bars_and_quiet_hours() -> None:
    hp = _load_script("hourly_pulse")
    base_df = _make_synth_h1(datetime(2026, 12, 9, 10, 0, tzinfo=timezone.utc), n_hours=10)
    # Add a partial live tick bar at 10:25 UTC
    extra = pd.DataFrame(
        {"open": [101.0], "high": [102.0], "low": [100.5], "close": [101.5], "volume": [10.0]},
        index=pd.DatetimeIndex([datetime(2026, 12, 9, 10, 25, tzinfo=timezone.utc)]),
    )
    df = pd.concat([base_df, extra])

    now = datetime(2026, 12, 9, 10, 35, tzinfo=timezone.utc)
    closed = hp.filter_closed_h1_bars(df, now_utc=now)
    # Only bars opening <= 09:00 UTC have closed 1h by 10:35 UTC; 10:00 and 10:25 MUST be stripped!
    assert closed.index.max() == pd.Timestamp("2026-12-09T09:00:00+00:00")
    assert len(closed) == 9

    # Thai quiet hours: 23:00-06:59 ICT == 16:00-23:59 UTC
    assert hp.is_thai_quiet_hours(datetime(2026, 12, 9, 15, 59, tzinfo=timezone.utc)) is False  # 22:59 ICT
    assert hp.is_thai_quiet_hours(datetime(2026, 12, 9, 16, 0, tzinfo=timezone.utc)) is True    # 23:00 ICT
    assert hp.is_thai_quiet_hours(datetime(2026, 12, 9, 23, 59, tzinfo=timezone.utc)) is True   # 06:59 ICT
    assert hp.is_thai_quiet_hours(datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)) is False  # 07:00 ICT


def test_run_hourly_pulse_synthetic_incremental_and_formatting(tmp_path: Path) -> None:
    hp = _load_script("hourly_pulse")
    now1 = datetime(2026, 12, 9, 10, 10, tzinfo=timezone.utc)

    def _fake_fetch(ysym: str, cur_now: datetime):
        seed = 41 if ysym == "BTC-USD" else 77
        df = _make_synth_h1(cur_now.replace(minute=0, second=0, microsecond=0), n_hours=220, seed=seed)
        return hp.filter_closed_h1_bars(df, now_utc=cur_now), 105.5

    snap1 = hp.run_hourly_pulse(
        root=tmp_path,
        out_json=tmp_path / "hourly_snapshot.json",
        fetch_fn=_fake_fetch,
        now_utc=now1,
        assets=(("BTC", "BTC-USD"), ("GOLD", "GC=F")),
    )
    assert snap1["updated_symbols"] == ["BTC", "GOLD"]
    btc = snap1["symbols"]["BTC"]
    assert btc["closed_bar_utc"] == "2026-12-09T09:00:00+00:00"
    assert btc["long_count"] + btc["short_count"] + btc["flat_count"] == 20
    assert btc["famous_long"] + btc["famous_short"] + btc["famous_flat"] == 8
    assert btc["market_active"] is True

    # Repeating inside the same hour produces zero updated_symbols
    snap2 = hp.run_hourly_pulse(
        root=tmp_path,
        out_json=tmp_path / "hourly_snapshot.json",
        fetch_fn=_fake_fetch,
        now_utc=now1 + timedelta(minutes=25),
        assets=(("BTC", "BTC-USD"), ("GOLD", "GC=F")),
    )
    assert snap2["updated_symbols"] == []

    # Advancing +1 hour closes a new bar and updates both symbols
    snap3 = hp.run_hourly_pulse(
        root=tmp_path,
        out_json=tmp_path / "hourly_snapshot.json",
        fetch_fn=_fake_fetch,
        now_utc=now1 + timedelta(hours=1),
        assets=(("BTC", "BTC-USD"), ("GOLD", "GC=F")),
    )
    assert snap3["updated_symbols"] == ["BTC", "GOLD"]
    txt = hp.format_telegram_hourly(snap3)
    assert "Hourly H1 Pulse" in txt and "PAPER / OBSERVATION ONLY" in txt and "BTC" in txt and "GOLD" in txt


def test_thai_buttons_setup_menu_and_poll_once_callbacks(tmp_path: Path, monkeypatch) -> None:
    bot = _load_script("telegram_bot")
    vault = _load_script("telegram_recap_vault")
    hp = _load_script("hourly_pulse")

    # Seed hourly_snapshot + one weekly vault archive entry under tmp_path
    (tmp_path / "data" / "indicator_alerts").mkdir(parents=True)
    (tmp_path / "data" / "recaps" / "weekly").mkdir(parents=True)
    (tmp_path / "briefs").mkdir(parents=True)
    (tmp_path / "data" / "risk_radar").mkdir(parents=True)
    (tmp_path / "data" / "collect").mkdir(parents=True)

    hp.run_hourly_pulse(
        root=tmp_path,
        out_json=tmp_path / "data" / "indicator_alerts" / "hourly_snapshot.json",
        fetch_fn=lambda y, n: (_make_synth_h1(datetime(2026, 12, 9, 9, 0, tzinfo=timezone.utc), 220), 101.0),
        now_utc=datetime(2026, 12, 9, 10, 10, tzinfo=timezone.utc),
        assets=(("BTC", "BTC-USD"),),
    )

    recap = vault.build_recap("weekly", root=tmp_path, period_key="2026-W50")
    vault.save_recap_files(recap, root=tmp_path)
    zm = vault.pack_vault_zip(recap, tmp_path / "w50.zip", root=tmp_path)
    vault.upsert_archive_index(recap, zm, telegram_meta={"file_id": "TG_VAULT_W50"}, root=tmp_path)

    # Every Thai button in MAIN_REPLY_KEYBOARD must map to a working command (zero fallback error)
    for row in bot.MAIN_REPLY_KEYBOARD["keyboard"]:
        for label in row:
            assert label in bot.BUTTON_TEXT_MAP
            if label in ("⏱️ อัปเดต H1", "🗂 รีแคปสัปดาห์", "📅 รีแคปเดือน", "🗄 ดึงไฟล์ .zip", "🌟 8 ตัว TV ดัง"):
                out = bot.handle_text(label, provider="none", root=tmp_path)
                assert "โหมด 0 บาท" not in out

    assert "แผงปุ่มกดลัด" in bot.handle_text("/menu", provider="none", root=tmp_path)
    assert "Hourly H1 Pulse" in bot.handle_text("/hourly", provider="none", root=tmp_path)

    monkeypatch.setattr(bot, "OFFSET_FILE", tmp_path / "offset.json")
    calls: list[tuple[str, dict]] = []

    def _fake_tg(token: str, method: str, payload: dict | None = None) -> dict:
        calls.append((method, payload or {}))
        if method == "getUpdates":
            return {
                "ok": True,
                "result": [
                    {"update_id": 1, "message": {"chat": {"id": "777"}, "text": "⏱️ อัปเดต H1"}},
                    {"update_id": 2, "callback_query": {"id": "CB1", "message": {"chat": {"id": "777"}}, "data": "cmd:/menu"}},
                    {"update_id": 3, "callback_query": {"id": "CB2", "message": {"chat": {"id": "777"}}, "data": "cmd:/get latest"}},
                ],
            }
        return {"ok": True, "result": {"message_id": 50}}

    monkeypatch.setattr(bot, "tg_call", _fake_tg)

    setup_res = bot.setup_bot_menu("TOK", "777")
    assert setup_res["set_commands_ok"] is True
    assert setup_res["sent_messages"] == 2
    assert calls[0][0] == "setMyCommands"
    assert len(calls[0][1]["commands"]) == len(bot.BOT_COMMANDS)
    assert "remove_keyboard" in calls[1][1]["reply_markup"]
    assert "inline_keyboard" in calls[2][1]["reply_markup"]

    calls.clear()
    handled = bot.poll_once("TOK", "777", "none", root=tmp_path)
    assert handled == 3
    methods = [m for m, _ in calls]
    assert methods.count("answerCallbackQuery") == 2
    assert "sendDocument" in methods
    send_msgs = [p for m, p in calls if m == "sendMessage"]
    # First update used ReplyKeyboard tap -> keeps MAIN_REPLY_KEYBOARD
    assert "remove_keyboard" in send_msgs[0]["reply_markup"]
    # Second update tapped inline /menu -> shows MAIN_INLINE_MENU
    assert "inline_keyboard" in send_msgs[1]["reply_markup"]
    # Third update tapped inline /get latest -> shows QUICK_FOLLOWUP_INLINE and dispatches sendDocument
    assert "inline_keyboard" in send_msgs[2]["reply_markup"]
    doc_calls = [p for m, p in calls if m == "sendDocument"]
    assert doc_calls[0]["document"] == "TG_VAULT_W50"
