# CloudKitchen — Multi-Vendor Food Delivery, Home Chefs, Catering & Admin OS (MongoDB)

A full-stack Python (**FastAPI + MongoDB + Mantine-Inspired 3-Theme UI**) platform uniting **Home Chefs, Private Kitchens, Restaurants, Bakeries, Paan & Chai Shops, Dry Food Makers, Frozen Uncooked Bulk Suppliers, Buffet/Picnic Caterers, Canadian & US Delivery Fleets (SkipTheDishes, Uber Eats, DoorDash, 24/7 CloudKitchen Fleet), Customers, and Platform Admins**.

---

## Three Integrated Portals

| Portal | URL | Capabilities |
|---|---|---|
| **🍽️ Customer Food & Catering Storefront** | `http://127.0.0.1:8020/` | Google Lat/Lng nearest-kitchen discovery, 15+ food categories (BBQ, Curry, Biryani, Starters, Mithai, Paan, Chai, Cold Drinks, Bakery, Dry Food, **Frozen Uncooked**, Buffets, Picnic Packs, 24/7), **Multi-Vendor Mix & Match Cart** with live parallel-prep + multi-stop route ETA, Skip/UberEats/DoorDash/Fleet fee comparison, Tips, Promo Codes, **Canada GST/HST/QST + US State Tax**, Catering Pre-Booking, Customer Profiles/Loyalty Offers, Ratings & Service Guarantee Issue Tickets |
| **👨‍🍳 Company / Kitchen Vendor Manager** | `http://127.0.0.1:8020/vendor` | Self-service registration for Home Chefs, Restaurants, Bakeries & Caterers (with GPS Lat/Lng & 24/7 schedule), Menu Builder with **automatic Built-in Studio Food Photos** whenever a vendor lacks a photo, Live Order Fulfillment Board with per-order Kitchen Payouts, Catering Pre-Booking Management, Reviews & Continuous Learning Feed |
| **🛡️ Platform Admin Control Center** | `http://127.0.0.1:8020/admin` | Executive P&L & Profit Margin Charts (GMV, Platform Cut, Vendor Payouts, Delivery Team Share, Tax, Refunds, CSAT), **Vendor Governance & Revocation Desk** (suspend/revoke vendors based on customer remarks), Full Multi-Vendor Order Split Tracer, Guaranteed Service Dispute/Refund Desk, Cross-Kitchen Continuous Learning Engine & 1-Click CSV Ledger Export |

---

## Quick Start

1. Ensure local MongoDB is running on `mongodb://127.0.0.1:27017` (or set `MONGO_URI` in `.env` — if offline, the app safely falls back to `mongomock`).
2. Start the server:

```powershell
cd D:\GENERAL\PROJECTS\CloudKitchen
.\.venv\Scripts\python.exe run.py
```

Open:
- **Customer Portal:** **http://127.0.0.1:8020/**
- **Vendor / Company Manager:** **http://127.0.0.1:8020/vendor**
- **Admin Control Center:** **http://127.0.0.1:8020/admin**
- **Swagger API Docs:** **http://127.0.0.1:8020/docs**

### Run Automated Tests

```powershell
cd D:\GENERAL\PROJECTS\CloudKitchen
.\.venv\Scripts\python.exe -m pytest -v
```

---

## MongoDB Collections (`cloudkitchen`)
- `vendors` — kitchens/chefs/caterers with GPS `geo: {lat, lng}`, commission %, 24/7 schedule & governance status
- `menu_items` — dishes across all 15+ categories with built-in studio photo fallback, discounts, prep time, frozen/catering flags
- `users` — customer profiles, order history, lifetime spend, loyalty tiers (*Bronze → Silver → Gold → VIP*), voucher credits & personalized offers
- `carts` — persistent multi-vendor shopping carts
- `orders` — multi-vendor orders with exact `vendor_splits[]`, delivery partner payout, tips, GST/HST/US tax, refunds & full `events[]` timeline
- `catering_bookings` — advance buffet, live BBQ, picnic & frozen uncooked bulk bookings (30% deposit or 100% pay)
- `reviews`, `disputes`, `learning_insights`, `settings`
