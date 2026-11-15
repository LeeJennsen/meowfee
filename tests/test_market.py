"""Live market data, live exchange rates, rule updates and price alerts,
all against fake responses (no network)."""

import asyncio
import json
import time

import pytest

from kopimew.services import alerts, fx, market, rules_feed

from .conftest import H

BASE = "https://example.test"


def fake_yahoo(prices: dict[str, tuple[float, float]], calls: list[str] | None = None, fail: bool = False):
    """prices: symbol -> (last, previous close)."""

    def fetch(url: str):
        if calls is not None:
            calls.append(url)
        if fail:
            raise OSError("offline")
        if "/spark?" in url:
            syms = (
                url.split("symbols=")[1]
                .split("&")[0]
                .replace("%2C", ",")
                .replace("%3D", "=")
                .replace("%5E", "^")
                .split(",")
            )
            now = int(time.time())
            return {s: {"symbol": s, "timestamp": [now - 600, now - 300, now], "close": [p[1], None, p[0]], "previousClose": p[1]}
                    for s, p in prices.items() if s in syms}  # fmt: skip
        if "/chart/" in url:
            sym = url.split("/chart/")[1].split("?")[0].replace("%3D", "=").replace("%5E", "^")
            if sym not in prices:
                raise OSError("404")
            now = int(time.time())
            return {"chart": {"result": [{
                "meta": {"symbol": sym, "longName": f"{sym} Corp", "shortName": sym, "currency": "MYR", "fullExchangeName": "KL",
                         "instrumentType": "EQUITY", "chartPreviousClose": prices[sym][1],
                         "currentTradingPeriod": {"regular": {"start": now - 3600, "end": now + 3600}}},
                "timestamp": [now - 86400, now], "indicators": {"quote": [{"close": [prices[sym][1], prices[sym][0]]}]}}]}}  # fmt: skip
        if "/search?" in url:
            return {"quotes": [{"symbol": "1155.KL", "longname": "Malayan Banking Berhad", "exchDisp": "Kuala Lumpur", "typeDisp": "Equity"},
                               {"symbol": "bad symbol!", "longname": "x"}]}  # fmt: skip
        raise AssertionError(url)

    return fetch


@pytest.fixture(autouse=True)
def _fresh():
    market.reset()
    fx._live.clear()
    fx._cache.clear()
    rules_feed._cache.clear()
    yield


def run(coro):
    return asyncio.run(coro)


def test_quotes_change_names_and_cache():
    calls: list[str] = []
    f = fake_yahoo({"1155.KL": (9.93, 9.91), "BTC-USD": (69000, 70000)}, calls)
    q = run(market.quotes(BASE, ["1155.kl", "BTC-USD"], fetch=f))
    m = q["1155.KL"]
    assert (
        m["price"] == 9.93
        and m["prev_close"] == 9.91
        and m["name"] == "1155.KL Corp"
        and m["currency"] == "MYR"
    )
    assert (
        m["change"] == pytest.approx(0.02)
        and m["change_pct"] == pytest.approx(0.202, abs=0.001)
        and m["open"] is True
    )
    assert q["BTC-USD"]["change_pct"] < 0 and m["spark"] == [9.91, 9.93]
    n = len(calls)
    run(market.quotes(BASE, ["1155.KL"], fetch=f))
    assert len(calls) == n  # served from the one-minute cache


def test_quotes_keep_last_price_when_offline():
    run(market.quotes(BASE, ["1155.KL"], fetch=fake_yahoo({"1155.KL": (9.93, 9.91)})))
    market._quotes["1155.KL"] = (0, market._quotes["1155.KL"][1])  # expire it
    q = run(market.quotes(BASE, ["1155.KL"], fetch=fake_yahoo({}, fail=True)))
    assert q["1155.KL"]["price"] == 9.93 and q["1155.KL"]["stale"] is True


def test_bad_symbols_are_refused_and_unknown_ones_say_so():
    with pytest.raises(market.MarketError):
        market.clean(["1155.KL; rm -rf"])
    with pytest.raises(market.MarketError):
        market.clean([f"S{i}" for i in range(61)])
    q = run(market.quotes(BASE, ["NOPE"], fetch=fake_yahoo({})))
    assert q["NOPE"]["price"] is None and q["NOPE"]["unknown"] is True


def test_chart_and_search():
    f = fake_yahoo({"1155.KL": (9.93, 9.5)})
    c = run(market.chart(BASE, "1155.KL", "1y", fetch=f))
    assert [p[1] for p in c["points"]] == [9.5, 9.93] and c["high"] == 9.93 and c["low"] == 9.5
    with pytest.raises(market.MarketError):
        run(market.chart(BASE, "1155.KL", "2w", fetch=f))
    found = run(market.search(BASE, "maybank", fetch=f))
    assert [x["symbol"] for x in found] == ["1155.KL"]  # junk symbols dropped


def test_live_exchange_rates_override_ecb_within_reason():
    def ecb(url, base):
        return {"base": base, "date": "2026-11-12", "rates": {"USD": 0.245, "SGD": 0.3165, "IDR": 3900.0}}

    live = fake_yahoo({"MYRUSD=X": (0.2449, 0.2445), "MYRSGD=X": (0.5, 0.5), "MYRVND=X": (6200.0, 6190.0)})
    r = run(fx.rates("https://ecb.test", "MYR", ecb, live=True, market_url=BASE, market_fetch=live))
    assert r["rates"]["USD"] == 0.2449  # live
    assert r["rates"]["SGD"] == 0.3165  # live value 58% off the ECB's: ignored as bad data
    assert r["rates"]["IDR"] == 3900.0  # no live quote: ECB
    assert r["rates"]["VND"] == 6200.0  # not published by the ECB: live only
    assert r["rates"]["MYR"] == 1.0 and r["live"] == 2 and "live" in r["source"]
    off = run(fx.rates("https://ecb.test", "MYR", ecb, live=False))
    assert off["rates"]["USD"] == 0.245


def test_rules_feed_validates_and_describes_changes():
    feed = {"version": 3, "updated": "2026-11-20", "title": "Budget gazetted", "changes": [
        {"country": "MY", "year": "YA2026", "note": "Lifestyle relief raised", "set": {"reliefs": {"lifestyle": {"cap": 3000}}}},
        {"country": "MY", "year": "YA2026", "set": {"epf": {"employee": 11}}},  # a rate given as 11 instead of 0.11
        {"country": "MY", "year": "YA2099", "set": {}},
        {"country": "SG", "year": "2026", "set": {"made_up_key": 5}},  # unknown keys never reach the maths: no change
    ]}  # fmt: skip
    out = rules_feed.check(feed)
    assert out["version"] == 3 and len(out["changes"]) == 1
    ch = out["changes"][0]
    assert ch["diff"] == [{"path": "reliefs.lifestyle.cap", "from": 2500, "to": 3000.0}]
    assert out["sets"] == {"MY": {"YA2026": {"reliefs": {"lifestyle": {"cap": 3000}}}}}
    assert (
        len(out["problems"]) == 2
        and any("rate" in p for p in out["problems"])
        and any("YA2099" in p for p in out["problems"])
    )
    with pytest.raises(ValueError):
        rules_feed.check({"version": "two"})


def test_rules_feed_remote_then_offline_keeps_last(tmp_path):
    feed = {"version": 2, "changes": [{"country": "SG", "year": "2026", "set": {"relief_cap": 90000}}]}
    got = run(rules_feed.latest("https://rules.test/feed.json", "tok", fetch=lambda u, t: feed))
    assert (
        got["version"] == 2
        and got["source"] == "your rules file"
        and got["changes"][0]["diff"][0]["to"] == 90000.0
    )
    rules_feed._cache["https://rules.test/feed.json"] = (0, got)  # expire

    def down(u, t):
        raise OSError("offline")

    again = run(rules_feed.latest("https://rules.test/feed.json", None, fetch=down))
    assert again["version"] == 2 and again["error"]


def test_endpoints(pair):
    a, b = pair
    assert a.get("/api/market/quotes?s=1155.KL").json() == {"quotes": {}, "on": False}  # off in tests
    assert a.get("/api/market/quotes?s=bad%20one").status_code == 400
    assert a.get("/api/finance/rules-feed").json()["source"] == "built into KopiMew"
    w = a.post("/api/items/watch", json={"symbols": ["1155.KL", "USDMYR=X"], "private": True,
                                          "alerts": [{"symbol": "1155.KL", "op": "above", "price": 10}]}, headers=H)  # fmt: skip
    assert w.status_code == 200, w.text
    bad = a.post("/api/items/watch", json={"symbols": ["no spaces allowed"]}, headers=H)
    assert bad.status_code == 400
    assert b.get("/api/items/watch").json() == []  # a private watchlist stays yours


def test_alerts_fire_once(client, pair):
    a, _ = pair
    w = a.post("/api/items/watch", json={"symbols": ["1155.KL"], "names": {"1155.KL": "Maybank"}, "private": True, "alerts": [
        {"symbol": "1155.KL", "op": "above", "price": 9.9}, {"symbol": "1155.KL", "op": "below", "price": 9.0}]}, headers=H).json()  # fmt: skip
    app = client.app
    st = app.state
    from kopimew.services.context import Ctx

    async def go():
        async with st.db.session() as s:
            ctx = Ctx(
                db=s,
                hub=st.hub,
                settings=st.settings.model_copy(update={"market_url": BASE}),
                storage=st.storage,
                limiter=st.limiter,
            )
            return await alerts.check(ctx, fetch=fake_yahoo({"1155.KL": (9.93, 9.91)}))

    assert client.portal.call(go) == 1
    saved = next(x for x in a.get("/api/items/watch").json() if x["id"] == w["id"])
    assert [x.get("fired", False) for x in saved["alerts"]] == [True, False] and saved["alerts"][0][
        "fired_price"
    ] == 9.93
    assert client.portal.call(go) == 0  # once only
    assert json.dumps(saved)  # still valid JSON shape for the app
