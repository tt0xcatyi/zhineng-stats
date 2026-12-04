#!/usr/bin/env python3
"""Fetch public Binance Copy Trading data for 智能操作星1号 and write data.json / data.js.

Standard library only. Exits non-zero (without touching existing output) on any
API error or an empty closed-position list, so automated runs never clobber good data.
"""
import json
import os
import sys
import time
import urllib.request
import urllib.error
from datetime import datetime, timedelta, timezone

PID = "4892870556182209281"  # 智能操作星1号（公開帶單 PUBLIC）
PRIVATE_PID = "5086488055220053761"  # 同一帶單員關聯的私域專案（公開介面無逐筆明細，僅取摘要）
SOURCE_LABELS = {
    "current": "已完全平倉",
    "partial": "部分平倉",
    "history": "歷史專案",
}
DATASETS = {  # dataset key -> included sources
    "all": ["current", "partial", "history"],
    "current": ["current", "partial"],
    "closed": ["current"],
}
BASE = "https://www.binance.com/bapi/futures/v1"
TZ = timezone(timedelta(hours=8))  # Asia/Taipei
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "application/json",
    "Content-Type": "application/json",
    "clienttype": "web",
    "lang": "zh-TW",
}


class FetchError(Exception):
    pass


def request(url, body=None, retries=3):
    data = json.dumps(body).encode() if body is not None else None
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=data, headers=HEADERS, method="POST" if data else "GET")
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            if payload.get("code") != "000000" or not payload.get("success", True):
                raise FetchError(f"Binance error {payload.get('code')}: {payload.get('message')} ({url})")
            return payload.get("data")
        except urllib.error.HTTPError as e:
            last = FetchError(f"HTTP {e.code} for {url}")
            if e.code in (403, 451):
                break  # geo-block / forbidden: retrying will not help
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, FetchError) as e:
            last = e if isinstance(e, FetchError) else FetchError(f"{type(e).__name__}: {e} ({url})")
        time.sleep(2 * (attempt + 1))
    raise last


def f(x, default=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


def detail(pid):
    d = request(f"{BASE}/friendly/future/copy-trade/lead-portfolio/detail?portfolioId={pid}")
    if not d:
        raise FetchError(f"empty detail for {pid}")
    keep = ["leadPortfolioId", "nickname", "avatarUrl", "status", "portfolioType", "favoriteCount",
            "currentCopyCount", "maxCopyCount", "totalCopyCount", "marginBalance", "aumAmount", "copyAum",
            "copierPnl", "profitSharingRate", "startTime", "sharpRatio", "lockPeriod", "badgeName",
            "lastTradeTime", "positionShow", "fixedRadioMinCopyUsd", "closeLeadCount", "description", "descTranslate",
            "mockCopyCount", "rebateFee", "publicLeadPortfolioId", "privateLeadPortfolioId", "aiSummary"]
    out = {k: d.get(k) for k in keep}
    out["tags"] = [t.get("tagLangKeyMessage") or t.get("tagName") for t in (d.get("tagItemVos") or [])]
    return out


def performance(pid):
    res = {}
    for tr in ("7D", "30D", "90D", "180D", "365D"):
        res[tr] = request(f"{BASE}/public/future/copy-trade/lead-portfolio/performance?portfolioId={pid}&timeRange={tr}") or {}
    return res


def charts(pid):
    res = {}
    for tr in ("7D", "30D", "90D", "180D", "365D"):
        for dt in ("ROI", "PNL"):
            pts = request(f"{BASE}/public/future/copy-trade/lead-portfolio/chart-data?dataType={dt}&portfolioId={pid}&timeRange={tr}") or []
            res[f"{dt}_{tr}"] = [[p["dateTime"], round(f(p["value"]), 4)] for p in pts]
    return res


def position_history(pid, history=False):
    seen, trades, page = set(), [], 1
    total = None
    while page <= 100:
        body = {"pageNumber": page, "pageSize": 20, "portfolioId": pid}
        if history:
            body["history"] = True
        d = request(f"{BASE}/friendly/future/copy-trade/lead-portfolio/position-history", body) or {}
        lst = d.get("list") or []
        total = d.get("total", total)
        for t in lst:
            key = (t.get("positionId"), t.get("opened"), t.get("closed"), t.get("symbol"), t.get("side"))
            if key in seen:
                continue
            seen.add(key)
            trades.append(t)
        if not lst or len(lst) < 20 or (total is not None and len(trades) >= total):
            break
        page += 1
        time.sleep(0.4)
    return trades, total


def open_positions(pid):
    d = request(f"{BASE}/friendly/future/copy-trade/lead-data/positions?portfolioId={pid}") or []
    out = []
    for p in d:
        if f(p.get("positionAmount")) != 0:
            out.append({k: p.get(k) for k in ("symbol", "positionSide", "positionAmount", "entryPrice",
                                                "markPrice", "unrealizedProfit", "leverage", "isolated", "notionalValue")})
    return out


def ts8(ms):
    return datetime.fromtimestamp(ms / 1000, TZ)


def bucket(trades):
    n = len(trades)
    wins = sum(1 for t in trades if t["pnl"] > 0)
    pnl = sum(t["pnl"] for t in trades)
    margin = sum(t["margin"] for t in trades)
    hold = [t["holdMin"] for t in trades if not t.get("partial")]  # 部分平倉（仍持倉中）不計入平均持倉時間
    nh = len(hold)
    return {
        "count": n,
        "wins": wins,
        "losses": n - wins,
        "winRate": round(wins / n * 100, 2) if n else 0,
        "pnl": round(pnl, 4),
        "margin": round(margin, 4),
        # 保證金加權報酬率 = Σ已實現盈虧 / Σ開倉保證金(均價×最大持倉量÷槓桿)
        "retPct": round(pnl / margin * 100, 4) if margin else 0,
        "avgPnl": round(pnl / n, 4) if n else 0,
        "maxWin": round(max((t["pnl"] for t in trades), default=0), 4),
        "maxLoss": round(min((t["pnl"] for t in trades), default=0), 4),
        "avgHoldMin": round(sum(hold) / nh, 1) if nh else 0,
        "medianHoldMin": round(sorted(hold)[nh // 2], 1) if nh else 0,
    }


HOLD_BINS = [("<1h", 60), ("1-4h", 240), ("4-12h", 720), ("12-24h", 1440), ("1-3天", 4320), (">3天", float("inf"))]


ARCHIVE_PATH = os.path.join(ROOT, "data", "historical_archive.json")


def load_archive():
    if os.path.exists(ARCHIVE_PATH):
        with open(ARCHIVE_PATH, encoding="utf-8") as fh:
            return json.load(fh)
    return {"note": "Append-only archive of closed historical lead-portfolio positions. Rows are never removed.",
            "accounts": {}, "positions": {}}


def merge_archive(archive, pid, src, nickname, close_count, rows):
    """Merge-only: add new rows / refresh existing ones, never delete."""
    now = int(time.time() * 1000)
    acc = archive["accounts"].setdefault(f"{pid}:{src}", {})
    acc.update({"nickname": nickname, "source": src, "closeLeadCount": close_count, "lastFetched": now,
                "lastApiCount": len(rows)})
    added = 0
    for r in rows:
        key = f"{pid}:{r['positionId']}"
        if key not in archive["positions"]:
            added += 1
            archive["positions"][key] = {**r, "portfolioId": pid, "source": src, "firstArchived": now}
        else:
            first = archive["positions"][key].get("firstArchived", now)
            archive["positions"][key] = {**r, "portfolioId": pid, "source": src, "firstArchived": first}
    return added


def save_archive(archive):
    os.makedirs(os.path.dirname(ARCHIVE_PATH), exist_ok=True)
    archive["positions"] = dict(sorted(archive["positions"].items(), key=lambda kv: kv[1].get("closed") or kv[1].get("updateTime") or 0))
    tmp = ARCHIVE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(archive, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, ARCHIVE_PATH)


def build(trades_raw):
    trades = []
    for t in trades_raw:
        o = int(t["opened"])
        partial = t.get("closed") in (None, "")
        # 部分平倉（仍持倉中）：closed 為空，以最後一次平倉更新時間歸月，盈虧為「目前已實現部分」
        c = int(t["updateTime"]) if partial else int(t["closed"])
        trades.append({
            "partial": partial,
            "key": t["_key"],
            "src": t["_src"],
            "symbol": t["symbol"],
            "side": t.get("side"),
            "opened": o,
            "closed": c,
            "holdMin": round((c - o) / 60000, 1),
            "avgCost": f(t.get("avgCost")),
            "avgClose": f(t.get("avgClosePrice")),
            "maxQty": f(t.get("maxOpenInterest")),
            "margin": round(f(t.get("avgCost")) * f(t.get("maxOpenInterest")) / (f(t.get("leverage"), 1) or 1), 4),
            "pnl": round(f(t.get("closingPnl")), 4),
            "leverage": t.get("leverage"),
            "roi": round(f(t.get("roi")) * 100, 2),
            "month": ts8(c).strftime("%Y-%m"),
            "day": ts8(c).strftime("%Y-%m-%d"),
        })
    trades.sort(key=lambda x: x["closed"], reverse=True)

    months = {}
    for t in trades:
        months.setdefault(t["month"], []).append(t)
    monthly = []
    for m in sorted(months):
        ts = months[m]
        days, syms = {}, {}
        for t in ts:
            days[t["day"]] = round(days.get(t["day"], 0) + t["pnl"], 4)
            syms[t["symbol"]] = round(syms.get(t["symbol"], 0) + t["pnl"], 4)
        monthly.append({"month": m, **bucket(ts), "daily": sorted(days.items()), "symbols": sorted(syms.items(), key=lambda x: -x[1])})

    sym = {}
    for t in trades:
        sym.setdefault(t["symbol"], []).append(t)
    symbols = sorted(({"symbol": s, **bucket(v)} for s, v in sym.items()), key=lambda x: -x["pnl"])

    sides = {s: bucket([t for t in trades if t["side"] == s]) for s in ("Long", "Short")}

    hold_dist = []
    lo = 0
    for label, hi in HOLD_BINS:
        sel = [t for t in trades if not t["partial"] and lo <= t["holdMin"] < hi]
        hold_dist.append({"label": label, "count": len(sel), "pnl": round(sum(t["pnl"] for t in sel), 4)})
        lo = hi

    summary = bucket(trades)
    summary["maxLossTrade"] = min(trades, key=lambda x: x["pnl"])["key"] if trades else None
    summary["firstOpen"] = min(t["opened"] for t in trades)
    summary["lastClose"] = max(t["closed"] for t in trades)
    return trades, monthly, symbols, sides, hold_dist, summary


def main():
    try:
        det = detail(PID)
        perf = performance(PID)
        chart = charts(PID)
        raw, total = position_history(PID)
        if not raw:
            raise FetchError("position-history returned no closed positions")
        opens = open_positions(PID) if det.get("positionShow") else []
        hist_rows, hist_total = position_history(PID, history=True)
    except FetchError as e:
        print(f"[fetch_data] ABORT: {e}", file=sys.stderr)
        sys.exit(1)

    archive = load_archive()
    added = merge_archive(archive, PID, "history", det.get("nickname"), det.get("closeLeadCount"), hist_rows)
    print(f"[fetch_data] history ({PID}): api={len(hist_rows)} new={added}")
    # 目前專案的平倉明細同樣永久歸檔（幣安約 120 天後不再回傳；merge-only，只增不刪）
    added_c = merge_archive(archive, PID, "current", det.get("nickname"), det.get("closeLeadCount"), raw)
    print(f"[fetch_data] current ({PID}): api={len(raw)} new={added_c}")
    private = None
    try:  # 關聯私域專案：僅取摘要（失敗不影響主流程）
        pd = detail(PRIVATE_PID)
        pp = {tr: request(f"{BASE}/public/future/copy-trade/lead-portfolio/performance?portfolioId={PRIVATE_PID}&timeRange={tr}") or {}
              for tr in ("7D", "30D", "90D", "180D", "365D")}
        private = {"id": PRIVATE_PID, "detail": pd, "performance": pp}
    except FetchError as e:
        print(f"[fetch_data] private portfolio skipped: {e}", file=sys.stderr)
    accounts = {
        "current": {"portfolioId": PID, "nickname": det.get("nickname"), "closeLeadCount": det.get("closeLeadCount"), "apiCount": len(raw)},
        "history": {"portfolioId": PID, "nickname": det.get("nickname"), "closeLeadCount": det.get("closeLeadCount"), "apiCount": len(hist_rows),
                    "firstClose": min((r["closed"] for r in archive["positions"].values() if r["source"] == "history" and r.get("closed")), default=None),
                    "lastClose": max((r["closed"] for r in archive["positions"].values() if r["source"] == "history" and r.get("closed")), default=None)},
    }

    def src_of(r, source):
        if source == "history":
            return "history"
        return "partial" if r.get("closed") in (None, "") else "current"

    merged = {}
    for r in archive["positions"].values():
        k = f"{r['portfolioId']}:{r['positionId']}"
        merged[k] = {**r, "_key": k, "_src": src_of(r, r["source"])}
    for r in raw:  # live current-portfolio rows win over any archived copy
        k = f"{PID}:{r['positionId']}"
        merged[k] = {**r, "_key": k, "_src": src_of(r, "current")}

    all_trades = None
    datasets = {}
    for name, srcs in DATASETS.items():
        trades, monthly, symbols, sides, hold_dist, summary = build([r for r in merged.values() if r["_src"] in srcs])
        if name == "all":
            all_trades = trades
        datasets[name] = {"sources": srcs, "summary": summary, "monthly": monthly, "symbols": symbols,
                          "sides": sides, "holdDist": hold_dist}
    datasets["current"]["summary"]["apiTotal"] = total
    datasets["all"]["summary"]["apiTotal"] = total
    archive_counts = {}
    for r in archive["positions"].values():
        archive_counts[r["source"]] = archive_counts.get(r["source"], 0) + 1

    now = datetime.now(TZ)
    data = {
        "generatedAt": int(now.timestamp() * 1000),
        "generatedAtText": now.strftime("%Y/%m/%d %H:%M"),
        "timezone": "UTC+8",
        "lead": {"id": PID, "detail": det, "performance": perf, "charts": chart},
        "privateLead": private,
        "positionShow": det.get("positionShow"),  # False = 帶單員隱藏即時持倉（公開 API 讀不到）
        "openPositions": opens,
        "sourceLabels": SOURCE_LABELS,
        "accounts": accounts,
        "archiveCounts": archive_counts,
        "defaultDataset": "all",
        "datasets": datasets,
        "trades": all_trades,
    }
    save_archive(archive)
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    for name, content in (("data.json", js), ("data.js", f"window.ZHINENG_DATA = {js};\n")):
        path = os.path.join(ROOT, name)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(content)
        os.replace(tmp, path)
    for name, d in datasets.items():
        sm = d["summary"]
        print(f"[fetch_data] {name}: trades={sm['count']} win={sm['wins']}/{sm['count']} ({sm['winRate']}%) "
              f"pnl={sm['pnl']:.2f} maxLoss={sm['maxLoss']:.2f} "
              f"range={ts8(sm['firstOpen']):%Y-%m-%d}~{ts8(sm['lastClose']):%Y-%m-%d}")
    print(f"[fetch_data] OK current api total={total} open={len(opens)} archive={archive_counts}")


if __name__ == "__main__":
    main()
