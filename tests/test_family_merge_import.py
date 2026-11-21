"""Family trees: importing GEDCOM and JSON (strictly checked), the Word parser's structure,
merging trees, undoing imports and merges, and the partner as a member. Every name is made up."""

import json

from meowfee.services import family, family_export
from meowfee.services import family_docx as fd

from .conftest import H, user
from .test_family import add, by_name, docx, new_tree, para, relatives
from .test_family_trees import befriend, share, uid

GED = """0 HEAD
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
1 NOTE Tan family
0 @I1@ INDI
1 NAME Tan /Ah Hock/
1 NAME 陈亚福
1 SEX M
1 BIRT
2 DATE ABT 1920
2 PLAC Penang
1 DEAT
2 DATE BEF 1990
0 @I2@ INDI
1 NAME Lim Bee
1 SEX F
1 BIRT
2 DATE 21 APR 1925
1 DEAT Y
1 NOTE Ran the shop
2 CONT for forty years
0 @I3@ INDI
1 NAME Tan Kim
1 SEX F
1 BIRT
2 DATE AFT 1950
1 RESI
2 PHON +60 12 345 6789
1 NOTE @N1@
0 @N1@ NOTE Loves durian
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I9@
0 TRLR
"""


def test_gedcom_preview_and_import_into_a_new_tree():
    a = user("geA")
    r = a.post("/api/family/import", content=GED.encode(), headers={**H, "content-type": "text/plain"})
    assert r.status_code == 200, r.text
    prev = r.json()
    assert prev["format"] == "ged" and prev["title"] == "Tan family" and prev["generations"] == 2
    p = by_name(prev)
    dad, mum, kid = p["Tan Ah Hock 陈亚福"], p["Lim Bee"], p["Tan Kim"]
    assert (dad["born"], dad["born_approx"], dad["died"], dad["died_approx"]) == ("1920", "~", "1990", "<")
    assert (dad["place"], dad["gender"], dad["living"]) == ("Penang", "m", "deceased")
    assert (mum["born"], mum["living"], mum["note"]) == (
        "1925-04-21",
        "deceased",
        "Ran the shop\nfor forty years",
    )
    assert (kid["born_approx"], kid["phone"], kid["note"], kid["living"]) == (
        ">",
        "+60 12 345 6789",
        "Loves durian",
        "unknown",
    )
    assert kid["parents"] == [dad["key"], mum["key"]] and dad["partners"] == [mum["key"]]
    assert any("@I9@" in w for w in prev["warnings"])
    r = a.post("/api/family/import/confirm", json={"name": "Tans", "people": prev["people"]}, headers=H)
    assert r.status_code == 200, r.text
    t = f"/api/family/trees/{r.json()['tree']['id']}"
    got = relatives(a, t)
    assert set(got) == {"Tan Ah Hock 陈亚福", "Lim Bee", "Tan Kim"}
    assert sorted(got["Tan Kim"]["parents"]) == sorted(
        [got["Tan Ah Hock 陈亚福"]["id"], got["Lim Bee"]["id"]]
    )
    assert got["Tan Kim"]["lineage"] == "blood" and got["Tan Ah Hock 陈亚福"]["died_approx"] == "<"
    # exporting brings back DEAT Y for someone deceased without a date
    a.patch(f"{t}/people/{got['Lim Bee']['id']}", json={"died": ""}, headers=H)
    assert "1 DEAT Y" in a.get(f"{t}/export.ged").text.split("\r\n")
    assert a.post("/api/family/import", content=b"hello", headers=H).status_code == 400


def test_json_import_is_checked_strictly():
    good = {
        "format": "meowfee-family-tree",
        "people": [
            {
                "id": "a",
                "name": "Ah Seng",
                "gender": "m",
                "born": "1950",
                "living": "living",
                "about": "Line 1\n\nLine 2",
            },
            {"id": "b", "name": "Mei Ling", "partners": ["a"], "lineage": "spouse"},
            {"id": "c", "name": "Kid", "parents": ["a", "b"], "photo": {"file": "x"}},
        ],
    }
    prev = family_export.read_json(good)
    p = by_name(prev)
    assert p["Kid"]["parents"] == [p["Ah Seng"]["key"], p["Mei Ling"]["key"]] and p["Kid"]["gen"] == 1
    assert p["Ah Seng"]["partners"] == [p["Mei Ling"]["key"]] and p["Mei Ling"]["gen"] == 0
    assert p["Ah Seng"]["about"] == "Line 1\n\nLine 2"
    bad = [
        ({"people": good["people"]}, "format"),
        ({**good, "people": []}, "at least one"),
        ({**good, "people": [{"name": "X"}]}, r"people\[0\].*id"),
        ({**good, "people": [{"id": 1, "name": "X", "colour": "red"}]}, 'unknown field "colour"'),
        ({**good, "people": [{"id": 1, "name": "X", "born": "1/2/1950"}]}, "YYYY"),
        ({**good, "people": [{"id": 1, "name": "X", "gender": "male"}]}, "gender"),
        ({**good, "people": [{"id": 1, "name": "X", "parents": [2]}]}, "isn't anyone"),
        ({**good, "people": [{"id": 1, "name": "X"}, {"id": 1, "name": "Y"}]}, "used twice"),
        ({**good, "people": [{"id": 1, "name": "X", "parents": [1]}]}, "own parent"),
        ({**good, "people": [{"id": 1, "name": "X", "kids_total": -1}]}, "kids_total"),
    ]
    import re

    for doc, words in bad:
        try:
            family_export.read_json(doc)
        except family_export.FileError as e:
            assert re.search(words, str(e)), (str(e), words)
        else:
            raise AssertionError(f"accepted {doc}")
    # a cycle in the file doesn't hang the preview
    loop = {
        **good,
        "people": [{"id": 1, "name": "A", "parents": [2]}, {"id": 2, "name": "B", "parents": [1]}],
    }
    assert len(family_export.read_json(loop)["people"]) == 2
    a = user("jsA")
    t = new_tree(a)
    r = a.post(
        f"{t}/import", content=json.dumps(good).encode(), headers={**H, "content-type": "application/json"}
    )
    assert r.status_code == 200 and r.json()["format"] == "json"
    r = a.post(f"{t}/import", content=b'{"format": "meowfee-family-tree", "people": [', headers=H)
    assert r.status_code == 400 and "line 1" in r.json()["detail"]


def test_parser_never_moves_someone_up_because_a_count_ran_out():
    """Typed without styles, "Children: 1" under Ben is wrong (he has two): his second child
    still belongs to him — the birth years say so — and isn't moved up to the grandparents."""
    plain = [
        para("Lee Ah Kow"), para("Dob: 1920"), para("Children: 2"),
        para("1) Lee Ben"), para("Dob: 1945"), para("Spouse: Ong Ann"), para("Children: 1"),
        para("1) Lee Cal"), para("Dob: 1970"),
        para("2) Lee Dee"), para("Dob: 1972"),
        para("2) Lee Eve"), para("Dob: 1948"),
    ]  # fmt: skip
    p = by_name(fd.parse_docx(docx(plain, styles=None)))
    assert p["Lee Dee"]["parents"] == [p["Lee Ben"]["key"], p["Ong Ann"]["key"]]
    assert not p["Lee Dee"]["unsure"]
    assert p["Lee Eve"]["parents"] == [p["Lee Ah Kow"]["key"]] and p["Lee Eve"]["gen"] == 1
    assert p["Ong Ann"]["lineage"] == "spouse" and p["Lee Ben"]["lineage"] == "blood"
    # with no birth years only the (wrong) count speaks: placed by it, but marked unsure
    nodates = [x for x in plain if "Dob" not in x]
    q = by_name(fd.parse_docx(docx(nodates, styles=None)))
    assert q["Lee Dee"]["unsure"] and q["Lee Dee"]["why"]
    # headings are reliable: no doubt, whatever the counts say
    styled = [
        para("Lee Ah Kow"), para("Children: 1"),
        para("1) Lee Ben", "Heading1"), para("Children: 1"),
        para("1) Lee Cal", "Heading2"), para("2) Lee Dee", "Heading2"),
        para("2) Lee Eve", "Heading1"),
    ]  # fmt: skip
    s = by_name(fd.parse_docx(docx(styled)))
    assert s["Lee Dee"]["parents"] == [s["Lee Ben"]["key"]] and not any(x["unsure"] for x in s.values())


def test_parser_child_of_the_divorced_spouse_and_a_skipped_level():
    rows = [
        para("Goh Ah Lim"), para("Dob: 1930"), para("Gender: female"),
        para("Spouse: 王大 Ong Tai (Divorced), Chua Boon"), para("Children: 2"),
        para("1) 王小 Ong Siu", "Heading1"), para("Dob: 1955"),
        para("2) Chua Lily", "Heading1"), para("Dob: 1960"),
        para("1) Odd One", "Heading3"),
    ]  # fmt: skip
    p = by_name(fd.parse_docx(docx(rows)))
    assert p["王小 Ong Siu"]["parents"] == [p["Goh Ah Lim"]["key"], p["王大 Ong Tai"]["key"]]
    assert p["Chua Lily"]["parents"] == [p["Goh Ah Lim"]["key"], p["Chua Boon"]["key"]]
    assert p["Odd One"]["unsure"] and p["Odd One"]["parents"] == [p["Chua Lily"]["key"]]


def test_name_matching_for_merges():
    parts = family.name_parts
    assert parts("黄文 Wong Man") & parts("Man Wong") and parts("黄文 Wong Man") & parts("黄文")
    assert not parts("Wong Man") & parts("Wong Mun")
    ours = [
        {"id": 1, "name": "黄文 Wong Man", "born": "1950", "parents": [2]},
        {"id": 2, "name": "Wong Tai"},
        {"id": 3, "name": "Ali", "born": "1990"},
    ]
    theirs = [
        {"id": 11, "name": "Wong Man", "born": "1951", "parents": [12]},
        {"id": 12, "name": "Wong Tai", "born": "1920"},
        {"id": 13, "name": "Ali", "born": "1960"},  # same name, far apart: someone else
        {"id": 14, "name": "Ali", "born": "1958", "born_approx": "~"},
    ]
    got = {t: o for t, o, _ in family.match_people(theirs, ours)}
    assert got == {11: 1, 12: 2}


def test_merge_trees_then_undo():
    a, b = user("mgA"), user("mgB")
    befriend(a, b)
    mine = new_tree(a, "Ang family")
    me = add(a, mine, name="Ang Wei", born="1990", gender="m", me=True, note="Mine")
    dad = add(a, mine, name="Ang Seng", born="1960")
    a.patch(f"{mine}/people/{me['id']}", json={"parents": [dad["id"]]}, headers=H)
    theirs = new_tree(b, "Ong family")
    her = add(b, theirs, name="Ong Mei", born="1991", gender="f")
    her_mum = add(b, theirs, name="Ong Lan", born="1965", phone="+60 3 1234 5678")
    b.patch(f"{theirs}/people/{her['id']}", json={"parents": [her_mum["id"]]}, headers=H)
    other_wei = add(b, theirs, name="Ang Wei", born="1990", place="Ipoh", note="Theirs")
    tid = int(theirs.rsplit("/", 1)[1])
    # only an admin of the target, and only trees you can see
    assert a.get(f"{mine}/merge/{tid}").status_code == 404
    share(b, theirs, a, "view")
    prev = a.get(f"{mine}/merge/{tid}").json()
    assert [(x["source"]["id"], x["target"]["id"]) for x in prev["pairs"]] == [(other_wei["id"], me["id"])]
    assert {p["name"] for p in prev["new"]} == {"Ong Mei", "Ong Lan"}
    assert b.get(f"/api/family/trees/{tid}/merge/{int(mine.rsplit('/', 1)[1])}").status_code == 404
    body = {
        "source": tid,
        "pairs": [[other_wei["id"], me["id"]]],
        "link": [f"t:{me['id']}", f"s:{her['id']}"],
    }
    r = a.post(f"{mine}/merge", json=body, headers=H)
    assert r.status_code == 200, r.text
    assert r.json() == {"created": 2, "matched": 1}
    got = relatives(a, mine)
    assert set(got) == {"Ang Wei", "Ang Seng", "Ong Mei", "Ong Lan"}
    wei, mei = got["Ang Wei"], got["Ong Mei"]
    assert wei["place"] == "Ipoh" and wei["note"] == "Mine\n\nTheirs" and wei["me"]
    assert mei["partners"] == [wei["id"]] and wei["partners"] == [mei["id"]]
    assert mei["parents"] == [got["Ong Lan"]["id"]] and got["Ong Lan"]["phone"] == "+60 3 1234 5678"
    # their tree is untouched
    assert set(relatives(b, theirs)) == {"Ong Mei", "Ong Lan", "Ang Wei"}
    # undo from the history: the added people go to the trash, the changed ones go back
    hist = a.get(f"{mine}/history").json()["changes"]
    ch = next(c for c in hist if c["action"] == "merge")
    assert ch["undo"]
    assert a.post(f"{mine}/history/{ch['id']}/revert", headers=H).status_code == 200
    back = relatives(a, mine)
    assert set(back) == {"Ang Wei", "Ang Seng"} and back["Ang Wei"]["note"] == "Mine"
    assert not back["Ang Wei"].get("partners") and not back["Ang Wei"].get("place")
    assert {p["name"] for p in a.get(f"{mine}/trash").json()["people"]} == {"Ong Mei", "Ong Lan"}
    assert a.post(f"{mine}/history/{ch['id']}/revert", headers=H).status_code == 400


def test_import_into_a_tree_can_be_undone():
    a = user("unA")
    t = new_tree(a)
    kept = add(a, t, name="Tan Ah Hock", born="1920")
    prev = a.post(f"{t}/import", content=GED.encode(), headers=H).json()
    assert by_name(prev)["Lim Bee"]["exists"] is None
    r = a.post(f"{t}/import/confirm", json={"people": prev["people"]}, headers=H)
    assert r.status_code == 200 and r.json()["created"] == 3
    ch = next(c for c in a.get(f"{t}/history").json()["changes"] if c["action"] == "import")
    assert a.post(f"{t}/history/{ch['id']}/revert", headers=H).status_code == 200
    assert set(relatives(a, t)) == {"Tan Ah Hock"} and relatives(a, t)["Tan Ah Hock"]["id"] == kept["id"]


def test_partner_is_a_member_with_a_role(pair):
    a, b = pair
    t = new_tree(a, "Shared")
    mem = {m["id"]: m for m in a.get(f"{t}/members").json()["members"]}
    assert mem[uid(b)]["partner"] and mem[uid(b)]["role"] == "edit"
    assert b.get(t).json()["tree"]["role"] == "edit"
    # the admin makes the partner view-only
    assert a.patch(f"{t}/members/{uid(b)}", json={"role": "view"}, headers=H).status_code == 200
    assert b.get(t).json()["tree"]["role"] == "view"
    assert b.post(f"{t}/people", json={"name": "X"}, headers=H).status_code == 403
    # a partner who isn't an admin can't change roles; as admin they can't go above their own
    assert b.patch(f"{t}/members/{uid(b)}", json={"role": "admin"}, headers=H).status_code == 403
    assert a.patch(f"{t}/members/{uid(b)}", json={"role": "admin"}, headers=H).status_code == 200
    assert b.get(t).json()["tree"]["role"] == "admin"
    # taking the partner off: they lose it
    assert a.delete(f"{t}/members/{uid(b)}", headers=H).status_code == 200
    assert b.get(t).status_code == 404


def test_living_lineage_and_about_are_kept():
    a = user("lvA")
    t = new_tree(a)
    p = add(
        a,
        t,
        name="Old Uncle",
        living="deceased",
        died="1990",
        died_approx="~",
        lineage="spouse",
        about="A\n\nB",
    )
    assert (p["living"], p["died_approx"], p["lineage"], p["about"]) == ("deceased", "~", "spouse", "A\n\nB")
    assert a.post(f"{t}/people", json={"name": "X", "living": "maybe"}, headers=H).status_code == 400
    assert a.post(f"{t}/people", json={"name": "X", "about": "x" * 5001}, headers=H).status_code == 400
    doc = a.get(f"{t}/export.json").json()
    assert doc["people"][0]["about"] == "A\n\nB" and doc["people"][0]["living"] == "deceased"
