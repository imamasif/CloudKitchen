"""Google Lat/Lng geolocation math, nearest-vendor ranking, and multi-vendor mix-and-match ETA calculator."""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

from app.config import DELIVERY_PARTNERS


def _fmt_clock(dt: datetime) -> str:
    return dt.strftime("%I:%M %p").lstrip("0")


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in kilometers between two GPS coordinates."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    # Apply 1.24 urban road-routing factor over straight-line distance
    return round(r * c * 1.24, 2)


def google_maps_url(lat: float, lng: float) -> str:
    return f"https://www.google.com/maps?q={lat:.5f},{lng:.5f}"


def compute_multi_vendor_eta_and_quotes(
    *,
    customer_lat: float,
    customer_lng: float,
    vendor_stops: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Compute transparent preparation + multi-stop pickup route time & live delivery partner quotes
    when a customer mixes and matches dishes from 1 or multiple kitchens.

    `vendor_stops`: list of {vendor_id, name, lat, lng, max_prep_mins, item_count}
    """
    if not vendor_stops:
        return {
            "vendor_count": 0,
            "is_mix_and_match": False,
            "total_route_km": 0.0,
            "parallel_prep_mins": 0,
            "handoff_mins": 0,
            "stop_breakdown": [],
            "partner_quotes": [],
        }

    # Order multi-vendor pickups nearest-neighbor from furthest vendor toward the customer
    enriched = []
    for v in vendor_stops:
        d_cust = haversine_km(customer_lat, customer_lng, float(v["lat"]), float(v["lng"]))
        enriched.append({**v, "distance_to_customer_km": d_cust})

    # Courier visits furthest kitchen first, chains through intermediate kitchens, then delivers to customer
    ordered = sorted(enriched, key=lambda x: x["distance_to_customer_km"], reverse=True)
    route_km = 0.0
    for idx in range(len(ordered) - 1):
        a, b = ordered[idx], ordered[idx + 1]
        leg = haversine_km(float(a["lat"]), float(a["lng"]), float(b["lat"]), float(b["lng"]))
        route_km += leg
    # Final leg from last kitchen to customer
    last_leg = ordered[-1]["distance_to_customer_km"]
    route_km = round(route_km + last_leg, 2)

    # Kitchens cook in parallel -> prep time is max prep across selected kitchens
    parallel_prep_mins = max(int(v.get("max_prep_mins", 15)) for v in ordered)
    # Extra 5 min pickup handoff per additional vendor stop
    extra_stops = max(0, len(ordered) - 1)
    handoff_mins = extra_stops * 5

    stop_breakdown = [
        {
            "vendor_id": v["vendor_id"],
            "vendor_name": v["name"],
            "distance_km": v["distance_to_customer_km"],
            "prep_mins": int(v.get("max_prep_mins", 15)),
            "item_count": int(v.get("item_count", 1)),
            "maps_url": google_maps_url(float(v["lat"]), float(v["lng"])),
        }
        for v in ordered
    ]

    now_local = datetime.now()
    ready_at_dt = now_local + timedelta(minutes=parallel_prep_mins)
    ready_at_label = _fmt_clock(ready_at_dt)

    partner_quotes: list[dict[str, Any]] = []
    for p in DELIVERY_PARTNERS.values():
        if p["id"] == "self_pickup":
            fee = 0.0
            drive_mins = 0
            eta_min = parallel_prep_mins
            eta_max = parallel_prep_mins + 5
        else:
            fee = round(p["base_fee"] + (route_km * p["per_km_fee"]) + (extra_stops * p["multi_stop_fee"]), 2)
            drive_mins = max(6, int(round((route_km / float(p["avg_speed_kmh"])) * 60.0)))
            eta_min = int(parallel_prep_mins + drive_mins + handoff_mins + p["dispatch_buffer_mins"])
            eta_max = eta_min + 8 + (extra_stops * 2)

        arr_start = _fmt_clock(now_local + timedelta(minutes=eta_min))
        arr_end = _fmt_clock(now_local + timedelta(minutes=eta_max))

        partner_quotes.append(
            {
                "partner_id": p["id"],
                "name": p["name"],
                "short": p["short"],
                "color": p["color"],
                "coverage": p["coverage"],
                "delivery_fee": fee,
                "drive_mins": drive_mins,
                "eta_min_mins": eta_min,
                "eta_max_mins": eta_max,
                "eta_label": f"{eta_min}–{eta_max} mins",
                "ready_at_time": ready_at_label,
                "arrival_window": f"{arr_start} – {arr_end}",
                "available_24_7": p["available_24_7"],
            }
        )

    partner_quotes.sort(key=lambda x: (x["partner_id"] == "self_pickup", x["delivery_fee"]))

    return {
        "vendor_count": len(ordered),
        "is_mix_and_match": len(ordered) > 1,
        "total_route_km": route_km,
        "parallel_prep_mins": parallel_prep_mins,
        "ready_at_time": ready_at_label,
        "handoff_mins": handoff_mins,
        "stop_breakdown": stop_breakdown,
        "partner_quotes": partner_quotes,
    }
