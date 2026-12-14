"""FastAPI application: Customer Food & Catering Portal (/), Company/Vendor Manager (/vendor), Admin Panel (/admin)."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app.config import (
    APP_VERSION,
    BASE_DIR,
    CITY_PRESETS,
    DELIVERY_PARTNERS,
    DISH_CATEGORIES,
    PROMO_CODES,
    REGION_TAX_RATES,
    VENDOR_BUSINESS_TYPES,
)
from app.db import MongoStore
from app.models import (
    CartItemUpdateRequest,
    CateringActionRequest,
    CateringBookingRequest,
    CheckoutOrderRequest,
    DisputeCreateRequest,
    DisputeResolveRequest,
    MenuItemCreateRequest,
    MenuItemUpdateRequest,
    OrderStatusAdvanceRequest,
    ReviewCreateRequest,
    UserProfileCreateRequest,
    VendorCreateRequest,
    VendorGovernanceRequest,
    VendorLoginRequest,
    VendorMenuItemCreateRequest,
)
from app.services import CloudKitchenService, strip_mongo_id


def create_app(*, use_mock_db: bool = False, db_name: str | None = None) -> FastAPI:
    app = FastAPI(
        title="CloudKitchen — Multi-Vendor Food Delivery, Home Chefs, Catering & Admin OS",
        version=APP_VERSION,
        description="MongoDB-backed multi-vendor cloud kitchen platform across Canada & USA with Google Lat/Lng nearest-kitchen routing, mix-and-match ETA, Skip/UberEats/DoorDash integration, catering pre-booking, disputes & executive P&L.",
    )

    store = MongoStore(use_mock=use_mock_db, db_name=db_name)
    svc = CloudKitchenService(store)

    app.state.store = store
    app.state.svc = svc

    app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
    templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))

    # ==================== 3 WEB PORTALS ====================

    @app.get("/", response_class=HTMLResponse)
    def customer_portal(request: Request) -> HTMLResponse:
        return templates.TemplateResponse(request, "customer.html", {"app_version": APP_VERSION})

    @app.get("/vendor/login", response_class=HTMLResponse)
    def vendor_login_page(request: Request) -> HTMLResponse:
        return templates.TemplateResponse(request, "vendor_login.html", {"app_version": APP_VERSION})

    @app.get("/vendor", response_class=HTMLResponse)
    def vendor_portal(request: Request) -> HTMLResponse:
        return templates.TemplateResponse(request, "vendor.html", {"app_version": APP_VERSION})

    @app.get("/admin", response_class=HTMLResponse)
    def admin_portal(request: Request) -> HTMLResponse:
        return templates.TemplateResponse(request, "admin.html", {"app_version": APP_VERSION})

    # ==================== METADATA ====================

    @app.get("/api/meta")
    def get_meta() -> dict[str, Any]:
        return {
            "version": APP_VERSION,
            "db_backend": store.backend_mode,
            "db_name": store.db_name,
            "categories": DISH_CATEGORIES,
            "business_types": VENDOR_BUSINESS_TYPES,
            "delivery_partners": list(DELIVERY_PARTNERS.values()),
            "regions": REGION_TAX_RATES,
            "cities": CITY_PRESETS,
            "promo_codes": PROMO_CODES,
            "settings": store.get_settings(),
        }

    # ==================== VENDORS & COMPANY MANAGER ====================

    @app.get("/api/vendors")
    def list_vendors(
        lat: float | None = None,
        lng: float | None = None,
        include_all: bool = False,
        only_24_7: bool = False,
        catering_only: bool = False,
        frozen_only: bool = False,
        search: str | None = None,
    ) -> list[dict[str, Any]]:
        return svc.list_vendors(
            customer_lat=lat,
            customer_lng=lng,
            include_non_active=include_all,
            only_24_7=only_24_7,
            catering_only=catering_only,
            frozen_only=frozen_only,
            search=search,
        )

    @app.get("/api/vendors/{vendor_id}")
    def get_vendor_profile(vendor_id: str, lat: float | None = None, lng: float | None = None) -> dict[str, Any]:
        try:
            return svc.get_vendor_profile(vendor_id, customer_lat=lat, customer_lng=lng)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/vendors", status_code=201)
    def register_vendor(payload: VendorCreateRequest) -> dict[str, Any]:
        try:
            return svc.register_vendor(payload.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.patch("/api/admin/vendors/{vendor_id}/governance")
    def govern_vendor(vendor_id: str, payload: VendorGovernanceRequest) -> dict[str, Any]:
        try:
            return svc.update_vendor_governance(vendor_id, payload.status, payload.reason, payload.commission_pct)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # ==================== MENU ITEMS (WITH BUILT-IN FOOD STUDIO PHOTOS) ====================

    @app.get("/api/menu")
    def list_menu(
        lat: float | None = None,
        lng: float | None = None,
        vendor_id: str | None = None,
        category: str | None = None,
        search: str | None = None,
        only_24_7: bool = False,
        only_frozen: bool = False,
        only_catering: bool = False,
        include_unavailable: bool = False,
    ) -> list[dict[str, Any]]:
        return svc.list_menu_items(
            customer_lat=lat,
            customer_lng=lng,
            vendor_id=vendor_id,
            category=category,
            search=search,
            only_24_7=only_24_7,
            only_frozen=only_frozen,
            only_catering=only_catering,
            include_unavailable=include_unavailable,
        )

    @app.post("/api/menu", status_code=201)
    def create_menu_item(payload: MenuItemCreateRequest) -> dict[str, Any]:
        try:
            return svc.add_menu_item(payload.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.patch("/api/menu/{item_id}")
    def patch_menu_item(item_id: str, payload: MenuItemUpdateRequest) -> dict[str, Any]:
        try:
            return svc.update_menu_item(item_id, payload.model_dump(exclude_none=True))
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # ==================== USER PROFILES & HISTORY ====================

    @app.get("/api/users")
    def list_users() -> list[dict[str, Any]]:
        return svc.list_users()

    @app.post("/api/users", status_code=201)
    def create_user(payload: UserProfileCreateRequest) -> dict[str, Any]:
        return svc.create_user(payload.model_dump())

    # ==================== MULTI-VENDOR CART & CHECKOUT ====================

    @app.get("/api/cart")
    def get_cart(user_id: str, lat: float = 43.6532, lng: float = -79.3832, region: str = "ON") -> dict[str, Any]:
        return svc.get_cart(user_id, lat=lat, lng=lng, region=region)

    @app.put("/api/cart")
    def update_cart(payload: CartItemUpdateRequest, lat: float = 43.6532, lng: float = -79.3832) -> dict[str, Any]:
        try:
            return svc.set_cart_item(payload.user_id, payload.menu_item_id, payload.quantity, lat=lat, lng=lng)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/checkout", status_code=201)
    def checkout(payload: CheckoutOrderRequest) -> dict[str, Any]:
        try:
            return svc.checkout_order(payload.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    # ==================== ORDERS & FULFILLMENT ====================

    @app.get("/api/orders")
    def list_orders(user_id: str | None = None, vendor_id: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if user_id:
            query["user_id"] = user_id
        if vendor_id:
            query["vendor_splits.vendor_id"] = vendor_id
        return [strip_mongo_id(o) for o in store.db.orders.find(query).sort("created_at", -1)]  # type: ignore[misc]

    @app.post("/api/orders/{order_number}/status")
    def advance_order(order_number: str, payload: OrderStatusAdvanceRequest) -> dict[str, Any]:
        try:
            return svc.advance_order_status(order_number, payload.status, payload.actor, payload.note)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # ==================== CATERING & FROZEN BULK PRE-BOOKING ====================

    @app.get("/api/catering")
    def list_catering(user_id: str | None = None, vendor_id: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if user_id:
            query["user_id"] = user_id
        if vendor_id:
            query["vendor_id"] = vendor_id
        return [strip_mongo_id(c) for c in store.db.catering_bookings.find(query).sort("created_at", -1)]  # type: ignore[misc]

    @app.post("/api/catering", status_code=201)
    def book_catering(payload: CateringBookingRequest) -> dict[str, Any]:
        try:
            return svc.create_catering_booking(payload.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.patch("/api/catering/{booking_number}")
    def update_catering(booking_number: str, payload: CateringActionRequest) -> dict[str, Any]:
        try:
            return svc.update_catering_status(booking_number, payload.status, payload.note)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # ==================== REVIEWS, DISPUTES & CONTINUOUS LEARNING ====================

    @app.get("/api/reviews")
    def list_reviews(vendor_id: str | None = None) -> list[dict[str, Any]]:
        q = {"vendor_id": vendor_id} if vendor_id else {}
        return [strip_mongo_id(r) for r in store.db.reviews.find(q).sort("created_at", -1)]  # type: ignore[misc]

    @app.post("/api/reviews", status_code=201)
    def post_review(payload: ReviewCreateRequest) -> dict[str, Any]:
        try:
            return svc.create_review(payload.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/disputes")
    def list_disputes(user_id: str | None = None, vendor_id: str | None = None) -> list[dict[str, Any]]:
        q: dict[str, Any] = {}
        if user_id:
            q["user_id"] = user_id
        if vendor_id:
            q["vendor_id"] = vendor_id
        return [strip_mongo_id(d) for d in store.db.disputes.find(q).sort("created_at", -1)]  # type: ignore[misc]

    @app.post("/api/disputes", status_code=201)
    def open_dispute(payload: DisputeCreateRequest) -> dict[str, Any]:
        try:
            return svc.create_dispute(payload.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/admin/disputes/{ticket_number}/resolve")
    def resolve_dispute(ticket_number: str, payload: DisputeResolveRequest) -> dict[str, Any]:
        try:
            return svc.resolve_dispute(ticket_number, payload.resolution, payload.admin_note, payload.learning_lesson)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # ==================== ADMIN ANALYTICS & CSV TRACEABILITY LEDGER ====================

    @app.get("/api/admin/analytics")
    def admin_analytics() -> dict[str, Any]:
        return svc.build_admin_analytics()

    @app.get("/api/admin/reports/ledger.csv", response_class=PlainTextResponse)
    def export_ledger() -> PlainTextResponse:
        return PlainTextResponse(
            content=svc.export_full_ledger_csv(),
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="cloudkitchen-full-ledger.csv"'},
        )

    # ==================== VENDOR AUTH, CONTINUOUS LIVE REACT HOOK & BILLING ====================

    def _extract_vendor_token(request: Request) -> str | None:
        auth_hdr = request.headers.get("Authorization", "")
        if auth_hdr.lower().startswith("bearer "):
            return auth_hdr[7:].strip()
        return request.cookies.get("ck_vendor_token")

    def _require_vendor(request: Request) -> dict[str, Any]:
        token = _extract_vendor_token(request)
        vendor = svc.get_vendor_by_token(token)
        if not vendor:
            raise HTTPException(status_code=401, detail="Vendor authentication required. Please sign in at /vendor/login.")
        return vendor

    @app.get("/api/vendor/auth/demo-accounts")
    def vendor_demo_accounts() -> list[dict[str, Any]]:
        return svc.list_demo_vendor_accounts()

    @app.post("/api/vendor/auth/login")
    def vendor_login(payload: VendorLoginRequest, response: Response) -> dict[str, Any]:
        try:
            sess = svc.vendor_login(payload.email, payload.password)
        except ValueError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        response.set_cookie(
            key="ck_vendor_token",
            value=sess["token"],
            httponly=True,
            samesite="lax",
            max_age=7 * 86400,
        )
        return sess

    @app.post("/api/vendor/auth/register", status_code=201)
    def vendor_register_and_login(payload: VendorCreateRequest, response: Response) -> dict[str, Any]:
        try:
            created = svc.register_vendor(payload.model_dump())
            sess = svc.create_vendor_session(created["vendor_id"])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        response.set_cookie(
            key="ck_vendor_token",
            value=sess["token"],
            httponly=True,
            samesite="lax",
            max_age=7 * 86400,
        )
        return sess

    @app.post("/api/vendor/auth/logout")
    def vendor_logout(request: Request, response: Response) -> dict[str, str]:
        svc.vendor_logout(_extract_vendor_token(request))
        response.delete_cookie("ck_vendor_token")
        return {"status": "signed_out"}

    @app.get("/api/vendor/auth/me")
    def vendor_auth_me(request: Request) -> dict[str, Any]:
        return {"vendor": _require_vendor(request)}

    @app.get("/api/vendor/me/live-feed")
    def vendor_live_feed(request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        return svc.get_vendor_live_feed(vendor["vendor_id"])

    @app.post("/api/vendor/me/orders/{order_number}/status")
    def vendor_advance_my_order(order_number: str, payload: OrderStatusAdvanceRequest, request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        order = store.db.orders.find_one({"order_number": order_number, "vendor_splits.vendor_id": vendor["vendor_id"]})
        if not order:
            raise HTTPException(status_code=404, detail="Order not found for your kitchen.")
        try:
            return svc.advance_order_status(order_number, payload.status, actor=vendor["name"], note=payload.note)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/vendor/me/billing")
    def vendor_my_billing(request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        return svc.get_vendor_billing_statement(vendor["vendor_id"])

    @app.get("/api/vendor/me/billing.csv", response_class=PlainTextResponse)
    def vendor_my_billing_csv(request: Request) -> PlainTextResponse:
        vendor = _require_vendor(request)
        safe_id = vendor["vendor_id"].lower()
        return PlainTextResponse(
            content=svc.export_vendor_billing_csv(vendor["vendor_id"]),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="cloudkitchen-statement-{safe_id}.csv"'},
        )

    @app.get("/api/vendor/me/menu")
    def vendor_my_menu(request: Request) -> list[dict[str, Any]]:
        vendor = _require_vendor(request)
        return svc.list_menu_items(vendor_id=vendor["vendor_id"], include_unavailable=True)

    @app.post("/api/vendor/me/menu", status_code=201)
    def vendor_add_my_dish(payload: VendorMenuItemCreateRequest, request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        data = payload.model_dump()
        data["vendor_id"] = vendor["vendor_id"]
        try:
            return svc.add_menu_item(data)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.patch("/api/vendor/me/menu/{item_id}")
    def vendor_patch_my_dish(item_id: str, payload: MenuItemUpdateRequest, request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        existing = store.db.menu_items.find_one({"item_id": item_id, "vendor_id": vendor["vendor_id"]})
        if not existing:
            raise HTTPException(status_code=404, detail="Dish not found in your kitchen menu.")
        return svc.update_menu_item(item_id, payload.model_dump(exclude_none=True))

    @app.patch("/api/vendor/me/catering/{booking_number}")
    def vendor_patch_my_catering(booking_number: str, payload: CateringActionRequest, request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        existing = store.db.catering_bookings.find_one({"booking_number": booking_number, "vendor_id": vendor["vendor_id"]})
        if not existing:
            raise HTTPException(status_code=404, detail="Catering booking not found for your kitchen.")
        return svc.update_catering_status(booking_number, payload.status, payload.note)

    @app.get("/api/vendor/me/reviews")
    def vendor_my_reviews(request: Request) -> dict[str, Any]:
        vendor = _require_vendor(request)
        reviews = [strip_mongo_id(r) for r in store.db.reviews.find({"vendor_id": vendor["vendor_id"]}).sort("created_at", -1)]
        insights = [strip_mongo_id(i) for i in store.db.learning_insights.find().sort("created_at", -1).limit(12)]
        return {"reviews": reviews, "learning_insights": insights}

    return app


app = create_app()
