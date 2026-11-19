"""Profile picture (seen by both partners) and app background (only its owner)."""

from .conftest import H, user
from .test_server import PNG

IMG = {**H, "content-type": "image/png"}


def test_avatar_is_shared_and_replaced(pair):
    a, b = pair
    r = a.post("/api/me/picture/avatar", content=PNG, headers=IMG)
    assert r.status_code == 200, r.text
    url = r.json()["profile"]["avatar"]
    assert url.startswith("/media/")
    assert b.get(url).status_code == 200  # partner sees it
    assert user("outsider9").get(url).status_code == 404  # nobody else
    assert a.get("/api/me").json()["user"]["profile"]["avatar"] == url

    new = a.post("/api/me/picture/avatar", content=PNG, headers=IMG).json()["profile"]["avatar"]
    assert new != url
    assert a.get(url).status_code == 404  # old file removed

    assert "avatar" not in a.delete("/api/me/picture/avatar", headers=H).json()["profile"]
    assert a.get(new).status_code == 404


def test_wallpaper_is_private(pair):
    a, b = pair
    url = a.post("/api/me/picture/wallpaper", content=PNG, headers=IMG).json()["profile"]["wallpaper"]
    assert a.get(url).status_code == 200
    assert b.get(url).status_code == 404  # only its owner


def test_picture_validation(pair):
    a, _ = pair
    assert a.post("/api/me/picture/banner", content=PNG, headers=IMG).status_code == 400
    assert a.post("/api/me/picture/avatar", content=b"nope", headers=IMG).status_code == 415
    assert (
        a.post("/api/me/picture/avatar", content=PNG, headers={"content-type": "image/png"}).status_code
        == 403
    )


def test_switching_away_from_the_photo_keeps_it_and_a_new_one_switches_back(pair):
    a, b = pair
    a.post("/api/me/picture/wallpaper", content=PNG, headers=IMG)
    # Picking a pattern instead: the photo stays saved, just switched off (and private).
    assert a.patch("/api/me", json={"profile": {"wall_off": 1}}, headers=H).status_code == 200
    me = a.get("/api/me").json()["user"]["profile"]
    assert me["wall_off"] == 1 and me["wallpaper"]
    assert "wall_off" not in b.get("/api/me").json()["partner"]["profile"]
    # Uploading a new background photo is the one you want to see.
    assert a.post("/api/me/picture/wallpaper", content=PNG, headers=IMG).json()["profile"]["wall_off"] == 0
