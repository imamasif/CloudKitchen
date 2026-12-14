"""Core business services: multi-vendor cart & ETA, checkout settlement split, catering, disputes, learning & reports."""

from __future__ import annotations

import csv
import io
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from app.auth import (
    DEFAULT_DEMO_VENDOR_PASSWORD,
    generate_session_token,
    hash_password,
    verify_password,
)
from typing import Any

from app.config import (
    DELIVERY_PARTNERS,
    PROMO_CODES,
    get_loyalty_tier,
    get_tax_info,
)
from app.db import MongoStore, default_weekly_hours, utc_now_iso
from app.geo import compute_multi_vendor_eta_and_quotes, google_maps_url, haversine_km
from app.media_library import resolve_dish_image, resolve_dish_media


def round2(v: float) -> float:
    return round(float(v) + 1e-12, 2)


def strip_mongo_id(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    if doc is None:
        return None
    return {k: v for k, v in doc.items() if k not in ("_id", "password_hash")}


class CloudKitchenService:
    """End-to-end orchestrator backed by MongoDB."""

    def __init__(self, store: MongoStore) -> None:
        self.store = store
        self.db = store.db

    # ==================== VENDORS & MENU ====================

    def list_vendors(
        self,
        *,
        customer_lat: float | None = None,
        customer_lng: float | None = None,
        include_non_active: bool = False,
        only_24_7: bool = False,
        catering_only: bool = False,
        frozen_only: bool = False,
        search: str | None = None,
    ) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if not include_non_active:
            query["status"] = "ACTIVE"
        if only_24_7:
            query["is_24_7"] = True
        if catering_only:
            query["supports_catering"] = True
        if frozen_only:
            query["supports_frozen_bulk"] = True

        vendors = [strip_mongo_id(v) for v in self.db.vendors.find(query)]
        dish_counts: dict[str, int] = defaultdict(int)
        for m in self.db.menu_items.find({"available": True}, {"vendor_id": 1}):
            dish_counts[m["vendor_id"]] += 1

        out: list[dict[str, Any]] = []
        q_lower = (search or "").strip().lower()
        from datetime import datetime
        today_key = datetime.now().strftime("%a")
        for v in vendors:
            assert v is not None
            if q_lower:
                hay = f"{v['name']} {v['business_type']} {v['city']} {' '.join(v.get('cuisine_specialties', []))}".lower()
                if q_lower not in hay:
                    continue
            lat = float(v["geo"]["lat"])
            lng = float(v["geo"]["lng"])
            v["dish_count"] = dish_counts[v["vendor_id"]]
            v["maps_url"] = google_maps_url(lat, lng)
            wh = v.get("weekly_hours") or default_weekly_hours(bool(v.get("is_24_7")), v.get("schedule_hours", ""))
            v["weekly_hours"] = wh
            v["today_hours"] = wh.get(today_key, v.get("schedule_hours", "Open Daily"))
            v["is_open_now"] = bool(v.get("is_24_7") or (str(v["today_hours"]).lower() != "closed"))
            if customer_lat is not None and customer_lng is not None:
                dist = haversine_km(customer_lat, customer_lng, lat, lng)
                v["distance_km"] = dist
                v["est_delivery_mins"] = max(18, int(round(16 + (dist / 29.0) * 60.0)))
            else:
                v["distance_km"] = None
                v["est_delivery_mins"] = 30
            out.append(v)

        if customer_lat is not None and customer_lng is not None:
            out.sort(key=lambda x: (x["distance_km"] if x["distance_km"] is not None else 9999.0))
        else:
            out.sort(key=lambda x: x.get("rating", 0), reverse=True)
        return out

    def get_vendor_profile(self, vendor_id: str, customer_lat: float | None = None, customer_lng: float | None = None) -> dict[str, Any]:
        vendors = self.list_vendors(customer_lat=customer_lat, customer_lng=customer_lng, include_non_active=True)
        vendor = next((v for v in vendors if v["vendor_id"] == vendor_id), None)
        if not vendor:
            raise ValueError(f"Vendor '{vendor_id}' not found.")
        menu = self.list_menu_items(customer_lat=customer_lat, customer_lng=customer_lng, vendor_id=vendor_id)
        reviews = [strip_mongo_id(r) for r in self.db.reviews.find({"vendor_id": vendor_id}).sort("created_at", -1)]
        return {"vendor": vendor, "menu": menu, "reviews": reviews}

    def register_vendor(self, payload: dict[str, Any]) -> dict[str, Any]:
        email_norm = payload["owner_email"].strip().lower()
        if self.db.vendors.find_one({"owner_email": email_norm}):
            raise ValueError(f"A kitchen account with email '{email_norm}' is already registered. Please sign in.")
        now = utc_now_iso()
        vendor_id = f"VND-{uuid.uuid4().hex[:6].upper()}"
        banner_url, _ = resolve_dish_image(payload["name"], (payload.get("cuisine_specialties") or ["Home Party Catering"])[0], payload.get("banner_image_url"))
        sched = payload.get("schedule_hours") or ("Open 24/7" if payload.get("is_24_7") else "09:00 - 23:00 Daily")
        weekly = payload.get("weekly_hours") or default_weekly_hours(bool(payload.get("is_24_7", False)), sched)
        doc = {
            "vendor_id": vendor_id,
            "name": payload["name"].strip(),
            "owner_name": payload["owner_name"].strip(),
            "owner_email": email_norm,
            "password_hash": hash_password(payload.get("password") or DEFAULT_DEMO_VENDOR_PASSWORD),
            "phone": payload.get("phone", "").strip(),
            "business_type": payload["business_type"],
            "cuisine_specialties": payload.get("cuisine_specialties") or ["Curry & Traditional"],
            "city": payload["city"].strip(),
            "region": payload["region"].upper().strip(),
            "country": payload.get("country", "CA").upper().strip(),
            "address": payload["address"].strip(),
            "geo": {"lat": float(payload["lat"]), "lng": float(payload["lng"])},
            "is_24_7": bool(payload.get("is_24_7", False)),
            "schedule_hours": sched,
            "weekly_hours": weekly,
            "pickup_instructions": payload.get("pickup_instructions") or f"Present order # at {payload['name'].strip()} pickup counter.",
            "supports_catering": bool(payload.get("supports_catering", True)),
            "supports_frozen_bulk": bool(payload.get("supports_frozen_bulk", False)),
            "delivery_partners": payload.get("delivery_partners") or ["skip_the_dishes", "uber_eats", "cloudkitchen_fleet"],
            "commission_pct": round2(float(payload.get("commission_pct", 15.0))),
            "status": "ACTIVE",
            "revocation_reason": "",
            "rating": 5.0,
            "review_count": 0,
            "complaints_count": 0,
            "on_time_rate": 100.0,
            "banner_image_url": banner_url,
            "bio": payload.get("bio", "").strip(),
            "created_at": now,
            "updated_at": now,
        }
        self.db.vendors.insert_one(doc)
        return strip_mongo_id(doc)  # type: ignore[return-value]

    def update_vendor_governance(self, vendor_id: str, status: str, reason: str = "", commission_pct: float | None = None) -> dict[str, Any]:
        vendor = self.db.vendors.find_one({"vendor_id": vendor_id})
        if not vendor:
            raise ValueError(f"Vendor '{vendor_id}' not found.")
        now = utc_now_iso()
        updates: dict[str, Any] = {"status": status, "updated_at": now}
        if reason:
            updates["revocation_reason"] = reason.strip()
        elif status == "ACTIVE":
            updates["revocation_reason"] = ""
        if commission_pct is not None:
            updates["commission_pct"] = round2(commission_pct)

        self.db.vendors.update_one({"vendor_id": vendor_id}, {"$set": updates})

        if status in ("REVOKED", "SUSPENDED"):
            self.db.learning_insights.insert_one(
                {
                    "insight_id": f"LRN-{uuid.uuid4().hex[:5].upper()}",
                    "category": "Vendor Governance & Quality Enforcement",
                    "source_vendor": vendor["name"],
                    "lesson": f"Vendor {vendor['name']} marked {status}. Reason: {reason or 'Customer remarks & SLA breach'}.",
                    "impact": "Protects platform trust & customer satisfaction across all regions.",
                    "created_at": now,
                }
            )
        return strip_mongo_id(self.db.vendors.find_one({"vendor_id": vendor_id}))  # type: ignore[return-value]

    def list_menu_items(
        self,
        *,
        customer_lat: float | None = None,
        customer_lng: float | None = None,
        vendor_id: str | None = None,
        category: str | None = None,
        search: str | None = None,
        only_24_7: bool = False,
        only_frozen: bool = False,
        only_catering: bool = False,
        include_unavailable: bool = False,
    ) -> list[dict[str, Any]]:
        active_vendors = {
            v["vendor_id"]: strip_mongo_id(v)
            for v in self.db.vendors.find({} if include_unavailable else {"status": "ACTIVE"})
        }
        query: dict[str, Any] = {}
        if vendor_id:
            query["vendor_id"] = vendor_id
        if category and category != "ALL":
            query["category"] = category
        if only_24_7:
            query["is_24_7"] = True
        if only_frozen:
            query["is_frozen_uncooked"] = True
        if only_catering:
            query["is_catering_available"] = True
        if not include_unavailable:
            query["available"] = True

        q_lower = (search or "").strip().lower()
        results: list[dict[str, Any]] = []
        for raw in self.db.menu_items.find(query):
            item = strip_mongo_id(raw)
            assert item is not None
            vendor = active_vendors.get(item["vendor_id"])
            if not vendor:
                continue
            if q_lower:
                hay = f"{item['name']} {item['category']} {item['description']} {vendor['name']} {' '.join(item.get('dietary_tags', []))}".lower()
                if q_lower not in hay:
                    continue
            item["vendor_name"] = vendor["name"]
            item["vendor_city"] = vendor["city"]
            item["vendor_business_type"] = vendor["business_type"]
            item["vendor_rating"] = vendor["rating"]
            item["vendor_is_24_7"] = vendor["is_24_7"]
            if customer_lat is not None and customer_lng is not None:
                dist = haversine_km(customer_lat, customer_lng, float(vendor["geo"]["lat"]), float(vendor["geo"]["lng"]))
                item["distance_km"] = dist
                item["est_eta_mins"] = max(18, int(item["prep_mins"] + round((dist / 29.0) * 60.0) + 6))
            else:
                item["distance_km"] = None
                item["est_eta_mins"] = int(item["prep_mins"]) + 15
            results.append(item)

        if customer_lat is not None and customer_lng is not None:
            results.sort(key=lambda x: (x["distance_km"] if x["distance_km"] is not None else 9999.0, -x["vendor_rating"]))
        else:
            results.sort(key=lambda x: (-x["vendor_rating"], x["effective_price"]))
        return results

    def add_menu_item(self, payload: dict[str, Any]) -> dict[str, Any]:
        vendor = self.db.vendors.find_one({"vendor_id": payload["vendor_id"]})
        if not vendor:
            raise ValueError(f"Vendor '{payload['vendor_id']}' not found.")

        now = utc_now_iso()
        media = resolve_dish_media(payload["name"], payload["category"], payload.get("image_url"), payload.get("video_url"))
        price = round2(float(payload["price"]))
        disc = round2(float(payload.get("discount_pct", 0.0)))
        eff_price = round2(price * (1.0 - disc / 100.0))

        doc = {
            "item_id": f"ITM-{uuid.uuid4().hex[:6].upper()}",
            "vendor_id": payload["vendor_id"],
            "name": payload["name"].strip(),
            "category": payload["category"],
            "description": payload.get("description", "").strip(),
            "price": price,
            "discount_pct": disc,
            "effective_price": eff_price,
            "prep_mins": int(payload.get("prep_mins", 20)),
            "image_url": media["image_url"],
            "gallery_images": media["gallery_images"],
            "image_source": media["image_source"],
            "video_url": media["video_url"],
            "video_source": media["video_source"],
            "dietary_tags": payload.get("dietary_tags") or [],
            "is_frozen_uncooked": bool(payload.get("is_frozen_uncooked", False)),
            "is_catering_available": bool(payload.get("is_catering_available", False)),
            "is_24_7": bool(payload.get("is_24_7", vendor.get("is_24_7", False))),
            "serving_size": payload.get("serving_size", "1 serving"),
            "available": bool(payload.get("available", True)),
            "created_at": now,
            "updated_at": now,
        }
        self.db.menu_items.insert_one(doc)
        return strip_mongo_id(doc)  # type: ignore[return-value]

    def update_menu_item(self, item_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        existing = self.db.menu_items.find_one({"item_id": item_id})
        if not existing:
            raise ValueError(f"Menu item '{item_id}' not found.")

        clean = {k: v for k, v in updates.items() if v is not None}
        if "image_url" in clean:
            img_url, img_source = resolve_dish_image(
                clean.get("name", existing["name"]), existing["category"], clean["image_url"]
            )
            clean["image_url"] = img_url
            clean["image_source"] = img_source

        price = round2(float(clean.get("price", existing["price"])))
        disc = round2(float(clean.get("discount_pct", existing["discount_pct"])))
        clean["price"] = price
        clean["discount_pct"] = disc
        clean["effective_price"] = round2(price * (1.0 - disc / 100.0))
        clean["updated_at"] = utc_now_iso()

        self.db.menu_items.update_one({"item_id": item_id}, {"$set": clean})
        return strip_mongo_id(self.db.menu_items.find_one({"item_id": item_id}))  # type: ignore[return-value]

    # ==================== USER PROFILES & LOYALTY ====================

    def list_users(self) -> list[dict[str, Any]]:
        return [strip_mongo_id(u) for u in self.db.users.find().sort("lifetime_spend", -1)]  # type: ignore[misc]

    def create_user(self, payload: dict[str, Any]) -> dict[str, Any]:
        existing = self.db.users.find_one({"email": payload["email"].strip().lower()})
        if existing:
            return strip_mongo_id(existing)  # type: ignore[return-value]
        now = utc_now_iso()
        doc = {
            "user_id": f"USR-{uuid.uuid4().hex[:6].upper()}",
            "name": payload["name"].strip(),
            "email": payload["email"].strip().lower(),
            "phone": payload.get("phone", "").strip(),
            "default_address": payload["default_address"].strip(),
            "city": payload["city"].strip(),
            "region": payload["region"].upper().strip(),
            "lat": float(payload["lat"]),
            "lng": float(payload["lng"]),
            "dietary_preferences": payload.get("dietary_preferences") or [],
            "loyalty_tier": "Bronze",
            "loyalty_points": 50,
            "lifetime_spend": 0.0,
            "orders_count": 0,
            "voucher_credit_cad": 5.00,
            "personal_offers": [
                {"code": "WELCOME10", "label": "10% Off Your First Order ($20+)"},
                {"code": "PARTY15", "label": "15% Off Home Party Catering ($75+)"},
            ],
            "created_at": now,
        }
        self.db.users.insert_one(doc)
        return strip_mongo_id(doc)  # type: ignore[return-value]

    # ==================== MULTI-VENDOR CART & MIX-AND-MATCH ETA ====================

    def set_cart_item(self, user_id: str, menu_item_id: str, quantity: int, lat: float = 43.6532, lng: float = -79.3832) -> dict[str, Any]:
        cart = self.db.carts.find_one({"user_id": user_id}) or {"user_id": user_id, "items": {}}
        items_map: dict[str, int] = dict(cart.get("items", {}))

        if quantity <= 0:
            items_map.pop(menu_item_id, None)
        else:
            item = self.db.menu_items.find_one({"item_id": menu_item_id, "available": True})
            if not item:
                raise ValueError("Menu item is unavailable.")
            vendor = self.db.vendors.find_one({"vendor_id": item["vendor_id"], "status": "ACTIVE"})
            if not vendor:
                raise ValueError("This kitchen is currently inactive or revoked.")
            items_map[menu_item_id] = int(quantity)

        self.db.carts.update_one(
            {"user_id": user_id},
            {"$set": {"items": items_map, "updated_at": utc_now_iso()}},
            upsert=True,
        )
        return self.get_cart(user_id, lat=lat, lng=lng)

    def get_cart(self, user_id: str, lat: float = 43.6532, lng: float = -79.3832, region: str = "ON") -> dict[str, Any]:
        cart = self.db.carts.find_one({"user_id": user_id}) or {"user_id": user_id, "items": {}}
        items_map: dict[str, int] = cart.get("items", {})
        user = self.db.users.find_one({"user_id": user_id})

        detailed_items: list[dict[str, Any]] = []
        vendor_groups: dict[str, dict[str, Any]] = {}
        subtotal = 0.0
        total_qty = 0

        for item_id, qty in items_map.items():
            item = self.db.menu_items.find_one({"item_id": item_id, "available": True})
            if not item:
                continue
            vendor = self.db.vendors.find_one({"vendor_id": item["vendor_id"], "status": "ACTIVE"})
            if not vendor:
                continue
            unit_p = round2(float(item["effective_price"]))
            line_total = round2(unit_p * int(qty))
            subtotal = round2(subtotal + line_total)
            total_qty += int(qty)

            detailed_items.append(
                {
                    "item_id": item["item_id"],
                    "vendor_id": vendor["vendor_id"],
                    "vendor_name": vendor["name"],
                    "name": item["name"],
                    "category": item["category"],
                    "image_url": item["image_url"],
                    "prep_mins": int(item["prep_mins"]),
                    "unit_price": unit_p,
                    "original_price": round2(float(item["price"])),
                    "discount_pct": float(item["discount_pct"]),
                    "quantity": int(qty),
                    "line_total": line_total,
                    "is_frozen_uncooked": bool(item.get("is_frozen_uncooked")),
                }
            )

            vid = vendor["vendor_id"]
            if vid not in vendor_groups:
                vendor_groups[vid] = {
                    "vendor_id": vid,
                    "name": vendor["name"],
                    "city": vendor.get("city", ""),
                    "address": vendor.get("address", ""),
                    "lat": float(vendor["geo"]["lat"]),
                    "lng": float(vendor["geo"]["lng"]),
                    "max_prep_mins": int(item["prep_mins"]),
                    "item_count": int(qty),
                }
            else:
                vendor_groups[vid]["max_prep_mins"] = max(vendor_groups[vid]["max_prep_mins"], int(item["prep_mins"]))
                vendor_groups[vid]["item_count"] += int(qty)

        eta_bundle = compute_multi_vendor_eta_and_quotes(
            customer_lat=lat,
            customer_lng=lng,
            vendor_stops=list(vendor_groups.values()),
        )

        loyalty_pct = get_loyalty_tier(float(user["lifetime_spend"]))["auto_discount_pct"] if user else 0.0
        tax_info = get_tax_info(region)

        return {
            "user_id": user_id,
            "items": detailed_items,
            "total_quantity": total_qty,
            "subtotal": subtotal,
            "loyalty_discount_pct": loyalty_pct,
            "loyalty_discount_est": round2(subtotal * (loyalty_pct / 100.0)),
            "voucher_credit_available": round2(float(user.get("voucher_credit_cad", 0.0))) if user else 0.0,
            "tax_info": tax_info,
            "routing": eta_bundle,
        }

    # ==================== MULTI-VENDOR CHECKOUT & SETTLEMENT SPLIT ====================

    def checkout_order(self, payload: dict[str, Any]) -> dict[str, Any]:
        user_id = payload["user_id"]
        lat = float(payload["customer_lat"])
        lng = float(payload["customer_lng"])
        region = payload["region"].upper().strip()

        cart = self.get_cart(user_id, lat=lat, lng=lng, region=region)
        if not cart["items"]:
            raise ValueError("Your cart is empty. Add delicious dishes from one or more kitchens first!")

        fulfillment_mode = payload.get("fulfillment_mode", "DELIVERY")
        partner_id = "self_pickup" if fulfillment_mode == "SELF_PICKUP" else payload.get("delivery_partner_id", "cloudkitchen_fleet")
        quote = next(
            (q for q in cart["routing"]["partner_quotes"] if q["partner_id"] == partner_id),
            cart["routing"]["partner_quotes"][0],
        )
        if quote["partner_id"] == "self_pickup":
            fulfillment_mode = "SELF_PICKUP"

        food_subtotal = float(cart["subtotal"])
        # Compute loyalty + promo code discounts
        loyalty_disc = float(cart["loyalty_discount_est"])
        promo_code = (payload.get("promo_code") or "").strip().upper()
        promo_disc = 0.0
        if promo_code in PROMO_CODES:
            rule = PROMO_CODES[promo_code]
            if food_subtotal >= rule["min_subtotal"]:
                promo_disc = round2(food_subtotal * (rule["pct"] / 100.0))

        total_discount = round2(min(food_subtotal * 0.35, loyalty_disc + promo_disc))
        delivery_fee = round2(float(quote["delivery_fee"]))
        driver_tip = round2(float(payload.get("tip_amount", 0.0)))

        tax_info = get_tax_info(region)
        taxable_amount = max(0.0, food_subtotal - total_discount + delivery_fee)
        tax_amount = round2(taxable_amount * float(tax_info["rate"]))
        grand_total = round2(taxable_amount + tax_amount + driver_tip)

        # Compute exact multi-vendor settlement split (each vendor's agreed commission -> platform cut vs vendor payout)
        by_vendor: dict[str, float] = defaultdict(float)
        for it in cart["items"]:
            by_vendor[it["vendor_id"]] = round2(by_vendor[it["vendor_id"]] + float(it["line_total"]))

        vendor_splits: list[dict[str, Any]] = []
        total_platform_cut = 0.0
        total_vendor_payout = 0.0
        for vid, gross in by_vendor.items():
            vdoc = self.db.vendors.find_one({"vendor_id": vid})
            comm_pct = float(vdoc.get("commission_pct", 15.0)) if vdoc else 15.0
            vname = vdoc["name"] if vdoc else vid
            cut = round2(gross * (comm_pct / 100.0))
            payout = round2(gross - cut)
            total_platform_cut = round2(total_platform_cut + cut)
            total_vendor_payout = round2(total_vendor_payout + payout)
            vendor_splits.append(
                {
                    "vendor_id": vid,
                    "vendor_name": vname,
                    "gross_food": gross,
                    "commission_pct": comm_pct,
                    "platform_cut": cut,
                    "vendor_payout": payout,
                }
            )

        delivery_payout_total = round2(delivery_fee + driver_tip)

        # Build penny-exact per-vendor invoice sections (separate delivery per vendor + auto-split GST/HST & single tip!)
        v_fee_map = {vf["vendor_id"]: vf for vf in quote.get("vendor_delivery_fees", [])}
        stop_map = {st["vendor_id"]: st for st in cart["routing"].get("stop_breakdown", [])}
        vendor_invoices: list[dict[str, Any]] = []
        v_ids = list(by_vendor.keys())
        rem_disc = total_discount
        rem_tax = tax_amount
        rem_tip = driver_tip
        for idx, vid in enumerate(v_ids):
            is_last = idx == len(v_ids) - 1
            v_gross = by_vendor[vid]
            weight = (v_gross / food_subtotal) if food_subtotal > 0 else (1.0 / max(1, len(v_ids)))
            vdoc = self.db.vendors.find_one({"vendor_id": vid}) or {}
            v_fee_info = v_fee_map.get(vid, {})
            v_stop = stop_map.get(vid, {})

            v_disc = round2(rem_disc) if is_last else round2(total_discount * weight)
            rem_disc = round2(rem_disc - v_disc)

            v_del = 0.0 if fulfillment_mode == "SELF_PICKUP" else round2(float(v_fee_info.get("delivery_fee", 0.0)))
            v_taxable = max(0.0, round2(v_gross - v_disc + v_del))
            v_tax = round2(rem_tax) if is_last else round2(v_taxable * float(tax_info["rate"]))
            rem_tax = round2(rem_tax - v_tax)

            v_tip = round2(rem_tip) if is_last else round2(driver_tip * weight)
            rem_tip = round2(rem_tip - v_tip)

            v_inv_total = round2(v_taxable + v_tax + v_tip)
            v_items = [it for it in cart["items"] if it["vendor_id"] == vid]

            vendor_invoices.append(
                {
                    "vendor_id": vid,
                    "vendor_name": vdoc.get("name", vid),
                    "vendor_city": vdoc.get("city", v_stop.get("city", "")),
                    "vendor_address": vdoc.get("address", v_stop.get("address", "")),
                    "distance_km": v_fee_info.get("distance_km", v_stop.get("distance_km")),
                    "items": v_items,
                    "item_count": sum(int(i["quantity"]) for i in v_items),
                    "food_subtotal": v_gross,
                    "discount_share": v_disc,
                    "delivery_fee": v_del,
                    "tax_label": tax_info["label"],
                    "tax_rate_pct": round2(float(tax_info["rate"]) * 100.0),
                    "tax_amount": v_tax,
                    "tip_share": v_tip,
                    "vendor_invoice_total": v_inv_total,
                    "fulfillment_mode": fulfillment_mode,
                    "delivery_partner_name": quote["name"],
                    "ready_at_time": v_fee_info.get("ready_at_time", quote.get("ready_at_time", "")),
                    "arrival_window": v_fee_info.get("arrival_window", quote.get("arrival_window", "")),
                    "eta_label": v_fee_info.get("eta_label", quote.get("eta_label", "")),
                }
            )
        net_platform_profit = round2(max(0.0, total_platform_cut - promo_disc * 0.5))

        now = utc_now_iso()
        order_num = f"CK-ORD-{5001 + self.db.orders.count_documents({})}"
        eta_label = (
            f"{quote['eta_label']} ({cart['routing']['vendor_count']} Kitchen"
            f"{'s' if cart['routing']['vendor_count'] > 1 else ''} · {cart['routing']['total_route_km']} km)"
        )
        pay_label = f"{payload.get('card_brand', 'Visa')} •••• {payload.get('card_last4', '4242')}"

        order_doc = {
            "order_number": order_num,
            "user_id": user_id,
            "customer_name": payload["customer_name"].strip(),
            "customer_email": payload["customer_email"].strip().lower(),
            "delivery_address": payload["delivery_address"].strip(),
            "city": payload["city"].strip(),
            "region": region,
            "customer_geo": {"lat": lat, "lng": lng},
            "is_mix_and_match": bool(cart["routing"]["is_mix_and_match"]),
            "items": cart["items"],
            "vendor_splits": vendor_splits,
            "vendor_invoices": vendor_invoices,
            "fulfillment_mode": fulfillment_mode,
            "delivery_partner_id": quote["partner_id"],
            "delivery_partner_name": quote["name"],
            "ready_at_time": quote.get("ready_at_time", ""),
            "arrival_window": quote.get("arrival_window", ""),
            "feedback_submitted": False,
            "food_subtotal": food_subtotal,
            "discount_amount": total_discount,
            "promo_code_used": promo_code if promo_disc > 0 else "",
            "delivery_fee": delivery_fee,
            "driver_tip": driver_tip,
            "tax_rate_pct": round2(float(tax_info["rate"]) * 100.0),
            "tax_label": tax_info["label"],
            "tax_amount": tax_amount,
            "grand_total": grand_total,
            "platform_commission_total": total_platform_cut,
            "vendor_payout_total": total_vendor_payout,
            "delivery_payout_total": delivery_payout_total,
            "refund_amount": 0.0,
            "net_platform_profit": net_platform_profit,
            "eta_label": eta_label,
            "eta_breakdown": cart["routing"],
            "payment_method_label": pay_label,
            "payment_status": "CAPTURED",
            "special_instructions": payload.get("special_instructions", "").strip(),
            "status": "ACCEPTED",
            "created_at": now,
            "updated_at": now,
            "events": [
                {
                    "stage": "ORDER_PLACED",
                    "actor": "SecurePaymentGateway",
                    "message": f"Captured CAD ${grand_total:.2f} via {pay_label} (Subtotal ${food_subtotal:.2f}, Tax ${tax_amount:.2f}, Tip ${driver_tip:.2f}).",
                    "created_at": now,
                },
                {
                    "stage": "KITCHEN_ROUTED",
                    "actor": "CloudKitchenRouter",
                    "message": f"Dispatched to {len(vendor_splits)} kitchen(s) in parallel. Platform cut ${total_platform_cut:.2f}, Vendor payout ${total_vendor_payout:.2f}.",
                    "created_at": now,
                },
                {
                    "stage": "DELIVERY_ASSIGNED",
                    "actor": quote["name"],
                    "message": f"Assigned {quote['name']} courier ({eta_label}). Delivery payout ${delivery_payout_total:.2f}.",
                    "created_at": now,
                },
            ],
        }
        self.db.orders.insert_one(order_doc)

        # Clear customer cart
        self.db.carts.update_one({"user_id": user_id}, {"$set": {"items": {}, "updated_at": now}}, upsert=True)

        # Update Customer Profile History & Loyalty Tier
        user = self.db.users.find_one({"user_id": user_id})
        if user:
            new_spend = round2(float(user.get("lifetime_spend", 0.0)) + grand_total)
            new_orders = int(user.get("orders_count", 0)) + 1
            earned_pts = int(round(food_subtotal))
            tier_info = get_loyalty_tier(new_spend)
            offers = list(user.get("personal_offers", []))
            if new_orders >= 3 and not any(o["code"] == "LOYAL5" for o in offers):
                offers.append({"code": "LOYAL5", "label": "Unlocked: 5% Returning Member Loyalty Code"})
            self.db.users.update_one(
                {"user_id": user_id},
                {
                    "$set": {
                        "lifetime_spend": new_spend,
                        "orders_count": new_orders,
                        "loyalty_tier": tier_info["name"],
                        "personal_offers": offers,
                    },
                    "$inc": {"loyalty_points": earned_pts},
                },
            )

        return strip_mongo_id(order_doc)  # type: ignore[return-value]

    def advance_order_status(self, order_number: str, next_status: str, actor: str = "VendorKitchen", note: str = "") -> dict[str, Any]:
        order = self.db.orders.find_one({"order_number": order_number})
        if not order:
            raise ValueError(f"Order '{order_number}' not found.")
        now = utc_now_iso()
        updates: dict[str, Any] = {"status": next_status, "updated_at": now}
        msg = note.strip() or f"Order status updated to {next_status.replace('_', ' ')}."
        if next_status == "CANCELLED":
            updates["payment_status"] = "REFUNDED"
            updates["refund_amount"] = float(order["grand_total"])
            updates["net_platform_profit"] = 0.0
            msg = f"Order cancelled & full refund of ${float(order['grand_total']):.2f} initiated. {note}".strip()

        self.db.orders.update_one(
            {"order_number": order_number},
            {
                "$set": updates,
                "$push": {"events": {"stage": next_status, "actor": actor, "message": msg, "created_at": now}},
            },
        )
        return strip_mongo_id(self.db.orders.find_one({"order_number": order_number}))  # type: ignore[return-value]

    # ==================== CATERING & FROZEN BULK PRE-BOOKING ====================

    def create_catering_booking(self, payload: dict[str, Any]) -> dict[str, Any]:
        vendor = self.db.vendors.find_one({"vendor_id": payload["vendor_id"], "status": "ACTIVE"})
        if not vendor:
            raise ValueError("Selected catering kitchen is not active.")

        rate_map = {
            "Full Buffet Setup": 24.50,
            "Live BBQ Station": 28.00,
            "Party Trays Delivery": 18.50,
            "Picnic Box Packs": 15.50,
            "Frozen Uncooked Bulk": 12.75,
        }
        per_guest = rate_map.get(payload["service_style"], 22.00)
        guests = int(payload["guest_count"])
        subtotal = round2(per_guest * guests)
        tax_info = get_tax_info(payload["region"])
        tax_amount = round2(subtotal * float(tax_info["rate"]))
        total_amount = round2(subtotal + tax_amount)

        deposit_pct = 0.30 if payload["pay_mode"] == "DEPOSIT_30" else 1.0
        paid_now = round2(total_amount * deposit_pct)
        balance_due = round2(total_amount - paid_now)

        comm_pct = float(vendor.get("commission_pct", 15.0))
        platform_cut = round2(subtotal * (comm_pct / 100.0))
        vendor_payout = round2(subtotal - platform_cut)

        now = utc_now_iso()
        doc = {
            "booking_number": f"CAT-{2001 + self.db.catering_bookings.count_documents({})}",
            "user_id": payload["user_id"],
            "vendor_id": vendor["vendor_id"],
            "vendor_name": vendor["name"],
            "customer_name": payload["customer_name"].strip(),
            "customer_email": payload["customer_email"].strip().lower(),
            "event_type": payload["event_type"].strip(),
            "service_style": payload["service_style"],
            "event_date": payload["event_date"],
            "event_time": payload["event_time"],
            "guest_count": guests,
            "venue_address": payload["venue_address"].strip(),
            "region": payload["region"].upper().strip(),
            "selected_dishes": payload.get("selected_dishes") or ["Chef Curated Menu"],
            "per_guest_rate": per_guest,
            "subtotal": subtotal,
            "tax_amount": tax_amount,
            "total_amount": total_amount,
            "amount_paid_now": paid_now,
            "balance_due": balance_due,
            "platform_cut": platform_cut,
            "vendor_payout": vendor_payout,
            "pay_mode": payload["pay_mode"],
            "status": "PRE_BOOKED",
            "notes": payload.get("notes", "").strip(),
            "created_at": now,
            "updated_at": now,
        }
        self.db.catering_bookings.insert_one(doc)
        return strip_mongo_id(doc)  # type: ignore[return-value]

    def update_catering_status(self, booking_number: str, status: str, note: str = "") -> dict[str, Any]:
        doc = self.db.catering_bookings.find_one({"booking_number": booking_number})
        if not doc:
            raise ValueError(f"Booking '{booking_number}' not found.")
        self.db.catering_bookings.update_one(
            {"booking_number": booking_number},
            {"$set": {"status": status, "updated_at": utc_now_iso(), **({"notes": note} if note else {})}},
        )
        return strip_mongo_id(self.db.catering_bookings.find_one({"booking_number": booking_number}))  # type: ignore[return-value]

    # ==================== FEEDBACK, DISPUTES, REFUNDS & CONTINUOUS LEARNING ====================

    def create_review(self, payload: dict[str, Any]) -> dict[str, Any]:
        vendor = self.db.vendors.find_one({"vendor_id": payload["vendor_id"]})
        if not vendor:
            raise ValueError("Vendor not found.")
        now = utc_now_iso()
        doc = {
            "review_id": f"REV-{uuid.uuid4().hex[:6].upper()}",
            "order_id": payload["order_id"],
            "vendor_id": vendor["vendor_id"],
            "vendor_name": vendor["name"],
            "user_id": payload["user_id"],
            "customer_name": payload["customer_name"].strip(),
            "rating": int(payload["rating"]),
            "food_quality_rating": int(payload.get("food_quality_rating", payload["rating"])),
            "timeliness_rating": int(payload.get("timeliness_rating", payload["rating"])),
            "packaging_rating": int(payload.get("packaging_rating", payload["rating"])),
            "comment": payload["comment"].strip(),
            "created_at": now,
        }
        self.db.reviews.insert_one(doc)
        self.db.orders.update_one(
            {"order_number": payload["order_id"]},
            {
                "$set": {"feedback_submitted": True, "updated_at": now},
                "$push": {
                    "events": {
                        "stage": "FEEDBACK_RECEIVED",
                        "actor": payload["customer_name"].strip(),
                        "message": f"End-to-end feedback: {doc['rating']}★ overall (Food {doc['food_quality_rating']}★ · Speed {doc['timeliness_rating']}★ · Packaging {doc['packaging_rating']}★).",
                        "created_at": now,
                    }
                },
            },
        )
        self.db.users.update_one({"user_id": payload["user_id"]}, {"$inc": {"loyalty_points": 25}})

        all_revs = list(self.db.reviews.find({"vendor_id": vendor["vendor_id"]}))
        avg_r = round(sum(int(r["rating"]) for r in all_revs) / len(all_revs), 2)
        self.db.vendors.update_one(
            {"vendor_id": vendor["vendor_id"]},
            {"$set": {"rating": avg_r, "review_count": len(all_revs), "updated_at": now}},
        )
        if int(payload["rating"]) <= 3 or int(doc["timeliness_rating"]) <= 3 or int(doc["packaging_rating"]) <= 3:
            self.db.learning_insights.insert_one(
                {
                    "insight_id": f"LRN-{uuid.uuid4().hex[:5].upper()}",
                    "category": "End-to-End Feedback Learning",
                    "source_vendor": vendor["name"],
                    "lesson": f"Order {payload['order_id']} scored Overall {doc['rating']}★ / Food {doc['food_quality_rating']}★ / Speed {doc['timeliness_rating']}★ / Packaging {doc['packaging_rating']}★: \"{payload['comment'][:120]}\".",
                    "impact": "Automatically shared across kitchens & delivery teams to keep improving.",
                    "created_at": now,
                }
            )
        return strip_mongo_id(doc)  # type: ignore[return-value]

    def create_dispute(self, payload: dict[str, Any]) -> dict[str, Any]:
        order = self.db.orders.find_one({"order_number": payload["order_id"]})
        if not order:
            raise ValueError(f"Order '{payload['order_id']}' not found.")
        vendor_id = payload.get("vendor_id") or (order["vendor_splits"][0]["vendor_id"] if order.get("vendor_splits") else "")
        vendor = self.db.vendors.find_one({"vendor_id": vendor_id}) if vendor_id else None
        now = utc_now_iso()

        doc = {
            "ticket_number": f"TKT-{9001 + self.db.disputes.count_documents({})}",
            "order_id": order["order_number"],
            "user_id": payload["user_id"],
            "customer_name": order["customer_name"],
            "vendor_id": vendor_id,
            "vendor_name": vendor["name"] if vendor else "Delivery / Platform",
            "issue_type": payload["issue_type"],
            "description": payload["description"].strip(),
            "requested_resolution": payload["requested_resolution"],
            "status": "OPEN",
            "resolution": "",
            "refund_issued": 0.0,
            "admin_note": "",
            "created_at": now,
            "updated_at": now,
        }
        self.db.disputes.insert_one(doc)
        if vendor:
            self.db.vendors.update_one({"vendor_id": vendor_id}, {"$inc": {"complaints_count": 1}})
        self.db.orders.update_one(
            {"order_number": order["order_number"]},
            {
                "$push": {
                    "events": {
                        "stage": "ISSUE_REPORTED",
                        "actor": "CustomerCare",
                        "message": f"Ticket {doc['ticket_number']} opened ({payload['issue_type']}): {payload['description'][:120]}",
                        "created_at": now,
                    }
                }
            },
        )
        return strip_mongo_id(doc)  # type: ignore[return-value]

    def resolve_dispute(self, ticket_number: str, resolution: str, admin_note: str = "", learning_lesson: str = "") -> dict[str, Any]:
        ticket = self.db.disputes.find_one({"ticket_number": ticket_number})
        if not ticket:
            raise ValueError(f"Ticket '{ticket_number}' not found.")
        order = self.db.orders.find_one({"order_number": ticket["order_id"]})
        now = utc_now_iso()

        refund_amount = 0.0
        voucher_credit = 0.0
        if order:
            grand = float(order["grand_total"])
            if resolution == "FULL_REFUND":
                refund_amount = round2(grand)
            elif resolution == "PARTIAL_REFUND_50":
                refund_amount = round2(grand * 0.50)
            elif resolution == "LOYALTY_VOUCHER":
                voucher_credit = 10.00

            if refund_amount > 0:
                new_refund = round2(float(order.get("refund_amount", 0.0)) + refund_amount)
                new_net = round2(float(order.get("platform_commission_total", 0.0)) - min(float(order.get("platform_commission_total", 0.0)), new_refund * 0.3))
                self.db.orders.update_one(
                    {"order_number": order["order_number"]},
                    {
                        "$set": {
                            "refund_amount": new_refund,
                            "payment_status": "REFUNDED" if new_refund >= grand else "PARTIALLY_REFUNDED",
                            "net_platform_profit": new_net,
                            "updated_at": now,
                        },
                        "$push": {
                            "events": {
                                "stage": "DISPUTE_RESOLVED",
                                "actor": "AdminGuaranteeDesk",
                                "message": f"Resolved {ticket_number} ({resolution}): refunded ${refund_amount:.2f}. {admin_note}".strip(),
                                "created_at": now,
                            }
                        },
                    },
                )
            else:
                self.db.orders.update_one(
                    {"order_number": order["order_number"]},
                    {
                        "$push": {
                            "events": {
                                "stage": "DISPUTE_RESOLVED",
                                "actor": "AdminGuaranteeDesk",
                                "message": f"Resolved {ticket_number} ({resolution}). {admin_note}".strip(),
                                "created_at": now,
                            }
                        }
                    },
                )

        if voucher_credit > 0:
            self.db.users.update_one({"user_id": ticket["user_id"]}, {"$inc": {"voucher_credit_cad": voucher_credit}})

        self.db.disputes.update_one(
            {"ticket_number": ticket_number},
            {
                "$set": {
                    "status": "RESOLVED",
                    "resolution": resolution,
                    "refund_issued": refund_amount,
                    "admin_note": admin_note.strip(),
                    "updated_at": now,
                }
            },
        )

        # Feed every resolved dispute into the Continuous Learning System!
        lesson = learning_lesson.strip() or (
            f"Resolved {ticket['issue_type']} for {ticket['vendor_name']} via {resolution}. "
            f"Shared checklist update with partner kitchens & dispatch."
        )
        self.db.learning_insights.insert_one(
            {
                "insight_id": f"LRN-{uuid.uuid4().hex[:5].upper()}",
                "category": ticket["issue_type"].replace("_", " ").title(),
                "source_vendor": ticket["vendor_name"],
                "lesson": lesson,
                "impact": f"Service guarantee executed (${refund_amount:.2f} refund / ${voucher_credit:.2f} voucher).",
                "created_at": now,
            }
        )
        return strip_mongo_id(self.db.disputes.find_one({"ticket_number": ticket_number}))  # type: ignore[return-value]

    # ==================== ADMIN EXECUTIVE ANALYTICS & TRACEABILITY REPORTS ====================

    def build_admin_analytics(self) -> dict[str, Any]:
        orders = [strip_mongo_id(o) for o in self.db.orders.find().sort("created_at", 1)]
        vendors = [strip_mongo_id(v) for v in self.db.vendors.find()]
        caterings = [strip_mongo_id(c) for c in self.db.catering_bookings.find()]
        reviews = [strip_mongo_id(r) for r in self.db.reviews.find()]
        disputes = [strip_mongo_id(d) for d in self.db.disputes.find()]
        insights = [strip_mongo_id(i) for i in self.db.learning_insights.find().sort("created_at", -1)]

        valid_orders = [o for o in orders if o and o["status"] != "CANCELLED"]
        gmv = round2(sum(float(o["grand_total"]) for o in valid_orders))
        catering_gmv = round2(sum(float(c["total_amount"]) for c in caterings if c and c["status"] != "CANCELLED"))
        commission_earned = round2(
            sum(float(o["platform_commission_total"]) for o in valid_orders)
            + sum(float(c["platform_cut"]) for c in caterings if c and c["status"] != "CANCELLED")
        )
        vendor_payouts = round2(
            sum(float(o["vendor_payout_total"]) for o in valid_orders)
            + sum(float(c["vendor_payout"]) for c in caterings if c and c["status"] != "CANCELLED")
        )
        delivery_payouts = round2(sum(float(o["delivery_payout_total"]) for o in valid_orders))
        tax_collected = round2(
            sum(float(o["tax_amount"]) for o in valid_orders)
            + sum(float(c["tax_amount"]) for c in caterings if c and c["status"] != "CANCELLED")
        )
        total_refunds = round2(sum(float(o.get("refund_amount", 0.0)) for o in orders if o))
        net_profit = round2(
            sum(float(o.get("net_platform_profit", 0.0)) for o in valid_orders)
            + sum(float(c["platform_cut"]) for c in caterings if c and c["status"] != "CANCELLED")
        )
        total_gmv = round2(gmv + catering_gmv)
        profit_margin_pct = round2((net_profit / total_gmv) * 100.0) if total_gmv > 0 else 0.0
        avg_csat = round2(sum(int(r["rating"]) for r in reviews if r) / len(reviews)) if reviews else 5.0

        # By Day
        daily_map: dict[str, dict[str, float]] = defaultdict(lambda: {"gmv": 0.0, "platform_profit": 0.0, "vendor_payout": 0.0})
        for o in valid_orders:
            day = str(o["created_at"])[:10]
            daily_map[day]["gmv"] = round2(daily_map[day]["gmv"] + float(o["grand_total"]))
            daily_map[day]["platform_profit"] = round2(daily_map[day]["platform_profit"] + float(o["net_platform_profit"]))
            daily_map[day]["vendor_payout"] = round2(daily_map[day]["vendor_payout"] + float(o["vendor_payout_total"]))
        daily_series = [{"date": d, **vals} for d, vals in sorted(daily_map.items())]

        # By Delivery Partner
        del_map: dict[str, dict[str, Any]] = {}
        for o in valid_orders:
            pid = o["delivery_partner_id"]
            meta = DELIVERY_PARTNERS.get(pid, {})
            if pid not in del_map:
                del_map[pid] = {
                    "partner_id": pid,
                    "name": o["delivery_partner_name"],
                    "color": meta.get("color", "#3b82f6"),
                    "orders": 0,
                    "payout": 0.0,
                }
            del_map[pid]["orders"] += 1
            del_map[pid]["payout"] = round2(del_map[pid]["payout"] + float(o["delivery_payout_total"]))

        # By Vendor Leaderboard
        vnd_map: dict[str, dict[str, Any]] = {}
        for o in valid_orders:
            for sp in o.get("vendor_splits", []):
                vid = sp["vendor_id"]
                if vid not in vnd_map:
                    vnd_map[vid] = {"vendor_id": vid, "vendor_name": sp["vendor_name"], "gross": 0.0, "platform_cut": 0.0, "vendor_payout": 0.0, "orders": 0}
                vnd_map[vid]["gross"] = round2(vnd_map[vid]["gross"] + float(sp["gross_food"]))
                vnd_map[vid]["platform_cut"] = round2(vnd_map[vid]["platform_cut"] + float(sp["platform_cut"]))
                vnd_map[vid]["vendor_payout"] = round2(vnd_map[vid]["vendor_payout"] + float(sp["vendor_payout"]))
                vnd_map[vid]["orders"] += 1

        # By Food Category
        cat_map: dict[str, float] = defaultdict(float)
        for o in valid_orders:
            for it in o.get("items", []):
                cat_map[it["category"]] = round2(cat_map[it["category"]] + float(it["line_total"]))
        by_category = [{"category": k, "revenue": v} for k, v in sorted(cat_map.items(), key=lambda x: x[1], reverse=True)]

        return {
            "db_backend": self.store.backend_mode,
            "kpis": {
                "total_gmv": total_gmv,
                "order_gmv": gmv,
                "catering_gmv": catering_gmv,
                "commission_earned": commission_earned,
                "net_platform_profit": net_profit,
                "profit_margin_pct": profit_margin_pct,
                "vendor_payouts": vendor_payouts,
                "delivery_payouts": delivery_payouts,
                "tax_collected": tax_collected,
                "total_refunds": total_refunds,
                "total_orders": len(orders),
                "mix_and_match_orders": sum(1 for o in valid_orders if o.get("is_mix_and_match")),
                "catering_bookings": len(caterings),
                "active_vendors": sum(1 for v in vendors if v and v["status"] == "ACTIVE"),
                "revoked_vendors": sum(1 for v in vendors if v and v["status"] in ("REVOKED", "SUSPENDED")),
                "open_disputes": sum(1 for d in disputes if d and d["status"] == "OPEN"),
                "avg_csat": avg_csat,
            },
            "daily_series": daily_series,
            "by_delivery_partner": sorted(del_map.values(), key=lambda x: x["payout"], reverse=True),
            "by_vendor": sorted(vnd_map.values(), key=lambda x: x["gross"], reverse=True),
            "by_category": by_category,
            "learning_insights": insights[:15],
        }

    def export_full_ledger_csv(self) -> str:
        orders = [strip_mongo_id(o) for o in self.db.orders.find().sort("created_at", -1)]
        buf = io.StringIO()
        fields = [
            "order_number", "created_at", "status", "customer_name", "city", "region",
            "is_mix_and_match", "delivery_partner_name", "food_subtotal", "discount_amount",
            "delivery_fee", "driver_tip", "tax_amount", "grand_total",
            "platform_commission_total", "vendor_payout_total", "delivery_payout_total",
            "refund_amount", "net_platform_profit", "payment_status",
        ]
        writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for o in orders:
            if o:
                writer.writerow(o)
        return buf.getvalue()

    # ==================== VENDOR AUTHENTICATION, LIVE REACT FEED & BILLING STATEMENTS ====================

    def list_demo_vendor_accounts(self) -> list[dict[str, Any]]:
        """Return public non-sensitive demo kitchen login options for quick testing."""
        vendors = self.db.vendors.find({"status": {"$ne": "REVOKED"}}).sort("rating", -1)
        out: list[dict[str, Any]] = []
        for v in vendors:
            out.append(
                {
                    "vendor_id": v["vendor_id"],
                    "name": v["name"],
                    "owner_name": v["owner_name"],
                    "owner_email": v["owner_email"],
                    "business_type": v["business_type"],
                    "city": v["city"],
                    "commission_pct": v.get("commission_pct", 15.0),
                    "status": v.get("status", "ACTIVE"),
                }
            )
        return out

    def create_vendor_session(self, vendor_id: str) -> dict[str, Any]:
        vendor = self.db.vendors.find_one({"vendor_id": vendor_id})
        if not vendor:
            raise ValueError("Kitchen account not found.")
        now_dt = datetime.now(timezone.utc).replace(microsecond=0)
        token = generate_session_token()
        self.db.vendor_sessions.insert_one(
            {
                "token": token,
                "vendor_id": vendor_id,
                "created_at": now_dt.isoformat(),
                "expires_at": (now_dt + timedelta(days=7)).isoformat(),
            }
        )
        return {"token": token, "vendor": self._hydrate_vendor_auth_profile(vendor)}

    def _hydrate_vendor_auth_profile(self, raw_vendor: dict[str, Any]) -> dict[str, Any]:
        v = strip_mongo_id(raw_vendor)
        assert v is not None
        today_key = datetime.now().strftime("%a")
        wh = v.get("weekly_hours") or default_weekly_hours(bool(v.get("is_24_7")), v.get("schedule_hours", ""))
        v["weekly_hours"] = wh
        v["today_hours"] = wh.get(today_key, v.get("schedule_hours", "Open Daily"))
        v["maps_url"] = google_maps_url(float(v["geo"]["lat"]), float(v["geo"]["lng"]))
        v["dish_count"] = self.db.menu_items.count_documents({"vendor_id": v["vendor_id"]})
        return v

    def vendor_login(self, email: str, password: str) -> dict[str, Any]:
        email_norm = email.strip().lower()
        vendor = self.db.vendors.find_one({"owner_email": email_norm})
        if not vendor:
            for cand in self.db.vendors.find():
                if str(cand.get("owner_email", "")).strip().lower() == email_norm:
                    vendor = cand
                    break
        if not vendor:
            raise ValueError("No registered kitchen account found for that email.")
        stored_hash = vendor.get("password_hash", "")
        if not verify_password(password, stored_hash):
            raise ValueError("Invalid email or password. Please check your credentials and try again.")
        if vendor.get("status") == "REVOKED":
            reason = vendor.get("revocation_reason") or "Compliance review"
            raise ValueError(f"This kitchen account has been revoked ({reason}). Contact CloudKitchen Support.")
        return self.create_vendor_session(vendor["vendor_id"])

    def get_vendor_by_token(self, token: str | None) -> dict[str, Any] | None:
        if not token:
            return None
        sess = self.db.vendor_sessions.find_one({"token": token})
        if not sess:
            return None
        try:
            exp = datetime.fromisoformat(sess["expires_at"])
            if exp < datetime.now(timezone.utc):
                self.db.vendor_sessions.delete_one({"token": token})
                return None
        except Exception:
            pass
        vendor = self.db.vendors.find_one({"vendor_id": sess["vendor_id"]})
        if not vendor:
            return None
        return self._hydrate_vendor_auth_profile(vendor)

    def vendor_logout(self, token: str | None) -> None:
        if token:
            self.db.vendor_sessions.delete_one({"token": token})

    def _enrich_vendor_order(self, order: dict[str, Any], vendor_id: str) -> dict[str, Any]:
        """Shape an order strictly from this vendor's perspective: items to cook, exact handoff recipient, and payout after cut."""
        my_items = [it for it in order.get("items", []) if it.get("vendor_id") == vendor_id]
        my_split = next(
            (s for s in order.get("vendor_splits", []) if s.get("vendor_id") == vendor_id),
            {"vendor_id": vendor_id, "gross_food": 0.0, "commission_pct": 15.0, "platform_cut": 0.0, "vendor_payout": 0.0},
        )
        fulfillment_mode = order.get("fulfillment_mode") or (
            "SELF_PICKUP" if order.get("delivery_partner_id") == "self_pickup" else "DELIVERY"
        )
        partner_name = order.get("delivery_partner_name") or "CloudKitchen 24/7 Fleet"
        order_digits = "".join(ch for ch in str(order.get("order_number", "0000")) if ch.isdigit())[-4:] or "1001"
        handoff_pin = f"PIN-{order_digits}"
        other_kitchens = max(0, len(order.get("vendor_splits", [])) - 1)

        if fulfillment_mode == "SELF_PICKUP":
            handoff_recipient = f"Customer: {order.get('customer_name', 'Guest')} (Self-Pickup)"
            handoff_badge = "SELF-PICKUP AT COUNTER"
            handoff_instructions = (
                f"Hand directly to customer {order.get('customer_name', 'Guest')} at your pickup counter. "
                f"Verify {order.get('order_number')} / {handoff_pin}. Promised ready time: {order.get('ready_at_time') or 'ASAP'}."
            )
            next_map = {
                "ACCEPTED": "PREPARING",
                "PREPARING": "READY_FOR_PICKUP",
                "READY_FOR_PICKUP": "PICKED_UP",
            }
            next_label_map = {
                "PREPARING": "🔥 Start Preparing",
                "READY_FOR_PICKUP": "✅ Ready for Customer Pickup",
                "PICKED_UP": "🤝 Mark Handed to Customer",
            }
        else:
            handoff_recipient = f"{partner_name} Courier"
            handoff_badge = f"DELIVERY VIA {partner_name.upper()}"
            mix_note = (
                f" Multi-kitchen order (+{other_kitchens} other kitchen) — have sealed bag ready on time so courier stays on schedule!"
                if other_kitchens > 0
                else ""
            )
            handoff_instructions = (
                f"Pack hot & tamper-sealed for {handoff_recipient}. "
                f"Courier delivers to {order.get('customer_name')} ({order.get('delivery_address')}, {order.get('city')}). "
                f"Verify {order.get('order_number')} / {handoff_pin}.{mix_note}"
            )
            next_map = {
                "ACCEPTED": "PREPARING",
                "PREPARING": "READY_FOR_PICKUP",
                "READY_FOR_PICKUP": "OUT_FOR_DELIVERY",
                "OUT_FOR_DELIVERY": "DELIVERED",
            }
            next_label_map = {
                "PREPARING": "🔥 Start Preparing",
                "READY_FOR_PICKUP": "✅ Mark Ready for Courier",
                "OUT_FOR_DELIVERY": f"🛵 Handed to {partner_name}",
                "DELIVERED": "✓ Confirm Delivered",
            }

        nxt = next_map.get(order.get("status", ""))
        max_prep = max((int(it.get("prep_mins", 15)) for it in my_items), default=15)

        return {
            "order_number": order["order_number"],
            "status": order["status"],
            "created_at": order.get("created_at", ""),
            "updated_at": order.get("updated_at", ""),
            "customer_name": order.get("customer_name", ""),
            "customer_email": order.get("customer_email", ""),
            "delivery_address": order.get("delivery_address", ""),
            "city": order.get("city", ""),
            "region": order.get("region", ""),
            "fulfillment_mode": fulfillment_mode,
            "delivery_partner_id": order.get("delivery_partner_id", ""),
            "delivery_partner_name": partner_name,
            "handoff_recipient": handoff_recipient,
            "handoff_badge": handoff_badge,
            "handoff_pin": handoff_pin,
            "handoff_instructions": handoff_instructions,
            "is_mix_and_match": bool(order.get("is_mix_and_match")),
            "other_kitchen_count": other_kitchens,
            "ready_at_time": order.get("ready_at_time") or "",
            "arrival_window": order.get("arrival_window") or "",
            "eta_label": order.get("eta_label") or "",
            "max_prep_mins": max_prep,
            "special_instructions": order.get("special_instructions") or "",
            "payment_status": order.get("payment_status", "CAPTURED"),
            "my_items": my_items,
            "my_items_count": sum(int(i.get("quantity", 0)) for i in my_items),
            "my_split": my_split,
            "next_status": nxt,
            "next_action_label": next_label_map.get(nxt, "") if nxt else "",
        }

    def get_vendor_live_feed(self, vendor_id: str) -> dict[str, Any]:
        """Real-time snapshot consumed by the Vendor Portal continuous React hook (useVendorLiveFeed)."""
        raw_vendor = self.db.vendors.find_one({"vendor_id": vendor_id})
        if not raw_vendor:
            raise ValueError(f"Vendor '{vendor_id}' not found.")
        vendor = self._hydrate_vendor_auth_profile(raw_vendor)

        raw_orders = [
            strip_mongo_id(o)
            for o in self.db.orders.find({"vendor_splits.vendor_id": vendor_id}).sort("created_at", -1)
        ]
        active_orders: list[dict[str, Any]] = []
        recent_completed: list[dict[str, Any]] = []
        for o in raw_orders:
            if not o:
                continue
            enriched = self._enrich_vendor_order(o, vendor_id)
            if o["status"] in ("DELIVERED", "PICKED_UP", "CANCELLED"):
                if len(recent_completed) < 15:
                    recent_completed.append(enriched)
            else:
                active_orders.append(enriched)

        # Live Customer Cart Radar: alert vendor immediately as soon as a customer picks any of their items!
        vendor_items_by_id = {
            m["item_id"]: m for m in self.db.menu_items.find({"vendor_id": vendor_id})
        }
        users_by_id = {u["user_id"]: u for u in self.db.users.find()}
        live_cart_interest: list[dict[str, Any]] = []
        for cart_doc in self.db.carts.find().sort("updated_at", -1):
            items_map = cart_doc.get("items") or {}
            picked_for_me: list[dict[str, Any]] = []
            est_gross = 0.0
            for item_id, qty in items_map.items():
                if int(qty) <= 0 or item_id not in vendor_items_by_id:
                    continue
                m = vendor_items_by_id[item_id]
                line_tot = round2(float(m["effective_price"]) * int(qty))
                est_gross = round2(est_gross + line_tot)
                picked_for_me.append(
                    {
                        "item_id": item_id,
                        "name": m["name"],
                        "category": m["category"],
                        "quantity": int(qty),
                        "prep_mins": int(m["prep_mins"]),
                        "line_total": line_tot,
                    }
                )
            if picked_for_me:
                u = users_by_id.get(cart_doc.get("user_id", ""))
                first_name = (u["name"].split()[0] if u and u.get("name") else "Customer")
                city = u.get("city", "Nearby") if u else "Nearby"
                live_cart_interest.append(
                    {
                        "cart_id": cart_doc.get("user_id", "GUEST"),
                        "shopper_label": f"{first_name} ({city})",
                        "items": picked_for_me,
                        "total_qty": sum(x["quantity"] for x in picked_for_me),
                        "estimated_gross": est_gross,
                        "updated_at": cart_doc.get("updated_at", utc_now_iso()),
                    }
                )

        caterings = [
            strip_mongo_id(c)
            for c in self.db.catering_bookings.find({"vendor_id": vendor_id}).sort("created_at", -1)
        ]

        counts = {
            "active_total": len(active_orders),
            "new_accepted": sum(1 for o in active_orders if o["status"] == "ACCEPTED"),
            "preparing": sum(1 for o in active_orders if o["status"] == "PREPARING"),
            "ready_for_handoff": sum(1 for o in active_orders if o["status"] == "READY_FOR_PICKUP"),
            "out_for_delivery": sum(1 for o in active_orders if o["status"] == "OUT_FOR_DELIVERY"),
            "completed_total": sum(1 for o in raw_orders if o and o["status"] in ("DELIVERED", "PICKED_UP")),
            "live_carts_count": len(live_cart_interest),
            "live_carts_items_count": sum(c["total_qty"] for c in live_cart_interest),
            "pending_catering": sum(1 for c in caterings if c and c["status"] in ("PRE_BOOKED", "CONFIRMED")),
        }

        latest_order = active_orders[0] if active_orders else (recent_completed[0] if recent_completed else None)
        return {
            "server_time": utc_now_iso(),
            "vendor": vendor,
            "counts": counts,
            "latest_order_number": latest_order["order_number"] if latest_order else None,
            "latest_order_at": latest_order["created_at"] if latest_order else None,
            "active_orders": active_orders,
            "recent_completed_orders": recent_completed,
            "live_cart_interest": live_cart_interest,
            "catering_bookings": caterings,
        }

    def get_vendor_billing_statement(self, vendor_id: str) -> dict[str, Any]:
        """Complete vendor billing & payout ledger after CloudKitchen's agreed commission cut."""
        raw_vendor = self.db.vendors.find_one({"vendor_id": vendor_id})
        if not raw_vendor:
            raise ValueError(f"Vendor '{vendor_id}' not found.")
        vendor = self._hydrate_vendor_auth_profile(raw_vendor)

        orders = [
            strip_mongo_id(o)
            for o in self.db.orders.find({"vendor_splits.vendor_id": vendor_id}).sort("created_at", -1)
        ]
        caterings = [
            strip_mongo_id(c)
            for c in self.db.catering_bookings.find({"vendor_id": vendor_id}).sort("created_at", -1)
        ]
        disputes = [
            strip_mongo_id(d)
            for d in self.db.disputes.find({"vendor_id": vendor_id, "status": "RESOLVED"})
        ]

        dispute_adj_by_order: dict[str, float] = defaultdict(float)
        for d in disputes:
            if d and float(d.get("refund_issued", 0.0)) > 0:
                dispute_adj_by_order[d["order_id"]] = round2(
                    dispute_adj_by_order[d["order_id"]] + float(d["refund_issued"]) * 0.5
                )

        line_items: list[dict[str, Any]] = []
        gross_total = 0.0
        platform_cut_total = 0.0
        adjustments_total = 0.0
        net_payout_total = 0.0
        cleared_payout = 0.0
        pending_payout = 0.0

        for o in orders:
            if not o:
                continue
            sp = next((s for s in o.get("vendor_splits", []) if s.get("vendor_id") == vendor_id), None)
            if not sp:
                continue
            my_items = [i for i in o.get("items", []) if i.get("vendor_id") == vendor_id]
            is_cancelled = o["status"] == "CANCELLED"
            gross = 0.0 if is_cancelled else round2(float(sp["gross_food"]))
            comm_pct = round2(float(sp.get("commission_pct", vendor["commission_pct"])))
            cut = 0.0 if is_cancelled else round2(float(sp["platform_cut"]))
            adj = 0.0 if is_cancelled else round2(min(gross - cut, dispute_adj_by_order.get(o["order_number"], 0.0)))
            net = 0.0 if is_cancelled else round2(max(0.0, float(sp["vendor_payout"]) - adj))

            if is_cancelled:
                settlement_status = "CANCELLED"
            elif o["status"] in ("DELIVERED", "PICKED_UP"):
                settlement_status = "CLEARED"
                cleared_payout = round2(cleared_payout + net)
            else:
                settlement_status = "PENDING"
                pending_payout = round2(pending_payout + net)

            gross_total = round2(gross_total + gross)
            platform_cut_total = round2(platform_cut_total + cut)
            adjustments_total = round2(adjustments_total + adj)
            net_payout_total = round2(net_payout_total + net)

            line_items.append(
                {
                    "ref_number": o["order_number"],
                    "record_type": "ORDER",
                    "date": o.get("created_at", ""),
                    "customer_name": o.get("customer_name", ""),
                    "fulfillment_mode": o.get("fulfillment_mode") or ("SELF_PICKUP" if o.get("delivery_partner_id") == "self_pickup" else "DELIVERY"),
                    "fulfillment_label": o.get("delivery_partner_name", "CloudKitchen Fleet"),
                    "items_summary": ", ".join(f"{i['quantity']}x {i['name']}" for i in my_items),
                    "items_detail": my_items,
                    "gross_amount": gross,
                    "commission_pct": comm_pct,
                    "platform_cut": cut,
                    "adjustment": adj,
                    "net_payout": net,
                    "order_status": o["status"],
                    "settlement_status": settlement_status,
                    "payment_method": o.get("payment_method_label", "Card"),
                }
            )

        for c in caterings:
            if not c:
                continue
            is_cancelled = c["status"] == "CANCELLED"
            gross = 0.0 if is_cancelled else round2(float(c.get("subtotal", 0.0)))
            cut = 0.0 if is_cancelled else round2(float(c.get("platform_cut", 0.0)))
            net = 0.0 if is_cancelled else round2(float(c.get("vendor_payout", 0.0)))
            comm_pct = round2((cut / gross) * 100.0) if gross > 0 else float(vendor["commission_pct"])

            if is_cancelled:
                settlement_status = "CANCELLED"
            elif c["status"] == "DELIVERED":
                settlement_status = "CLEARED"
                cleared_payout = round2(cleared_payout + net)
            else:
                settlement_status = "PENDING"
                pending_payout = round2(pending_payout + net)

            gross_total = round2(gross_total + gross)
            platform_cut_total = round2(platform_cut_total + cut)
            net_payout_total = round2(net_payout_total + net)

            line_items.append(
                {
                    "ref_number": c["booking_number"],
                    "record_type": "CATERING",
                    "date": c.get("created_at", ""),
                    "customer_name": c.get("customer_name", ""),
                    "fulfillment_mode": "CATERING",
                    "fulfillment_label": f"{c.get('service_style', 'Catering')} ({c.get('guest_count', 0)} guests)",
                    "items_summary": f"{c.get('event_type', 'Event')} — " + ", ".join(c.get("selected_dishes", [])[:4]),
                    "items_detail": [{"name": d, "quantity": 1, "unit_price": 0.0, "line_total": 0.0} for d in c.get("selected_dishes", [])],
                    "gross_amount": gross,
                    "commission_pct": comm_pct,
                    "platform_cut": cut,
                    "adjustment": 0.0,
                    "net_payout": net,
                    "order_status": c["status"],
                    "settlement_status": settlement_status,
                    "payment_method": f"Paid {c.get('pay_mode', 'DEPOSIT_30')}",
                }
            )

        line_items.sort(key=lambda x: x["date"], reverse=True)
        eff_pct = round2((platform_cut_total / gross_total) * 100.0) if gross_total > 0 else float(vendor["commission_pct"])

        return {
            "generated_at": utc_now_iso(),
            "vendor": {
                "vendor_id": vendor["vendor_id"],
                "name": vendor["name"],
                "owner_name": vendor["owner_name"],
                "owner_email": vendor["owner_email"],
                "commission_pct": vendor["commission_pct"],
                "city": vendor["city"],
                "region": vendor["region"],
                "address": vendor["address"],
            },
            "summary": {
                "total_transactions": len(line_items),
                "orders_count": len(orders),
                "catering_count": len(caterings),
                "gross_food_sales": gross_total,
                "platform_commission_total": platform_cut_total,
                "effective_commission_pct": eff_pct,
                "refund_adjustments_total": adjustments_total,
                "net_vendor_payout": net_payout_total,
                "cleared_payout_ready": cleared_payout,
                "pending_in_flight_payout": pending_payout,
                "payout_schedule": "Direct Deposit every Monday & Thursday (CAD)",
            },
            "line_items": line_items,
        }

    def export_vendor_billing_csv(self, vendor_id: str) -> str:
        stmt = self.get_vendor_billing_statement(vendor_id)
        buf = io.StringIO()
        fields = [
            "ref_number", "record_type", "date", "customer_name", "fulfillment_mode",
            "fulfillment_label", "items_summary", "gross_amount", "commission_pct",
            "platform_cut", "adjustment", "net_payout", "order_status", "settlement_status",
        ]
        writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for row in stmt["line_items"]:
            writer.writerow(row)
        s = stmt["summary"]
        writer.writerow(
            {
                "ref_number": "TOTAL",
                "record_type": "SUMMARY",
                "date": stmt["generated_at"],
                "customer_name": stmt["vendor"]["name"],
                "fulfillment_mode": "",
                "fulfillment_label": s["payout_schedule"],
                "items_summary": f"{s['orders_count']} orders + {s['catering_count']} catering",
                "gross_amount": s["gross_food_sales"],
                "commission_pct": s["effective_commission_pct"],
                "platform_cut": s["platform_commission_total"],
                "adjustment": s["refund_adjustments_total"],
                "net_payout": s["net_vendor_payout"],
                "order_status": f"Cleared: ${s['cleared_payout_ready']:.2f}",
                "settlement_status": f"Pending: ${s['pending_in_flight_payout']:.2f}",
            }
        )
        return buf.getvalue()
