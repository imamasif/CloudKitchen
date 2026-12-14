"""Pydantic schemas for Customer Storefront, Vendor/Company Manager, Catering, Disputes & Admin APIs."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class VendorCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=140)
    owner_name: str = Field(..., min_length=2, max_length=120)
    owner_email: str = Field(..., min_length=5, max_length=160)
    password: str = Field("Kitchen@123", min_length=6, max_length=128)
    phone: str = Field("", max_length=40)
    business_type: str = Field("Home Kitchen / Private Chef", max_length=80)
    cuisine_specialties: list[str] = Field(default_factory=list)
    city: str = Field("Toronto", max_length=80)
    region: str = Field("ON", max_length=20)
    country: str = Field("CA", max_length=10)
    address: str = Field(..., min_length=3, max_length=200)
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    is_24_7: bool = False
    schedule_hours: str = Field("09:00 - 23:00 Daily", max_length=100)
    weekly_hours: dict[str, str] = Field(default_factory=dict)
    pickup_instructions: str = Field("Show your order # at the front pickup window.", max_length=240)
    supports_catering: bool = True
    supports_frozen_bulk: bool = False
    delivery_partners: list[str] = Field(
        default_factory=lambda: ["skip_the_dishes", "uber_eats", "doordash_drive", "cloudkitchen_fleet"]
    )
    commission_pct: float = Field(15.0, ge=5.0, le=35.0)
    banner_image_url: str = ""
    bio: str = ""


class VendorGovernanceRequest(BaseModel):
    status: Literal["ACTIVE", "PENDING", "SUSPENDED", "REVOKED"]
    reason: str = ""
    commission_pct: float | None = Field(default=None, ge=5.0, le=35.0)


class MenuItemCreateRequest(BaseModel):
    vendor_id: str
    name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=80)
    description: str = ""
    price: float = Field(..., gt=0)
    discount_pct: float = Field(0.0, ge=0.0, le=60.0)
    prep_mins: int = Field(20, ge=5, le=180)
    image_url: str = ""
    video_url: str = ""
    dietary_tags: list[str] = Field(default_factory=list)
    is_frozen_uncooked: bool = False
    is_catering_available: bool = False
    is_24_7: bool = False
    serving_size: str = "1 serving"
    available: bool = True


class MenuItemUpdateRequest(BaseModel):
    name: str | None = None
    price: float | None = Field(default=None, gt=0)
    discount_pct: float | None = Field(default=None, ge=0.0, le=60.0)
    prep_mins: int | None = Field(default=None, ge=5, le=180)
    image_url: str | None = None
    video_url: str | None = None
    available: bool | None = None
    is_frozen_uncooked: bool | None = None
    is_catering_available: bool | None = None


class UserProfileCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=160)
    phone: str = ""
    default_address: str = "100 King St W, Toronto, ON"
    city: str = "Toronto"
    region: str = "ON"
    lat: float = 43.6532
    lng: float = -79.3832
    dietary_preferences: list[str] = Field(default_factory=list)


class CartItemUpdateRequest(BaseModel):
    user_id: str = Field(..., min_length=2, max_length=80)
    menu_item_id: str
    quantity: int = Field(..., ge=0, le=50)


class CheckoutOrderRequest(BaseModel):
    user_id: str
    customer_name: str = Field(..., min_length=2, max_length=120)
    customer_email: str = Field(..., min_length=5, max_length=160)
    delivery_address: str = Field(..., min_length=3, max_length=220)
    city: str = Field("Toronto", max_length=80)
    region: str = Field("ON", max_length=20)
    customer_lat: float = Field(43.6532, ge=-90, le=90)
    customer_lng: float = Field(-79.3832, ge=-180, le=180)
    fulfillment_mode: Literal["DELIVERY", "SELF_PICKUP"] = "DELIVERY"
    delivery_partner_id: str = Field("cloudkitchen_fleet")
    tip_amount: float = Field(0.0, ge=0.0, le=500.0)
    promo_code: str = ""
    card_brand: str = "Visa"
    card_last4: str = Field("4242", min_length=4, max_length=4)
    special_instructions: str = ""


class OrderStatusAdvanceRequest(BaseModel):
    status: Literal[
        "ACCEPTED",
        "PREPARING",
        "READY_FOR_PICKUP",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "PICKED_UP",
        "CANCELLED",
    ]
    actor: str = "VendorKitchen"
    note: str = ""


class CateringBookingRequest(BaseModel):
    user_id: str
    vendor_id: str
    customer_name: str = Field(..., min_length=2, max_length=120)
    customer_email: str = Field(..., min_length=5, max_length=160)
    event_type: str = Field("Home Party Catering", max_length=80)
    service_style: Literal["Full Buffet Setup", "Party Trays Delivery", "Frozen Uncooked Bulk", "Live BBQ Station", "Picnic Box Packs"] = "Full Buffet Setup"
    event_date: str = Field(..., min_length=8, max_length=32)
    event_time: str = Field("18:00", max_length=20)
    guest_count: int = Field(..., ge=10, le=1000)
    venue_address: str = Field(..., min_length=3, max_length=220)
    region: str = Field("ON", max_length=20)
    selected_dishes: list[str] = Field(default_factory=list)
    pay_mode: Literal["DEPOSIT_30", "FULL"] = "DEPOSIT_30"
    notes: str = ""


class CateringActionRequest(BaseModel):
    status: Literal["CONFIRMED", "PREPARING", "DELIVERED", "CANCELLED"]
    note: str = ""


class ReviewCreateRequest(BaseModel):
    order_id: str
    vendor_id: str
    user_id: str
    customer_name: str
    rating: int = Field(..., ge=1, le=5)
    food_quality_rating: int = Field(5, ge=1, le=5)
    timeliness_rating: int = Field(5, ge=1, le=5)
    packaging_rating: int = Field(5, ge=1, le=5)
    comment: str = Field(..., min_length=3, max_length=600)


class DisputeCreateRequest(BaseModel):
    order_id: str
    user_id: str
    vendor_id: str = ""
    issue_type: Literal[
        "MISJUDGED_OR_WRONG_FOOD",
        "MISSING_ITEM",
        "QUALITY_OR_COLD_FOOD",
        "DELIVERY_DELAY",
        "PAYMENT_ISSUE",
        "CANCELLATION_REFUND",
    ]
    description: str = Field(..., min_length=4, max_length=600)
    requested_resolution: Literal["FULL_REFUND", "PARTIAL_REFUND", "REPLACEMENT_DISPATCH", "LOYALTY_VOUCHER"] = "PARTIAL_REFUND"


class DisputeResolveRequest(BaseModel):
    resolution: Literal["FULL_REFUND", "PARTIAL_REFUND_50", "LOYALTY_VOUCHER", "REPLACEMENT_DISPATCHED", "REJECTED"]
    admin_note: str = ""
    learning_lesson: str = ""


class VendorLoginRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=160)
    password: str = Field(..., min_length=4, max_length=128)


class VendorMenuItemCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=80)
    description: str = ""
    price: float = Field(..., gt=0)
    discount_pct: float = Field(0.0, ge=0.0, le=60.0)
    prep_mins: int = Field(20, ge=5, le=180)
    image_url: str = ""
    video_url: str = ""
    dietary_tags: list[str] = Field(default_factory=list)
    is_frozen_uncooked: bool = False
    is_catering_available: bool = False
    is_24_7: bool = False
    serving_size: str = "1 serving"
    available: bool = True
