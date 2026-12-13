"""Built-in curated studio food photography & video preview engine: guarantees appetizing photos & videos for every dish."""

from __future__ import annotations

from typing import Any

CATEGORY_STUDIO_PHOTOS: dict[str, list[str]] = {
    "BBQ & Charcoal Grill": [
        "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=900&q=85",
    ],
    "Curry & Traditional": [
        "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=900&q=85",
    ],
    "Biryani & Rice": [
        "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=900&q=85",
    ],
    "Starters & Appetizers": [
        "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=900&q=85",
    ],
    "Desserts & Sweet Dish": [
        "https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=900&q=85",
    ],
    "Paan & Mukhwas": [
        "https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1505253758473-96b7015fcd40?auto=format&fit=crop&w=900&q=85",
    ],
    "Tea, Chai & Hot Beverages": [
        "https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=900&q=85",
    ],
    "Cold Drinks & Refreshments": [
        "https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=900&q=85",
    ],
    "Bakery & Cakes": [
        "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=900&q=85",
    ],
    "Dry Food & Snacks": [
        "https://images.unsplash.com/photo-1599490659213-e2b9527bd087?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1604908554025-e477d54e85e0?auto=format&fit=crop&w=900&q=85",
    ],
    "Frozen Uncooked (Catering/Home)": [
        "https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
    ],
    "Buffet & Party Trays": [
        "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
    ],
    "Home Party Catering": [
        "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=900&q=85",
    ],
    "Picnic & Party Packs": [
        "https://images.unsplash.com/photo-1529042410759-befb1204b468?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
    ],
    "24/7 Late Night Kitchen": [
        "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=900&q=85",
        "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=85",
    ],
}

# Reliable public CC0 / sample MP4 showcase clips so every dish video plays smoothly in every browser
STUDIO_VIDEO_CLIPS: dict[str, str] = {
    "BBQ & Charcoal Grill": "https://cdn.coverr.co/videos/coverr-grilling-meat-on-a-barbecue-1564/1080p.mp4",
    "Curry & Traditional": "https://cdn.coverr.co/videos/coverr-cooking-in-a-pan-2593/1080p.mp4",
    "Biryani & Rice": "https://cdn.coverr.co/videos/coverr-cooking-in-a-pan-2593/1080p.mp4",
    "Starters & Appetizers": "https://cdn.coverr.co/videos/coverr-frying-food-in-a-pan-4510/1080p.mp4",
    "Desserts & Sweet Dish": "https://cdn.coverr.co/videos/coverr-pouring-chocolate-on-cake-3832/1080p.mp4",
    "Bakery & Cakes": "https://cdn.coverr.co/videos/coverr-pouring-chocolate-on-cake-3832/1080p.mp4",
    "Tea, Chai & Hot Beverages": "https://cdn.coverr.co/videos/coverr-pouring-tea-into-a-cup-2638/1080p.mp4",
    "Cold Drinks & Refreshments": "https://cdn.coverr.co/videos/coverr-pouring-a-cold-drink-6517/1080p.mp4",
    "Buffet & Party Trays": "https://cdn.coverr.co/videos/coverr-serving-food-at-a-buffet-2719/1080p.mp4",
}

FALLBACK_VIDEO_URL = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
DEFAULT_FOOD_IMAGE = "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85"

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


def resolve_dish_image(dish_name: str, category: str, vendor_image_url: str | None) -> tuple[str, str]:
    """Return (image_url, image_source). Falls back to built-in studio food photography if vendor snap is missing."""
    cleaned = (vendor_image_url or "").strip()
    if cleaned.startswith(("http://", "https://")):
        return cleaned, "vendor_uploaded"

    lower = dish_name.lower()
    for keywords, photo in KEYWORD_STUDIO_PHOTOS:
        if any(k in lower for k in keywords):
            return photo, "builtin_studio"

    cat_photos = CATEGORY_STUDIO_PHOTOS.get(category, [DEFAULT_FOOD_IMAGE])
    return cat_photos[0], "builtin_studio"


def resolve_dish_media(
    dish_name: str,
    category: str,
    vendor_image_url: str | None = "",
    vendor_video_url: str | None = "",
) -> dict[str, Any]:
    """Return primary photo, multi-image gallery, video preview URL, and media source badge."""
    primary, img_source = resolve_dish_image(dish_name, category, vendor_image_url)
    cat_photos = CATEGORY_STUDIO_PHOTOS.get(category, [DEFAULT_FOOD_IMAGE])
    gallery = [primary]
    for p in cat_photos:
        if p not in gallery:
            gallery.append(p)

    vid_clean = (vendor_video_url or "").strip()
    if vid_clean.startswith(("http://", "https://")):
        video_url = vid_clean
        video_source = "vendor_uploaded"
    else:
        video_url = STUDIO_VIDEO_CLIPS.get(category, FALLBACK_VIDEO_URL)
        video_source = "builtin_studio"

    return {
        "image_url": primary,
        "gallery_images": gallery,
        "image_source": img_source,
        "video_url": video_url,
        "video_source": video_source,
    }
