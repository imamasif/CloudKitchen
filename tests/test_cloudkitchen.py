"""End-to-end automated test suite for CloudKitchen (MongoDB-backed multi-vendor food & catering platform)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.geo import compute_multi_vendor_eta_and_quotes, haversine_km
from app.main import create_app
from app.media_library import resolve_dish_image


@pytest.fixture()
def client() -> TestClient:
    app = create_app(use_mock_db=True, db_name="cloudkitchen_pytest")
    return TestClient(app)


def test_geo_distance_and_mix_and_match_eta() -> None:
    d_zero = haversine_km(43.6532, -79.3832, 43.6532, -79.3832)
    assert d_zero == 0.0
    d_sauga = haversine_km(43.6532, -79.3832, 43.5890, -79.6441)
    assert 20.0 < d_sauga < 35.0

    eta = compute_multi_vendor_eta_and_quotes(
        customer_lat=43.6532,
        customer_lng=-79.3832,
        vendor_stops=[
            {"vendor_id": "V1", "name": "Lahori BBQ", "lat": 43.6612, "lng": -79.3694, "max_prep_mins": 20, "item_count": 2},
            {"vendor_id": "V2", "name": "Royal Paan", "lat": 43.6724, "lng": -79.3228, "max_prep_mins": 8, "item_count": 1},
        ],
    )
    assert eta["is_mix_and_match"] is True
    assert eta["vendor_count"] == 2
    assert eta["parallel_prep_mins"] == 20
    assert eta["handoff_mins"] == 5
    assert len(eta["partner_quotes"]) == 5
    partner_ids = {q["partner_id"] for q in eta["partner_quotes"]}
    assert {"skip_the_dishes", "uber_eats", "doordash_drive", "cloudkitchen_fleet", "self_pickup"} == partner_ids


def test_builtin_studio_food_photo_fallback() -> None:
    img, src = resolve_dish_image("Homemade Beef Seekh Kabab", "BBQ & Charcoal Grill", "")
    assert src == "builtin_studio"
    assert img.startswith("https://")

    img2, src2 = resolve_dish_image("Custom Dish", "Bakery & Cakes", "https://cdn.example.ca/cake.jpg")
    assert src2 == "vendor_uploaded"
    assert img2 == "https://cdn.example.ca/cake.jpg"


def test_all_three_portals_render_ok(client: TestClient) -> None:
    for path in ("/", "/vendor", "/admin"):
        r = client.get(path)
        assert r.status_code == 200
        assert "CloudKitchen" in r.text

    # Customer website layout: clean header/footer, left menu, top-right cart, no user dropdown clutter
    home = client.get("/").text
    assert 'id="leftSidebarNav"' in home
    assert 'id="btnOpenCart"' in home
    assert "Pre-Book Catering" in home
    assert "Open 24/7" in home
    assert "Frozen Uncooked" in home
    assert "Catering Ready" in home
    assert "My Orders" in home
    assert "Feedback &amp; Reviews" in home
    assert "activeUserSelect" not in home
    assert "Zainab Malik" not in home
    header_html = home.split("</header>")[0]
    assert 'href="/vendor"' not in header_html
    assert 'href="/admin"' not in header_html
    # Visual Catering Studio: open/close vendor accordions + photo picker (no blind dropdown or raw Requested Dishes input)
    assert 'id="catVendorAccordions"' in home
    assert 'id="catDishSearch"' in home
    assert 'id="catPickedChips"' in home
    assert 'id="catDishes"' not in home
    assert 'id="catVendor"' not in home


def test_vendor_registration_builtin_photo_and_admin_revocation(client: TestClient) -> None:
    v_res = client.post(
        "/api/vendors",
        json={
            "name": "Karachi Home Kitchen & Frozen Treats",
            "owner_name": "Sana Mirza",
            "owner_email": "sana@karachihome.ca",
            "business_type": "Home Kitchen / Private Chef",
            "city": "Toronto",
            "region": "ON",
            "address": "300 Dundas St W, Toronto, ON",
            "lat": 43.6542,
            "lng": -79.3910,
            "is_24_7": True,
            "supports_frozen_bulk": True,
            "commission_pct": 14.0,
        },
    )
    assert v_res.status_code == 201
    vendor = v_res.json()
    vid = vendor["vendor_id"]

    # Add dish WITHOUT a photo -> Built-in Studio Photo must auto-assign
    dish_res = client.post(
        "/api/menu",
        json={
            "vendor_id": vid,
            "name": "Frozen Uncooked Chicken Spring Rolls (30 pcs)",
            "category": "Frozen Uncooked (Catering/Home)",
            "price": 26.00,
            "discount_pct": 10.0,
            "prep_mins": 10,
            "image_url": "",
            "is_frozen_uncooked": True,
            "is_catering_available": True,
        },
    )
    assert dish_res.status_code == 201
    dish = dish_res.json()
    assert dish["image_source"] == "builtin_studio"
    assert dish["video_url"].startswith("https://")
    assert len(dish["gallery_images"]) >= 1
    assert dish["effective_price"] == 23.40

    # Verify dish is visible on customer menu
    menu_before = client.get(f"/api/menu?vendor_id={vid}").json()
    assert len(menu_before) == 1

    # Admin revokes vendor based on remarks -> immediately hidden from customer storefront!
    rev = client.patch(
        f"/api/admin/vendors/{vid}/governance",
        json={"status": "REVOKED", "reason": "Repeated customer quality remarks"},
    )
    assert rev.status_code == 200
    assert rev.json()["status"] == "REVOKED"

    menu_after = client.get(f"/api/menu?vendor_id={vid}").json()
    assert len(menu_after) == 0


def test_mix_and_match_multi_vendor_checkout_split_and_loyalty(client: TestClient) -> None:
    # Add BBQ from Lahori BBQ (VND-LAHORI-BBQ) + Paan from Royal Paan (VND-ROYAL-PAAN)
    c1 = client.put("/api/cart?lat=43.6532&lng=-79.3832", json={"user_id": "USR-1002", "menu_item_id": "ITM-001", "quantity": 2}).json()
    assert c1["routing"]["vendor_count"] == 1
    c2 = client.put("/api/cart?lat=43.6532&lng=-79.3832", json={"user_id": "USR-1002", "menu_item_id": "ITM-008", "quantity": 1}).json()
    assert c2["routing"]["is_mix_and_match"] is True
    assert c2["routing"]["vendor_count"] == 2

    chk = client.post(
        "/api/checkout",
        json={
            "user_id": "USR-1002",
            "customer_name": "David Tremblay",
            "customer_email": "david.tremblay@example.ca",
            "delivery_address": "100 King St W, Toronto, ON",
            "city": "Toronto",
            "region": "ON",
            "customer_lat": 43.6532,
            "customer_lng": -79.3832,
            "delivery_partner_id": "skip_the_dishes",
            "tip_amount": 6.00,
            "promo_code": "WELCOME10",
            "card_brand": "Visa",
            "card_last4": "4242",
        },
    )
    assert chk.status_code == 201
    order = chk.json()
    assert order["is_mix_and_match"] is True
    assert len(order["vendor_splits"]) == 2
    assert order["delivery_partner_id"] == "skip_the_dishes"
    assert order["tax_amount"] > 0
    assert order["platform_commission_total"] > 0
    assert order["vendor_payout_total"] > 0
    assert order["delivery_payout_total"] == round(order["delivery_fee"] + 6.0, 2)

    # Cart must be cleared after checkout
    empty = client.get("/api/cart?user_id=USR-1002").json()
    assert empty["total_quantity"] == 0

    # Advance kitchen order status -> DELIVERED
    st = client.post(f"/api/orders/{order['order_number']}/status", json={"status": "DELIVERED", "actor": "SkipTheDishes"})
    assert st.status_code == 200
    assert st.json()["status"] == "DELIVERED"


def test_catering_prebooking_dispute_resolution_learning_and_csv_report(client: TestClient) -> None:
    # 1. Pre-book catering with 30% deposit
    cat = client.post(
        "/api/catering",
        json={
            "user_id": "USR-1001",
            "vendor_id": "VND-GRAND-CATERING",
            "customer_name": "Zainab Malik",
            "customer_email": "zainab.malik@example.ca",
            "event_type": "Eid Family Dinner",
            "service_style": "Frozen Uncooked Bulk",
            "event_date": "2026-12-28",
            "event_time": "17:00",
            "guest_count": 40,
            "venue_address": "120 Adelaide St W, Toronto, ON",
            "region": "ON",
            "selected_dishes": ["Frozen Samosas", "Frozen Shami Kabab"],
            "pay_mode": "DEPOSIT_30",
        },
    )
    assert cat.status_code == 201
    booking = cat.json()
    assert booking["status"] == "PRE_BOOKED"
    assert booking["amount_paid_now"] < booking["total_amount"]
    assert booking["platform_cut"] > 0

    # 2. Submit customer review & open a misjudged food dispute
    rev = client.post(
        "/api/reviews",
        json={
            "order_id": "CK-ORD-5001",
            "vendor_id": "VND-LAHORI-BBQ",
            "user_id": "USR-1001",
            "customer_name": "Zainab Malik",
            "rating": 2,
            "comment": "One skewer was slightly over-charred.",
        },
    )
    assert rev.status_code == 201

    disp = client.post(
        "/api/disputes",
        json={
            "order_id": "CK-ORD-5001",
            "user_id": "USR-1001",
            "vendor_id": "VND-LAHORI-BBQ",
            "issue_type": "MISJUDGED_OR_WRONG_FOOD",
            "description": "Requested mild spice but received extra spicy.",
            "requested_resolution": "PARTIAL_REFUND",
        },
    )
    assert disp.status_code == 201
    ticket = disp.json()

    # 3. Admin resolves ticket with 50% refund & logs learning insight
    res = client.post(
        f"/api/admin/disputes/{ticket['ticket_number']}/resolve",
        json={
            "resolution": "PARTIAL_REFUND_50",
            "admin_note": "50% service guarantee refund issued",
            "learning_lesson": "Always highlight spice-level stickers on grill tickets.",
        },
    )
    assert res.status_code == 200
    assert res.json()["status"] == "RESOLVED"
    assert res.json()["refund_issued"] > 0

    # 4. Analytics & CSV full traceability report
    analytics = client.get("/api/admin/analytics").json()
    assert analytics["kpis"]["total_gmv"] > 0
    assert analytics["kpis"]["net_platform_profit"] > 0
    assert len(analytics["learning_insights"]) >= 3

    csv_r = client.get("/api/admin/reports/ledger.csv")
    assert csv_r.status_code == 200
    assert "order_number,created_at,status" in csv_r.text


def test_vendor_working_hours_self_pickup_and_multidimensional_feedback(client: TestClient) -> None:
    # 1. Inspect full vendor profile with structured weekly working hours & menu
    vp = client.get("/api/vendors/VND-LAHORI-BBQ?lat=43.6532&lng=-79.3832")
    assert vp.status_code == 200
    profile = vp.json()
    assert "Mon" in profile["vendor"]["weekly_hours"]
    assert "Sun" in profile["vendor"]["weekly_hours"]
    assert profile["vendor"]["today_hours"] != ""
    assert len(profile["menu"]) >= 2

    # 2. Place a Self-Pickup order ($0 delivery fee, exact ready_at_time) and complete it -> PICKED_UP
    client.put("/api/cart?lat=43.6532&lng=-79.3832", json={"user_id": "USR-1003", "menu_item_id": "ITM-001", "quantity": 1})
    chk = client.post(
        "/api/checkout",
        json={
            "user_id": "USR-1003",
            "customer_name": "Priya Sharma",
            "customer_email": "priya.sharma@example.ca",
            "delivery_address": "88 Queens Quay W, Toronto, ON",
            "city": "Toronto",
            "region": "ON",
            "customer_lat": 43.6406,
            "customer_lng": -79.3802,
            "fulfillment_mode": "SELF_PICKUP",
            "delivery_partner_id": "self_pickup",
            "tip_amount": 2.00,
        },
    )
    assert chk.status_code == 201
    order = chk.json()
    assert order["fulfillment_mode"] == "SELF_PICKUP"
    assert order["delivery_fee"] == 0.0
    assert order["ready_at_time"] != ""

    done = client.post(f"/api/orders/{order['order_number']}/status", json={"status": "PICKED_UP", "actor": "VendorKitchen"})
    assert done.status_code == 200
    assert done.json()["status"] == "PICKED_UP"

    # 3. Submit 4-dimensional end-to-end feedback -> marks feedback_submitted & awards +25 loyalty pts
    users_before = {u["user_id"]: u for u in client.get("/api/users").json()}
    pts_before = users_before["USR-1003"]["loyalty_points"]

    fb = client.post(
        "/api/reviews",
        json={
            "order_id": order["order_number"],
            "vendor_id": "VND-LAHORI-BBQ",
            "user_id": "USR-1003",
            "customer_name": "Priya Sharma",
            "rating": 5,
            "food_quality_rating": 5,
            "timeliness_rating": 5,
            "packaging_rating": 5,
            "comment": "Ready right at the promised pickup clock time and packed hot!",
        },
    )
    assert fb.status_code == 201
    users_after = {u["user_id"]: u for u in client.get("/api/users").json()}
    assert users_after["USR-1003"]["loyalty_points"] == pts_before + 25


def test_vendor_login_live_cart_radar_handoff_briefing_and_billing_statement(client: TestClient) -> None:
    # 1. Separate /vendor/login page renders & password_hash never leaks
    assert client.get("/vendor/login").status_code == 200
    vendors_public = client.get("/api/vendors").json()
    assert all("password_hash" not in v for v in vendors_public)

    # 2. Protected vendor endpoints reject unauthenticated calls
    assert client.get("/api/vendor/me/live-feed").status_code == 401
    assert client.get("/api/vendor/me/billing").status_code == 401

    # 3. Wrong password fails, valid login succeeds
    bad = client.post("/api/vendor/auth/login", json={"email": "tariq@lahoribbq.ca", "password": "wrong"})
    assert bad.status_code == 401

    login = client.post("/api/vendor/auth/login", json={"email": "tariq@lahoribbq.ca", "password": "Kitchen@123"})
    assert login.status_code == 200
    sess = login.json()
    token = sess["token"]
    assert sess["vendor"]["vendor_id"] == "VND-LAHORI-BBQ"
    assert "password_hash" not in sess["vendor"]
    hdrs = {"Authorization": f"Bearer {token}"}

    # 4. Customer picks item from Lahori BBQ into cart -> instantly visible in vendor live_cart_interest!
    client.put("/api/cart?lat=43.6532&lng=-79.3832", json={"user_id": "USR-1002", "menu_item_id": "ITM-001", "quantity": 2})
    feed_cart = client.get("/api/vendor/me/live-feed", headers=hdrs).json()
    assert feed_cart["counts"]["live_carts_count"] >= 1
    assert any(
        any(i["item_id"] == "ITM-001" and i["quantity"] == 2 for i in c["items"])
        for c in feed_cart["live_cart_interest"]
    )

    # 5. Customer checks out choosing Uber Eats -> vendor immediately sees order + advance courier handoff briefing
    chk = client.post(
        "/api/checkout",
        json={
            "user_id": "USR-1002",
            "customer_name": "David Tremblay",
            "customer_email": "david.tremblay@example.ca",
            "delivery_address": "100 King St W, Toronto, ON",
            "city": "Toronto",
            "region": "ON",
            "customer_lat": 43.6532,
            "customer_lng": -79.3832,
            "fulfillment_mode": "DELIVERY",
            "delivery_partner_id": "uber_eats",
            "tip_amount": 4.00,
        },
    )
    assert chk.status_code == 201
    ord_num = chk.json()["order_number"]

    feed_order = client.get("/api/vendor/me/live-feed", headers=hdrs).json()
    ticket = next((o for o in feed_order["active_orders"] if o["order_number"] == ord_num), None)
    assert ticket is not None
    assert "Uber Eats" in ticket["handoff_recipient"]
    assert ticket["handoff_pin"].startswith("PIN-")
    assert ticket["my_split"]["vendor_payout"] > 0
    assert ticket["my_split"]["platform_cut"] > 0
    assert ticket["next_status"] == "PREPARING"

    # 6. Vendor advances order to DELIVERED via authenticated endpoint
    for st in ("PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED"):
        upd = client.post(f"/api/vendor/me/orders/{ord_num}/status", headers=hdrs, json={"status": st})
        assert upd.status_code == 200
        assert upd.json()["status"] == st

    # 7. Complete Billing & Payout Statement after CloudKitchen's cut + CSV download
    bill = client.get("/api/vendor/me/billing", headers=hdrs).json()
    s = bill["summary"]
    assert s["gross_food_sales"] > 0
    assert s["platform_commission_total"] > 0
    assert round(s["gross_food_sales"] - s["platform_commission_total"] - s["refund_adjustments_total"], 2) == s["net_vendor_payout"]
    row = next((r for r in bill["line_items"] if r["ref_number"] == ord_num), None)
    assert row is not None
    assert row["settlement_status"] == "CLEARED"
    assert row["net_payout"] == ticket["my_split"]["vendor_payout"]

    csv_resp = client.get("/api/vendor/me/billing.csv", headers=hdrs)
    assert csv_resp.status_code == 200
    assert ord_num in csv_resp.text
    assert "TOTAL,SUMMARY" in csv_resp.text

    # 8. Logout invalidates token
    assert client.post("/api/vendor/auth/logout", headers=hdrs).status_code == 200
    assert client.get("/api/vendor/auth/me", headers=hdrs).status_code == 401


def test_multi_vendor_separate_delivery_notice_and_auto_split_per_vendor_invoice(client: TestClient) -> None:
    # 1. Single vendor cart -> no multi-vendor delivery warning
    c1 = client.put("/api/cart?lat=43.6532&lng=-79.3832", json={"user_id": "USR-1003", "menu_item_id": "ITM-001", "quantity": 2}).json()
    assert c1["routing"]["vendor_count"] == 1
    assert c1["routing"]["multi_vendor_delivery_notice"] == ""
    q1 = next(q for q in c1["routing"]["partner_quotes"] if q["partner_id"] == "cloudkitchen_fleet")
    assert len(q1["vendor_delivery_fees"]) == 1
    assert q1["extra_multi_vendor_fee"] == 0.0

    # 2. Add 2nd vendor at a different location -> separate delivery fee + explicit notice
    c2 = client.put("/api/cart?lat=43.6532&lng=-79.3832", json={"user_id": "USR-1003", "menu_item_id": "ITM-008", "quantity": 1}).json()
    assert c2["routing"]["vendor_count"] == 2
    assert "separate delivery" in c2["routing"]["multi_vendor_delivery_notice"].lower()
    q2 = next(q for q in c2["routing"]["partner_quotes"] if q["partner_id"] == "cloudkitchen_fleet")
    assert len(q2["vendor_delivery_fees"]) == 2
    assert q2["delivery_fee"] > q1["delivery_fee"]
    assert q2["extra_multi_vendor_fee"] > 0.0
    assert round(sum(v["delivery_fee"] for v in q2["vendor_delivery_fees"]), 2) == q2["delivery_fee"]

    # 3. Checkout with ONE single tip ($6.00) -> penny-exact per-vendor invoice split (delivery + GST/HST + auto-split tip)
    chk = client.post(
        "/api/checkout",
        json={
            "user_id": "USR-1003",
            "customer_name": "Priya Sharma",
            "customer_email": "priya.sharma@example.ca",
            "delivery_address": "88 Queens Quay W, Toronto, ON",
            "city": "Toronto",
            "region": "ON",
            "customer_lat": 43.6532,
            "customer_lng": -79.3832,
            "fulfillment_mode": "DELIVERY",
            "delivery_partner_id": "cloudkitchen_fleet",
            "tip_amount": 6.00,
        },
    )
    assert chk.status_code == 201
    order = chk.json()
    invs = order["vendor_invoices"]
    assert len(invs) == 2
    assert all(vi["delivery_fee"] > 0 and vi["tax_amount"] > 0 and vi["tip_share"] > 0 for vi in invs)
    assert round(sum(vi["delivery_fee"] for vi in invs), 2) == order["delivery_fee"]
    assert round(sum(vi["tax_amount"] for vi in invs), 2) == order["tax_amount"]
    assert round(sum(vi["tip_share"] for vi in invs), 2) == 6.00
    assert round(sum(vi["vendor_invoice_total"] for vi in invs), 2) == order["grand_total"]
