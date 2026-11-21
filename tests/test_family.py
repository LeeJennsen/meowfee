"""Family tree: importing from Word, videos and voice recordings on people, phone numbers,
and linking someone to a friend. Every name here is made up."""

import io
import zipfile
from xml.sax.saxutils import escape

import pytest

from meowfee.services import family_docx as fd

from .conftest import H, user

WEBM = b"\x1aE\xdf\xa3" + b"\x00" * 300
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 300
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
STYLES = (
    f'<?xml version="1.0" encoding="UTF-8"?><w:styles {NS}>'
    + "".join(
        f'<w:style w:type="paragraph" w:styleId="Heading{n}"><w:name w:val="heading {n}"/></w:style>'
        for n in range(1, 6)
    )
    + "</w:styles>"
)


def para(text, style=None, ilvl=None, indent=None):
    ppr = ""
    if style:
        ppr += f'<w:pStyle w:val="{style}"/>'
    if ilvl is not None:
        ppr += f'<w:numPr><w:ilvl w:val="{ilvl}"/><w:numId w:val="1"/></w:numPr>'
    if indent is not None:
        ppr += f'<w:ind w:left="{indent}"/>'
    runs = "<w:r><w:br/></w:r>".join(
        f"<w:r><w:t xml:space='preserve'>{escape(t)}</w:t></w:r>" for t in text.split("\n")
    )
    return f"<w:p>{f'<w:pPr>{ppr}</w:pPr>' if ppr else ''}{runs}</w:p>"


def docx(paras, styles=STYLES, extra=None):
    body = f'<?xml version="1.0" encoding="UTF-8"?><w:document {NS}><w:body>{"".join(paras)}</w:body></w:document>'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", body)
        if styles:
            z.writestr("word/styles.xml", styles)
        for k, v in (extra or {}).items():
            z.writestr(k, v)
    return buf.getvalue()


# A small made-up family: generations come from Heading styles, like the real files.
TREE = [
    para("KWOK FAMILY (郭家)"),
    para("郭大岳"),
    para("Dob: <1905"),
    para("Gender: male"),
    para("Spouse: 苏春花 (c. 1908)"),
    para("Children: 3"),
    para(""),
    para("First – 郭立 Kwok Boon", "Heading1"),
    para("Dob: 1931"),
    para("Gender: male"),
    para("Tel: +60 12-345 6789"),
    para("Spouse: Mary Yap (1933-2001) (往生)"),
    para("Children: 2"),
    para("1)郭玲 Kwok Mei", "Heading2"),
    para("Dob: 21/04/1958"),
    para("Gender: female"),
    para("Spouse: Ali Hassan (Divorced), 高强 Ko Kiat 59"),
    para("Children: 1"),
    para("1)Ko Kiki", "Heading3"),
    para("Dob: >2000"),
    para("Gender: female"),
    para("2)郭海 Kwok Hai", "Heading2"),
    para("Dob: 19--"),
    para("Gender: male"),
    para("Second - Penang, Kwok Suet Lan", "Heading1"),
    para("Dob: 1935\nGender: female"),
    para("Hobby: gardening"),
]


def by_name(out):
    return {p["name"]: p for p in out["people"]}


def test_parse_headings_dates_spouses_and_missing_children():
    out = fd.parse_docx(docx(TREE))
    assert out["title"] == "KWOK FAMILY (郭家)"
    p = by_name(out)
    assert set(p) == {
        "郭大岳", "苏春花", "郭立 Kwok Boon", "Mary Yap", "郭玲 Kwok Mei", "Ali Hassan", "高强 Ko Kiat",
        "Ko Kiki", "郭海 Kwok Hai", "Kwok Suet Lan",
    }  # fmt: skip
    root, wife, boon = p["郭大岳"], p["苏春花"], p["郭立 Kwok Boon"]
    assert (root["born"], root["born_approx"], root["gender"], root["gen"]) == ("1905", "<", "m", 0)
    assert (wife["born"], wife["born_approx"], wife["partners"]) == ("1908", "~", [root["key"]])
    assert boon["parents"] == [root["key"], wife["key"]] and boon["gen"] == 1
    assert boon["phone"] == "+60 12-345 6789"
    mary = p["Mary Yap"]
    assert (mary["born"], mary["died"], "Passed away" in mary["note"]) == ("1933", "2001", True)
    mei = p["郭玲 Kwok Mei"]
    assert (mei["born"], mei["gen"], mei["parents"]) == ("1958-04-21", 2, [boon["key"], mary["key"]])
    # two spouses: the divorced one isn't the parent of the child listed under her
    assert len(mei["partners"]) == 2 and "Divorced" in p["Ali Hassan"]["note"]
    assert p["高强 Ko Kiat"]["born"] == "1959"
    kiki = p["Ko Kiki"]
    assert (kiki["born"], kiki["born_approx"], kiki["gen"]) == ("2000", ">", 3)
    assert kiki["parents"] == [mei["key"], p["高强 Ko Kiat"]["key"]]
    assert p["郭海 Kwok Hai"]["born"] == "" and p["郭海 Kwok Hai"]["parents"] == [boon["key"], mary["key"]]
    lan = p["Kwok Suet Lan"]
    assert (lan["place"], lan["born"], lan["gender"], lan["gen"]) == ("Penang", "1935", "f", 1)
    assert "Hobby: gardening" in lan["note"]
    assert out["generations"] == 4
    # "Children: 3" under the eldest but only two listed: the tree is incomplete there
    assert {(i["name"], i["listed"], i["total"]) for i in out["incomplete"]} == {("郭大岳", 2, 3)}


def test_parse_without_headings_uses_the_numbering():
    """The same kind of file typed without styles: "1)" starting again means children."""
    plain = [
        para("WONG FAMILY"),
        para("Wong Ah Kow"), para("Dob: 1920"), para("Children: 2"),
        para("1) Wong Ben"), para("Dob: 1945"), para("Spouse: Yap Ann"), para("Children: 2"),
        para("1) Wong Cal"), para("Dob: 1970"),
        para("2) Wong Dee"), para("Dob: 1972"),
        para("2) Wong Eve"), para("Dob: 1948"),
    ]  # fmt: skip
    p = by_name(fd.parse_docx(docx(plain, styles=None)))
    assert p["Wong Ben"]["parents"] == [p["Wong Ah Kow"]["key"]]
    assert p["Wong Cal"]["parents"] == [p["Wong Ben"]["key"], p["Yap Ann"]["key"]]
    assert p["Wong Dee"]["parents"] == p["Wong Cal"]["parents"]
    # Ben's two children are all he has, so "2)" goes back up a level
    assert p["Wong Eve"]["parents"] == [p["Wong Ah Kow"]["key"]] and p["Wong Eve"]["gen"] == 1


def test_parse_list_levels_and_indents():
    listed = [
        para("Grandpa Joe"), para("Born: 1900"),
        para("Dad Joe", ilvl=0), para("Born: 1930"),
        para("Kid Joe", ilvl=1), para("Born: about 1960"),
    ]  # fmt: skip
    p = by_name(fd.parse_docx(docx(listed)))
    assert p["Kid Joe"]["parents"] == [p["Dad Joe"]["key"]] and p["Kid Joe"]["born_approx"] == "~"
    indented = [
        para("Nana Sue"), para("Dob: 1910"),
        para("Mum Sue", indent=720), para("Dob: 1940"),
        para("Baby Sue", indent=1440), para("Dob: 1970"),
        para("Aunt Sue", indent=720), para("Dob: 1942"),
    ]  # fmt: skip
    p = by_name(fd.parse_docx(docx(indented)))
    assert p["Baby Sue"]["parents"] == [p["Mum Sue"]["key"]]
    assert p["Aunt Sue"]["parents"] == [p["Nana Sue"]["key"]]


@pytest.mark.parametrize(
    ("raw", "want"),
    [
        ("1965", ("1965", "")), ("<1910", ("1910", "<")), ("before 1910", ("1910", "<")), ("c. 1950", ("1950", "~")),
        ("1950s", ("1950", "~")), ("1950?", ("1950", "~")), ("21/4/1965", ("1965-04-21", "")),
        ("4/21/1965", ("1965-04-21", "")), ("1965-04-21", ("1965-04-21", "")), ("April 1965", ("1965-04", "")),
        ("21 April 1965", ("1965-04-21", "")), ("1965年4月21日", ("1965-04-21", "")), ("79", ("1979", "")),
        ("", ("", "")), ("-", ("", "")), ("19--", ("", "")),
    ],
)  # fmt: skip
def test_dates(raw, want):
    assert fd.parse_date(raw) == want


def test_bad_files_get_a_clear_error():
    for bad, words in [
        (b"not a zip", "isn't a Word"),
        (b"PK\x03\x04garbage", "damaged"),
        (docx([]), "empty"),
        (docx([para("Just a note")], extra={}), "No people"),
    ]:
        with pytest.raises(fd.DocxError, match=words):
            fd.parse_docx(bad)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/other.xml", "<x/>")
    with pytest.raises(fd.DocxError, match="document"):
        fd.parse_docx(buf.getvalue())
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", "<w:document><w:body><w:p>")
    with pytest.raises(fd.DocxError, match="damaged"):
        fd.parse_docx(buf.getvalue())
    lol = '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><w:document/>'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", lol)
    with pytest.raises(fd.DocxError, match="safely"):
        fd.parse_docx(buf.getvalue())
    # a zip bomb: a tiny file that unzips to more than we read
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", b"<a>" + b" " * (fd.MAX_XML_BYTES + 10) + b"</a>")
    assert len(buf.getvalue()) < 1024 * 1024
    with pytest.raises(fd.DocxError, match="too large"):
        fd.parse_docx(buf.getvalue())
    with pytest.raises(fd.DocxError, match="up to"):
        fd.parse_docx(b"PK\x03\x04" + b"\x00" * (fd.MAX_DOCX_BYTES + 1))


# ── through the API ─────────────────────────────────────────────────────────
def new_tree(c, name="My family"):
    r = c.post("/api/family/trees", json={"name": name}, headers=H)
    assert r.status_code == 200, r.text
    return f"/api/family/trees/{r.json()['id']}"


def upload(c, t, data):
    return c.post(f"{t}/import", content=data, headers={**H, "content-type": DOCX})


def relatives(c, t):
    return {r["name"]: r for r in c.get(t).json()["people"]}


def add(c, t, **data):
    r = c.post(f"{t}/people", json=data, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def test_import_preview_confirm_and_no_duplicates(pair):
    a, b = pair
    t = new_tree(a)
    # someone already in the tree (same name and birth year) is matched, not added again
    have = add(a, t, name="郭立 Kwok Boon", born="1931", note="Grandpa")
    bad = upload(a, t, b"hello")
    assert bad.status_code == 400 and "Word" in bad.json()["detail"]
    r = upload(a, t, docx(TREE))
    assert r.status_code == 200, r.text
    prev = r.json()
    assert len(prev["people"]) == 10 and prev["generations"] == 4
    assert by_name(prev)["郭立 Kwok Boon"]["exists"] == have["id"]
    assert relatives(a, t).keys() == {"郭立 Kwok Boon"}  # a preview saves nothing

    # leave one person out
    people = [{**p, "skip": p["name"] == "郭海 Kwok Hai"} for p in prev["people"]]
    done = a.post(f"{t}/import/confirm", json={"people": people}, headers=H)
    assert done.status_code == 200, done.text
    assert (done.json()["created"], done.json()["matched"]) == (8, 1)
    rel = relatives(b, t)  # the partner sees the imported tree too
    assert len(rel) == 9 and "郭海 Kwok Hai" not in rel
    boon = rel["郭立 Kwok Boon"]
    assert boon["id"] == have["id"] and boon["note"] == "Grandpa"  # kept, and filled in
    assert boon["phone"] == "+60 12-345 6789" and boon["kids_total"] == 2
    assert sorted(boon["parents"]) == sorted([rel["郭大岳"]["id"], rel["苏春花"]["id"]])
    assert rel["Mary Yap"]["id"] in boon["partners"] and boon["id"] in rel["Mary Yap"]["partners"]
    assert rel["郭大岳"]["born_approx"] == "<" and rel["Ko Kiki"]["born_approx"] == ">"

    # importing the same file again adds nobody
    again = upload(a, t, docx(TREE)).json()
    assert all(p["exists"] for p in again["people"] if p["name"] != "郭海 Kwok Hai")
    done = a.post(f"{t}/import/confirm", json={"people": again["people"]}, headers=H).json()
    assert (done["created"], done["matched"]) == (1, 9)
    assert len(relatives(a, t)) == 10

    # links to keys that aren't there, or bad fields, are refused or ignored safely
    r = a.post(f"{t}/import/confirm", json={"people": [{"key": "x", "name": "Z", "born": "soon"}]}, headers=H)
    assert r.status_code == 400
    r = a.post(f"{t}/import/confirm", json={"people": []}, headers=H)
    assert r.status_code == 400
    # someone outside the couple can't see any of it
    assert user("famX").get(t).status_code == 404


def test_phone_number_is_checked(pair):
    a, _ = pair
    t = new_tree(a)
    ok = add(a, t, name="Aunt Ivy", phone="+65 9123 4567")
    assert ok["phone"] == "+65 9123 4567"
    bad = a.patch(f"{t}/people/{ok['id']}", json={"phone": "call me"}, headers=H)
    assert bad.status_code == 400


def test_fields_are_checked_and_shared_with_the_partner(pair):
    a, b = pair
    t = new_tree(a)
    me = add(a, t, name="Ana", me=True, gender="f", born="1995-03-02")
    assert me["me"] is True
    mum = add(a, t, name="Mum", gender="f", born="1968")
    r = a.patch(f"{t}/people/{me['id']}", json={"parents": [mum["id"]]}, headers=H)
    assert r.status_code == 200 and r.json()["parents"] == [mum["id"]]
    for bad in ({"name": "X", "born": "65"}, {"name": "X", "photo": "../../x.jpg"}, {"name": ""}):
        assert a.post(f"{t}/people", json=bad, headers=H).status_code in (400, 422)
    # links only to people in this tree
    other = new_tree(a, "Other")
    stranger = add(a, other, name="Elsewhere")
    r = a.patch(f"{t}/people/{me['id']}", json={"partners": [stranger["id"]]}, headers=H)
    assert r.status_code == 200 and r.json()["partners"] == []
    # the partner sees it and can edit it, but "This is me" stays a's
    ppl = b.get(t).json()
    assert ppl["tree"]["role"] == "edit" and {p["name"] for p in ppl["people"]} == {"Ana", "Mum"}
    assert not any(p["me"] for p in ppl["people"])
    assert b.patch(f"{t}/people/{mum['id']}", json={"note": "hi"}, headers=H).status_code == 200
    # the partner can't share it or rename it
    assert b.patch(t, json={"name": "Mine"}, headers=H).status_code == 403
    # the old items API is read-only for relatives now
    assert a.post("/api/items/relative", json={"name": "Old"}, headers=H).status_code == 400


def up(c, data, ctype, name):
    r = c.post("/api/chat/files", content=data, headers={**H, "content-type": ctype, "x-file-name": name})
    assert r.status_code == 200, r.text
    return r.json()["file"]


def test_videos_and_voice_recordings_on_a_person(pair):
    a, b = pair
    outsider = user("famOut")
    outsider.post("/api/couple", headers=H)
    t = new_tree(a)
    p = add(a, t, name="Uncle Sam")
    voice = up(a, WEBM, "audio/webm", "voice.weba")
    video = up(a, MP4, "video/mp4", "clip.mp4")
    media = [
        {"file": voice, "kind": "voice", "duration": 3.5, "peaks": [10, 50]},
        {"file": video, "kind": "video"},
    ]
    r = a.patch(f"{t}/people/{p['id']}", json={"media": media}, headers=H)
    assert r.status_code == 200, r.text
    saved = r.json()["media"]
    assert [m["file"] for m in saved] == [voice, video] and all(m["by"] for m in saved)
    # the partner sees the person, so the files too; someone else doesn't
    assert b.get(f"/media/{voice}").status_code == 200
    assert outsider.get(f"/media/{voice}").status_code == 404
    # the partner adds a recording of their own; they can't pass off a photo or someone else's file
    theirs = up(b, WEBM, "audio/webm", "b.weba")
    r = b.patch(
        f"{t}/people/{p['id']}", json={"media": [*saved, {"file": theirs, "kind": "voice"}]}, headers=H
    )
    assert r.status_code == 200, r.text
    pic = up(b, PNG, "image/png", "x.png")
    r = b.patch(f"{t}/people/{p['id']}", json={"media": [{"file": pic, "kind": "video"}]}, headers=H)
    assert r.status_code == 415
    stranger = up(outsider, WEBM, "audio/webm", "s.weba")
    r = a.patch(f"{t}/people/{p['id']}", json={"media": [{"file": stranger, "kind": "voice"}]}, headers=H)
    assert r.status_code == 400
    # a file already on one tree can't be put on another
    t2 = new_tree(a, "Second")
    q = add(a, t2, name="Q")
    r = a.patch(f"{t2}/people/{q['id']}", json={"media": [{"file": voice, "kind": "voice"}]}, headers=H)
    assert r.status_code == 400
    # taking a file off keeps it until an admin empties the trash (so it can be undone)
    r = a.patch(f"{t}/people/{p['id']}", json={"media": [saved[0]]}, headers=H)
    assert r.status_code == 200
    assert a.get(f"/media/{video}").status_code == 200
    # a tree not shared with the partner: its files aren't either
    a.patch(t, json={"partner": False}, headers=H)
    assert b.get(f"/media/{voice}").status_code == 404 and b.get(t).status_code == 404
    a.patch(t, json={"partner": True}, headers=H)
    # removing the person puts them in the trash; their files stay
    assert a.delete(f"{t}/people/{p['id']}", headers=H).status_code == 200
    assert a.get(f"/media/{voice}").status_code == 200
    assert b.delete(f"{t}/trash", headers=H).status_code == 403  # editors can't empty it
    assert a.delete(f"{t}/trash", headers=H).json()["deleted"] == 1
    for f in (voice, video, theirs):
        assert a.get(f"/media/{f}").status_code == 404


def test_link_a_person_to_a_friend(pair):
    a, b = pair
    c = user("famFriend")
    cu = c.get("/api/me").json()["user"]
    au = a.get("/api/me").json()["user"]
    found = a.get("/api/social/search", params={"q": cu["username"]}).json()
    cid = found[0]["id"]
    t = new_tree(a)
    p = add(a, t, name="Cousin Cat")
    # not friends yet: refused
    r = a.patch(f"{t}/people/{p['id']}", json={"friend": cid}, headers=H)
    assert r.status_code == 400
    a.post(f"/api/social/friends/{cid}/request", headers=H)
    assert c.post(f"/api/social/friends/{au['id']}/accept", headers=H).json()["friend"] == "friends"
    # the app can't claim whose friend it is
    r = a.patch(f"{t}/people/{p['id']}", json={"friend": cid, "friend_by": 999}, headers=H)
    assert r.status_code == 200, r.text
    assert (r.json()["friend"], r.json()["friend_by"]) == (cid, au["id"])
    # b (not c's friend) can't link c, but sees the link a made, without a chat button
    q = add(b, t, name="Other")
    assert b.patch(f"{t}/people/{q['id']}", json={"friend": cid}, headers=H).status_code == 400
    fa = a.get(f"{t}/friends").json()["friends"]
    fb = b.get(f"{t}/friends").json()["friends"]
    assert fa[str(cid)]["name"] == cu["display_name"] and fa[str(cid)]["chat"] is True
    assert fb[str(cid)]["chat"] is False
    # editing other fields keeps the link; b can't move it to b's own name either
    r = b.patch(
        f"{t}/people/{p['id']}",
        json={"note": "met in 2020", "friend_by": b.get("/api/me").json()["user"]["id"]},
        headers=H,
    )
    assert r.json()["friend_by"] == au["id"]
    # once they're no longer friends the link isn't shown
    a.post(f"/api/social/friends/{cid}/remove", headers=H)
    assert a.get(f"{t}/friends").json()["friends"] == {}
    # unlinking
    r = a.patch(f"{t}/people/{p['id']}", json={"friend": None}, headers=H)
    assert r.json()["friend"] is None and r.json()["friend_by"] is None
