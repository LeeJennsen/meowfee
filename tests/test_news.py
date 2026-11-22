"""News feed parsing and caching (no network: a sample RSS file)."""

import asyncio

import pytest

from meowfee.core.errors import BadRequest
from meowfee.services import news

RSS = """<?xml version="1.0"?><rss><channel>
<item><title>Big storm hits coast - The Star</title><link>https://news.google.com/rss/articles/abc</link>
<pubDate>Wed, 18 Nov 2026 07:00:00 GMT</pubDate>
<description>&lt;a href="x"&gt;Big storm hits coast&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font&gt;The Star&lt;/font&gt;</description>
<source url="https://thestar.com.my">The Star</source></item>
<item><title>Rates - held - Reuters</title><link>javascript:alert(1)</link></item>
<item><title>Markets rise - or fall - Bernama</title><link>https://news.google.com/rss/articles/def</link>
<description>&lt;b&gt;Analysts&lt;/b&gt; expect more</description></item>
</channel></rss>"""


def test_parse():
    items = news.parse_rss(RSS)
    assert len(items) == 2  # the javascript: link is dropped
    a, b = items
    assert a["title"] == "Big storm hits coast" and a["source"] == "The Star"
    assert a["published"].startswith("2026-11-18T07:00:00")
    assert a["summary"] == ""  # only repeated the headline
    assert b["title"] == "Markets rise - or fall" and b["source"] == "Bernama"
    assert b["summary"] == "Analysts expect more"


def test_urls():
    assert "gl=MY" in news.build_url("MY", "ms") and "ceid=MY%3Ams" in news.build_url("MY", "ms")
    assert "ceid=MY%3Azh-Hans" in news.build_url("MY", "zh") and "hl=zh-CN" in news.build_url("MY", "zh")
    w = news.build_url("WORLD", "zh", "SPORTS")
    assert "topic/SPORTS" in w and "gl=US" in w and "hl=en" in w
    assert "search?q=a+b" in news.build_url("MY", "en", q="a b")


def test_cache_and_stale(monkeypatch):
    news._cache.clear()
    calls = []
    monkeypatch.setattr(news, "_fetch", lambda url: calls.append(url) or RSS)
    assert len(asyncio.run(news.news("my"))["items"]) == 2
    asyncio.run(news.news("MY"))
    assert len(calls) == 1  # second call from the cache
    # expire the entry, then fail: the last good copy is served
    k = next(iter(news._cache))
    news._cache[k] = (0, news._cache[k][1])

    def boom(url):
        raise OSError

    monkeypatch.setattr(news, "_fetch", boom)
    r = asyncio.run(news.news("MY"))
    assert r["stale"] and len(r["items"]) == 2
    r = asyncio.run(news.news("SG"))  # nothing cached: a clear error
    assert r["items"] == [] and r["error"]


def test_validation():
    for kw in ({"region": "MYS"}, {"lang": "fr"}, {"topic": "GOSSIP"}, {"q": "x" * 101}):
        with pytest.raises(BadRequest):
            asyncio.run(news.news(**kw))


def test_never_fetches_other_hosts():
    with pytest.raises(ValueError):
        news._fetch("https://example.com/rss")


EMPTY = """<?xml version="1.0"?><rss><channel></channel></rss>"""


def test_refresh_asks_again_but_not_more_than_once_a_minute(monkeypatch):
    news._cache.clear()
    calls = []
    monkeypatch.setattr(news, "_fetch", lambda url: calls.append(url) or RSS)
    asyncio.run(news.news("MY"))
    asyncio.run(news.news("MY", fresh=True))
    assert len(calls) == 1  # just fetched: Refresh doesn't hammer Google
    k = next(iter(news._cache))
    news._cache[k] = (news._cache[k][0] - 120, news._cache[k][1])  # two minutes old
    r = asyncio.run(news.news("MY", fresh=True))
    assert (
        len(calls) == 2 and r["fetched"]
    )  # Refresh brings new stories (the plain view would still use the copy)


def test_empty_topic_in_a_language_falls_back_to_english(monkeypatch):
    news._cache.clear()
    monkeypatch.setattr(news, "_fetch", lambda url: EMPTY if "hl=ms" in url else RSS)
    r = asyncio.run(news.news("MY", "ms", "TECHNOLOGY"))
    assert len(r["items"]) == 2 and r["lang"] == "en"


def test_local_without_a_national_section_shows_top_stories(monkeypatch):
    news._cache.clear()
    monkeypatch.setattr(news, "_fetch", lambda url: EMPTY if "topic/NATION" in url else RSS)
    r = asyncio.run(news.news("KE", "en", "NATION"))
    assert len(r["items"]) == 2 and r["topic"] == ""


def test_editions_language_and_countries_without_one():
    # Your language where the country has it, else English, else its own language.
    assert "ceid=MY%3Ams" in news.build_url("MY", "ms") and "ceid=IN%3Aen" in news.build_url("IN", "zh")
    assert "ceid=FR%3Afr" in news.build_url("FR", "en")  # France's edition is French only
    assert "ceid=SG%3Azh-Hans" in news.build_url("SG", "zh")
    # No edition (asking would silently give the US feed): a search for stories about it.
    u = news.build_url("AL", "en", "BUSINESS", place="Albania")
    assert "/search?q=Albania+business" in u and "gl=US" in u
    assert "/search?q=Brunei&" in news.build_url("BN", "en", place="Brunei")


def test_country_without_an_edition_says_so(monkeypatch):
    news._cache.clear()
    seen = []
    monkeypatch.setattr(news, "_fetch", lambda url: seen.append(url) or RSS)
    r = asyncio.run(news.news("AL", "en", place="Albania<script>"))
    assert r["about"] == "Albania script" and "q=Albania+script" in seen[0]  # only a name goes in the query
    r = asyncio.run(news.news("FR", "en"))
    assert r["about"] is None and r["lang"] == "fr"


def test_newest_first():
    rss = """<?xml version="1.0"?><rss><channel>
<item><title>Old - A</title><link>https://news.google.com/rss/articles/1</link><pubDate>Mon, 16 Nov 2026 07:00:00 GMT</pubDate></item>
<item><title>Undated - B</title><link>https://news.google.com/rss/articles/2</link></item>
<item><title>New - C</title><link>https://news.google.com/rss/articles/3</link><pubDate>Fri, 20 Nov 2026 07:00:00 GMT</pubDate></item>
</channel></rss>"""
    assert [x["title"] for x in news.parse_rss(rss)] == ["New", "Old", "Undated"]
