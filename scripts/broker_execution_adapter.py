#!/usr/bin/env python3
"""ALINA Phase 4 — Unified Broker Execution Adapter & Tiny-Live Safety Guard.

Provides one clean execution interface across all stages:
  1. LocalPaperAdapter       (Stage 2: zero-key deterministic paper ledger + idempotency)
  2. BinanceTestnetAdapter   (Stage 3: https://testnet.binance.vision HMAC-SHA256)
  3. OkxDemoAdapter          (Stage 3: https://www.okx.com simulated trading header)
  4. AlpacaPaperAdapter      (Stage 3: https://paper-api.alpaca.markets)
  5. TinyLiveGuardAdapter    (Stage 4: hard micro-live wrapper enforcing <= $50 notional,
                              mandatory Stop-Loss, Stage 1 PASS, Kill-Switch clear,
                              daily loss cap, idempotency, and explicit
                              ALINA_ENABLE_TINY_LIVE=1 opt-in)

Safety notes:
- Never prints or logs API keys, secrets, or passphrases.
- External adapters return clean `UNCONFIGURED` receipts when keys are absent.
- Supports injectable `transport` callables for 100% offline unit testing.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, safe_read_json

DEFAULT_PAPER_STATE = ROOT / "data" / "paper_autonomous_state.json"
DEFAULT_CORE_ENGINES = ROOT / "data" / "pro" / "core_engines.json"
DEFAULT_IDEMPOTENCY_LEDGER = ROOT / "data" / "collect" / "broker_idempotency_ledger.json"

TransportFn = Callable[[str, str, dict[str, str], str | None], tuple[int, str]]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _default_transport(
    method: str,
    url: str,
    headers: dict[str, str],
    body: str | None = None,
    timeout: float = 8.0,
) -> tuple[int, str]:
    data = body.encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        return int(exc.code), exc.read().decode("utf-8", errors="replace")
    except Exception as exc:
        return 0, str(exc)


def _hmac_sha256_hex(secret: str, payload: str) -> str:
    return hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def _hmac_sha256_b64(secret: str, payload: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).digest()
    return base64.b64encode(digest).decode("utf-8")


def _load_idempotency_ids(ledger_path: Path) -> set[str]:
    raw = safe_read_json(ledger_path, default={})
    if isinstance(raw, dict) and isinstance(raw.get("ids"), list):
        return {str(x) for x in raw["ids"]}
    return set()


def _record_idempotency_id(ledger_path: Path, client_order_id: str) -> None:
    raw = safe_read_json(ledger_path, default={})
    ids = list(raw.get("ids", [])) if isinstance(raw, dict) and isinstance(raw.get("ids"), list) else []
    if client_order_id not in ids:
        ids.append(client_order_id)
    atomic_write_json(
        ledger_path,
        {"updated_utc": _now_iso(), "ids": ids[-500:]},
        indent=2,
        keep_backup=False,
    )


@dataclass(frozen=True)
class OrderIntent:
    symbol: str
    side: str  # "BUY" | "SELL"
    qty: float
    reference_px: float
    stop_loss_px: float = 0.0
    take_profit_px: float = 0.0
    client_order_id: str = ""
    reason: str = ""
    venue: str = "local_paper"

    @property
    def notional_usd(self) -> float:
        return max(0.0, float(self.qty) * float(self.reference_px))


@dataclass(frozen=True)
class ExecutionReceipt:
    ok: bool
    status: str  # FILLED | UNCONFIGURED | DUPLICATE_BLOCKED | REJECTED | BLOCKED_BY_TINY_LIVE_GUARD | ERROR
    venue: str
    client_order_id: str
    broker_order_id: str
    symbol: str
    side: str
    requested_qty: float
    filled_qty: float
    fill_px: float
    fee_usd: float
    slippage_bps: float
    message: str
    ts_utc: str


@dataclass(frozen=True)
class AccountSnapshot:
    venue: str
    configured: bool
    equity_usd: float
    cash_usd: float
    positions: dict[str, float]
    ts_utc: str
    error: str | None = None


@dataclass(frozen=True)
class ReconcileResult:
    ok: bool
    clean: bool
    venue: str
    local_symbols: list[str]
    broker_symbols: list[str]
    drift_items: list[dict[str, Any]]
    summary_th: str


class BrokerAdapter(ABC):
    venue: str = "base"

    @abstractmethod
    def is_configured(self) -> bool:
        ...

    @abstractmethod
    def get_account(self) -> AccountSnapshot:
        ...

    @abstractmethod
    def submit_order(self, intent: OrderIntent) -> ExecutionReceipt:
        ...

    def reconcile(self, local_positions: Mapping[str, Any]) -> ReconcileResult:
        acct = self.get_account()
        if not acct.configured:
            return ReconcileResult(
                ok=False,
                clean=False,
                venue=self.venue,
                local_symbols=sorted(local_positions.keys()),
                broker_symbols=[],
                drift_items=[],
                summary_th=f"{self.venue}: ยังไม่ได้ตั้งค่า API Key บนเครื่อง/เซิร์ฟเวอร์",
            )
        if acct.error:
            return ReconcileResult(
                ok=False,
                clean=False,
                venue=self.venue,
                local_symbols=sorted(local_positions.keys()),
                broker_symbols=[],
                drift_items=[],
                summary_th=f"{self.venue}: ดึงยอดไม่สำเร็จ ({acct.error})",
            )

        local_qty: dict[str, float] = {}
        for sym, pos in local_positions.items():
            if isinstance(pos, dict):
                q = float(pos.get("qty") or 0.0)
            else:
                q = float(pos or 0.0)
            if abs(q) > 1e-9:
                local_qty[str(sym).upper()] = q

        broker_qty = {str(k).upper(): float(v) for k, v in acct.positions.items() if abs(float(v)) > 1e-9}
        all_syms = sorted(set(local_qty.keys()) | set(broker_qty.keys()))
        drift: list[dict[str, Any]] = []
        for s in all_syms:
            lq = local_qty.get(s, 0.0)
            bq = broker_qty.get(s, 0.0)
            if abs(lq - bq) > max(1e-6, abs(lq) * 0.005):
                drift.append({"symbol": s, "local_qty": round(lq, 6), "broker_qty": round(bq, 6), "diff": round(bq - lq, 6)})

        clean = len(drift) == 0
        summary_th = (
            f"{self.venue}: ยอดตรงกัน 100% ({len(all_syms)} สินทรัพย์)"
            if clean
            else f"{self.venue}: พบส่วนต่าง {len(drift)} สินทรัพย์ ({', '.join(d['symbol'] for d in drift)})"
        )
        return ReconcileResult(
            ok=True,
            clean=clean,
            venue=self.venue,
            local_symbols=sorted(local_qty.keys()),
            broker_symbols=sorted(broker_qty.keys()),
            drift_items=drift,
            summary_th=summary_th,
        )


class LocalPaperAdapter(BrokerAdapter):
    venue = "local_paper"

    def __init__(self, root: Path = ROOT, ledger_path: Path | None = None) -> None:
        self.root = root
        self.state_path = root / "data" / "paper_autonomous_state.json"
        self.ledger_path = ledger_path or (root / "data" / "collect" / "broker_idempotency_ledger.json")

    def is_configured(self) -> bool:
        return True

    def get_account(self) -> AccountSnapshot:
        raw = safe_read_json(self.state_path, default={}) or {}
        pos_map: dict[str, float] = {}
        positions = raw.get("positions") if isinstance(raw, dict) else {}
        if isinstance(positions, dict):
            for sym, p in positions.items():
                if isinstance(p, dict) and float(p.get("qty") or 0) != 0:
                    pos_map[str(sym).upper()] = float(p["qty"])
        return AccountSnapshot(
            venue=self.venue,
            configured=True,
            equity_usd=float(raw.get("equityUsd", 100000.0)),
            cash_usd=float(raw.get("cashUsd", 100000.0)),
            positions=pos_map,
            ts_utc=_now_iso(),
        )

    def submit_order(self, intent: OrderIntent) -> ExecutionReceipt:
        now = _now_iso()
        cid = intent.client_order_id or f"lp_{intent.symbol}_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
        side = intent.side.upper()
        sym = intent.symbol.upper()

        if cid in _load_idempotency_ids(self.ledger_path):
            return ExecutionReceipt(
                ok=False,
                status="DUPLICATE_BLOCKED",
                venue=self.venue,
                client_order_id=cid,
                broker_order_id="",
                symbol=sym,
                side=side,
                requested_qty=intent.qty,
                filled_qty=0.0,
                fill_px=0.0,
                fee_usd=0.0,
                slippage_bps=0.0,
                message=f"Duplicate client_order_id blocked: {cid}",
                ts_utc=now,
            )

        if intent.qty <= 0 or intent.reference_px <= 0:
            return ExecutionReceipt(
                ok=False,
                status="REJECTED",
                venue=self.venue,
                client_order_id=cid,
                broker_order_id="",
                symbol=sym,
                side=side,
                requested_qty=intent.qty,
                filled_qty=0.0,
                fill_px=0.0,
                fee_usd=0.0,
                slippage_bps=0.0,
                message="Invalid qty or reference_px",
                ts_utc=now,
            )

        if side == "BUY" and intent.stop_loss_px <= 0:
            return ExecutionReceipt(
                ok=False,
                status="REJECTED",
                venue=self.venue,
                client_order_id=cid,
                broker_order_id="",
                symbol=sym,
                side=side,
                requested_qty=intent.qty,
                filled_qty=0.0,
                fill_px=0.0,
                fee_usd=0.0,
                slippage_bps=0.0,
                message="Mandatory stop_loss_px > 0 required for BUY",
                ts_utc=now,
            )

        slip_bps = 4.0 if sym in {"BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"} else 2.0
        fee_bps = 6.0 if sym in {"BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"} else 2.0
        mult = (1.0 + slip_bps / 10000.0) if side == "BUY" else (1.0 - slip_bps / 10000.0)
        fill_px = round(intent.reference_px * mult, 4)
        fee_usd = round(intent.qty * fill_px * (fee_bps / 10000.0), 4)
        _record_idempotency_id(self.ledger_path, cid)

        return ExecutionReceipt(
            ok=True,
            status="FILLED",
            venue=self.venue,
            client_order_id=cid,
            broker_order_id=f"local_{cid}",
            symbol=sym,
            side=side,
            requested_qty=intent.qty,
            filled_qty=intent.qty,
            fill_px=fill_px,
            fee_usd=fee_usd,
            slippage_bps=slip_bps,
            message=f"Local paper simulated fill ({side} {intent.qty} {sym} @ ${fill_px})",
            ts_utc=now,
        )


class BinanceTestnetAdapter(BrokerAdapter):
    venue = "binance_testnet"
    BASE_URL = "https://testnet.binance.vision"

    def __init__(
        self,
        api_key: str | None = None,
        api_secret: str | None = None,
        transport: TransportFn | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("BINANCE_TESTNET_API_KEY", "").strip()
        self.api_secret = api_secret if api_secret is not None else os.environ.get("BINANCE_TESTNET_API_SECRET", "").strip()
        self._transport = transport or _default_transport

    def is_configured(self) -> bool:
        return bool(self.api_key and self.api_secret)

    def _sign_query(self, params: dict[str, Any]) -> str:
        qs = urllib.parse.urlencode(params)
        sig = _hmac_sha256_hex(self.api_secret, qs)
        return f"{qs}&signature={sig}"

    def get_account(self) -> AccountSnapshot:
        now = _now_iso()
        if not self.is_configured():
            return AccountSnapshot(self.venue, False, 0.0, 0.0, {}, now, "UNCONFIGURED")
        ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        signed = self._sign_query({"timestamp": ts_ms, "recvWindow": 5000})
        code, text = self._transport(
            "GET",
            f"{self.BASE_URL}/api/v3/account?{signed}",
            {"X-MBX-APIKEY": self.api_key},
            None,
        )
        if code != 200:
            return AccountSnapshot(self.venue, True, 0.0, 0.0, {}, now, f"HTTP {code}")
        try:
            data = json.loads(text)
            pos: dict[str, float] = {}
            cash = 0.0
            for b in data.get("balances") or []:
                asset = str(b.get("asset") or "").upper()
                amt = float(b.get("free") or 0.0) + float(b.get("locked") or 0.0)
                if asset == "USDT":
                    cash = amt
                elif amt > 0:
                    pos[asset] = amt
            return AccountSnapshot(self.venue, True, cash, cash, pos, now)
        except Exception as exc:
            return AccountSnapshot(self.venue, True, 0.0, 0.0, {}, now, str(exc))

    def submit_order(self, intent: OrderIntent) -> ExecutionReceipt:
        now = _now_iso()
        cid = intent.client_order_id or f"bn_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
        if not self.is_configured():
            return ExecutionReceipt(False, "UNCONFIGURED", self.venue, cid, "", intent.symbol, intent.side, intent.qty, 0.0, 0.0, 0.0, 0.0, "Missing BINANCE_TESTNET_API_KEY/SECRET", now)
        sym = intent.symbol.upper()
        bn_sym = sym if sym.endswith("USDT") else f"{sym}USDT"
        ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        signed = self._sign_query(
            {
                "symbol": bn_sym,
                "side": intent.side.upper(),
                "type": "MARKET",
                "quantity": f"{intent.qty:.6f}".rstrip("0").rstrip("."),
                "newClientOrderId": cid[:36],
                "timestamp": ts_ms,
                "recvWindow": 5000,
            }
        )
        code, text = self._transport(
            "POST",
            f"{self.BASE_URL}/api/v3/order",
            {"X-MBX-APIKEY": self.api_key, "Content-Type": "application/x-www-form-urlencoded"},
            signed,
        )
        if code in (200, 201):
            try:
                data = json.loads(text)
                oid = str(data.get("orderId") or "")
                exec_qty = float(data.get("executedQty") or intent.qty)
                cum_quote = float(data.get("cummulativeQuoteQty") or 0.0)
                fill_px = (cum_quote / exec_qty) if exec_qty > 0 and cum_quote > 0 else intent.reference_px
                return ExecutionReceipt(True, "FILLED", self.venue, cid, oid, sym, intent.side.upper(), intent.qty, exec_qty, fill_px, 0.0, 0.0, "Binance Testnet order accepted", now)
            except Exception as exc:
                return ExecutionReceipt(False, "ERROR", self.venue, cid, "", sym, intent.side.upper(), intent.qty, 0.0, 0.0, 0.0, 0.0, str(exc), now)
        return ExecutionReceipt(False, "REJECTED", self.venue, cid, "", sym, intent.side.upper(), intent.qty, 0.0, 0.0, 0.0, 0.0, f"HTTP {code}: {text[:160]}", now)


class OkxDemoAdapter(BrokerAdapter):
    venue = "okx_demo"
    BASE_URL = "https://www.okx.com"

    def __init__(
        self,
        api_key: str | None = None,
        api_secret: str | None = None,
        passphrase: str | None = None,
        transport: TransportFn | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("OKX_DEMO_API_KEY", "").strip()
        self.api_secret = api_secret if api_secret is not None else os.environ.get("OKX_DEMO_API_SECRET", "").strip()
        self.passphrase = passphrase if passphrase is not None else os.environ.get("OKX_DEMO_PASSPHRASE", "").strip()
        self._transport = transport or _default_transport

    def is_configured(self) -> bool:
        return bool(self.api_key and self.api_secret and self.passphrase)

    def _headers(self, method: str, path: str, body: str) -> dict[str, str]:
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        prehash = f"{ts}{method.upper()}{path}{body}"
        sig = _hmac_sha256_b64(self.api_secret, prehash)
        return {
            "OK-ACCESS-KEY": self.api_key,
            "OK-ACCESS-SIGN": sig,
            "OK-ACCESS-TIMESTAMP": ts,
            "OK-ACCESS-PASSPHRASE": self.passphrase,
            "x-simulated-trading": "1",
            "Content-Type": "application/json",
        }

    def get_account(self) -> AccountSnapshot:
        now = _now_iso()
        if not self.is_configured():
            return AccountSnapshot(self.venue, False, 0.0, 0.0, {}, now, "UNCONFIGURED")
        path = "/api/v5/account/balance"
        code, text = self._transport("GET", f"{self.BASE_URL}{path}", self._headers("GET", path, ""), None)
        if code != 200:
            return AccountSnapshot(self.venue, True, 0.0, 0.0, {}, now, f"HTTP {code}")
        try:
            data = json.loads(text)
            row = (data.get("data") or [{}])[0]
            eq = float(row.get("totalEq") or 0.0)
            pos: dict[str, float] = {}
            cash = 0.0
            for d in row.get("details") or []:
                ccy = str(d.get("ccy") or "").upper()
                amt = float(d.get("eq") or 0.0)
                if ccy == "USDT":
                    cash = amt
                elif amt > 0:
                    pos[ccy] = amt
            return AccountSnapshot(self.venue, True, eq, cash, pos, now)
        except Exception as exc:
            return AccountSnapshot(self.venue, True, 0.0, 0.0, {}, now, str(exc))

    def submit_order(self, intent: OrderIntent) -> ExecutionReceipt:
        now = _now_iso()
        cid = (intent.client_order_id or f"okx{int(datetime.now(timezone.utc).timestamp() * 1000)}").replace("_", "")[:32]
        if not self.is_configured():
            return ExecutionReceipt(False, "UNCONFIGURED", self.venue, cid, "", intent.symbol, intent.side, intent.qty, 0.0, 0.0, 0.0, 0.0, "Missing OKX_DEMO_API_KEY/SECRET/PASSPHRASE", now)
        sym = intent.symbol.upper()
        inst = sym if "-" in sym else f"{sym.replace('USDT', '')}-USDT"
        path = "/api/v5/trade/order"
        body = json.dumps(
            {
                "instId": inst,
                "tdMode": "cash",
                "side": intent.side.lower(),
                "ordType": "market",
                "sz": str(intent.qty),
                "clOrdId": cid,
            }
        )
        code, text = self._transport("POST", f"{self.BASE_URL}{path}", self._headers("POST", path, body), body)
        if code in (200, 201):
            try:
                data = json.loads(text)
                ok = str(data.get("code")) == "0"
                oid = str(((data.get("data") or [{}])[0]).get("ordId") or "")
                return ExecutionReceipt(ok, "FILLED" if ok else "REJECTED", self.venue, cid, oid, sym, intent.side.upper(), intent.qty, intent.qty if ok else 0.0, intent.reference_px if ok else 0.0, 0.0, 0.0, f"OKX Demo code={data.get('code')}", now)
            except Exception as exc:
                return ExecutionReceipt(False, "ERROR", self.venue, cid, "", sym, intent.side.upper(), intent.qty, 0.0, 0.0, 0.0, 0.0, str(exc), now)
        return ExecutionReceipt(False, "REJECTED", self.venue, cid, "", sym, intent.side.upper(), intent.qty, 0.0, 0.0, 0.0, 0.0, f"HTTP {code}: {text[:160]}", now)


class AlpacaPaperAdapter(BrokerAdapter):
    venue = "alpaca_paper"
    BASE_URL = "https://paper-api.alpaca.markets"

    def __init__(
        self,
        api_key: str | None = None,
        api_secret: str | None = None,
        transport: TransportFn | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("ALPACA_API_KEY", "").strip()
        self.api_secret = api_secret if api_secret is not None else os.environ.get("ALPACA_API_SECRET", "").strip()
        self._transport = transport or _default_transport

    def is_configured(self) -> bool:
        return bool(self.api_key and self.api_secret)

    def _headers(self) -> dict[str, str]:
        return {
            "APCA-API-KEY-ID": self.api_key,
            "APCA-API-SECRET-KEY": self.api_secret,
            "Content-Type": "application/json",
        }

    def get_account(self) -> AccountSnapshot:
        now = _now_iso()
        if not self.is_configured():
            return AccountSnapshot(self.venue, False, 0.0, 0.0, {}, now, "UNCONFIGURED")
        code, text = self._transport("GET", f"{self.BASE_URL}/v2/account", self._headers(), None)
        if code != 200:
            return AccountSnapshot(self.venue, True, 0.0, 0.0, {}, now, f"HTTP {code}")
        try:
            acct = json.loads(text)
            eq = float(acct.get("equity") or 0.0)
            cash = float(acct.get("cash") or 0.0)
            pcode, ptext = self._transport("GET", f"{self.BASE_URL}/v2/positions", self._headers(), None)
            pos: dict[str, float] = {}
            if pcode == 200:
                arr = json.loads(ptext)
                if isinstance(arr, list):
                    for item in arr:
                        pos[str(item.get("symbol") or "").upper()] = float(item.get("qty") or 0.0)
            return AccountSnapshot(self.venue, True, eq, cash, pos, now)
        except Exception as exc:
            return AccountSnapshot(self.venue, True, 0.0, 0.0, {}, now, str(exc))

    def submit_order(self, intent: OrderIntent) -> ExecutionReceipt:
        now = _now_iso()
        cid = (intent.client_order_id or f"alp_{int(datetime.now(timezone.utc).timestamp() * 1000)}")[:48]
        if not self.is_configured():
            return ExecutionReceipt(False, "UNCONFIGURED", self.venue, cid, "", intent.symbol, intent.side, intent.qty, 0.0, 0.0, 0.0, 0.0, "Missing ALPACA_API_KEY/SECRET", now)
        sym = intent.symbol.upper().replace("USDT", "USD")
        body = json.dumps(
            {
                "symbol": sym,
                "qty": str(intent.qty),
                "side": intent.side.lower(),
                "type": "market",
                "time_in_force": "day",
                "client_order_id": cid,
            }
        )
        code, text = self._transport("POST", f"{self.BASE_URL}/v2/orders", self._headers(), body)
        if code in (200, 201):
            try:
                data = json.loads(text)
                oid = str(data.get("id") or "")
                return ExecutionReceipt(True, "FILLED", self.venue, cid, oid, sym, intent.side.upper(), intent.qty, intent.qty, intent.reference_px, 0.0, 0.0, "Alpaca Paper order accepted", now)
            except Exception as exc:
                return ExecutionReceipt(False, "ERROR", self.venue, cid, "", sym, intent.side.upper(), intent.qty, 0.0, 0.0, 0.0, 0.0, str(exc), now)
        return ExecutionReceipt(False, "REJECTED", self.venue, cid, "", sym, intent.side.upper(), intent.qty, 0.0, 0.0, 0.0, 0.0, f"HTTP {code}: {text[:160]}", now)


class TinyLiveGuardAdapter(BrokerAdapter):
    """Hard Stage 4 safety wrapper enforcing micro-live ($10-$50) rails on EVERY order."""

    def __init__(
        self,
        inner: BrokerAdapter,
        max_notional_usd: float = 50.0,
        max_daily_loss_pct: float = 3.0,
        core_engines_path: Path = DEFAULT_CORE_ENGINES,
        paper_state_path: Path = DEFAULT_PAPER_STATE,
        ledger_path: Path = DEFAULT_IDEMPOTENCY_LEDGER,
        env: Mapping[str, str] | None = None,
    ) -> None:
        self.inner = inner
        self.venue = f"tiny_live_guard:{inner.venue}"
        self.max_notional_usd = float(max_notional_usd)
        self.max_daily_loss_pct = float(max_daily_loss_pct)
        self.core_engines_path = core_engines_path
        self.paper_state_path = paper_state_path
        self.ledger_path = ledger_path
        self._env = env if env is not None else os.environ

    def is_configured(self) -> bool:
        return self._env.get("ALINA_ENABLE_TINY_LIVE") == "1" and self.inner.is_configured()

    def get_account(self) -> AccountSnapshot:
        return self.inner.get_account()

    def check_guards(self, intent: OrderIntent) -> list[str]:
        reasons: list[str] = []
        if self._env.get("ALINA_ENABLE_TINY_LIVE") != "1":
            reasons.append("ALINA_ENABLE_TINY_LIVE != '1' (explicit manual opt-in required)")

        core = safe_read_json(self.core_engines_path, default={}) or {}
        stage1_passed = bool((((core.get("engine_a") or {}).get("stage1_gates") or {}).get("stage1_passed")))
        if not stage1_passed:
            reasons.append("Stage 1 Backtest Gate not PASSED in core_engines.json")

        paper = safe_read_json(self.paper_state_path, default={}) or {}
        limits = paper.get("limits") if isinstance(paper.get("limits"), dict) else {}
        if limits.get("killSwitchActive"):
            reasons.append("Kill-Switch is ACTIVE")

        equity = max(1.0, float(paper.get("equityUsd", 100000.0)))
        daily_pnl = float(paper.get("dailyRealizedPnlUsd", 0.0))
        if daily_pnl <= -(equity * (self.max_daily_loss_pct / 100.0)):
            reasons.append(f"Daily loss limit breached ({daily_pnl:.2f} <= -{self.max_daily_loss_pct:.1f}%)")

        if intent.side.upper() == "BUY" and intent.stop_loss_px <= 0:
            reasons.append("Mandatory stop_loss_px > 0 required for Tiny Live BUY")

        if intent.notional_usd > self.max_notional_usd:
            reasons.append(f"Order notional ${intent.notional_usd:.2f} exceeds Tiny Live cap ${self.max_notional_usd:.2f}")

        if intent.client_order_id and intent.client_order_id in _load_idempotency_ids(self.ledger_path):
            reasons.append(f"Duplicate client_order_id blocked: {intent.client_order_id}")

        return reasons

    def submit_order(self, intent: OrderIntent) -> ExecutionReceipt:
        now = _now_iso()
        reasons = self.check_guards(intent)
        if reasons:
            return ExecutionReceipt(
                ok=False,
                status="BLOCKED_BY_TINY_LIVE_GUARD",
                venue=self.venue,
                client_order_id=intent.client_order_id,
                broker_order_id="",
                symbol=intent.symbol.upper(),
                side=intent.side.upper(),
                requested_qty=intent.qty,
                filled_qty=0.0,
                fill_px=0.0,
                fee_usd=0.0,
                slippage_bps=0.0,
                message="; ".join(reasons),
                ts_utc=now,
            )
        receipt = self.inner.submit_order(intent)
        if receipt.ok and intent.client_order_id:
            _record_idempotency_id(self.ledger_path, intent.client_order_id)
        return receipt


def build_intents_from_engine_a(core_engines_path: Path = DEFAULT_CORE_ENGINES, equity_usd: float = 1000.0) -> list[OrderIntent]:
    doc = safe_read_json(core_engines_path, default={}) or {}
    live = ((doc.get("engine_a") or {}).get("live_signals")) or {}
    assets = live.get("assets") or {}
    intents: list[OrderIntent] = []
    as_of = str(live.get("as_of_date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    for sym, info in sorted(assets.items()):
        if not isinstance(info, dict):
            continue
        action = str(info.get("action") or "EXIT_FLAT")
        w = float(info.get("target_weight") or 0.0)
        close = float(info.get("close") or 0.0)
        sl = float(info.get("stop_loss_px") or 0.0)
        tp = float(info.get("take_profit_px") or 0.0)
        if action in ("BUY_TREND", "HOLD_TREND") and w > 0 and close > 0:
            qty = round((equity_usd * w) / close, 6)
            if qty > 0:
                intents.append(
                    OrderIntent(
                        symbol=sym,
                        side="BUY",
                        qty=qty,
                        reference_px=close,
                        stop_loss_px=sl,
                        take_profit_px=tp,
                        client_order_id=f"ea_{as_of}_{sym}_BUY",
                        reason=str(info.get("reason_th") or f"Engine A {action}"),
                    )
                )
    return intents


def get_adapter(venue: str, root: Path = ROOT) -> BrokerAdapter:
    v = venue.lower().strip()
    if v == "local_paper":
        return LocalPaperAdapter(root=root)
    if v == "binance_testnet":
        return BinanceTestnetAdapter()
    if v == "okx_demo":
        return OkxDemoAdapter()
    if v == "alpaca_paper":
        return AlpacaPaperAdapter()
    if v == "tiny_live_guard":
        return TinyLiveGuardAdapter(BinanceTestnetAdapter())
    raise ValueError(f"Unknown venue: {venue}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Unified Broker Execution Adapter (Phase 4)")
    ap.add_argument("--status", action="store_true", help="Show configured status (no secrets printed)")
    ap.add_argument("--dry-run-from-engine-a", action="store_true", help="Preview Engine A OrderIntents & Tiny-Live Guard")
    ap.add_argument("--reconcile", action="store_true", help="Reconcile local positions against selected venue")
    ap.add_argument("--venue", default="local_paper", choices=("local_paper", "binance_testnet", "okx_demo", "alpaca_paper"))
    ap.add_argument("--equity", type=float, default=1000.0)
    args = ap.parse_args(argv)

    if args.status:
        adapters = [
            LocalPaperAdapter(),
            BinanceTestnetAdapter(),
            OkxDemoAdapter(),
            AlpacaPaperAdapter(),
            TinyLiveGuardAdapter(BinanceTestnetAdapter()),
        ]
        out = {
            "ts_utc": _now_iso(),
            "adapters": [
                {"venue": a.venue, "configured": a.is_configured()}
                for a in adapters
            ],
        }
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0

    if args.dry_run_from_engine_a:
        core = safe_read_json(DEFAULT_CORE_ENGINES, default={}) or {}
        regime = (((core.get("engine_a") or {}).get("live_signals") or {}).get("regime")) or "UNKNOWN"
        intents = build_intents_from_engine_a(DEFAULT_CORE_ENGINES, equity_usd=args.equity)
        guard = TinyLiveGuardAdapter(LocalPaperAdapter())
        preview = [
            {
                **asdict(i),
                "notional_usd": round(i.notional_usd, 2),
                "tiny_live_guard_blocks": guard.check_guards(i),
            }
            for i in intents
        ]
        print(
            json.dumps(
                {
                    "ts_utc": _now_iso(),
                    "engine_a_regime": regime,
                    "n_intents": len(preview),
                    "note": "0 intents — Engine A flat/cash" if not preview else "Dry-run preview only (no orders sent)",
                    "intents": preview,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if args.reconcile:
        paper = safe_read_json(DEFAULT_PAPER_STATE, default={}) or {}
        local_pos = paper.get("positions") if isinstance(paper.get("positions"), dict) else {}
        res = get_adapter(args.venue).reconcile(local_pos)
        print(json.dumps(asdict(res), ensure_ascii=False, indent=2))
        return 0

    ap.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
