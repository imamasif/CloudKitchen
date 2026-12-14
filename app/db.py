"""MongoDB database client (real pymongo with mongomock fallback/test isolation) and rich CloudKitchen seed data."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import mongomock
from pymongo import MongoClient
from pymongo.errors import PyMongoError

from app.auth import DEFAULT_DEMO_VENDOR_PASSWORD, hash_password
from app.config import DEFAULT_PLATFORM_SETTINGS, MONGO_DB_NAME, MONGO_URI
from app.media_library import resolve_dish_media


def default_weekly_hours(is_24_7: bool, schedule_hours: str = "09:00 - 23:00") -> dict[str, str]:
    if is_24_7:
        return {d: "Open 24 Hours" for d in ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")}
    hrs = schedule_hours.replace("Daily", "").strip() or "09:00 - 23:00"
    return {
        "Mon": hrs,
        "Tue": hrs,
        "Wed": hrs,
        "Thu": hrs,
        "Fri": hrs,
        "Sat": hrs,
        "Sun": hrs,
    }


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class MongoStore:
    """Unified MongoDB repository wrapper supporting real MongoDB and isolated mongomock tests."""

    def __init__(
        self,
        mongo_uri: str | None = None,
        db_name: str | None = None,
        use_mock: bool = False,
    ) -> None:
        self.mongo_uri = mongo_uri or MONGO_URI
        self.db_name = db_name or MONGO_DB_NAME
        self.backend_mode = "mongodb"

        if use_mock:
            self.client: Any = mongomock.MongoClient()
            self.backend_mode = "mongomock"
        else:
            try:
                client = MongoClient(self.mongo_uri, serverSelectionTimeoutMS=2500)
                client.admin.command("ping")
                self.client = client
                self.backend_mode = "mongodb"
            except PyMongoError:
                self.client = mongomock.MongoClient()
                self.backend_mode = "mongomock_fallback"

        self.db = self.client[self.db_name]
        self._init_indexes()
        self.ensure_seed_data()

    def _init_indexes(self) -> None:
        self.db.vendors.create_index("vendor_id", unique=True)
        self.db.vendors.create_index("owner_email")
        self.db.vendor_sessions.create_index("token", unique=True)
        self.db.menu_items.create_index("item_id", unique=True)
        self.db.menu_items.create_index("vendor_id")
        self.db.users.create_index("user_id", unique=True)
        self.db.carts.create_index("user_id", unique=True)
        self.db.orders.create_index("order_number", unique=True)
        self.db.catering_bookings.create_index("booking_number", unique=True)
        self.db.disputes.create_index("ticket_number", unique=True)

    def get_settings(self) -> dict[str, Any]:
        doc = self.db.settings.find_one({"_id": "global"})
        if not doc:
            return dict(DEFAULT_PLATFORM_SETTINGS)
        out = dict(DEFAULT_PLATFORM_SETTINGS)
        out.update({k: v for k, v in doc.items() if k != "_id"})
        return out

    def ensure_seed_data(self) -> None:
        if not self.db.settings.find_one({"_id": "global"}):
            self.db.settings.insert_one({"_id": "global", **DEFAULT_PLATFORM_SETTINGS, "updated_at": utc_now_iso()})

        if self.db.vendors.count_documents({}) > 0:
            # Backfill video_url & gallery_images onto existing MongoDB menu_items if upgraded from v1.0.0
            for item in self.db.menu_items.find({"video_url": {"$exists": False}}):
                media = resolve_dish_media(item["name"], item["category"], item.get("image_url", ""))
                self.db.menu_items.update_one(
                    {"_id": item["_id"]},
                    {
                        "$set": {
                            "gallery_images": media["gallery_images"],
                            "video_url": media["video_url"],
                            "video_source": media["video_source"],
                        }
                    },
                )
            for v in self.db.vendors.find({"weekly_hours": {"$exists": False}}):
                self.db.vendors.update_one(
                    {"_id": v["_id"]},
                    {
                        "$set": {
                            "weekly_hours": default_weekly_hours(bool(v.get("is_24_7")), v.get("schedule_hours", "")),
                            "pickup_instructions": f"Present order # at {v['name']} pickup counter ({v['address']}).",
                        }
                    },
                )
            default_pw_hash = hash_password(DEFAULT_DEMO_VENDOR_PASSWORD)
            for v in self.db.vendors.find({"password_hash": {"$exists": False}}):
                self.db.vendors.update_one(
                    {"_id": v["_id"]},
                    {"$set": {"password_hash": default_pw_hash}},
                )
            return

        now_dt = datetime.now(timezone.utc).replace(microsecond=0)
        now = now_dt.isoformat()

        # 1. Seed 6 Diverse Cloud Kitchens, Home Chefs, Bakeries, Paan & Catering Houses
        vendors = [
            {
                "vendor_id": "VND-LAHORI-BBQ",
                "name": "Lahori Charcoal BBQ & Grill",
                "owner_name": "Tariq Mahmood",
                "owner_email": "tariq@lahoribbq.ca",
                "phone": "416-555-0141",
                "business_type": "Restaurant & Grill",
                "cuisine_specialties": ["BBQ & Charcoal Grill", "Curry & Traditional", "24/7 Late Night Kitchen"],
                "city": "Toronto",
                "region": "ON",
                "country": "CA",
                "address": "248 Gerrard St E, Toronto, ON",
                "geo": {"lat": 43.6612, "lng": -79.3694},
                "is_24_7": True,
                "schedule_hours": "Open 24/7 (Live Charcoal Grill)",
                "supports_catering": True,
                "supports_frozen_bulk": False,
                "delivery_partners": ["skip_the_dishes", "uber_eats", "doordash_drive", "cloudkitchen_fleet"],
                "commission_pct": 15.0,
                "status": "ACTIVE",
                "revocation_reason": "",
                "rating": 4.9,
                "review_count": 312,
                "complaints_count": 1,
                "on_time_rate": 97.5,
                "banner_image_url": "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1000&q=85",
                "bio": "Authentic smoky charcoal seekh kababs, chicken tikka, lamb chops & karahi cooked fresh 24/7.",
                "created_at": now,
                "updated_at": now,
            },
            {
                "vendor_id": "VND-AMMI-HOME",
                "name": "Ammi's Home Kitchen & Frozen Pantry",
                "owner_name": "Fatima Siddiqui",
                "owner_email": "fatima@ammiskitchen.ca",
                "phone": "905-555-0188",
                "business_type": "Home Kitchen / Private Chef",
                "cuisine_specialties": ["Curry & Traditional", "Biryani & Rice", "Frozen Uncooked (Catering/Home)"],
                "city": "Mississauga",
                "region": "ON",
                "country": "CA",
                "address": "840 Burnhamthorpe Rd W, Mississauga, ON",
                "geo": {"lat": 43.5844, "lng": -79.6492},
                "is_24_7": False,
                "schedule_hours": "08:00 - 22:00 Daily (Advance Frozen Bulk 24/7)",
                "supports_catering": True,
                "supports_frozen_bulk": True,
                "delivery_partners": ["skip_the_dishes", "uber_eats", "cloudkitchen_fleet"],
                "commission_pct": 12.0,
                "status": "ACTIVE",
                "revocation_reason": "",
                "rating": 4.9,
                "review_count": 198,
                "complaints_count": 0,
                "on_time_rate": 98.8,
                "banner_image_url": "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1000&q=85",
                "bio": "Certified private home kitchen crafting slow-simmered biryani, nihari, and hand-folded frozen uncooked samosas & shami kababs.",
                "created_at": now,
                "updated_at": now,
            },
            {
                "vendor_id": "VND-ROYAL-PAAN",
                "name": "Royal Paan, Karak Chai & Coolers",
                "owner_name": "Imran Qureshi",
                "owner_email": "imran@royalpaanchai.ca",
                "phone": "416-555-0192",
                "business_type": "Paan, Tea & Refreshments",
                "cuisine_specialties": ["Paan & Mukhwas", "Tea, Chai & Hot Beverages", "Cold Drinks & Refreshments"],
                "city": "Toronto",
                "region": "ON",
                "country": "CA",
                "address": "1420 Gerrard St E, Toronto, ON",
                "geo": {"lat": 43.6724, "lng": -79.3228},
                "is_24_7": True,
                "schedule_hours": "Open 24/7 (Chai, Paan & Late Night Refreshments)",
                "supports_catering": True,
                "supports_frozen_bulk": False,
                "delivery_partners": ["skip_the_dishes", "uber_eats", "doordash_drive", "cloudkitchen_fleet"],
                "commission_pct": 14.0,
                "status": "ACTIVE",
                "revocation_reason": "",
                "rating": 4.8,
                "review_count": 265,
                "complaints_count": 1,
                "on_time_rate": 96.2,
                "banner_image_url": "https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=1000&q=85",
                "bio": "Signature sweet Calcutta & Banarasi paan, saffron karak chai flasks, mango lassi & rose falooda delivered day and night.",
                "created_at": now,
                "updated_at": now,
            },
            {
                "vendor_id": "VND-MITHAI-BAKERY",
                "name": "Desi Mithai & Artisan Bakery House",
                "owner_name": "Nadia Kapoor",
                "owner_email": "nadia@mithaibakery.ca",
                "phone": "416-555-0164",
                "business_type": "Bakery & Sweet Shop",
                "cuisine_specialties": ["Desserts & Sweet Dish", "Bakery & Cakes", "Dry Food & Snacks"],
                "city": "Scarborough",
                "region": "ON",
                "country": "CA",
                "address": "2150 Lawrence Ave E, Scarborough, ON",
                "geo": {"lat": 43.7458, "lng": -79.2932},
                "is_24_7": False,
                "schedule_hours": "07:00 - 23:00 Daily",
                "supports_catering": True,
                "supports_frozen_bulk": False,
                "delivery_partners": ["skip_the_dishes", "uber_eats", "doordash_drive", "cloudkitchen_fleet"],
                "commission_pct": 15.0,
                "status": "ACTIVE",
                "revocation_reason": "",
                "rating": 4.8,
                "review_count": 184,
                "complaints_count": 0,
                "on_time_rate": 98.0,
                "banner_image_url": "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=1000&q=85",
                "bio": "Warm gulab jamun, saffron rasmalai, pistachio cakes, puff patties & roasted dry-fruit party mixes.",
                "created_at": now,
                "updated_at": now,
            },
            {
                "vendor_id": "VND-GRAND-CATERING",
                "name": "Grand Feast Buffet & Picnic Catering Co.",
                "owner_name": "Chef Bilal Hasan",
                "owner_email": "bilal@grandfeastcatering.ca",
                "phone": "416-555-0177",
                "business_type": "Catering & Buffet House",
                "cuisine_specialties": ["Buffet & Party Trays", "Home Party Catering", "Picnic & Party Packs", "Frozen Uncooked (Catering/Home)"],
                "city": "Toronto",
                "region": "ON",
                "country": "CA",
                "address": "550 Queen St W, Toronto, ON",
                "geo": {"lat": 43.6476, "lng": -79.4032},
                "is_24_7": True,
                "schedule_hours": "24/7 Pre-Booking & Express Party Trays",
                "supports_catering": True,
                "supports_frozen_bulk": True,
                "delivery_partners": ["cloudkitchen_fleet", "uber_eats", "doordash_drive"],
                "commission_pct": 16.0,
                "status": "ACTIVE",
                "revocation_reason": "",
                "rating": 4.9,
                "review_count": 142,
                "complaints_count": 0,
                "on_time_rate": 99.1,
                "banner_image_url": "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1000&q=85",
                "bio": "Full home party catering, wedding buffets, picnic boxes, and wholesale frozen uncooked party trays across GTA & Canada.",
                "created_at": now,
                "updated_at": now,
            },
            {
                "vendor_id": "VND-MIDNIGHT-SNACKS",
                "name": "24/7 Street Chaat & Dry Snacks Hub",
                "owner_name": "Rohan Verma",
                "owner_email": "rohan@streetchaat247.ca",
                "phone": "416-555-0133",
                "business_type": "24/7 Cloud Kitchen",
                "cuisine_specialties": ["Starters & Appetizers", "Dry Food & Snacks", "24/7 Late Night Kitchen"],
                "city": "Toronto",
                "region": "ON",
                "country": "CA",
                "address": "320 Spadina Ave, Toronto, ON",
                "geo": {"lat": 43.6538, "lng": -79.3982},
                "is_24_7": True,
                "schedule_hours": "Open 24/7 Non-Stop",
                "supports_catering": True,
                "supports_frozen_bulk": True,
                "delivery_partners": ["skip_the_dishes", "uber_eats", "doordash_drive", "cloudkitchen_fleet"],
                "commission_pct": 15.0,
                "status": "ACTIVE",
                "revocation_reason": "",
                "rating": 4.7,
                "review_count": 221,
                "complaints_count": 2,
                "on_time_rate": 94.5,
                "banner_image_url": "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=1000&q=85",
                "bio": "Crispy samosa chaat, tandoori sliders, spicy nimco dry mixes & late-night street platters around the clock.",
                "created_at": now,
                "updated_at": now,
            },
        ]
        default_pw_hash = hash_password(DEFAULT_DEMO_VENDOR_PASSWORD)
        for v in vendors:
            v["password_hash"] = default_pw_hash
            v["weekly_hours"] = default_weekly_hours(bool(v["is_24_7"]), v["schedule_hours"])
            v["pickup_instructions"] = f"Present order # at {v['name']} pickup window ({v['address']})."
        self.db.vendors.insert_many(vendors)

        # 2. Seed 18 Rich Menu Items covering EVERY dish category (some intentionally blank image_url to prove Built-in Studio Auto-Photos!)
        raw_items = [
            ("ITM-001", "VND-LAHORI-BBQ", "Charcoal Beef Seekh Kabab Platter (6 Skewers)", "BBQ & Charcoal Grill",
             "Juicy spiced beef skewers flame-grilled over live hardwood charcoal with mint chutney & garlic naan.",
             21.99, 10.0, 20, "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=85",
             ["Halal", "High-Protein", "Charcoal"], False, True, True, "Serves 2"),
            ("ITM-002", "VND-LAHORI-BBQ", "Smoky Chicken Tikka Leg & Breast Combo", "BBQ & Charcoal Grill",
             "Overnight yogurt-marinated chicken tikka charred to perfection with pickled onions.",
             17.99, 0.0, 18, "", ["Halal", "Gluten-Free"], False, True, True, "1 platter"),
            ("ITM-003", "VND-LAHORI-BBQ", "Peshawari Mutton Karahi (Full Wok)", "Curry & Traditional",
             "Fresh bone-in mutton simmered with vine-ripened tomatoes, ginger juliennes & cracked black pepper.",
             28.99, 5.0, 25, "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=85",
             ["Halal", "Chef Special"], False, True, True, "Serves 2-3"),
            ("ITM-004", "VND-AMMI-HOME", "Ammi's Hyderabadi Dum Mutton Biryani", "Biryani & Rice",
             "Aged basmati rice slow-steamed in saffron, caramelized onions & tender homemade spiced mutton.",
             19.49, 0.0, 22, "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=85",
             ["Halal", "Home Chef"], False, True, False, "Generous bowl + raita"),
            ("ITM-005", "VND-AMMI-HOME", "Slow-Cooked Shahi Beef Nihari", "Curry & Traditional",
             "8-hour slow-braised beef shank curry garnished with fried shallots, lemon & fresh cilantro.",
             22.99, 8.0, 16, "", ["Halal", "Home Chef"], False, True, False, "Serves 2"),
            ("ITM-006", "VND-AMMI-HOME", "Frozen Uncooked Punjabi Samosas (24-Piece Party Pack)", "Frozen Uncooked (Catering/Home)",
             "Hand-folded potato & pea samosas flash-frozen uncooked — fry or air-fry fresh in 10 mins for parties!",
             24.99, 12.0, 10, "", ["Vegetarian", "Frozen Uncooked", "Party Ready"], True, True, True, "24 pcs"),
            ("ITM-007", "VND-AMMI-HOME", "Frozen Uncooked Beef Shami Kabab Box (20 Patties)", "Frozen Uncooked (Catering/Home)",
             "Ready-to-pan-fry homestyle spiced lentil & beef shami kababs — ideal for home party catering.",
             29.99, 10.0, 10, "", ["Halal", "Frozen Uncooked", "Catering Bulk"], True, True, True, "20 patties"),
            ("ITM-008", "VND-ROYAL-PAAN", "Royal Meetha Calcutta Paan (Box of 4)", "Paan & Mukhwas",
             "Fresh betel leaves layered with gulkand rose petal preserve, coconut, fennel, cardamom & silver leaf.",
             11.99, 0.0, 8, "", ["Vegetarian", "Traditional"], False, True, True, "4 paans"),
            ("ITM-009", "VND-ROYAL-PAAN", "Saffron Karak Chai Insulated Flask (6 Cups)", "Tea, Chai & Hot Beverages",
             "Slow-brewed cardamom & saffron karak tea delivered piping hot in a party flask with cups.",
             15.99, 5.0, 12, "https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=85",
             ["Hot Beverage", "24/7"], False, True, True, "6 cups"),
            ("ITM-010", "VND-ROYAL-PAAN", "Alphonso Mango Lassi & Rose Falooda Duo", "Cold Drinks & Refreshments",
             "Thick creamy mango lassi paired with chilled basil-seed & vermicelli rose falooda.",
             13.49, 0.0, 8, "https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=85",
             ["Cold Drink", "Vegetarian"], False, True, True, "2 tall glasses"),
            ("ITM-011", "VND-MITHAI-BAKERY", "Warm Saffron Gulab Jamun & Rasmalai Box", "Desserts & Sweet Dish",
             "Melt-in-mouth cardamom milk dumplings in warm rose syrup paired with chilled pistachio rasmalai.",
             14.99, 0.0, 10, "https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=85",
             ["Vegetarian", "Sweet Dish"], False, True, False, "8 pieces"),
            ("ITM-012", "VND-MITHAI-BAKERY", "Pistachio Rose Tres Leches Celebration Cake (8-inch)", "Bakery & Cakes",
             "Ultra-moist saffron milk sponge cake topped with whipped cream and crushed Iranian pistachios.",
             39.99, 10.0, 20, "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=900&q=85",
             ["Bakery", "Party Cake"], False, True, False, "Serves 10-12"),
            ("ITM-013", "VND-MITHAI-BAKERY", "Artisan Bakery Chicken & Veg Puff Patties (12-Pack)", "Bakery & Cakes",
             "Flaky golden butter-layered puff pastry patties baked fresh every morning.",
             22.49, 0.0, 15, "", ["Halal", "Bakery"], False, True, False, "12 patties"),
            ("ITM-014", "VND-GRAND-CATERING", "Grand Home Party Buffet Tray (Biryani + BBQ + Curry + Naan)", "Buffet & Party Trays",
             "Complete hot buffet setup with chafing warmers: Chicken Biryani, Seekh Kabab, Butter Chicken, 15 Naans & Gulab Jamun.",
             189.00, 10.0, 45, "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=900&q=85",
             ["Halal", "Full Buffet", "Serves 15"], False, True, True, "Serves 15 guests"),
            ("ITM-015", "VND-GRAND-CATERING", "Family Picnic & Park BBQ Box (Wraps, Skewers & Coolers)", "Picnic & Party Packs",
             "Insulated picnic hamper with 12 BBQ tikka wraps, crispy samosas, fresh fruit salad & 6 mint lemonades.",
             74.99, 5.0, 30, "https://images.unsplash.com/photo-1529042410759-befb1204b468?auto=format&fit=crop&w=900&q=85",
             ["Halal", "Picnic Pack", "Serves 6"], False, True, True, "Serves 6"),
            ("ITM-016", "VND-MIDNIGHT-SNACKS", "Crispy Samosa Chaat & Papri Starter Platter", "Starters & Appetizers",
             "Crushed crispy samosas topped with spiced chickpeas, whipped yogurt, tamarind & mint chutneys.",
             11.49, 0.0, 12, "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
             ["Vegetarian", "24/7"], False, True, True, "2 plates"),
            ("ITM-017", "VND-MIDNIGHT-SNACKS", "Premium Masala Dry Roasted Cashews & Nimco Party Jar (1 kg)", "Dry Food & Snacks",
             "Crunchy house-spiced dry snacks, roasted cashews, chickpeas & sev sealed fresh for tea time or travel.",
             18.99, 15.0, 8, "", ["Vegan", "Dry Food", "Long Shelf Life"], False, True, True, "1 kg jar"),
            ("ITM-018", "VND-MIDNIGHT-SNACKS", "24/7 Late Night Loaded Tandoori Fries & Wings Box", "24/7 Late Night Kitchen",
             "Crispy masala fries + 10 smoky tandoori wings + garlic mayo delivered hot even at 3 AM.",
             16.99, 0.0, 15, "", ["Halal", "24/7"], False, False, True, "1 mega box"),
        ]

        menu_docs = []
        for (
            item_id, vendor_id, name, cat, desc, price, disc, prep, img_raw, tags,
            frozen, catering, is_24_7, serving,
        ) in raw_items:
            media = resolve_dish_media(name, cat, img_raw)
            eff_price = round(price * (1.0 - disc / 100.0), 2)
            menu_docs.append(
                {
                    "item_id": item_id,
                    "vendor_id": vendor_id,
                    "name": name,
                    "category": cat,
                    "description": desc,
                    "price": price,
                    "discount_pct": disc,
                    "effective_price": eff_price,
                    "prep_mins": prep,
                    "image_url": media["image_url"],
                    "gallery_images": media["gallery_images"],
                    "image_source": media["image_source"],
                    "video_url": media["video_url"],
                    "video_source": media["video_source"],
                    "dietary_tags": tags,
                    "is_frozen_uncooked": frozen,
                    "is_catering_available": catering,
                    "is_24_7": is_24_7,
                    "serving_size": serving,
                    "available": True,
                    "created_at": now,
                    "updated_at": now,
                }
            )
        self.db.menu_items.insert_many(menu_docs)

        # 3. Seed 3 Customer Profiles (with Loyalty Tiers & Personal Offers)
        users = [
            {
                "user_id": "USR-1001",
                "name": "Zainab Malik",
                "email": "zainab.malik@example.ca",
                "phone": "416-555-0211",
                "default_address": "120 Adelaide St W, Toronto, ON",
                "city": "Toronto",
                "region": "ON",
                "lat": 43.6496,
                "lng": -79.3835,
                "dietary_preferences": ["Halal", "Spicy"],
                "loyalty_tier": "Gold",
                "loyalty_points": 540,
                "lifetime_spend": 462.50,
                "orders_count": 9,
                "voucher_credit_cad": 10.00,
                "personal_offers": [
                    {"code": "GOLD6", "label": "Automatic 6% Gold Member Discount on every order"},
                    {"code": "PARTY15", "label": "15% Off Home Party Catering & Buffets ($75+)"},
                ],
                "created_at": now,
            },
            {
                "user_id": "USR-1002",
                "name": "David Tremblay",
                "email": "david.tremblay@example.ca",
                "phone": "647-555-0344",
                "default_address": "77 City Centre Dr, Mississauga, ON",
                "city": "Mississauga",
                "region": "ON",
                "lat": 43.5931,
                "lng": -79.6425,
                "dietary_preferences": ["BBQ", "Desserts"],
                "loyalty_tier": "Silver",
                "loyalty_points": 210,
                "lifetime_spend": 185.00,
                "orders_count": 4,
                "voucher_credit_cad": 0.00,
                "personal_offers": [
                    {"code": "SILVER3", "label": "Automatic 3% Silver Member Reward"},
                    {"code": "WELCOME10", "label": "10% Off Orders Over $20"},
                ],
                "created_at": now,
            },
            {
                "user_id": "USR-1003",
                "name": "Priya Sharma",
                "email": "priya.sharma@example.ca",
                "phone": "416-555-0820",
                "default_address": "88 Queens Quay W, Toronto, ON",
                "city": "Toronto",
                "region": "ON",
                "lat": 43.6406,
                "lng": -79.3802,
                "dietary_preferences": ["Vegetarian", "Sweets", "Chai"],
                "loyalty_tier": "Bronze",
                "loyalty_points": 65,
                "lifetime_spend": 68.00,
                "orders_count": 2,
                "voucher_credit_cad": 5.00,
                "personal_offers": [
                    {"code": "WELCOME10", "label": "10% Off Your Next Order ($20+)"},
                ],
                "created_at": now,
            },
        ]
        self.db.users.insert_many(users)

        # 4. Seed 4 Realistic Multi-Vendor Historical Orders (with Exact Settlement Splits!)
        seeded_orders = [
            {
                "order_number": "CK-ORD-5001",
                "user_id": "USR-1001",
                "customer_name": "Zainab Malik",
                "customer_email": "zainab.malik@example.ca",
                "delivery_address": "120 Adelaide St W, Toronto, ON",
                "city": "Toronto",
                "region": "ON",
                "customer_geo": {"lat": 43.6496, "lng": -79.3835},
                "is_mix_and_match": True,
                "items": [
                    {"item_id": "ITM-001", "vendor_id": "VND-LAHORI-BBQ", "vendor_name": "Lahori Charcoal BBQ & Grill", "name": "Charcoal Beef Seekh Kabab Platter (6 Skewers)", "category": "BBQ & Charcoal Grill", "quantity": 2, "unit_price": 19.79, "line_total": 39.58},
                    {"item_id": "ITM-008", "vendor_id": "VND-ROYAL-PAAN", "vendor_name": "Royal Paan, Karak Chai & Coolers", "name": "Royal Meetha Calcutta Paan (Box of 4)", "category": "Paan & Mukhwas", "quantity": 1, "unit_price": 11.99, "line_total": 11.99},
                    {"item_id": "ITM-009", "vendor_id": "VND-ROYAL-PAAN", "vendor_name": "Royal Paan, Karak Chai & Coolers", "name": "Saffron Karak Chai Insulated Flask (6 Cups)", "category": "Tea, Chai & Hot Beverages", "quantity": 1, "unit_price": 15.19, "line_total": 15.19},
                ],
                "vendor_splits": [
                    {"vendor_id": "VND-LAHORI-BBQ", "vendor_name": "Lahori Charcoal BBQ & Grill", "gross_food": 39.58, "commission_pct": 15.0, "platform_cut": 5.94, "vendor_payout": 33.64},
                    {"vendor_id": "VND-ROYAL-PAAN", "vendor_name": "Royal Paan, Karak Chai & Coolers", "gross_food": 27.18, "commission_pct": 14.0, "platform_cut": 3.81, "vendor_payout": 23.37},
                ],
                "delivery_partner_id": "skip_the_dishes",
                "delivery_partner_name": "SkipTheDishes Canada",
                "food_subtotal": 66.76,
                "discount_amount": 4.01,
                "delivery_fee": 8.95,
                "driver_tip": 7.00,
                "tax_rate_pct": 13.0,
                "tax_amount": 9.32,
                "grand_total": 88.02,
                "platform_commission_total": 9.75,
                "vendor_payout_total": 57.01,
                "delivery_payout_total": 15.95,
                "refund_amount": 0.0,
                "net_platform_profit": 9.75,
                "eta_label": "38–48 mins (2 Kitchens · 6.8 km)",
                "payment_method_label": "Visa •••• 4242",
                "payment_status": "CAPTURED",
                "status": "DELIVERED",
                "created_at": (now_dt - timedelta(days=3)).isoformat(),
                "updated_at": (now_dt - timedelta(days=3) + timedelta(minutes=44)).isoformat(),
                "events": [
                    {"stage": "ORDER_PLACED", "actor": "PaymentGateway", "message": "Captured $88.02 via Visa •••• 4242 (Mix & Match across 2 kitchens).", "created_at": (now_dt - timedelta(days=3)).isoformat()},
                    {"stage": "DISPATCHED", "actor": "SkipTheDishes", "message": "Multi-stop courier assigned: Royal Paan -> Lahori BBQ -> Customer.", "created_at": (now_dt - timedelta(days=3, minutes=-15)).isoformat()},
                    {"stage": "DELIVERED", "actor": "SkipTheDishes", "message": "Delivered hot in 42 mins. Settlement credited: Platform $9.75, Vendors $57.01, Delivery $15.95.", "created_at": (now_dt - timedelta(days=3, minutes=-42)).isoformat()},
                ],
            },
            {
                "order_number": "CK-ORD-5002",
                "user_id": "USR-1002",
                "customer_name": "David Tremblay",
                "customer_email": "david.tremblay@example.ca",
                "delivery_address": "77 City Centre Dr, Mississauga, ON",
                "city": "Mississauga",
                "region": "ON",
                "customer_geo": {"lat": 43.5931, "lng": -79.6425},
                "is_mix_and_match": False,
                "items": [
                    {"item_id": "ITM-004", "vendor_id": "VND-AMMI-HOME", "vendor_name": "Ammi's Home Kitchen & Frozen Pantry", "name": "Ammi's Hyderabadi Dum Mutton Biryani", "category": "Biryani & Rice", "quantity": 2, "unit_price": 19.49, "line_total": 38.98},
                    {"item_id": "ITM-006", "vendor_id": "VND-AMMI-HOME", "vendor_name": "Ammi's Home Kitchen & Frozen Pantry", "name": "Frozen Uncooked Punjabi Samosas (24-Piece Party Pack)", "category": "Frozen Uncooked (Catering/Home)", "quantity": 1, "unit_price": 21.99, "line_total": 21.99},
                ],
                "vendor_splits": [
                    {"vendor_id": "VND-AMMI-HOME", "vendor_name": "Ammi's Home Kitchen & Frozen Pantry", "gross_food": 60.97, "commission_pct": 12.0, "platform_cut": 7.32, "vendor_payout": 53.65},
                ],
                "delivery_partner_id": "uber_eats",
                "delivery_partner_name": "Uber Eats Direct",
                "food_subtotal": 60.97,
                "discount_amount": 1.83,
                "delivery_fee": 4.95,
                "driver_tip": 5.00,
                "tax_rate_pct": 13.0,
                "tax_amount": 8.33,
                "grand_total": 77.42,
                "platform_commission_total": 7.32,
                "vendor_payout_total": 53.65,
                "delivery_payout_total": 9.95,
                "refund_amount": 0.0,
                "net_platform_profit": 7.32,
                "eta_label": "30–38 mins (1 Kitchen · 1.4 km)",
                "payment_method_label": "Mastercard •••• 8819",
                "payment_status": "CAPTURED",
                "status": "DELIVERED",
                "created_at": (now_dt - timedelta(days=2)).isoformat(),
                "updated_at": (now_dt - timedelta(days=2) + timedelta(minutes=34)).isoformat(),
                "events": [
                    {"stage": "ORDER_PLACED", "actor": "PaymentGateway", "message": "Captured $77.42 via Mastercard •••• 8819.", "created_at": (now_dt - timedelta(days=2)).isoformat()},
                    {"stage": "DELIVERED", "actor": "Uber Eats Direct", "message": "Delivered hot Biryani + insulated Frozen Samosa Pack in 33 mins.", "created_at": (now_dt - timedelta(days=2, minutes=-33)).isoformat()},
                ],
            },
            {
                "order_number": "CK-ORD-5003",
                "user_id": "USR-1001",
                "customer_name": "Zainab Malik",
                "customer_email": "zainab.malik@example.ca",
                "delivery_address": "120 Adelaide St W, Toronto, ON",
                "city": "Toronto",
                "region": "ON",
                "customer_geo": {"lat": 43.6496, "lng": -79.3835},
                "is_mix_and_match": False,
                "items": [
                    {"item_id": "ITM-014", "vendor_id": "VND-GRAND-CATERING", "vendor_name": "Grand Feast Buffet & Picnic Catering Co.", "name": "Grand Home Party Buffet Tray (Biryani + BBQ + Curry + Naan)", "category": "Buffet & Party Trays", "quantity": 1, "unit_price": 170.10, "line_total": 170.10},
                ],
                "vendor_splits": [
                    {"vendor_id": "VND-GRAND-CATERING", "vendor_name": "Grand Feast Buffet & Picnic Catering Co.", "gross_food": 170.10, "commission_pct": 16.0, "platform_cut": 27.22, "vendor_payout": 142.88},
                ],
                "delivery_partner_id": "cloudkitchen_fleet",
                "delivery_partner_name": "CloudKitchen Express Fleet (24/7)",
                "food_subtotal": 170.10,
                "discount_amount": 10.21,
                "delivery_fee": 4.25,
                "driver_tip": 15.00,
                "tax_rate_pct": 13.0,
                "tax_amount": 21.34,
                "grand_total": 200.48,
                "platform_commission_total": 27.22,
                "vendor_payout_total": 142.88,
                "delivery_payout_total": 19.25,
                "refund_amount": 0.0,
                "net_platform_profit": 27.22,
                "eta_label": "55–65 mins (Catering Van · 2.1 km)",
                "payment_method_label": "Visa •••• 4242",
                "payment_status": "CAPTURED",
                "status": "DELIVERED",
                "created_at": (now_dt - timedelta(days=1)).isoformat(),
                "updated_at": (now_dt - timedelta(days=1) + timedelta(minutes=58)).isoformat(),
                "events": [
                    {"stage": "ORDER_PLACED", "actor": "PaymentGateway", "message": "Captured $200.48 for 15-guest Home Party Buffet Tray.", "created_at": (now_dt - timedelta(days=1)).isoformat()},
                    {"stage": "DELIVERED", "actor": "CloudKitchen Fleet", "message": "Buffet trays set up hot with chafing warmers on time.", "created_at": (now_dt - timedelta(days=1, minutes=-58)).isoformat()},
                ],
            },
            {
                "order_number": "CK-ORD-5004",
                "user_id": "USR-1003",
                "customer_name": "Priya Sharma",
                "customer_email": "priya.sharma@example.ca",
                "delivery_address": "88 Queens Quay W, Toronto, ON",
                "city": "Toronto",
                "region": "ON",
                "customer_geo": {"lat": 43.6406, "lng": -79.3802},
                "is_mix_and_match": True,
                "items": [
                    {"item_id": "ITM-011", "vendor_id": "VND-MITHAI-BAKERY", "vendor_name": "Desi Mithai & Artisan Bakery House", "name": "Warm Saffron Gulab Jamun & Rasmalai Box", "category": "Desserts & Sweet Dish", "quantity": 1, "unit_price": 14.99, "line_total": 14.99},
                    {"item_id": "ITM-016", "vendor_id": "VND-MIDNIGHT-SNACKS", "vendor_name": "24/7 Street Chaat & Dry Snacks Hub", "name": "Crispy Samosa Chaat & Papri Starter Platter", "category": "Starters & Appetizers", "quantity": 2, "unit_price": 11.49, "line_total": 22.98},
                ],
                "vendor_splits": [
                    {"vendor_id": "VND-MITHAI-BAKERY", "vendor_name": "Desi Mithai & Artisan Bakery House", "gross_food": 14.99, "commission_pct": 15.0, "platform_cut": 2.25, "vendor_payout": 12.74},
                    {"vendor_id": "VND-MIDNIGHT-SNACKS", "vendor_name": "24/7 Street Chaat & Dry Snacks Hub", "gross_food": 22.98, "commission_pct": 15.0, "platform_cut": 3.45, "vendor_payout": 19.53},
                ],
                "delivery_partner_id": "doordash_drive",
                "delivery_partner_name": "DoorDash Drive",
                "food_subtotal": 37.97,
                "discount_amount": 0.0,
                "delivery_fee": 9.85,
                "driver_tip": 4.00,
                "tax_rate_pct": 13.0,
                "tax_amount": 6.22,
                "grand_total": 58.04,
                "platform_commission_total": 5.70,
                "vendor_payout_total": 32.27,
                "delivery_payout_total": 13.85,
                "refund_amount": 0.0,
                "net_platform_profit": 5.70,
                "eta_label": "42–52 mins (2 Kitchens · 12.4 km)",
                "payment_method_label": "Amex •••• 3001",
                "payment_status": "CAPTURED",
                "status": "OUT_FOR_DELIVERY",
                "created_at": (now_dt - timedelta(hours=1)).isoformat(),
                "updated_at": (now_dt - timedelta(minutes=15)).isoformat(),
                "events": [
                    {"stage": "ORDER_PLACED", "actor": "PaymentGateway", "message": "Captured $58.04 via Amex •••• 3001.", "created_at": (now_dt - timedelta(hours=1)).isoformat()},
                    {"stage": "OUT_FOR_DELIVERY", "actor": "DoorDash Drive", "message": "Courier picked up from both kitchens and is 8 mins away.", "created_at": (now_dt - timedelta(minutes=15)).isoformat()},
                ],
            },
        ]
        self.db.orders.insert_many(seeded_orders)

        # 5. Seed 1 Advance Catering Pre-Booking
        self.db.catering_bookings.insert_one(
            {
                "booking_number": "CAT-2001",
                "user_id": "USR-1001",
                "vendor_id": "VND-GRAND-CATERING",
                "vendor_name": "Grand Feast Buffet & Picnic Catering Co.",
                "customer_name": "Zainab Malik",
                "customer_email": "zainab.malik@example.ca",
                "event_type": "Home Anniversary Party",
                "service_style": "Full Buffet Setup",
                "event_date": (now_dt + timedelta(days=10)).strftime("%Y-%m-%d"),
                "event_time": "19:00",
                "guest_count": 45,
                "venue_address": "120 Adelaide St W, Party Room, Toronto, ON",
                "region": "ON",
                "selected_dishes": ["Mutton Biryani", "Charcoal Seekh Kabab", "Butter Chicken", "Meetha Paan Station", "Gulab Jamun"],
                "per_guest_rate": 24.50,
                "subtotal": 1102.50,
                "tax_amount": 143.33,
                "total_amount": 1245.83,
                "amount_paid_now": 373.75,
                "balance_due": 872.08,
                "platform_cut": 176.40,
                "vendor_payout": 926.10,
                "pay_mode": "DEPOSIT_30",
                "status": "CONFIRMED",
                "notes": "Please include warming chafing dishes and separate vegetarian tray.",
                "created_at": now,
                "updated_at": now,
            }
        )

        # 6. Seed Reviews & Continuous Learning Insights
        self.db.reviews.insert_many(
            [
                {
                    "review_id": "REV-101",
                    "order_id": "CK-ORD-5001",
                    "vendor_id": "VND-LAHORI-BBQ",
                    "vendor_name": "Lahori Charcoal BBQ & Grill",
                    "user_id": "USR-1001",
                    "customer_name": "Zainab Malik",
                    "rating": 5,
                    "comment": "Seekh kababs arrived piping hot even combined with Royal Paan in the same delivery!",
                    "created_at": (now_dt - timedelta(days=2)).isoformat(),
                },
                {
                    "review_id": "REV-102",
                    "order_id": "CK-ORD-5002",
                    "vendor_id": "VND-AMMI-HOME",
                    "vendor_name": "Ammi's Home Kitchen & Frozen Pantry",
                    "user_id": "USR-1002",
                    "customer_name": "David Tremblay",
                    "rating": 5,
                    "comment": "Biryani tasted genuinely homemade and the frozen uncooked samosas air-fried crisp in 9 minutes.",
                    "created_at": (now_dt - timedelta(days=1)).isoformat(),
                },
                {
                    "review_id": "REV-103",
                    "order_id": "CK-ORD-5004",
                    "vendor_id": "VND-MIDNIGHT-SNACKS",
                    "vendor_name": "24/7 Street Chaat & Dry Snacks Hub",
                    "user_id": "USR-1003",
                    "customer_name": "Priya Sharma",
                    "rating": 3,
                    "comment": "Samosa chaat tasted good, but tamarind chutney spilled slightly during courier transfer.",
                    "created_at": now,
                },
            ]
        )

        self.db.disputes.insert_one(
            {
                "ticket_number": "TKT-9001",
                "order_id": "CK-ORD-5004",
                "user_id": "USR-1003",
                "customer_name": "Priya Sharma",
                "vendor_id": "VND-MIDNIGHT-SNACKS",
                "vendor_name": "24/7 Street Chaat & Dry Snacks Hub",
                "issue_type": "QUALITY_OR_COLD_FOOD",
                "description": "Chutney container lid popped open slightly during multi-stop delivery.",
                "requested_resolution": "LOYALTY_VOUCHER",
                "status": "OPEN",
                "resolution": "",
                "refund_issued": 0.0,
                "admin_note": "",
                "created_at": now,
                "updated_at": now,
            }
        )

        self.db.learning_insights.insert_many(
            [
                {
                    "insight_id": "LRN-001",
                    "category": "Packaging & Multi-Stop Quality",
                    "source_vendor": "24/7 Street Chaat & Dry Snacks Hub",
                    "lesson": "Separate liquid chutneys and hot crispy items into tamper-sealed leakproof cups on all multi-vendor orders.",
                    "impact": "Reduces spillover complaints by 68% across all 6 partner kitchens.",
                    "created_at": now,
                },
                {
                    "insight_id": "LRN-002",
                    "category": "Menu Photography Conversion",
                    "source_vendor": "Platform Media Engine",
                    "lesson": "Auto-applied Built-in Studio Food Photos to 6 home-chef dishes missing vendor snaps — increased cart add rate by +34%.",
                    "impact": "Ensures every home chef competes visually with major restaurants from day 1.",
                    "created_at": now,
                },
            ]
        )
