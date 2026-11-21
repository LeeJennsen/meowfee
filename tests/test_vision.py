"""Photo analysis with Claude (mocked): meal calories, a pet from a photo, limits and errors."""

import base64
import io

import pytest

from meowfee.services import vision

from .conftest import H, user


def jpeg(w=2400, h=1800):
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (w, h), (200, 120, 60)).save(out, "JPEG")
    return out.getvalue()


@pytest.fixture
def on(client, monkeypatch):
    monkeypatch.setattr(client.app.state.settings, "anthropic_api_key", "sk-test-not-real")
    sent = []

    def fake_post(key, payload, beta):
        sent.append((key, payload, beta))
        schema = payload["output_config"]["format"]["schema"]
        if "is_food" in schema["properties"]:
            text = (
                '{"is_food": true, "confidence": "medium", "notes": "Oil is hard to see",'
                ' "items": [{"name": "Nasi lemak", "portion": "1 plate", "grams": 350, "kcal": 640,'
                ' "protein": 18, "carbs": 80, "fat": 27, "fibre": 4, "sugar": 6, "sodium_mg": 900},'
                ' {"name": "Teh tarik", "portion": "1 glass", "grams": 250, "kcal": 140, "protein": 3,'
                ' "carbs": 24, "fat": 4, "fibre": 0, "sugar": 22, "sodium_mg": 60}]}'
            )
        else:
            text = (
                '{"is_animal": true, "species": "cat", "breed": "Ginger tabby", "pattern": "tabby",'
                ' "colours": ["#C8823A", "#7a4a1e", "nope"], "eye": "#5fa04e", "markings": "Striped"}'
            )
        return 200, {"stop_reason": "end_turn", "content": [{"type": "text", "text": text}]}

    monkeypatch.setattr(vision, "_post", fake_post)
    return sent


def test_off_without_a_key():
    c = user("veg")
    assert c.get("/api/vision").json() == {"enabled": False}
    r = c.post("/api/food/photo", content=jpeg(), headers={**H, "content-type": "image/jpeg"})
    assert r.status_code == 409 and "set up" in r.json()["detail"]


def test_meal_estimate(on):
    c = user("veg")
    assert c.get("/api/vision").json() == {"enabled": True}
    r = c.post("/api/food/photo", content=jpeg(), headers={**H, "content-type": "image/jpeg"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert [i["name"] for i in d["items"]] == ["Nasi lemak", "Teh tarik"]
    assert d["total"]["kcal"] == 780 and d["total"]["sodium_mg"] == 960 and d["confidence"] == "medium"
    key, payload, _beta = on[-1]
    assert key == "sk-test-not-real" and payload["model"] == "claude-opus-5-5"
    img = payload["messages"][0]["content"][0]
    assert img["type"] == "image" and img["source"]["media_type"] == "image/jpeg"
    from PIL import Image

    small = Image.open(io.BytesIO(base64.b64decode(img["source"]["data"])))
    assert max(small.size) <= vision.MAX_SIDE  # downscaled before it leaves


def test_pet_suggestion(on):
    c = user("veg")
    r = c.post("/api/pet/photo", content=jpeg(400, 300), headers={**H, "content-type": "image/jpeg"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["species"] == "cat" and d["pattern"] == "tabby"
    assert d["colours"] == ["#c8823a", "#7a4a1e"] and d["eye"] == "#5fa04e"


def test_bad_files_and_limits(on, monkeypatch):
    c = user("veg")
    r = c.post("/api/food/photo", content=b"not a picture", headers={**H, "content-type": "image/jpeg"})
    assert r.status_code == 415
    big = b"\xff\xd8" + b"0" * (vision.MAX_BYTES + 10)
    assert (
        c.post("/api/food/photo", content=big, headers={**H, "content-type": "image/jpeg"}).status_code == 413
    )
    monkeypatch.setattr(vision, "PER_HOUR", 2)
    small = jpeg(200, 200)
    codes = [
        c.post("/api/food/photo", content=small, headers={**H, "content-type": "image/jpeg"}).status_code
        for _ in range(3)
    ]
    assert codes == [200, 200, 429]


def test_api_errors_are_explained(on, monkeypatch):
    c = user("veg")
    for code, want in ((401, 503), (429, 429), (529, 503)):
        monkeypatch.setattr(vision, "_post", lambda *a, code=code: (code, {"error": {"type": "x"}}))
        r = c.post("/api/food/photo", content=jpeg(200, 200), headers={**H, "content-type": "image/jpeg"})
        assert r.status_code == want
        assert "sk-test" not in r.text
    monkeypatch.setattr(vision, "_post", lambda *a: (200, {"stop_reason": "refusal", "content": []}))
    r = c.post("/api/food/photo", content=jpeg(200, 200), headers={**H, "content-type": "image/jpeg"})
    assert r.status_code == 400
