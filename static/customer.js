/* CloudKitchen — Clean Mantine AppShell Storefront Controller (/) */

const FALLBACK_IMG = "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85";

/* Course-by-Course Ordering Sections for Review & Order Card */
const COURSE_SECTIONS = [
  { key: "starters", label: "🥗 Starters & Appetizers", cats: ["Starters & Appetizers"] },
  { key: "mains", label: "🔥 Main Food (BBQ, Curry & Biryani)", cats: ["BBQ & Charcoal Grill", "Curry & Traditional", "Biryani & Rice", "24/7 Late Night Kitchen"] },
  { key: "catering", label: "🍱 Buffet, Party Trays & Picnic Packs", cats: ["Buffet & Party Trays", "Home Party Catering", "Picnic & Party Packs"] },
  { key: "frozen_sides", label: "❄️ Side Items & Frozen Uncooked", cats: ["Frozen Uncooked (Catering/Home)"] },
  { key: "bakery_dry", label: "🥐 Bakery, Dry Food & Snacks", cats: ["Bakery & Cakes", "Dry Food & Snacks"] },
  { key: "sweets", label: "🍮 Sweets, Desserts & Paan", cats: ["Desserts & Sweet Dish", "Paan & Mukhwas"] },
  { key: "beverages", label: "☕ Hot & Cold Beverages", cats: ["Tea, Chai & Hot Beverages", "Cold Drinks & Refreshments"] },
];

function groupItemsByCourse(items) {
  const buckets = new Map();
  COURSE_SECTIONS.forEach((sec) => buckets.set(sec.key, { ...sec, items: [] }));
  buckets.set("other", { key: "other", label: "🍽️ Other Specialties", items: [] });

  items.forEach((item) => {
    const match = COURSE_SECTIONS.find((sec) => sec.cats.includes(item.category));
    buckets.get(match ? match.key : "other").items.push(item);
  });
  return Array.from(buckets.values()).filter((g) => g.items.length > 0);
}

const ck = {
  meta: null,
  activeUserId: "USR-1001",
  customerName: "Guest Customer",
  customerEmail: "customer@example.ca",
  customerAddress: "120 Adelaide St W, Toronto, ON",
  vendors: [],
  menu: [],
  cart: null,
  lat: 43.6532,
  lng: -79.3832,
  region: "ON",
  city: "Toronto",
  selectedVendorId: null,
  selectedCategory: "ALL",
  specialFilter: null, // null | '247' | 'frozen' | 'catering'
  fulfillmentMode: "DELIVERY",
  selectedPartnerId: "cloudkitchen_fleet",
  tipPct: 15,
  promoCode: "",
  activeTrackedOrder: null,
  feedbackRatings: { overall: 5, food: 5, timeliness: 5, packaging: 5 },
};

const $ = (id) => document.getElementById(id);
const fmt = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

let toastTimer = null;
function toast(msg, isError = false) {
  const el = $("toast");
  el.textContent = msg;
  el.style.borderColor = isError ? "var(--rose)" : "var(--emerald)";
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 4000);
}

async function api(url, opts = {}) {
  const res = await fetch(url, { headers: { "Content-Type": "application/json", ...(opts.headers || {}) }, ...opts });
  const txt = await res.text();
  const data = txt ? JSON.parse(txt) : null;
  if (!res.ok) throw new Error(data?.detail || `Request failed (${res.status})`);
  return data;
}

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("ck_theme", theme);
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.themeChoice === theme));
}

function closeMobileNav() {
  $("leftSidebarNav").classList.remove("open");
  $("leftNavBackdrop").classList.remove("open");
}

/* ==================== LEFT NAVIGATION HANDLER ==================== */
window.handleLeftNav = async (navKey) => {
  closeMobileNav();
  document.querySelectorAll(".ck-nav-item").forEach((b) => b.classList.toggle("active", b.dataset.nav === navKey));

  if (navKey === "booking_menu") {
    $("cateringModal").classList.remove("hidden");
    return;
  }
  if (navKey === "my_orders") {
    await openMyOrdersModal();
    return;
  }
  if (navKey === "feedback") {
    await openFeedbackCenterModal();
    return;
  }
  if (navKey === "kitchens") {
    ck.specialFilter = null;
    ck.selectedCategory = "ALL";
    renderCategories();
    await refreshMenuOnly();
    $("kitchensSection").scrollIntoView({ behavior: "smooth" });
    return;
  }

  if (navKey === "all_food") {
    ck.specialFilter = null;
    ck.selectedVendorId = null;
    ck.selectedCategory = "ALL";
  } else if (navKey === "filter_247") {
    ck.specialFilter = "247";
    ck.selectedCategory = "ALL";
  } else if (navKey === "filter_frozen") {
    ck.specialFilter = "frozen";
    ck.selectedCategory = "ALL";
  } else if (navKey === "filter_catering_ready") {
    ck.specialFilter = "catering";
    ck.selectedCategory = "ALL";
  }

  renderVendors();
  renderCategories();
  await refreshMenuOnly();
  $("dishGrid").scrollIntoView({ behavior: "smooth", block: "start" });
};

/* ==================== FULFILLMENT MODE SYNC ==================== */
function setFulfillmentMode(mode) {
  ck.fulfillmentMode = mode;
  if (mode === "SELF_PICKUP") {
    ck.selectedPartnerId = "self_pickup";
  } else if (ck.selectedPartnerId === "self_pickup") {
    ck.selectedPartnerId = "cloudkitchen_fleet";
  }
  document.querySelectorAll(".m-fulfillment-switch button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  renderCart();
  if (!$("checkoutModal").classList.contains("hidden")) {
    renderStep1Review();
    updateCheckoutBreakdown();
  }
}

/* ==================== BOOT ==================== */
async function boot() {
  try {
    const [meta, users] = await Promise.all([api("/api/meta"), api("/api/users")]);
    ck.meta = meta;
    if (users.length) {
      ck.activeUserId = users[0].user_id;
      ck.customerName = users[0].name;
      ck.customerEmail = users[0].email;
      ck.customerAddress = users[0].default_address;
    }

    $("cityPresetSelect").innerHTML = meta.cities
      .map((c) => `<option value="${esc(c.id)}" data-lat="${c.lat}" data-lng="${c.lng}" data-region="${esc(c.region)}" data-city="${esc(c.label.split(',')[0])}">${esc(c.label)}</option>`)
      .join("");

    $("chkRegion").innerHTML = Object.entries(meta.regions)
      .map(([code, info]) => `<option value="${esc(code)}">${esc(info.label)}</option>`)
      .join("");

    renderCategories();
    const dt = new Date(Date.now() + 7 * 86400000);
    $("catDate").value = dt.toISOString().slice(0, 10);

    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
}

function renderCategories() {
  const cats = ["ALL", ...(ck.meta?.categories || [])];
  $("categoryPills").innerHTML = cats
    .map((c) => `<button type="button" class="pill-btn ${ck.selectedCategory === c ? "active" : ""}" data-cat="${esc(c)}">${c === "ALL" ? "🍽️ All Categories" : esc(c)}</button>`)
    .join("");
  $("categoryPills").querySelectorAll(".pill-btn").forEach((b) => {
    b.addEventListener("click", () => {
      ck.selectedCategory = b.dataset.cat;
      renderCategories();
      refreshMenuOnly();
    });
  });
}

async function refreshAll() {
  const qsLoc = `lat=${ck.lat}&lng=${ck.lng}`;
  const [vendors, cart] = await Promise.all([
    api(`/api/vendors?${qsLoc}`),
    api(`/api/cart?user_id=${encodeURIComponent(ck.activeUserId)}&${qsLoc}&region=${encodeURIComponent(ck.region)}`),
  ]);
  ck.vendors = vendors;
  ck.cart = cart;
  $("navKitchenCount").textContent = String(vendors.length);
  $("headerLocationLabel").textContent = `${ck.city}, ${ck.region}`;

  renderVendors();
  renderCart();
  await refreshMenuOnly();

  const catVendors = vendors.filter((v) => v.supports_catering);
  $("catVendor").innerHTML = catVendors
    .map((v) => `<option value="${esc(v.vendor_id)}">${esc(v.name)} (${v.distance_km ?? "?"} km · ★ ${v.rating})</option>`)
    .join("");
}

async function refreshMenuOnly() {
  const params = new URLSearchParams({ lat: String(ck.lat), lng: String(ck.lng) });
  if (ck.selectedVendorId) params.set("vendor_id", ck.selectedVendorId);
  if (ck.selectedCategory !== "ALL") params.set("category", ck.selectedCategory);
  const q = $("menuSearchInput").value.trim();
  if (q) params.set("search", q);
  if (ck.specialFilter === "247") params.set("only_24_7", "true");
  if (ck.specialFilter === "frozen") params.set("only_frozen", "true");
  if (ck.specialFilter === "catering") params.set("only_catering", "true");

  ck.menu = await api(`/api/menu?${params.toString()}`);
  renderDishes();
}

/* ==================== RENDER KITCHENS & PROFILE MODAL ==================== */
function renderVendors() {
  $("btnClearVendorFilter").classList.toggle("hidden", !ck.selectedVendorId);
  $("vendorsGrid").innerHTML = ck.vendors
    .map(
      (v) => `
      <div class="vendor-card ${ck.selectedVendorId === v.vendor_id ? "selected" : ""}" onclick="selectVendor('${esc(v.vendor_id)}')">
        <div class="vendor-banner">
          <img src="${esc(v.banner_image_url)}" onerror="this.src='${FALLBACK_IMG}'" alt="${esc(v.name)}" loading="lazy" />
          <div class="vendor-banner-overlay">
            <span class="badge ${v.is_24_7 ? "badge-emerald" : "badge-subtle"}"><span class="open-dot"></span>${v.is_24_7 ? "Open 24/7" : esc(v.today_hours || "Open")}</span>
            <span class="badge badge-primary">📍 ${v.distance_km ?? "—"} km · ~${v.est_delivery_mins}m</span>
          </div>
        </div>
        <div class="vendor-body">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:0.93rem;">${esc(v.name)}</strong>
            <span class="badge badge-amber">★ ${v.rating}</span>
          </div>
          <div class="muted-xs" style="margin-top:2px;">${esc(v.business_type)} · ${v.dish_count} dishes</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:6px;">
            <button type="button" class="btn btn-outline btn-xs" onclick="event.stopPropagation(); openKitchenProfile('${esc(v.vendor_id)}')">🕒 Hours &amp; Menu</button>
            <a href="${esc(v.maps_url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="muted-xs text-primary">Map Pin ↗</a>
          </div>
        </div>
      </div>`
    )
    .join("");
}

window.selectVendor = (vid) => {
  ck.selectedVendorId = ck.selectedVendorId === vid ? null : vid;
  renderVendors();
  refreshMenuOnly();
};

window.openKitchenProfile = async (vid) => {
  try {
    const data = await api(`/api/vendors/${encodeURIComponent(vid)}?lat=${ck.lat}&lng=${ck.lng}`);
    const v = data.vendor;
    const todayKey = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()];
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    $("kpBadges").textContent = v.is_24_7 ? "🟢 OPEN 24/7" : `🟢 OPEN TODAY (${v.today_hours})`;
    $("kpTitle").textContent = v.name;
    $("kpSubtitle").textContent = `${v.business_type} · Chef/Owner: ${v.owner_name} · ${v.address} (${v.distance_km ?? "—"} km) · ★ ${v.rating} (${v.review_count} reviews)`;

    $("kpBody").innerHTML = `
      <div class="grid-2" style="margin-bottom:16px;">
        <div class="kitchen-group-box">
          <strong>🕒 Complete Weekly Working Hours</strong>
          <div class="hours-grid">
            ${days.map((d) => `<div class="hours-cell ${d === todayKey ? "today" : ""}"><strong>${d}${d === todayKey ? " (Today)" : ""}</strong>${esc(v.weekly_hours?.[d] || v.schedule_hours)}</div>`).join("")}
          </div>
        </div>
        <div class="kitchen-group-box">
          <strong>📍 Pickup, Delivery &amp; Kitchen Details</strong>
          <p class="muted-xs" style="margin-top:6px;">${esc(v.bio)}</p>
          <div class="muted-xs" style="margin-top:8px;">🏃 <strong>Self-Pickup:</strong> ${esc(v.pickup_instructions || v.address)}</div>
          <div class="muted-xs" style="margin-top:4px;">📞 <strong>Contact:</strong> ${esc(v.phone || "Via CloudKitchen")} · <a href="${esc(v.maps_url)}" target="_blank" rel="noopener" class="text-primary">Google Maps ↗</a></div>
        </div>
      </div>

      <h3 style="margin-bottom:10px;">🍽️ Complete Menu (${data.menu.length} Dishes)</h3>
      <div class="dish-grid" style="margin-bottom:16px;">
        ${data.menu.map((d) => `
          <div class="card" style="padding:10px;display:flex;gap:10px;align-items:center;">
            <img src="${esc(d.image_url)}" onerror="this.src='${FALLBACK_IMG}'" alt="" style="width:66px;height:66px;object-fit:cover;border-radius:10px;flex-shrink:0;" />
            <div style="min-width:0;flex:1;">
              <strong style="font-size:0.85rem;">${esc(d.name)}</strong>
              <div class="muted-xs">${esc(d.category)} · ⏱ ${d.prep_mins}m prep</div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:5px;">
                <strong class="mono">${fmt(d.effective_price)}</strong>
                <button type="button" class="btn btn-primary btn-xs" onclick="addDishToCart('${esc(d.item_id)}', 1)">+ Add</button>
              </div>
            </div>
          </div>`).join("")}
      </div>

      <h3 style="margin-bottom:8px;">⭐ Verified Customer Feedback (${data.reviews.length})</h3>
      <div class="timeline">
        ${data.reviews.length
          ? data.reviews.map((r) => `<div class="timeline-item"><strong>★ ${r.rating} — ${esc(r.customer_name)}</strong><div>"${esc(r.comment)}"</div></div>`).join("")
          : `<div class="empty-box">No reviews yet.</div>`}
      </div>`;
    $("kitchenProfileModal").classList.remove("hidden");
  } catch (err) {
    toast(err.message, true);
  }
};

/* ==================== RENDER DISHES & PHOTO/VIDEO MODAL ==================== */
function renderDishes() {
  const filterTitle =
    ck.specialFilter === "247" ? "🌙 Open 24/7 Kitchen Dishes"
      : ck.specialFilter === "frozen" ? "❄️ Frozen Uncooked Dishes (Home & Party Bulk)"
        : ck.specialFilter === "catering" ? "🍱 Catering Ready Dishes & Trays"
          : ck.selectedVendorId ? `🍽️ Menu — ${ck.vendors.find((v) => v.vendor_id === ck.selectedVendorId)?.name || ""}`
            : "🔥 Fresh Dishes Ready for Delivery & Self-Pickup";

  $("menuSectionHeading").textContent = filterTitle;
  $("menuCountMeta").textContent = `${ck.menu.length} dish(es) available near ${ck.city}, ${ck.region}`;
  $("btnResetFilters").classList.toggle("hidden", !ck.specialFilter && !ck.selectedVendorId && ck.selectedCategory === "ALL");

  if (!ck.menu.length) {
    $("dishGrid").innerHTML = `<div class="empty-box" style="grid-column:1/-1;">No dishes match your filter. Click Reset Filter to browse all food.</div>`;
    return;
  }

  const qtyMap = {};
  (ck.cart?.items || []).forEach((ci) => { qtyMap[ci.item_id] = ci.quantity; });

  $("dishGrid").innerHTML = ck.menu
    .map((d) => {
      const inCartQty = qtyMap[d.item_id] || 0;
      return `
      <article class="dish-card">
        <div class="dish-img-wrap" style="cursor:pointer;" onclick="openDishPreview('${esc(d.item_id)}', false)">
          <img src="${esc(d.image_url)}" onerror="this.src='${FALLBACK_IMG}'" alt="${esc(d.name)}" loading="lazy" />
          <div class="dish-badges">
            ${d.discount_pct > 0 ? `<span class="badge badge-rose">-${d.discount_pct}% OFF</span>` : ""}
            ${d.is_frozen_uncooked ? `<span class="badge badge-blue">❄️ Frozen</span>` : ""}
            ${d.image_source === "builtin_studio" ? `<span class="badge badge-subtle">✨ Studio Pic</span>` : ""}
          </div>
          <span class="dish-price-chip">${fmt(d.effective_price)}</span>
          ${d.video_url ? `<button type="button" class="video-play-pill" onclick="event.stopPropagation(); openDishPreview('${esc(d.item_id)}', true)">▶ Video</button>` : ""}
        </div>
        <div class="dish-body">
          <div style="display:flex;justify-content:space-between;font-size:0.74rem;" class="muted-xs">
            <strong style="cursor:pointer;color:var(--primary);" onclick="openKitchenProfile('${esc(d.vendor_id)}')">${esc(d.vendor_name)}</strong>
            <span>📍 ${d.distance_km ?? "—"} km · ⏱ ${d.prep_mins}m</span>
          </div>
          <h3 style="font-size:0.93rem;font-weight:700;line-height:1.3;cursor:pointer;" onclick="openDishPreview('${esc(d.item_id)}', false)">${esc(d.name)}</h3>
          <p class="muted-xs" style="line-height:1.4;">${esc(d.description)}</p>
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:2px;">
            <span class="badge badge-subtle">${esc(d.category)}</span>
            <span class="badge badge-subtle">${esc(d.serving_size)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:8px;gap:8px;">
            <div>
              <strong class="mono" style="font-size:1.12rem;">${fmt(d.effective_price)}</strong>
              ${d.discount_pct > 0 ? `<span class="muted-xs mono" style="text-decoration:line-through;margin-left:5px;">${fmt(d.price)}</span>` : ""}
            </div>
            ${inCartQty > 0
              ? `<div class="qty-stepper">
                  <button type="button" onclick="setCartQty('${esc(d.item_id)}', ${inCartQty - 1})" aria-label="Decrease">−</button>
                  <span>${inCartQty}</span>
                  <button type="button" onclick="setCartQty('${esc(d.item_id)}', ${inCartQty + 1})" aria-label="Increase">+</button>
                </div>`
              : `<button type="button" class="btn btn-primary btn-sm" onclick="addDishToCart('${esc(d.item_id)}', 1)">+ Add</button>`}
          </div>
        </div>
      </article>`;
    })
    .join("");
}

window.openDishPreview = (itemId, startWithVideo = false) => {
  const d = ck.menu.find((x) => x.item_id === itemId);
  if (!d) return;
  const gallery = d.gallery_images && d.gallery_images.length ? d.gallery_images : [d.image_url];
  const inCartQty = (ck.cart?.items || []).find((i) => i.item_id === itemId)?.quantity || 1;

  $("dishModalBadge").textContent = `${d.vendor_name} · ${d.category}`;
  $("dishModalTitle").textContent = d.name;

  const initialStage = startWithVideo && d.video_url
    ? `<video src="${esc(d.video_url)}" poster="${esc(d.image_url)}" controls autoplay muted playsinline></video>`
    : `<img src="${esc(d.image_url)}" onerror="this.src='${FALLBACK_IMG}'" alt="${esc(d.name)}" />`;

  const thumbsHtml = [
    ...gallery.map((img, i) => `<button type="button" class="media-thumb ${!startWithVideo && i === 0 ? "active" : ""}" data-mtype="img" data-msrc="${esc(img)}"><img src="${esc(img)}" onerror="this.src='${FALLBACK_IMG}'" alt="Photo ${i + 1}" /></button>`),
    ...(d.video_url ? [`<button type="button" class="media-thumb ${startWithVideo ? "active" : ""}" data-mtype="vid" data-msrc="${esc(d.video_url)}" data-poster="${esc(d.image_url)}">▶ Video</button>`] : []),
  ].join("");

  $("dishModalBody").innerHTML = `
    <div class="dish-detail-grid">
      <div>
        <div class="media-stage" id="dishMediaStage">${initialStage}</div>
        <div class="media-thumbs" id="dishMediaThumbs">${thumbsHtml}</div>
      </div>
      <div>
        <div style="display:flex;align-items:baseline;gap:8px;">
          <strong class="mono" style="font-size:1.7rem;">${fmt(d.effective_price)}</strong>
          ${d.discount_pct > 0 ? `<span class="muted mono" style="text-decoration:line-through;">${fmt(d.price)}</span><span class="badge badge-rose">Save ${d.discount_pct}%</span>` : ""}
        </div>
        <div class="muted-xs" style="margin-top:4px;">👨‍🍳 <strong style="cursor:pointer;color:var(--primary);" onclick="document.getElementById('dishDetailModal').classList.add('hidden'); openKitchenProfile('${esc(d.vendor_id)}')">${esc(d.vendor_name)}</strong> · ★ ${d.vendor_rating} · 📍 ${d.distance_km ?? "—"} km · ⏱ ${d.prep_mins}m</div>
        <p style="margin-top:12px;font-size:0.9rem;color:var(--text-secondary);">${esc(d.description)}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin:12px 0;">
          <span class="badge badge-subtle">⏱ Ready ~${d.prep_mins}m</span>
          <span class="badge badge-subtle">🍽️ ${esc(d.serving_size)}</span>
          ${(d.dietary_tags || []).map((t) => `<span class="badge badge-emerald">${esc(t)}</span>`).join("")}
        </div>
        <div style="display:flex;align-items:center;gap:10px;margin-top:14px;flex-wrap:wrap;">
          <div class="qty-stepper"><button type="button" id="dmMinus">−</button><span id="dmQty">${inCartQty}</span><button type="button" id="dmPlus">+</button></div>
          <button type="button" class="btn btn-primary" id="dmAddBtn">Add to Cart (${fmt(d.effective_price * inCartQty)})</button>
        </div>
      </div>
    </div>`;

  $("dishMediaThumbs").querySelectorAll(".media-thumb").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("dishMediaThumbs").querySelectorAll(".media-thumb").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      $("dishMediaStage").innerHTML = btn.dataset.mtype === "vid"
        ? `<video src="${esc(btn.dataset.msrc)}" poster="${esc(btn.dataset.poster)}" controls autoplay muted playsinline></video>`
        : `<img src="${esc(btn.dataset.msrc)}" onerror="this.src='${FALLBACK_IMG}'" alt="${esc(d.name)}" />`;
    });
  });

  let qty = inCartQty;
  const syncBtn = () => { $("dmQty").textContent = String(qty); $("dmAddBtn").textContent = `Add to Cart (${fmt(d.effective_price * qty)})`; };
  $("dmMinus").onclick = () => { qty = Math.max(1, qty - 1); syncBtn(); };
  $("dmPlus").onclick = () => { qty = Math.min(20, qty + 1); syncBtn(); };
  $("dmAddBtn").onclick = async () => { await setCartQty(d.item_id, qty, false); $("dishDetailModal").classList.add("hidden"); };
  $("dishDetailModal").classList.remove("hidden");
};

/* ==================== CART & CATEGORY-BY-CATEGORY QSR ORDER CARD ==================== */
window.addDishToCart = async (itemId, delta = 1) => {
  const existing = (ck.cart?.items || []).find((i) => i.item_id === itemId);
  await setCartQty(itemId, (existing ? existing.quantity : 0) + delta, false);
};

window.setCartQty = async (itemId, qty, openDrawer = false) => {
  try {
    ck.cart = await api(`/api/cart?lat=${ck.lat}&lng=${ck.lng}&region=${encodeURIComponent(ck.region)}`, {
      method: "PUT",
      body: JSON.stringify({ user_id: ck.activeUserId, menu_item_id: itemId, quantity: Math.max(0, qty) }),
    });
    renderCart();
    renderDishes();
    if (openDrawer) $("cartDrawer").classList.remove("hidden");
    toast(qty > 0 ? "Added to your order!" : "Removed from cart.");
  } catch (err) {
    toast(err.message, true);
  }
};

function computeLivePricing() {
  const c = ck.cart;
  if (!c || !c.items.length) return null;
  const pid = ck.fulfillmentMode === "SELF_PICKUP" ? "self_pickup" : ck.selectedPartnerId;
  const quote = c.routing.partner_quotes.find((q) => q.partner_id === pid) || c.routing.partner_quotes[0];
  const taxInfo = ck.meta?.regions?.[ck.region] || { rate: 0.13, label: "Ontario (13% HST)" };
  const promoRule = ck.meta?.promo_codes?.[ck.promoCode];
  const promoDisc = promoRule && c.subtotal >= promoRule.min_subtotal ? Number((c.subtotal * promoRule.pct / 100).toFixed(2)) : 0;
  const totalDisc = Math.min(c.subtotal * 0.35, c.loyalty_discount_est + promoDisc);
  const tipAmount = Number((c.subtotal * (ck.tipPct / 100)).toFixed(2));
  const taxable = Math.max(0, c.subtotal - totalDisc + quote.delivery_fee);
  const tax = Number((taxable * taxInfo.rate).toFixed(2));
  const grand = Number((taxable + tax + tipAmount).toFixed(2));
  return { quote, taxInfo, promoDisc, totalDisc, tipAmount, tax, grand };
}

function renderCourseGroupedHtml(items, compact = false) {
  const sections = groupItemsByCourse(items);
  return sections
    .map((sec) => {
      const secTotal = sec.items.reduce((acc, i) => acc + Number(i.line_total || 0), 0);
      return `
        <div class="course-section-card">
          <div class="course-section-title">
            <span>${esc(sec.label)}</span>
            <span class="mono" style="color:var(--text-secondary);">${sec.items.reduce((a, b) => a + b.quantity, 0)} item · ${fmt(secTotal)}</span>
          </div>
          ${sec.items.map((i) => `
            <div class="builder-line-item">
              <div style="min-width:0;flex:1;">
                <div style="font-weight:600;line-height:1.25;">${esc(i.name)}</div>
                <div class="muted-xs">${esc(i.vendor_name)} · ⏱ ${i.prep_mins}m · ${fmt(i.unit_price)} ea</div>
              </div>
              ${compact
                ? `<div class="qty-stepper"><button type="button" onclick="setCartQty('${esc(i.item_id)}', ${i.quantity - 1})">−</button><span>${i.quantity}</span><button type="button" onclick="setCartQty('${esc(i.item_id)}', ${i.quantity + 1})">+</button></div>`
                : `<span class="badge badge-subtle mono">× ${i.quantity}</span>`}
              <strong class="mono" style="min-width:56px;text-align:right;">${fmt(i.line_total)}</strong>
            </div>`).join("")}
        </div>`;
    })
    .join("");
}

function renderLiveMenuBuilder() {
  const c = ck.cart;
  if (!c) return;
  const p = computeLivePricing();

  if (!c.items.length || !p) {
    $("headerCartTotal").textContent = "$0.00";
    $("builderSubMeta").textContent = "0 item(s) · Tap + Add on any dish";
    $("builderTotalBadge").textContent = "$0.00";
    $("builderDeliveryPlan").innerHTML = "";
    $("builderGroupedItems").innerHTML = `<div class="empty-box" style="padding:20px 12px;">Tap <strong>+ Add</strong> on starters, mains, sweets, or beverages to see your order organized by course with exact ready time!</div>`;
    $("builderPartnerPicker").innerHTML = "";
    $("builderTipSection").classList.add("hidden");
    $("builderTotalsBox").innerHTML = "";
    $("btnBuilderCheckout").disabled = true;
    $("mobileMenuBar").classList.remove("has-items");
    return;
  }

  const r = c.routing;
  const isPickup = ck.fulfillmentMode === "SELF_PICKUP";
  $("headerCartTotal").textContent = fmt(p.grand);
  $("builderSubMeta").textContent = isPickup
    ? `${c.total_quantity} item(s) • Ready by ${p.quote.ready_at_time}`
    : `${c.total_quantity} item(s) • Est. ${p.quote.arrival_window}`;
  $("builderTotalBadge").textContent = fmt(p.grand);

  $("mobileMenuBar").classList.add("has-items");
  $("mobileMenuLeft").textContent = isPickup ? `🏃 Pickup · ${c.total_quantity} item(s) · Ready ${p.quote.ready_at_time}` : `🛒 ${c.total_quantity} item(s) · ${p.quote.eta_label}`;
  $("mobileMenuRight").textContent = `${fmt(p.grand)} · Review →`;

  $("builderDeliveryPlan").innerHTML = isPickup
    ? `<div class="kitchen-group-box" style="background:var(--emerald-bg);border-color:var(--emerald);">
        <strong style="font-size:0.82rem;">🏃 Free Self-Pickup ($0.00)</strong>
        <div class="muted-xs" style="margin-top:3px;color:var(--text-secondary);">Ready by <strong>${esc(p.quote.ready_at_time)}</strong> (~${r.parallel_prep_mins}m prep across ${r.vendor_count} kitchen).</div>
      </div>`
    : `<div class="kitchen-group-box" style="background:${r.is_mix_and_match ? "var(--amber-bg)" : "var(--emerald-bg)"};border-color:${r.is_mix_and_match ? "var(--amber)" : "var(--emerald)"};">
        <strong style="font-size:0.82rem;">${r.is_mix_and_match ? `🔀 Mix & Match (${r.vendor_count} Kitchens)` : `⚡ Express Delivery (${r.stop_breakdown[0]?.vendor_name})`}</strong>
        <div class="muted-xs" style="margin-top:3px;color:var(--text-secondary);">Ready <strong>${esc(p.quote.ready_at_time)}</strong> · Arrival <strong>${esc(p.quote.arrival_window)}</strong> (${r.total_route_km} km)</div>
      </div>`;

  // Category-by-Category Course Sections!
  $("builderGroupedItems").innerHTML = renderCourseGroupedHtml(c.items, true);

  if (isPickup) {
    $("builderPartnerPicker").innerHTML = "";
  } else {
    const delQuotes = r.partner_quotes.filter((q) => q.partner_id !== "self_pickup");
    $("builderPartnerPicker").innerHTML = `
      <div class="qsr-section-box">
        <div style="display:flex;align-items:center;gap:7px;margin-bottom:9px;">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" stroke-width="2.2"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>
          <strong style="font-size:0.82rem;">Choose Delivery Partner</strong>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${delQuotes.map((q, idx) => `
            <div class="qsr-partner-card ${ck.selectedPartnerId === q.partner_id ? "selected" : ""}" onclick="pickDeliveryPartner('${esc(q.partner_id)}')">
              <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                <div class="qsr-radio"><span class="qsr-radio-dot"></span></div>
                <div style="min-width:0;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong style="font-size:0.84rem;line-height:1.2;">${esc(q.short)}</strong>
                    ${idx === 0 ? `<span class="qsr-best-badge">⚡ Best</span>` : ""}
                  </div>
                  <div class="muted-xs" style="margin-top:2px;">${esc(q.eta_label)}</div>
                </div>
              </div>
              <strong class="mono" style="font-size:0.85rem;flex-shrink:0;">${fmt(q.delivery_fee)}</strong>
            </div>`).join("")}
        </div>
      </div>`;
  }

  $("builderTipSection").classList.remove("hidden");
  $("builderTipHeading").textContent = isPickup ? "Kitchen Staff Tip" : "Easy Driver Tip";
  $("builderTipAmtLabel").textContent = fmt(p.tipAmount);
  document.querySelectorAll("#builderTipPills .qsr-tip-seg").forEach((b) => b.classList.toggle("active", Number(b.dataset.tipPct) === ck.tipPct));

  $("builderTotalsBox").innerHTML = `
    <div style="display:flex;flex-direction:column;gap:5px;font-size:0.83rem;">
      <div style="display:flex;justify-content:space-between;"><span class="muted">Food Subtotal</span><strong class="mono">${fmt(c.subtotal)}</strong></div>
      ${p.totalDisc > 0 ? `<div style="display:flex;justify-content:space-between;" class="text-emerald"><span>Savings / Promo</span><strong class="mono">-${fmt(p.totalDisc)}</strong></div>` : ""}
      <div style="display:flex;justify-content:space-between;"><span class="muted">${isPickup ? "Self-Pickup" : `Delivery (${esc(p.quote.short)})`}</span><strong class="mono">${p.quote.delivery_fee === 0 ? "FREE" : fmt(p.quote.delivery_fee)}</strong></div>
      <div style="display:flex;justify-content:space-between;"><span class="muted">Tax + Tip (${ck.tipPct}%)</span><strong class="mono">${fmt(p.tax + p.tipAmount)}</strong></div>
    </div>
    <div class="qsr-receipt-dashed"></div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
      <strong style="font-size:0.96rem;">Grand Total</strong>
      <span class="qsr-grand-total">${fmt(p.grand)}</span>
    </div>`;

  $("btnBuilderCheckout").disabled = false;
  $("btnBuilderCheckoutText").textContent = `Review Order & Pay ${fmt(p.grand)}`;
}

function renderCart() {
  const c = ck.cart;
  if (!c) return;
  renderLiveMenuBuilder();
  $("cartCountBadge").textContent = String(c.total_quantity || 0);
  $("cartMetaText").textContent = `${c.total_quantity} item(s) across ${c.routing.vendor_count} kitchen(s)`;
  $("cartSubtotalVal").textContent = fmt(c.subtotal);
  $("cartLoyaltyVal").textContent = `-${fmt(c.loyalty_discount_est)}`;
  $("btnProceedCheckout").disabled = !c.items.length;

  if (!c.items.length) {
    $("mixMatchEtaBanner").innerHTML = "";
    $("cartItemsList").innerHTML = `<div class="empty-box">Your shopping cart is empty.</div>`;
    $("deliveryPartnerPicker").innerHTML = "";
    return;
  }

  const p = computeLivePricing();
  $("mixMatchEtaBanner").innerHTML = `
    <div class="ready-banner" style="margin-bottom:0;">
      <div>
        <strong>${ck.fulfillmentMode === "SELF_PICKUP" ? "🏃 Free Self-Pickup" : `🚚 ${esc(p.quote.short)}`}</strong>
        <div class="muted-xs">Ready by <strong>${esc(p.quote.ready_at_time)}</strong>${ck.fulfillmentMode === "DELIVERY" ? ` · Arrival <strong>${esc(p.quote.arrival_window)}</strong>` : ""}</div>
      </div>
      <strong class="mono text-emerald">${fmt(p.grand)}</strong>
    </div>`;

  $("cartItemsList").innerHTML = renderCourseGroupedHtml(c.items, true);

  const delQuotes = c.routing.partner_quotes.filter((q) => q.partner_id !== "self_pickup");
  $("deliveryPartnerPicker").innerHTML = ck.fulfillmentMode === "SELF_PICKUP"
    ? ""
    : `<div class="qsr-section-box">
         <strong style="font-size:0.82rem;display:block;margin-bottom:8px;">🚚 Delivery Service Options</strong>
         <div style="display:flex;flex-direction:column;gap:6px;">
           ${delQuotes.map((q, idx) => `
             <div class="qsr-partner-card ${ck.selectedPartnerId === q.partner_id ? "selected" : ""}" onclick="pickDeliveryPartner('${esc(q.partner_id)}')">
               <div style="display:flex;align-items:center;gap:8px;">
                 <div class="qsr-radio"><span class="qsr-radio-dot"></span></div>
                 <div><strong style="font-size:0.83rem;">${esc(q.name)}</strong> ${idx === 0 ? `<span class="qsr-best-badge">⚡ Best</span>` : ""}<div class="muted-xs">${esc(q.arrival_window)} (${esc(q.eta_label)})</div></div>
               </div>
               <strong class="mono">${fmt(q.delivery_fee)}</strong>
             </div>`).join("")}
         </div>
       </div>`;
}

window.pickDeliveryPartner = (pid) => {
  ck.fulfillmentMode = pid === "self_pickup" ? "SELF_PICKUP" : "DELIVERY";
  ck.selectedPartnerId = pid;
  document.querySelectorAll(".m-fulfillment-switch button").forEach((b) => b.classList.toggle("active", b.dataset.mode === ck.fulfillmentMode));
  renderCart();
  if (!$("checkoutModal").classList.contains("hidden")) { renderStep1Review(); updateCheckoutBreakdown(); }
};

/* ==================== 4-STEP ORDER REVIEW (CATEGORY-BY-CATEGORY) -> PAY -> TRACK -> FEEDBACK ==================== */
function setWizardStep(stepNum) {
  document.querySelectorAll("#orderWizardStepper .m-step").forEach((el) => {
    const n = Number(el.dataset.wstep);
    el.classList.toggle("active", n === stepNum);
    el.classList.toggle("done", n < stepNum);
  });
  document.querySelectorAll("#checkoutModal .step-panel").forEach((el) => el.classList.toggle("active", Number(el.dataset.wpanel) === stepNum));
}

function renderStep1Review() {
  const c = ck.cart;
  const p = computeLivePricing();
  if (!c || !p) return;
  const r = c.routing;
  const isPickup = ck.fulfillmentMode === "SELF_PICKUP";

  const pickupLocationsHtml = isPickup
    ? `<div class="kitchen-group-box" style="margin-top:10px;">
        <strong style="font-size:0.84rem;">🏃 Self-Pickup Kitchen Location(s)</strong>
        ${r.stop_breakdown.map((s) => {
          const v = ck.vendors.find((x) => x.vendor_id === s.vendor_id);
          return `<div class="muted-xs" style="margin-top:6px;">📍 <strong>${esc(s.vendor_name)}</strong> (${s.distance_km} km) — ${v ? esc(v.address) : ""} · <em>${v ? esc(v.pickup_instructions) : ""}</em> ${v ? `<a href="${esc(v.maps_url)}" target="_blank" rel="noopener" class="text-primary">Directions ↗</a>` : ""}</div>`;
        }).join("")}
      </div>`
    : `<div style="margin-top:12px;">
        <strong style="font-size:0.84rem;display:block;margin-bottom:7px;">🚚 Choose Delivery Partner:</strong>
        <div class="grid-2" style="gap:8px;">
          ${r.partner_quotes.filter((q) => q.partner_id !== "self_pickup").map((q, idx) => `
            <div class="qsr-partner-card ${ck.selectedPartnerId === q.partner_id ? "selected" : ""}" onclick="pickDeliveryPartner('${esc(q.partner_id)}')">
              <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                <div class="qsr-radio"><span class="qsr-radio-dot"></span></div>
                <div style="min-width:0;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><strong style="font-size:0.84rem;">${esc(q.name)}</strong>${idx === 0 ? `<span class="qsr-best-badge">⚡ Best</span>` : ""}</div>
                  <div class="muted-xs">Arrival: <strong>${esc(q.arrival_window)}</strong> (${esc(q.eta_label)})</div>
                </div>
              </div>
              <strong class="mono">${fmt(q.delivery_fee)}</strong>
            </div>`).join("")}
        </div>
      </div>`;

  $("step1ReviewContent").innerHTML = `
    <div class="ready-banner">
      <div>
        <strong style="font-size:1rem;">${isPickup ? `🏃 Self-Pickup — Ready by ${esc(p.quote.ready_at_time)}` : `🚚 Delivery via ${esc(p.quote.name)}`}</strong>
        <div class="muted-xs" style="margin-top:2px;">
          Food Ready at Kitchen: <strong>${esc(p.quote.ready_at_time)}</strong> (~${r.parallel_prep_mins}m)
          ${!isPickup ? ` · Doorstep Arrival: <strong>${esc(p.quote.arrival_window)}</strong> (${esc(p.quote.eta_label)})` : " · $0.00 Delivery Fee"}
        </div>
      </div>
      <div style="text-align:right;">
        <div class="muted-xs">Estimated Total</div>
        <span class="qsr-grand-total" style="font-size:1.3rem;">${fmt(p.grand)}</span>
      </div>
    </div>

    <div style="margin-bottom:6px;font-size:0.84rem;font-weight:700;">📋 Your Order — Organized by Food Category</div>
    ${renderCourseGroupedHtml(c.items, false)}
    ${pickupLocationsHtml}
  `;
}

function updateCheckoutBreakdown() {
  const c = ck.cart;
  if (!c || !c.items.length) return;
  const pid = ck.fulfillmentMode === "SELF_PICKUP" ? "self_pickup" : ck.selectedPartnerId;
  const quote = c.routing.partner_quotes.find((q) => q.partner_id === pid) || c.routing.partner_quotes[0];
  const region = $("chkRegion").value;
  const taxInfo = ck.meta.regions[region] || { rate: 0.13, label: "Ontario (13% HST)" };
  const promo = $("chkPromo").value.trim().toUpperCase();
  const promoRule = ck.meta.promo_codes[promo];
  const promoDisc = promoRule && c.subtotal >= promoRule.min_subtotal ? Number((c.subtotal * promoRule.pct / 100).toFixed(2)) : 0;
  const totalDisc = Math.min(c.subtotal * 0.35, c.loyalty_discount_est + promoDisc);
  const tip = Number($("chkTip").value || 0);
  const taxable = Math.max(0, c.subtotal - totalDisc + quote.delivery_fee);
  const tax = Number((taxable * taxInfo.rate).toFixed(2));
  const grand = Number((taxable + tax + tip).toFixed(2));

  $("chkAddrWrap").style.opacity = ck.fulfillmentMode === "SELF_PICKUP" ? "0.65" : "1";
  $("checkoutEtaSummary").innerHTML = `
    <div class="ready-banner" style="margin-bottom:0;padding:10px 14px;">
      <span><strong>${ck.fulfillmentMode === "SELF_PICKUP" ? "🏃 Self-Pickup" : `🚚 ${esc(quote.name)}`}</strong> · Ready <strong>${esc(quote.ready_at_time)}</strong>${ck.fulfillmentMode === "DELIVERY" ? ` · Arrival <strong>${esc(quote.arrival_window)}</strong>` : ""}</span>
      <strong class="mono text-emerald">${fmt(grand)}</strong>
    </div>`;

  $("checkoutPriceBreakdown").innerHTML = `
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>Food Subtotal</span><span class="mono">${fmt(c.subtotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;" class="text-emerald"><span>Savings / Promo</span><span class="mono">-${fmt(totalDisc)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>${ck.fulfillmentMode === "SELF_PICKUP" ? "Self-Pickup Fee" : `Delivery (${esc(quote.short)})`}</span><span class="mono">${quote.delivery_fee === 0 ? "FREE" : fmt(quote.delivery_fee)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>${esc(taxInfo.label)}</span><span class="mono">${fmt(tax)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>Tip</span><span class="mono">${fmt(tip)}</span></div>
    <div class="qsr-receipt-dashed"></div>
    <div style="display:flex;justify-content:space-between;align-items:center;"><strong>Total Charge</strong><span class="qsr-grand-total" style="font-size:1.25rem;">${fmt(grand)}</span></div>`;
}

function renderLiveOrderTracker(order) {
  ck.activeTrackedOrder = order;
  const isPickup = order.fulfillment_mode === "SELF_PICKUP";
  const stages = isPickup ? ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"] : ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED"];
  const idx = Math.max(0, stages.indexOf(order.status));
  const nextStage = stages[idx + 1] || null;
  const isDone = order.status === "DELIVERED" || order.status === "PICKED_UP";

  $("liveTrackerBody").innerHTML = `
    <div class="ready-banner">
      <div>
        <strong style="font-size:1.02rem;">🎉 Order ${esc(order.order_number)} — ${esc(order.status.replace(/_/g, " "))}</strong>
        <div class="muted-xs" style="margin-top:3px;">${isPickup ? `🏃 Self-Pickup · Ready by ${esc(order.ready_at_time || "Soon")}` : `🚚 ${esc(order.delivery_partner_name)} · Arrival ${esc(order.arrival_window || order.eta_label)}`} · Paid <strong>${fmt(order.grand_total)}</strong></div>
      </div>
      <span class="badge ${isDone ? "badge-emerald" : "badge-primary"}">${esc(order.status)}</span>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      ${stages.map((s, i) => `<span class="badge ${i <= idx ? "badge-emerald" : "badge-subtle"}">${i <= idx ? "✓ " : ""}${s.replace(/_/g, " ")}</span>`).join("")}
    </div>
    <div class="timeline" style="margin-bottom:14px;">
      ${(order.events || []).map((ev) => `<div class="timeline-item"><strong>${esc(ev.stage)}</strong> · <span class="muted-xs">${esc(ev.actor)}</span><div>${esc(ev.message)}</div></div>`).join("")}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
      <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('checkoutModal').classList.add('hidden')">Continue Browsing</button>
      ${nextStage
        ? `<button type="button" class="btn btn-primary" onclick="advanceTrackedOrder('${esc(order.order_number)}', '${nextStage}')">⚡ Simulate Next Stage: ${nextStage.replace(/_/g, " ")} →</button>`
        : `<button type="button" class="btn btn-emerald" onclick="openCompletionFeedbackStep()">⭐ Rate End-to-End Service →</button>`}
    </div>`;

  if (isDone) { setWizardStep(4); renderCompletionFeedbackForm(order); } else { setWizardStep(3); }
}

window.advanceTrackedOrder = async (orderNum, nextStatus) => {
  try {
    const updated = await api(`/api/orders/${encodeURIComponent(orderNum)}/status`, {
      method: "POST",
      body: JSON.stringify({ status: nextStatus, actor: nextStatus === "OUT_FOR_DELIVERY" || nextStatus === "DELIVERED" ? "DeliveryPartner" : "VendorKitchen" }),
    });
    toast(`Order ${orderNum} → ${nextStatus.replace(/_/g, " ")}!`);
    renderLiveOrderTracker(updated);
  } catch (err) {
    toast(err.message, true);
  }
};

window.openCompletionFeedbackStep = () => { if (ck.activeTrackedOrder) { setWizardStep(4); renderCompletionFeedbackForm(ck.activeTrackedOrder); } };

function starPickerHtml(key, label, val, prefix = "fb") {
  return `
    <div class="star-row">
      <strong style="font-size:0.83rem;">${label}</strong>
      <div class="stars-picker" data-rating-key="${prefix}_${key}">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star-btn ${n <= val ? "lit" : ""}" onclick="setFeedbackStar('${key}', ${n}, '${prefix}')" aria-label="${n} stars">★</button>`).join("")}
      </div>
    </div>`;
}

window.setFeedbackStar = (key, val, prefix = "fb") => {
  ck.feedbackRatings[key] = val;
  document.querySelectorAll(`.stars-picker[data-rating-key="${prefix}_${key}"] .star-btn`).forEach((btn, idx) => btn.classList.toggle("lit", idx + 1 <= val));
};

function renderCompletionFeedbackForm(order) {
  ck.feedbackRatings = { overall: 5, food: 5, timeliness: 5, packaging: 5 };
  const primaryVendor = order.vendor_splits?.[0] || { vendor_id: "", vendor_name: "Kitchen" };

  $("completionFeedbackWrap").innerHTML = `
    <div class="ready-banner">
      <div>
        <strong style="font-size:1rem;">✅ Order ${esc(order.order_number)} Completed! How was your experience?</strong>
        <div class="muted-xs" style="margin-top:3px;">Your feedback helps every kitchen &amp; delivery team improve daily.</div>
      </div>
      <span class="badge badge-emerald">+25 Reward Pts</span>
    </div>
    <form id="endToEndFeedbackForm" style="display:flex;flex-direction:column;gap:10px;">
      ${starPickerHtml("overall", "⭐ Overall End-to-End Service", 5, "fb")}
      ${starPickerHtml("food", "🍛 Food Taste & Presentation", 5, "fb")}
      ${starPickerHtml("timeliness", "⏱ Ready Time & Delivery / Pickup Speed", 5, "fb")}
      ${starPickerHtml("packaging", "📦 Packaging & Order Accuracy", 5, "fb")}
      <div class="m-field-v7">
        <label for="fbComment">Your Remarks or Suggestions</label>
        <textarea id="fbComment" rows="3" required>Hot, fresh, and right on schedule!</textarea>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <button type="button" class="btn btn-danger btn-sm" onclick="reportIssue('${esc(order.order_number)}', '${esc(primaryVendor.vendor_id)}')">🛡️ Report an Issue / Refund</button>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('checkoutModal').classList.add('hidden')">Close</button>
          <button type="submit" class="m-btn-teal-grad" style="width:auto;padding:0 22px;">✨ Submit Feedback</button>
        </div>
      </div>
    </form>`;

  $("endToEndFeedbackForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/reviews", {
        method: "POST",
        body: JSON.stringify({
          order_id: order.order_number,
          vendor_id: primaryVendor.vendor_id,
          user_id: ck.activeUserId,
          customer_name: order.customer_name || ck.customerName,
          rating: ck.feedbackRatings.overall,
          food_quality_rating: ck.feedbackRatings.food,
          timeliness_rating: ck.feedbackRatings.timeliness,
          packaging_rating: ck.feedbackRatings.packaging,
          comment: $("fbComment").value.trim(),
        }),
      });
      toast("🎉 Thank you! End-to-end feedback saved!");
      $("checkoutModal").classList.add("hidden");
      await refreshAll();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

/* ==================== LEFT MENU: MY ORDERS & FEEDBACK MODALS ==================== */
async function openMyOrdersModal() {
  const [orders, caterings] = await Promise.all([
    api(`/api/orders?user_id=${encodeURIComponent(ck.activeUserId)}`),
    api(`/api/catering?user_id=${encodeURIComponent(ck.activeUserId)}`),
  ]);

  $("userOrdersHistory").innerHTML = orders.length
    ? orders.map((o) => `
      <div class="card" style="margin-bottom:10px;background:var(--surface-subtle);">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <div>
            <strong class="mono">${esc(o.order_number)}</strong> ·
            <span class="badge badge-blue">${esc(o.delivery_partner_name)}</span>
            ${o.fulfillment_mode === "SELF_PICKUP" ? `<span class="badge badge-emerald">Self-Pickup</span>` : ""}
          </div>
          <span class="badge ${o.status === "DELIVERED" || o.status === "PICKED_UP" ? "badge-emerald" : "badge-primary"}">${esc(o.status)}</span>
        </div>
        <div class="muted-xs" style="margin-top:5px;">${o.items.map((i) => `${i.quantity}× ${esc(i.name)} (${esc(i.vendor_name)})`).join(" · ")}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;flex-wrap:wrap;gap:8px;">
          <strong class="mono">${fmt(o.grand_total)}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-primary btn-xs" onclick="openExistingOrderTracker('${esc(o.order_number)}')">📍 Track / Rate</button>
            <button type="button" class="btn btn-danger btn-xs" onclick="reportIssue('${esc(o.order_number)}', '${esc(o.vendor_splits[0]?.vendor_id || "")}')">🛡️ Report Issue</button>
          </div>
        </div>
      </div>`).join("")
    : `<div class="empty-box">No orders placed yet.</div>`;

  $("userCateringHistory").innerHTML = caterings.length
    ? caterings.map((c) => `
      <div class="card" style="margin-bottom:8px;background:var(--surface-subtle);">
        <div style="display:flex;justify-content:space-between;"><strong class="mono">${esc(c.booking_number)} — ${esc(c.event_type)} (${c.guest_count} guests)</strong><span class="badge badge-emerald">${esc(c.status)}</span></div>
        <div class="muted-xs" style="margin-top:4px;">${esc(c.vendor_name)} · ${esc(c.service_style)} · ${esc(c.event_date)} · Paid ${fmt(c.amount_paid_now)} / ${fmt(c.total_amount)}</div>
      </div>`).join("")
    : `<div class="empty-box">No catering bookings yet.</div>`;

  $("ordersModal").classList.remove("hidden");
}

async function openFeedbackCenterModal() {
  ck.feedbackRatings = { overall: 5, food: 5, timeliness: 5, packaging: 5 };
  const [orders, reviews] = await Promise.all([api("/api/orders"), api("/api/reviews")]);

  $("sfOrderSelect").innerHTML = orders
    .map((o) => `<option value="${esc(o.order_number)}" data-vid="${esc(o.vendor_splits[0]?.vendor_id || "")}">${esc(o.order_number)} — ${esc(o.vendor_splits[0]?.vendor_name || "Kitchen")} (${fmt(o.grand_total)})</option>`)
    .join("");
  $("sfCustomerName").value = ck.customerName;
  $("sfStarsContainer").innerHTML =
    starPickerHtml("overall", "⭐ Overall Experience", 5, "sf") +
    starPickerHtml("food", "🍛 Food Taste & Presentation", 5, "sf") +
    starPickerHtml("timeliness", "⏱ Timeliness & Delivery/Pickup Speed", 5, "sf") +
    starPickerHtml("packaging", "📦 Packaging & Accuracy", 5, "sf");

  $("communityReviewsList").innerHTML = reviews.length
    ? reviews.map((r) => `<div class="timeline-item"><strong>★ ${r.rating} · ${esc(r.vendor_name)}</strong> <span class="muted-xs">by ${esc(r.customer_name)} (${esc(r.order_id)})</span><div style="margin-top:2px;">"${esc(r.comment)}"</div></div>`).join("")
    : `<div class="empty-box">No reviews yet.</div>`;

  $("feedbackCenterModal").classList.remove("hidden");
}

window.openExistingOrderTracker = async (orderNum) => {
  const orders = await api(`/api/orders?user_id=${encodeURIComponent(ck.activeUserId)}`);
  const found = orders.find((o) => o.order_number === orderNum);
  if (!found) return;
  $("ordersModal").classList.add("hidden");
  $("checkoutModal").classList.remove("hidden");
  renderLiveOrderTracker(found);
};

window.reportIssue = async (orderId, vendorId) => {
  const type = prompt("Issue type (MISJUDGED_OR_WRONG_FOOD, MISSING_ITEM, QUALITY_OR_COLD_FOOD, DELIVERY_DELAY, PAYMENT_ISSUE, CANCELLATION_REFUND):", "MISJUDGED_OR_WRONG_FOOD");
  if (!type) return;
  const desc = prompt("Describe what happened (our Service Guarantee team will resolve & learn from it):", "Order arrived cooler than expected.");
  if (!desc) return;
  try {
    const t = await api("/api/disputes", {
      method: "POST",
      body: JSON.stringify({ order_id: orderId, user_id: ck.activeUserId, vendor_id: vendorId, issue_type: type.trim(), description: desc, requested_resolution: "PARTIAL_REFUND" }),
    });
    toast(`Service Guarantee Ticket ${t.ticket_number} opened!`);
  } catch (err) {
    toast(err.message, true);
  }
};

/* ==================== EVENTS ==================== */
function bindEvents() {
  document.querySelectorAll(".seg-btn").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeChoice)));
  document.querySelectorAll(".m-fulfillment-switch button").forEach((b) => b.addEventListener("click", () => setFulfillmentMode(b.dataset.mode)));
  document.querySelectorAll(".ck-nav-item").forEach((b) => b.addEventListener("click", () => handleLeftNav(b.dataset.nav)));

  $("btnToggleLeftNav").addEventListener("click", () => {
    $("leftSidebarNav").classList.toggle("open");
    $("leftNavBackdrop").classList.toggle("open");
  });
  $("leftNavBackdrop").addEventListener("click", closeMobileNav);

  $("btnOpenLocationModal").addEventListener("click", () => $("locationModal").classList.remove("hidden"));
  $("btnHeroBookCatering").addEventListener("click", () => $("cateringModal").classList.remove("hidden"));
  $("btnResetFilters").addEventListener("click", () => handleLeftNav("all_food"));

  $("cityPresetSelect").addEventListener("change", (e) => {
    const opt = e.target.selectedOptions[0];
    ck.lat = Number(opt.dataset.lat);
    ck.lng = Number(opt.dataset.lng);
    ck.region = opt.dataset.region;
    ck.city = opt.dataset.city;
    $("custLat").value = ck.lat.toFixed(4);
    $("custLng").value = ck.lng.toFixed(4);
    $("chkRegion").value = ck.region;
    $("chkCity").value = ck.city;
  });

  $("btnApplyLocation").addEventListener("click", async () => {
    ck.lat = Number($("custLat").value);
    ck.lng = Number($("custLng").value);
    $("locationModal").classList.add("hidden");
    await refreshAll();
    toast(`Updated location to ${ck.city}, ${ck.region}!`);
  });

  $("btnUseGps").addEventListener("click", () => {
    if (!navigator.geolocation) { toast("GPS unavailable — select a city.", true); return; }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        ck.lat = Number(pos.coords.latitude.toFixed(4));
        ck.lng = Number(pos.coords.longitude.toFixed(4));
        $("custLat").value = ck.lat;
        $("custLng").value = ck.lng;
        $("locationModal").classList.add("hidden");
        await refreshAll();
        toast("GPS location detected! Kitchens ranked closest first.");
      },
      () => toast("GPS permission denied — select a city preset.", true)
    );
  });

  let timer = null;
  $("menuSearchInput").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refreshMenuOnly, 180); });
  $("btnClearVendorFilter").addEventListener("click", () => { ck.selectedVendorId = null; renderVendors(); refreshMenuOnly(); });

  $("btnOpenCart").addEventListener("click", () => $("cartDrawer").classList.remove("hidden"));
  $("mobileMenuBar").addEventListener("click", () => $("cartDrawer").classList.remove("hidden"));

  document.querySelectorAll("#builderTipPills .qsr-tip-seg").forEach((b) => {
    b.addEventListener("click", () => { ck.tipPct = Number(b.dataset.tipPct); renderLiveMenuBuilder(); });
  });

  $("btnApplyBuilderPromo").addEventListener("click", () => {
    ck.promoCode = $("builderPromoInput").value.trim().toUpperCase();
    renderLiveMenuBuilder();
    toast(ck.promoCode && ck.meta?.promo_codes?.[ck.promoCode] ? `Promo ${ck.promoCode} applied!` : "Try WELCOME10 or PARTY15.");
  });

  const modalIds = ["cartDrawer", "checkoutModal", "cateringModal", "ordersModal", "feedbackCenterModal", "dishDetailModal", "kitchenProfileModal", "locationModal"];
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden")));
  modalIds.forEach((id) => $(id).addEventListener("click", (e) => { if (e.target.id === id) $(id).classList.add("hidden"); }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeMobileNav(); modalIds.forEach((id) => $(id).classList.add("hidden")); } });

  const openOrderReviewWizard = () => {
    const p = computeLivePricing();
    if (!p) return;
    $("chkName").value = ck.customerName;
    $("chkEmail").value = ck.customerEmail;
    $("chkAddress").value = ck.customerAddress;
    $("chkCity").value = ck.city;
    $("chkRegion").value = ck.region;
    $("chkTip").value = p.tipAmount.toFixed(2);
    if (ck.promoCode) $("chkPromo").value = ck.promoCode;
    $("cartDrawer").classList.add("hidden");
    renderStep1Review();
    setWizardStep(1);
    $("checkoutModal").classList.remove("hidden");
  };

  $("btnProceedCheckout").addEventListener("click", openOrderReviewWizard);
  $("btnBuilderCheckout").addEventListener("click", openOrderReviewWizard);
  $("btnWizardToStep2").addEventListener("click", () => { updateCheckoutBreakdown(); setWizardStep(2); });
  $("btnWizardBackTo1").addEventListener("click", () => { renderStep1Review(); setWizardStep(1); });
  ["chkRegion", "chkPromo", "chkTip"].forEach((id) => $(id).addEventListener("input", updateCheckoutBreakdown));

  $("checkoutForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      ck.customerName = $("chkName").value.trim();
      ck.customerEmail = $("chkEmail").value.trim();
      ck.customerAddress = $("chkAddress").value.trim();
      const last4 = ($("chkCardNumber").value.replace(/\D/g, "").slice(-4) || "4242").padStart(4, "4");
      const order = await api("/api/checkout", {
        method: "POST",
        body: JSON.stringify({
          user_id: ck.activeUserId,
          customer_name: ck.customerName,
          customer_email: ck.customerEmail,
          delivery_address: ck.customerAddress,
          city: $("chkCity").value.trim(),
          region: $("chkRegion").value,
          customer_lat: ck.lat,
          customer_lng: ck.lng,
          fulfillment_mode: ck.fulfillmentMode,
          delivery_partner_id: ck.fulfillmentMode === "SELF_PICKUP" ? "self_pickup" : ck.selectedPartnerId,
          tip_amount: Number($("chkTip").value || 0),
          promo_code: $("chkPromo").value.trim(),
          card_brand: $("chkCardBrand").value,
          card_last4: last4,
          special_instructions: $("chkInstructions").value.trim(),
        }),
      });
      toast(`🎉 Order ${order.order_number} confirmed!`);
      await refreshAll();
      renderLiveOrderTracker(order);
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("cateringForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const booking = await api("/api/catering", {
        method: "POST",
        body: JSON.stringify({
          user_id: ck.activeUserId,
          vendor_id: $("catVendor").value,
          customer_name: ck.customerName,
          customer_email: ck.customerEmail,
          event_type: $("catEventType").value.trim(),
          service_style: $("catStyle").value,
          event_date: $("catDate").value,
          event_time: $("catTime").value,
          guest_count: Number($("catGuests").value),
          venue_address: $("catVenue").value.trim(),
          region: ck.region,
          selected_dishes: $("catDishes").value.split(",").map((s) => s.trim()).filter(Boolean),
          pay_mode: $("catPayMode").value,
          notes: $("catNotes").value.trim(),
        }),
      });
      $("cateringModal").classList.add("hidden");
      toast(`🎉 Catering ${booking.booking_number} pre-booked! Paid ${fmt(booking.amount_paid_now)} of ${fmt(booking.total_amount)}`);
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("standaloneFeedbackForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const sel = $("sfOrderSelect");
    const opt = sel.selectedOptions[0];
    if (!opt) return;
    try {
      await api("/api/reviews", {
        method: "POST",
        body: JSON.stringify({
          order_id: opt.value,
          vendor_id: opt.dataset.vid,
          user_id: ck.activeUserId,
          customer_name: $("sfCustomerName").value.trim(),
          rating: ck.feedbackRatings.overall,
          food_quality_rating: ck.feedbackRatings.food,
          timeliness_rating: ck.feedbackRatings.timeliness,
          packaging_rating: ck.feedbackRatings.packaging,
          comment: $("sfComment").value.trim(),
        }),
      });
      $("sfComment").value = "";
      toast("🎉 Feedback submitted! Thank you for helping our kitchens improve.");
      await openFeedbackCenterModal();
      await refreshAll();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  setTheme(localStorage.getItem("ck_theme") || "white");
  bindEvents();
  boot();
});
