"""Built-in curated studio food photography engine: auto-supplies appetizing photos when vendors lack good snaps."""

from __future__ import annotations

from typing import Tuple

CATEGORY_STUDIO_PHOTOS: dict[str, str] = {
    "BBQ & Charcoal Grill": "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=85",
    "Curry & Traditional": "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=85",
    "Biryani & Rice": "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=85",
    "Starters & Appetizers": "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
    "Desserts & Sweet Dish": "https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=85",
    "Paan & Mukhwas": "https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=900&q=85",
    "Tea, Chai & Hot Beverages": "https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=85",
    "Cold Drinks & Refreshments": "https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=85",
    "Bakery & Cakes": "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=900&q=85",
    "Dry Food & Snacks": "https://images.unsplash.com/photo-1599490659213-e2b9527bd087?auto=format&fit=crop&w=900&q=85",
    "Frozen Uncooked (Catering/Home)": "https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=900&q=85",
    "Buffet & Party Trays": "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=900&q=85",
    "Home Party Catering": "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
    "Picnic & Party Packs": "https://images.unsplash.com/photo-1529042410759-befb1204b468?auto=format&fit=crop&w=900&q=85",
    "24/7 Late Night Kitchen": "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=900&q=85",
}

KEYWORD_STUDIO_PHOTOS: list[tuple[tuple[str, ...], str]] = [
    (("biryani", "pulao", "rice"), "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=85"),
    (("tikka", "kabab", "kebab", "seekh", "grill", "bbq", "tandoori"), "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=85"),
    (("karahi", "nihari", "curry", "butter chicken", "masala", "korma", "haleem"), "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=85"),
    (("samosa", "pakora", "roll", "chaat", "starter"), "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85"),
    (("gulab", "kheer", "rasmalai", "jalebi", "mithai", "sweet", "halwa"), "https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=85"),
    (("paan", "betel", "mukhwas"), "https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=900&q=85"),
    (("chai", "tea", "karak", "coffee", "kahwa"), "https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=85"),
    (("lassi", "mojito", "falooda", "juice", "lemonade", "soda", "drink"), "https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=85"),
    (("cake", "pastry", "bread", "naan", "cookie", "bakery", "croissant"), "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=900&q=85"),
    (("frozen", "uncooked", "shami", "nugget", "paratha"), "https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=900&q=85"),
    (("buffet", "catering", "tray", "party", "picnic"), "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=900&q=85"),
]

DEFAULT_FOOD_IMAGE = "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85"


def resolve_dish_image(dish_name: str, category: str, vendor_image_url: str | None) -> Tuple[str, str]:
    """Return (image_url, image_source). Falls back to built-in studio food photography if vendor snap is missing."""
    cleaned = (vendor_image_url or "").strip()
    if cleaned.startswith(("http://", "https://")):
        return cleaned, "vendor_uploaded"

    lower = dish_name.lower()
    for keywords, photo in KEYWORD_STUDIO_PHOTOS:
        if any(k in lower for k in keywords):
            return photo, "builtin_studio"

    return CATEGORY_STUDIO_PHOTOS.get(category, DEFAULT_FOOD_IMAGE), "builtin_studio"
