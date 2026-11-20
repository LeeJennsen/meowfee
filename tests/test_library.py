"""Entertainment: searches and items from the Internet Archive and radio stations (faked)."""

import json

from meowfee.services import library

from .conftest import H  # noqa: F401  (pair fixture signs in)

BOOK = """Header junk
*** START OF THE PROJECT GUTENBERG EBOOK PRIDE ***
Pride and Prejudice

Chapter 1

It is a truth universally acknowledged.
*** END OF THE PROJECT GUTENBERG EBOOK PRIDE ***
licence text"""


def fake_get(url, limit):
    if "advancedsearch.php" in url:
        assert "collection%3Agutenberg" in url and "mediatype%3Atexts" in url
        # search words become plain words, never query syntax
        assert "OR+1%3D1" not in url and "%2A" not in url
        docs = [{"identifier": "pride01", "title": "Pride and Prejudice", "creator": "Austen, Jane, 1775-1817", "downloads": 9},
                {"identifier": "bad id with spaces", "title": "x"}]  # fmt: skip
        return json.dumps({"response": {"numFound": 2, "docs": docs}}).encode()
    if url.endswith("/metadata/pride01"):
        files = [
            {"name": "pride_djvu.txt", "format": "DjVuTXT", "size": "999999"},
            {"name": "pride.txt", "format": "Text", "size": "500"},
        ]
        return json.dumps({"metadata": {"mediatype": "texts", "title": "Pride and Prejudice", "description": "<b>A</b> novel"}, "files": files}).encode()  # fmt: skip
    if url.endswith("/metadata/album01"):
        files = [
            {"name": "02_song_64kb.mp3", "source": "derivative", "size": "10", "track": "2", "title": "Two"},
            {"name": "02_song_128kb.mp3", "source": "derivative", "size": "20", "track": "2"},
            {"name": "01_intro.mp3", "source": "original", "size": "5", "track": "1/2", "length": "1:05"},
            {"name": "cover.jpg", "source": "original"},
        ]
        return json.dumps({"metadata": {"mediatype": "audio", "title": "Album"}, "files": files}).encode()
    if url.endswith("/download/pride01/pride.txt"):
        return BOOK.encode()
    if "radio-browser" in url:
        rows = [
            {"stationuuid": "1", "name": "Good FM", "url_resolved": "https://good.example/stream", "codec": "MP3", "countrycode": "MY"},
            {"stationuuid": "2", "name": "Plain http", "url_resolved": "http://x.example/s", "codec": "MP3"},
            {"stationuuid": "3", "name": "HLS", "url_resolved": "https://x.example/a.m3u8", "codec": "AAC"},
        ]  # fmt: skip
        return json.dumps(rows).encode()
    raise AssertionError(url)


def test_library(pair, monkeypatch):
    a, _ = pair
    monkeypatch.setattr(library, "_get", fake_get)
    library._cache.clear()
    library._texts.clear()
    r = a.get("/api/library/search", params={"shelf": "books", "q": 'pride" OR 1=1 *'}).json()
    assert [i["id"] for i in r["items"]] == ["pride01"] and r["items"][0]["creator"] == "Austen, Jane"
    assert a.get("/api/library/search", params={"shelf": "nope"}).status_code == 400
    it = a.get("/api/library/item/pride01").json()
    assert it["kind"] == "texts" and it["text"] == "pride.txt" and it["description"] == "A novel"
    t = a.get("/api/library/text/pride01").json()["text"]
    assert t.startswith("Pride and Prejudice") and "licence" not in t and "Header" not in t
    al = a.get("/api/library/item/album01").json()
    assert [x["title"] for x in al["tracks"]] == ["01 intro", "Two"]
    assert al["tracks"][1]["url"].endswith("02_song_64kb.mp3") and al["tracks"][0]["length"] == 65
    assert a.get("/api/library/item/..%2Fetc").status_code in (400, 404)
    st = a.get("/api/library/radio", params={"country": "MY"}).json()["items"]
    assert [s["name"] for s in st] == ["Good FM"]
