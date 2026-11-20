"""Fun facts and Education: the Wikipedia and Open Trivia sources (faked here), and the
private item kinds for voice memos and flashcards."""

from meowfee.services import learn

from .conftest import H


def fake_fetch(url):
    if "onthisday" in url:
        return {
            "selected": [{"year": 1969, "text": "Something happened.", "pages": [{"title": "X", "extract": "About X."}]}],
            "events": [], "births": [{"year": 1990, "text": "Someone was born.", "pages": []}],
            "deaths": [], "holidays": [],
        }  # fmt: skip
    if "random/summary" in url:
        return {
            "type": "standard",
            "title": "Tardigrade",
            "extract": "Tardigrades are tiny water-dwelling animals that can survive extreme conditions." * 2,
            "thumbnail": {"source": "https://evil.example/x.png"},
            "content_urls": {"desktop": {"page": "https://en.wikipedia.org/wiki/Tardigrade"}},
        }
    if "opentdb.com" in url:
        return {
            "response_code": 0,
            "results": [
                {
                    "category": "Animals",
                    "difficulty": "easy",
                    "question": "Which%20is%20a%20cat%3F",
                    "correct_answer": "Tiger",
                    "incorrect_answers": ["Dog", "Cow", "Owl"],
                }
            ]
            * 50,
        }
    raise AssertionError(url)


def test_learn_sources(pair, monkeypatch):
    a, _ = pair
    monkeypatch.setattr(learn, "_fetch_json", fake_fetch)
    learn._cache.clear()
    learn._pools.clear()
    monkeypatch.setattr(learn, "_last_call", 0.0)
    r = a.get("/api/learn/onthisday", params={"month": 11, "day": 20}).json()
    assert r["selected"][0]["year"] == 1969 and r["births"][0]["text"] == "Someone was born."
    assert a.get("/api/learn/onthisday", params={"month": 13, "day": 1}).status_code == 400
    d = a.get("/api/learn/discover", params={"n": 2}).json()["items"]
    assert d[0]["title"] == "Tardigrade" and d[0]["image"] is None  # only Wikimedia images
    q = a.get("/api/learn/quiz", params={"category": 27, "amount": 5}).json()
    assert len(q["items"]) == 5 and q["items"][0]["question"] == "Which is a cat?"
    assert "Tiger" in q["items"][0]["answers"] and q["items"][0]["correct"] == "Tiger"
    assert a.get("/api/learn/quiz", params={"category": 999}).status_code == 400


def test_recordings_and_flashcards_are_private(pair):
    a, b = pair
    f = "0" * 32 + ".weba"
    r = a.post(
        "/api/items/recording",
        json={"file": f, "duration": 3.2, "peaks": [10, 50], "title": "idea"},
        headers=H,
    )
    assert r.status_code == 200, r.text
    assert r.json()["private"] is True
    assert a.post("/api/items/recording", json={"file": "../etc/passwd"}, headers=H).status_code in (400, 422)
    c = a.post(
        "/api/items/flashcard", json={"deck": "Malay", "front": "Kucing", "back": "Cat"}, headers=H
    ).json()
    assert c["private"] is True
    assert b.get("/api/items/recording").json() == [] and b.get("/api/items/flashcard").json() == []
    assert len(a.get("/api/items/flashcard").json()) == 1


def test_family_tree_relatives(pair):
    a, b = pair
    me = a.post(
        "/api/items/relative",
        json={"name": "Ana", "me": True, "gender": "f", "born": "1995-03-02"},
        headers=H,
    ).json()
    mum = a.post("/api/items/relative", json={"name": "Mum", "gender": "f", "born": "1968"}, headers=H).json()
    r = a.patch(f"/api/items/relative/{me['id']}", json={"parents": [mum["id"]]}, headers=H)
    assert r.status_code == 200, r.text
    assert a.post("/api/items/relative", json={"name": "X", "born": "65"}, headers=H).status_code in (
        400,
        422,
    )
    assert a.post("/api/items/relative", json={"name": "X", "parents": [1, 2, 3]}, headers=H).status_code in (
        400,
        422,
    )
    assert a.post(
        "/api/items/relative", json={"name": "X", "photo": "../../x.jpg"}, headers=H
    ).status_code in (400, 422)
    # shared with the partner, like other plans
    names = {p["name"] for p in b.get("/api/items/relative").json()}
    assert names == {"Ana", "Mum"}
