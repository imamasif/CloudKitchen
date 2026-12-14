"""Google Lat/Lng geolocation math, nearest-vendor ranking, and per-vendor multi-kitchen ETA & delivery fee calculator."""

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
    Compute transparent preparation + per-vendor separate delivery quotes when a customer
    orders from 1 or multiple kitchens located at different addresses.

    `vendor_stops`: list of {vendor_id, name, lat, lng, max_prep_mins, item_count, address?, city?}
    """
    if not vendor_stops:
        return {
            "vendor_count": 0,
            "is_mix_and_match": False,
            "total_route_km": 0.0,
            "parallel_prep_mins": 0,
            "handoff_mins": 0,
            "multi_vendor_delivery_notice": "",
            "stop_breakdown": [],
            "partner_quotes": [],
        }

    enriched = []
    for v in vendor_stops:
        d_cust = haversine_km(customer_lat, customer_lng, float(v["lat"]), float(v["lng"]))
        enriched.append({**v, "distance_to_customer_km": d_cust})

    # Order nearest kitchen first for clear customer readability; total distance sums each separate leg
    ordered = sorted(enriched, key=lambda x: x["distance_to_customer_km"])
    route_km = round(sum(float(v["distance_to_customer_km"]) for v in ordered), 2)

    # Kitchens cook in parallel -> overall ready time is max prep across selected kitchens
    parallel_prep_mins = max(int(v.get("max_prep_mins", 15)) for v in ordered)
    extra_stops = max(0, len(ordered) - 1)
    handoff_mins = extra_stops * 5

    now_local = datetime.now()
    ready_at_dt = now_local + timedelta(minutes=parallel_prep_mins)
    ready_at_label = _fmt_clock(ready_at_dt)

    stop_breakdown = []
    for v in ordered:
        v_prep = int(v.get("max_prep_mins", 15))
        stop_breakdown.append(
            {
                "vendor_id": v["vendor_id"],
                "vendor_name": v["name"],
                "city": v.get("city", ""),
                "address": v.get("address", ""),
                "distance_km": v["distance_to_customer_km"],
                "prep_mins": v_prep,
                "ready_at_time": _fmt_clock(now_local + timedelta(minutes=v_prep)),
                "item_count": int(v.get("item_count", 1)),
                "maps_url": google_maps_url(float(v["lat"]), float(v["lng"])),
            }
        )

    is_multi = len(ordered) > 1
    partner_quotes: list[dict[str, Any]] = []
    for p in DELIVERY_PARTNERS.values():
        vendor_delivery_fees: list[dict[str, Any]] = []
        if p["id"] == "self_pickup":
            fee = 0.0
            drive_mins = 0
            eta_min = parallel_prep_mins
            eta_max = parallel_prep_mins + 5
            for v in ordered:
                v_prep = int(v.get("max_prep_mins", 15))
                v_ready = _fmt_clock(now_local + timedelta(minutes=v_prep))
                vendor_delivery_fees.append(
                    {
                        "vendor_id": v["vendor_id"],
                        "vendor_name": v["name"],
                        "distance_km": v["distance_to_customer_km"],
                        "prep_mins": v_prep,
                        "delivery_fee": 0.0,
                        "eta_label": f"{v_prep}–{v_prep + 5} mins",
                        "ready_at_time": v_ready,
                        "arrival_window": f"Pickup by {v_ready}",
                    }
                )
        else:
            # Separate delivery dispatch per kitchen location!
            total_fee = 0.0
            max_eta_min = 0
            max_drive = 0
            for v in ordered:
                v_km = float(v["distance_to_customer_km"])
                v_prep = int(v.get("max_prep_mins", 15))
                v_fee = round(p["base_fee"] + (v_km * p["per_km_fee"]), 2)
                v_drive = max(6, int(round((v_km / float(p["avg_speed_kmh"])) * 60.0)))
                v_eta_min = int(v_prep + v_drive + p["dispatch_buffer_mins"])
                v_eta_max = v_eta_min + 8
                v_ready = _fmt_clock(now_local + timedelta(minutes=v_prep))
                v_arr_start = _fmt_clock(now_local + timedelta(minutes=v_eta_min))
                v_arr_end = _fmt_clock(now_local + timedelta(minutes=v_eta_max))

                total_fee = round(total_fee + v_fee, 2)
                max_eta_min = max(max_eta_min, v_eta_min)
                max_drive = max(max_drive, v_drive)
                vendor_delivery_fees.append(
                    {
                        "vendor_id": v["vendor_id"],
                        "vendor_name": v["name"],
                        "distance_km": v_km,
                        "prep_mins": v_prep,
                        "delivery_fee": v_fee,
                        "eta_label": f"{v_eta_min}–{v_eta_max} mins",
                        "ready_at_time": v_ready,
                        "arrival_window": f"{v_arr_start} – {v_arr_end}",
                    }
                )

            fee = total_fee
            drive_mins = max_drive
            eta_min = max_eta_min
            eta_max = eta_min + 8 + (extra_stops * 2)

        arr_start = _fmt_clock(now_local + timedelta(minutes=eta_min))
        arr_end = _fmt_clock(now_local + timedelta(minutes=eta_max))
        extra_delivery_fee = round(max(0.0, fee - (vendor_delivery_fees[0]["delivery_fee"] if vendor_delivery_fees else 0.0)), 2)

        partner_quotes.append(
            {
                "partner_id": p["id"],
                "name": p["name"],
                "short": p["short"],
                "color": p["color"],
                "coverage": p["coverage"],
                "delivery_fee": fee,
                "extra_multi_vendor_fee": extra_delivery_fee,
                "vendor_delivery_fees": vendor_delivery_fees,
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

    best_del = next((q for q in partner_quotes if q["partner_id"] != "self_pickup"), None)
    notice = ""
    if is_multi and best_del:
        notice = (
            f"You selected dishes from {len(ordered)} different kitchens at separate locations. "
            f"Each kitchen requires its own separate delivery (+${best_del['extra_multi_vendor_fee']:.2f} extra delivery). "
            f"Your single tip & GST/HST are automatically split per kitchen on your invoice."
        )

    return {
        "vendor_count": len(ordered),
        "is_mix_and_match": is_multi,
        "total_route_km": route_km,
        "parallel_prep_mins": parallel_prep_mins,
        "ready_at_time": ready_at_label,
        "handoff_mins": handoff_mins,
        "multi_vendor_delivery_notice": notice,
        "stop_breakdown": stop_breakdown,
        "partner_quotes": partner_quotes,
    }
