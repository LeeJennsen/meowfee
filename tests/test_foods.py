"""Open Food Facts search shaping (no network)."""

import asyncio

from meowfee.services import foods

HITS = [
    {
        "product_name": "Milo Activ-Go",
        "brands": ["Nestle"],
        "serving_size": "30 g",
        "countries_tags": ["en:australia"],
        "nutriments": {
            "energy-kcal_100g": 430,
            "proteins_100g": 6,
            "carbohydrates_100g": 68.5,
            "fat_100g": 13,
        },
    },
    {
        "product_name": "Milo 3in1",
        "brands": ["Nestle"],
        "countries_tags": ["en:malaysia"],
        "nutriments": {"energy-kcal_100g": 410, "energy-kcal_serving": 135},
    },
    {"product_name": "", "nutriments": {"energy-kcal_100g": 1}},  # no name: dropped
    {"product_name": "Mystery", "nutriments": {}},  # no calories: dropped
]


def test_shape_orders_malaysian_first_and_drops_incomplete():
    items = foods.shape(HITS)
    assert [x["name"] for x in items] == ["Milo 3in1", "Milo Activ-Go"]
    assert items[0]["my"] is True and items[0]["kcal_serving"] == 135
    assert items[1]["serving"] == "30 g" and items[1]["protein100"] == 6


def test_search_caches_and_survives_outages(monkeypatch):
    foods._cache.clear()
    calls = []
    monkeypatch.setattr(foods, "_fetch", lambda q: calls.append(q) or HITS)
    assert len(asyncio.run(foods.search("Milo"))["items"]) == 2
    asyncio.run(foods.search("  milo "))
    assert calls == ["milo"]
    foods._cache.clear()

    def boom(q):
        raise OSError("down")

    monkeypatch.setattr(foods, "_fetch", boom)
    assert asyncio.run(foods.search("maggi")) == {"items": [], "unavailable": True}
    assert asyncio.run(foods.search("m")) == {"items": []}
