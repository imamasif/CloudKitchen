"""Platform configuration: Canadian & US regions, tax tables, delivery fleets, food categories & business types."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent
APP_VERSION = "1.0.0"

MONGO_URI = os.getenv("MONGO_URI", "mongodb://127.0.0.1:27017")
MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "cloudkitchen")

DISH_CATEGORIES: list[str] = [
    "BBQ & Charcoal Grill",
    "Curry & Traditional",
    "Biryani & Rice",
    "Starters & Appetizers",
    "Desserts & Sweet Dish",
    "Paan & Mukhwas",
    "Tea, Chai & Hot Beverages",
    "Cold Drinks & Refreshments",
    "Bakery & Cakes",
    "Dry Food & Snacks",
    "Frozen Uncooked (Catering/Home)",
    "Buffet & Party Trays",
    "Home Party Catering",
    "Picnic & Party Packs",
    "24/7 Late Night Kitchen",
]

VENDOR_BUSINESS_TYPES: list[str] = [
    "Home Kitchen / Private Chef",
    "Restaurant & Grill",
    "Bakery & Sweet Shop",
    "Catering & Buffet House",
    "Frozen & Dry Food Producer",
    "Paan, Tea & Refreshments",
    "24/7 Cloud Kitchen",
]

DELIVERY_PARTNERS: dict[str, dict[str, Any]] = {
    "skip_the_dishes": {
        "id": "skip_the_dishes",
        "name": "SkipTheDishes Canada",
        "short": "SkipTheDishes",
        "color": "#f97316",
        "coverage": "Canada-wide (24/7 Metro)",
        "base_fee": 3.49,
        "per_km_fee": 0.65,
        "multi_stop_fee": 2.25,
        "avg_speed_kmh": 28.0,
        "dispatch_buffer_mins": 7,
        "available_24_7": True,
    },
    "uber_eats": {
        "id": "uber_eats",
        "name": "Uber Eats Direct",
        "short": "Uber Eats",
        "color": "#16a34a",
        "coverage": "Canada & USA (24/7)",
        "base_fee": 3.99,
        "per_km_fee": 0.72,
        "multi_stop_fee": 2.50,
        "avg_speed_kmh": 31.0,
        "dispatch_buffer_mins": 6,
        "available_24_7": True,
    },
    "doordash_drive": {
        "id": "doordash_drive",
        "name": "DoorDash Drive",
        "short": "DoorDash",
        "color": "#ef4444",
        "coverage": "Canada & USA (24/7)",
        "base_fee": 3.79,
        "per_km_fee": 0.68,
        "multi_stop_fee": 2.40,
        "avg_speed_kmh": 29.0,
        "dispatch_buffer_mins": 7,
        "available_24_7": True,
    },
    "cloudkitchen_fleet": {
        "id": "cloudkitchen_fleet",
        "name": "CloudKitchen Express Fleet (24/7)",
        "short": "CK Express 24/7",
        "color": "#2563eb",
        "coverage": "Canada Metro + Catering Vans",
        "base_fee": 2.99,
        "per_km_fee": 0.55,
        "multi_stop_fee": 1.75,
        "avg_speed_kmh": 30.0,
        "dispatch_buffer_mins": 5,
        "available_24_7": True,
    },
    "self_pickup": {
        "id": "self_pickup",
        "name": "Customer Self-Pickup",
        "short": "Self-Pickup",
        "color": "#64748b",
        "coverage": "Direct from Kitchen",
        "base_fee": 0.0,
        "per_km_fee": 0.0,
        "multi_stop_fee": 0.0,
        "avg_speed_kmh": 35.0,
        "dispatch_buffer_mins": 0,
        "available_24_7": True,
    },
}

# Canada Provincial GST/HST/QST + US Expansion State Tax Rates
REGION_TAX_RATES: dict[str, dict[str, Any]] = {
    "ON": {"country": "CA", "label": "Ontario (13% HST)", "rate": 0.13},
    "BC": {"country": "CA", "label": "British Columbia (5% GST + 7% PST)", "rate": 0.12},
    "AB": {"country": "CA", "label": "Alberta (5% GST)", "rate": 0.05},
    "QC": {"country": "CA", "label": "Quebec (5% GST + 9.975% QST)", "rate": 0.14975},
    "NS": {"country": "CA", "label": "Nova Scotia (15% HST)", "rate": 0.15},
    "MB": {"country": "CA", "label": "Manitoba (12% GST/PST)", "rate": 0.12},
    "SK": {"country": "CA", "label": "Saskatchewan (11% GST/PST)", "rate": 0.11},
    "NY": {"country": "US", "label": "New York, USA (8.875% Tax)", "rate": 0.08875},
    "IL": {"country": "US", "label": "Illinois, USA (10.25% Tax)", "rate": 0.1025},
    "TX": {"country": "US", "label": "Texas, USA (8.25% Tax)", "rate": 0.0825},
}

CITY_PRESETS: list[dict[str, Any]] = [
    {"id": "toronto_dt", "label": "Toronto Downtown, ON", "region": "ON", "country": "CA", "lat": 43.6532, "lng": -79.3832},
    {"id": "mississauga", "label": "Mississauga, ON", "region": "ON", "country": "CA", "lat": 43.5890, "lng": -79.6441},
    {"id": "brampton", "label": "Brampton, ON", "region": "ON", "country": "CA", "lat": 43.7315, "lng": -79.7624},
    {"id": "scarborough", "label": "Scarborough, ON", "region": "ON", "country": "CA", "lat": 43.7731, "lng": -79.2578},
    {"id": "ottawa", "label": "Ottawa, ON", "region": "ON", "country": "CA", "lat": 45.4215, "lng": -75.6972},
    {"id": "montreal", "label": "Montreal, QC", "region": "QC", "country": "CA", "lat": 45.5017, "lng": -73.5673},
    {"id": "vancouver", "label": "Vancouver, BC", "region": "BC", "country": "CA", "lat": 49.2827, "lng": -123.1207},
    {"id": "calgary", "label": "Calgary, AB", "region": "AB", "country": "CA", "lat": 51.0447, "lng": -114.0719},
    {"id": "new_york", "label": "New York City, NY (USA)", "region": "NY", "country": "US", "lat": 40.7128, "lng": -74.0060},
    {"id": "chicago", "label": "Chicago, IL (USA)", "region": "IL", "country": "US", "lat": 41.8781, "lng": -87.6298},
]

PROMO_CODES: dict[str, dict[str, Any]] = {
    "WELCOME10": {"pct": 10.0, "min_subtotal": 20.0, "label": "10% Off First CloudKitchen Order"},
    "PARTY15": {"pct": 15.0, "min_subtotal": 75.0, "label": "15% Off Party & Bulk Orders ($75+)"},
    "LOYAL5": {"pct": 5.0, "min_subtotal": 15.0, "label": "5% Returning Member Reward"},
}

LOYALTY_TIERS: list[dict[str, Any]] = [
    {"name": "Bronze", "min_spend": 0.0, "auto_discount_pct": 0.0},
    {"name": "Silver", "min_spend": 150.0, "auto_discount_pct": 3.0},
    {"name": "Gold", "min_spend": 400.0, "auto_discount_pct": 6.0},
    {"name": "VIP", "min_spend": 900.0, "auto_discount_pct": 10.0},
]

DEFAULT_PLATFORM_SETTINGS: dict[str, Any] = {
    "platform_name": "CloudKitchen Canada & USA",
    "default_commission_pct": 15.0,
    "service_guarantee_delay_threshold_mins": 20,
    "auto_delay_voucher_cad": 7.50,
    "catering_deposit_pct": 30.0,
    "currency": "CAD",
}


def get_tax_info(region: str) -> dict[str, Any]:
    return REGION_TAX_RATES.get(region.upper().strip(), REGION_TAX_RATES["ON"])


def get_loyalty_tier(lifetime_spend: float) -> dict[str, Any]:
    tier = LOYALTY_TIERS[0]
    for t in LOYALTY_TIERS:
        if lifetime_spend >= t["min_spend"]:
            tier = t
    return tier
