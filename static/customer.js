/* CloudKitchen — Customer Food & Catering Storefront Controller (/) */

const ck = {
  meta: null,
  users: [],
  activeUserId: null,
  vendors: [],
  menu: [],
  cart: null,
  lat: 43.6532,
  lng: -79.3832,
  region: "ON",
  city: "Toronto",
  selectedVendorId: null,
  selectedCategory: "ALL",
  selectedPartnerId: "cloudkitchen_fleet",
  tipPct: 15,
  promoCode: "",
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
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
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

function activeUser() {
  return ck.users.find((u) => u.user_id === ck.activeUserId) || ck.users[0];
}

async function boot() {
  try {
    const [meta, users] = await Promise.all([api("/api/meta"), api("/api/users")]);
    ck.meta = meta;
    ck.users = users;
    ck.activeUserId = users[0]?.user_id || "USR-1001";

    // Populate City presets & Tax regions
    $("cityPresetSelect").innerHTML = meta.cities
      .map((c) => `<option value="${esc(c.id)}" data-lat="${c.lat}" data-lng="${c.lng}" data-region="${esc(c.region)}" data-city="${esc(c.label.split(',')[0])}">${esc(c.label)}</option>`)
      .join("");

    $("chkRegion").innerHTML = Object.entries(meta.regions)
      .map(([code, info]) => `<option value="${esc(code)}">${esc(info.label)}</option>`)
      .join("");

    renderUserSelect();
    renderCategories();
    const dt = new Date(Date.now() + 7 * 86400000);
    $("catDate").value = dt.toISOString().slice(0, 10);

    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
}

function renderUserSelect() {
  $("activeUserSelect").innerHTML = ck.users
    .map((u) => `<option value="${esc(u.user_id)}" ${u.user_id === ck.activeUserId ? "selected" : ""}>👤 ${esc(u.name)} (${esc(u.loyalty_tier)})</option>`)
    .join("");
  const u = activeUser();
  if (u) {
    $("userLoyaltyBanner").textContent = `⭐ ${u.loyalty_tier} · ${u.loyalty_points} pts · $${Number(u.voucher_credit_cad || 0).toFixed(2)} voucher`;
  }
}

function renderCategories() {
  const cats = ["ALL", ...(ck.meta?.categories || [])];
  $("categoryPills").innerHTML = cats
    .map((c) => `<button class="pill-btn ${ck.selectedCategory === c ? "active" : ""}" data-cat="${esc(c)}">${c === "ALL" ? "🍽️ All Food Types" : esc(c)}</button>`)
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
  renderVendors();
  renderCart();
  await refreshMenuOnly();

  // Populate catering vendor select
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
  if ($("filter247").checked) params.set("only_24_7", "true");
  if ($("filterFrozen").checked) params.set("only_frozen", "true");
  if ($("filterCatering").checked) params.set("only_catering", "true");

  ck.menu = await api(`/api/menu?${params.toString()}`);
  renderDishes();
}

function renderVendors() {
  $("btnClearVendorFilter").classList.toggle("hidden", !ck.selectedVendorId);
  $("vendorsGrid").innerHTML = ck.vendors
    .map(
      (v) => `
      <div class="vendor-card ${ck.selectedVendorId === v.vendor_id ? "selected" : ""}" onclick="selectVendor('${esc(v.vendor_id)}')">
        <div class="vendor-banner">
          <img src="${esc(v.banner_image_url)}" alt="${esc(v.name)}" loading="lazy" />
          <div class="vendor-banner-overlay">
            <span class="badge ${v.is_24_7 ? "badge-emerald" : "badge-subtle"}">${v.is_24_7 ? "🌙 Open 24/7" : "🕒 Scheduled"}</span>
            <span class="badge badge-primary">📍 ${v.distance_km ?? "—"} km · ~${v.est_delivery_mins}m</span>
          </div>
        </div>
        <div class="vendor-body">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:0.94rem;">${esc(v.name)}</strong>
            <span class="badge badge-amber">★ ${v.rating}</span>
          </div>
          <div class="muted-xs" style="margin-top:2px;">${esc(v.business_type)} · ${esc(v.city)} · ${v.dish_count} dishes</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
            <span class="muted-xs">${v.supports_frozen_bulk ? "❄️ Frozen Bulk · " : ""}${v.supports_catering ? "🎉 Catering" : ""}</span>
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

function renderDishes() {
  const vName = ck.selectedVendorId ? ck.vendors.find((v) => v.vendor_id === ck.selectedVendorId)?.name : null;
  $("menuSectionHeading").textContent = vName ? `🍽️ Menu — ${vName}` : "🔥 Dishes Ready for Delivery & Catering";
  $("menuCountMeta").textContent = `Showing ${ck.menu.length} dish(es) ranked nearest to (${ck.lat.toFixed(4)}, ${ck.lng.toFixed(4)})`;

  if (!ck.menu.length) {
    $("dishGrid").innerHTML = `<div class="empty-box" style="grid-column:1/-1;">No dishes match your filter. Clear search or pick another food category.</div>`;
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
          <img src="${esc(d.image_url)}" alt="${esc(d.name)}" loading="lazy" />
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
            <strong>${esc(d.vendor_name)}</strong>
            <span>📍 ${d.distance_km ?? "—"} km · ~${d.est_eta_mins}m</span>
          </div>
          <h3 style="font-size:0.93rem;font-weight:700;line-height:1.3;cursor:pointer;" onclick="openDishPreview('${esc(d.item_id)}', false)">${esc(d.name)}</h3>
          <p class="muted-xs" style="line-height:1.4;">${esc(d.description)}</p>
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:2px;">
            <span class="badge badge-subtle">${esc(d.category)}</span>
            <span class="badge badge-subtle">⏱ ${d.prep_mins}m prep</span>
            <span class="badge badge-subtle">${esc(d.serving_size)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:8px;gap:8px;">
            <div>
              <strong class="mono" style="font-size:1.12rem;">${fmt(d.effective_price)}</strong>
              ${d.discount_pct > 0 ? `<span class="muted-xs mono" style="text-decoration:line-through;margin-left:5px;">${fmt(d.price)}</span>` : ""}
            </div>
            ${inCartQty > 0
              ? `<div class="qty-stepper">
                  <button onclick="setCartQty('${esc(d.item_id)}', ${inCartQty - 1})" aria-label="Decrease">−</button>
                  <span>${inCartQty}</span>
                  <button onclick="setCartQty('${esc(d.item_id)}', ${inCartQty + 1})" aria-label="Increase">+</button>
                </div>`
              : `<button class="btn btn-primary btn-sm" onclick="addDishToCart('${esc(d.item_id)}', 1)">+ Add</button>`}
          </div>
        </div>
      </article>`;
    })
    .join("");
}

/* ==================== DISH PHOTO + VIDEO PREVIEW MODAL ==================== */
window.openDishPreview = (itemId, startWithVideo = false) => {
  const d = ck.menu.find((x) => x.item_id === itemId);
  if (!d) return;
  const gallery = d.gallery_images && d.gallery_images.length ? d.gallery_images : [d.image_url];
  const inCartQty = (ck.cart?.items || []).find((i) => i.item_id === itemId)?.quantity || 1;

  $("dishModalBadge").textContent = `${d.vendor_name} · ${d.category}`;
  $("dishModalTitle").textContent = d.name;

  const initialStage = startWithVideo && d.video_url
    ? `<video src="${esc(d.video_url)}" poster="${esc(d.image_url)}" controls autoplay muted playsinline></video>`
    : `<img src="${esc(d.image_url)}" alt="${esc(d.name)}" />`;

  const thumbsHtml = [
    ...gallery.map(
      (img, i) => `
      <button type="button" class="media-thumb ${!startWithVideo && i === 0 ? "active" : ""}" data-mtype="img" data-msrc="${esc(img)}">
        <img src="${esc(img)}" alt="Photo ${i + 1}" />
      </button>`
    ),
    ...(d.video_url
      ? [`<button type="button" class="media-thumb ${startWithVideo ? "active" : ""}" data-mtype="vid" data-msrc="${esc(d.video_url)}" data-poster="${esc(d.image_url)}">▶ Watch Video</button>`]
      : []),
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
        <div class="muted-xs" style="margin-top:4px;">
          👨‍🍳 <strong>${esc(d.vendor_name)}</strong> (${esc(d.vendor_city)}) · ★ ${d.vendor_rating} · 📍 ${d.distance_km ?? "—"} km · Est. ~${d.est_eta_mins} mins
        </div>
        <p style="margin-top:12px;font-size:0.9rem;color:var(--text-secondary);">${esc(d.description)}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin:12px 0;">
          <span class="badge badge-subtle">⏱ ${d.prep_mins}m prep</span>
          <span class="badge badge-subtle">🍽️ ${esc(d.serving_size)}</span>
          ${(d.dietary_tags || []).map((t) => `<span class="badge badge-emerald">${esc(t)}</span>`).join("")}
        </div>
        <div class="kitchen-group-box" style="margin:12px 0;">
          <strong>🚚 Delivered Hot &amp; Tracked</strong>
          <div class="muted-xs" style="margin-top:3px;">Mix &amp; match with dishes from other kitchens in one single cart via SkipTheDishes, Uber Eats, DoorDash, or CloudKitchen 24/7 Fleet.</div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;margin-top:14px;flex-wrap:wrap;">
          <div class="qty-stepper">
            <button type="button" id="dmMinus">−</button>
            <span id="dmQty">${inCartQty}</span>
            <button type="button" id="dmPlus">+</button>
          </div>
          <button type="button" class="btn btn-primary" id="dmAddBtn">🍽️ Add to My Menu (${fmt(d.effective_price * inCartQty)})</button>
        </div>
      </div>
    </div>
  `;

  $("dishMediaThumbs").querySelectorAll(".media-thumb").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("dishMediaThumbs").querySelectorAll(".media-thumb").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const stage = $("dishMediaStage");
      if (btn.dataset.mtype === "vid") {
        stage.innerHTML = `<video src="${esc(btn.dataset.msrc)}" poster="${esc(btn.dataset.poster)}" controls autoplay muted playsinline></video>`;
      } else {
        stage.innerHTML = `<img src="${esc(btn.dataset.msrc)}" alt="${esc(d.name)}" />`;
      }
    });
  });

  let qty = inCartQty;
  const syncBtn = () => {
    $("dmQty").textContent = String(qty);
    $("dmAddBtn").textContent = `🍽️ Add to My Menu (${fmt(d.effective_price * qty)})`;
  };
  $("dmMinus").onclick = () => { qty = Math.max(1, qty - 1); syncBtn(); };
  $("dmPlus").onclick = () => { qty = Math.min(20, qty + 1); syncBtn(); };
  $("dmAddBtn").onclick = async () => {
    await setCartQty(d.item_id, qty, false);
    $("dishDetailModal").classList.add("hidden");
  };

  $("dishDetailModal").classList.remove("hidden");
};

window.addDishToCart = async (itemId, delta = 1) => {
  const existing = (ck.cart?.items || []).find((i) => i.item_id === itemId);
  const nextQty = (existing ? existing.quantity : 0) + delta;
  await setCartQty(itemId, nextQty, false);
};

window.setCartQty = async (itemId, qty, openDrawer = false) => {
  try {
    ck.cart = await api(`/api/cart?lat=${ck.lat}&lng=${ck.lng}`, {
      method: "PUT",
      body: JSON.stringify({ user_id: ck.activeUserId, menu_item_id: itemId, quantity: Math.max(0, qty) }),
    });
    renderCart();
    renderDishes();
    if (openDrawer) $("cartDrawer").classList.remove("hidden");
    toast(qty > 0 ? "Added to your Live Menu!" : "Removed from menu.");
  } catch (err) {
    toast(err.message, true);
  }
};

function computeLivePricing() {
  const c = ck.cart;
  if (!c || !c.items.length) return null;
  const quote = c.routing.partner_quotes.find((q) => q.partner_id === ck.selectedPartnerId) || c.routing.partner_quotes[0];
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

function renderLiveMenuBuilder() {
  const c = ck.cart;
  if (!c) return;
  const p = computeLivePricing();

  if (!c.items.length || !p) {
    $("builderSubMeta").textContent = "0 items · Tap + Add on any dish";
    $("builderTotalBadge").textContent = "$0.00";
    $("builderDeliveryPlan").innerHTML = "";
    $("builderGroupedItems").innerHTML = `<div class="empty-box" style="padding:20px 12px;">Tap <strong>+ Add</strong> on dishes from one or multiple kitchens to build your custom menu and see live delivery ETA &amp; total!</div>`;
    $("builderPartnerPicker").innerHTML = "";
    $("builderTipSection").classList.add("hidden");
    $("builderTotalsBox").innerHTML = "";
    $("btnBuilderCheckout").disabled = true;
    $("mobileMenuBar").classList.remove("has-items");
    return;
  }

  const r = c.routing;
  $("builderSubMeta").textContent = `${c.total_quantity} item(s) · ${r.vendor_count} kitchen(s) · Est. ${p.quote.eta_label}`;
  $("builderTotalBadge").textContent = fmt(p.grand);

  // Mobile sticky bar sync
  $("mobileMenuBar").classList.add("has-items");
  $("mobileMenuLeft").textContent = `🍽️ ${c.total_quantity} item(s) · ${r.vendor_count} kitchen(s) · ${p.quote.eta_label}`;
  $("mobileMenuRight").textContent = `${fmt(p.grand)} · View & Pay →`;

  // 1. Live Delivery Plan summary
  $("builderDeliveryPlan").innerHTML = `
    <div class="kitchen-group-box" style="background:${r.is_mix_and_match ? "var(--amber-bg)" : "var(--emerald-bg)"};border-color:${r.is_mix_and_match ? "var(--amber)" : "var(--emerald)"};">
      <strong style="font-size:0.82rem;">${r.is_mix_and_match ? `🔀 Mix & Match (${r.vendor_count} Kitchens)` : `⚡ Express Delivery (${r.stop_breakdown[0]?.vendor_name})`}</strong>
      <div class="muted-xs" style="margin-top:3px;color:var(--text-secondary);">
        Via <strong>${esc(p.quote.short)}</strong> · Est. <strong>${esc(p.quote.eta_label)}</strong> (${r.parallel_prep_mins}m prep + ${r.total_route_km} km route)
      </div>
    </div>`;

  // 2. Items Grouped By Kitchen ("What I chose & from where")
  const byKitchen = {};
  c.items.forEach((it) => {
    if (!byKitchen[it.vendor_id]) byKitchen[it.vendor_id] = { name: it.vendor_name, items: [] };
    byKitchen[it.vendor_id].items.push(it);
  });

  $("builderGroupedItems").innerHTML = Object.entries(byKitchen)
    .map(([vid, grp]) => {
      const stop = r.stop_breakdown.find((s) => s.vendor_id === vid);
      return `
        <div class="kitchen-group-box">
          <div class="kitchen-group-head">
            <strong>📍 ${esc(grp.name)}</strong>
            <span class="muted-xs">${stop ? `${stop.distance_km} km · ${stop.prep_mins}m prep` : ""}</span>
          </div>
          ${grp.items
            .map(
              (i) => `
              <div class="builder-line-item">
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:600;line-height:1.25;">${esc(i.name)}</div>
                  <div class="muted-xs mono">${fmt(i.unit_price)} ea</div>
                </div>
                <div class="qty-stepper">
                  <button onclick="setCartQty('${esc(i.item_id)}', ${i.quantity - 1})">−</button>
                  <span>${i.quantity}</span>
                  <button onclick="setCartQty('${esc(i.item_id)}', ${i.quantity + 1})">+</button>
                </div>
                <strong class="mono" style="min-width:56px;text-align:right;">${fmt(i.line_total)}</strong>
              </div>`
            )
            .join("")}
        </div>`;
    })
    .join("");

  // 3. Compact 1-Click Delivery Partner Picker
  $("builderPartnerPicker").innerHTML = `
    <div class="kitchen-group-box">
      <strong style="font-size:0.8rem;display:block;margin-bottom:6px;">🚚 Choose Delivery Partner</strong>
      <div style="display:flex;flex-direction:column;gap:5px;">
        ${r.partner_quotes
          .map(
            (q) => `
            <div class="partner-option ${ck.selectedPartnerId === q.partner_id ? "selected" : ""}" style="padding:7px 9px;" onclick="pickDeliveryPartner('${esc(q.partner_id)}')">
              <div>
                <strong style="font-size:0.79rem;">${esc(q.short)}</strong>
                <span class="muted-xs"> · ${esc(q.eta_label)}</span>
              </div>
              <strong class="mono" style="font-size:0.8rem;">${q.delivery_fee === 0 ? "FREE" : fmt(q.delivery_fee)}</strong>
            </div>`
          )
          .join("")}
      </div>
    </div>`;

  // 4. Tip & Totals
  $("builderTipSection").classList.remove("hidden");
  $("builderTipAmtLabel").textContent = fmt(p.tipAmount);
  document.querySelectorAll("#builderTipPills .tip-pill").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.tipPct) === ck.tipPct);
  });

  $("builderTotalsBox").innerHTML = `
    <div style="display:flex;justify-content:space-between;font-size:0.8rem;"><span>Food Subtotal</span><span class="mono">${fmt(c.subtotal)}</span></div>
    ${p.totalDisc > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.8rem;" class="text-emerald"><span>Savings / Promo</span><span class="mono">-${fmt(p.totalDisc)}</span></div>` : ""}
    <div style="display:flex;justify-content:space-between;font-size:0.8rem;"><span>Delivery (${esc(p.quote.short)})</span><span class="mono">${p.quote.delivery_fee === 0 ? "FREE" : fmt(p.quote.delivery_fee)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.8rem;"><span>Tax + Tip (${ck.tipPct}%)</span><span class="mono">${fmt(p.tax + p.tipAmount)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.98rem;font-weight:800;padding-top:6px;border-top:1px solid var(--border);">
      <span>Grand Total</span><span class="mono text-emerald">${fmt(p.grand)}</span>
    </div>`;

  $("btnBuilderCheckout").disabled = false;
  $("btnBuilderCheckout").textContent = `🔒 Order & Pay ${fmt(p.grand)} →`;
}

function renderCart() {
  const c = ck.cart;
  if (!c) return;
  renderLiveMenuBuilder();
  $("cartCountBadge").textContent = String(c.total_quantity || 0);
  $("cartMetaText").textContent = `${c.total_quantity} item(s) across ${c.routing.vendor_count} kitchen(s)`;
  $("cartSubtotalVal").textContent = fmt(c.subtotal);
  $("cartLoyaltyVal").textContent = `-${fmt(c.loyalty_discount_est)} (${c.loyalty_discount_pct}%)`;
  $("btnProceedCheckout").disabled = !c.items.length;

  if (!c.items.length) {
    $("mixMatchEtaBanner").innerHTML = "";
    $("cartItemsList").innerHTML = `<div class="empty-box">Your cart is empty. Mix &amp; match BBQ, Biryani, Paan, Chai, or Frozen Samosas from any nearby kitchen!</div>`;
    $("deliveryPartnerPicker").innerHTML = "";
    return;
  }

  const r = c.routing;
  $("mixMatchEtaBanner").innerHTML = `
    <div class="card" style="background:${r.is_mix_and_match ? "var(--amber-bg)" : "var(--emerald-bg)"};border-color:${r.is_mix_and_match ? "var(--amber)" : "var(--emerald)"};padding:12px;">
      <strong>${r.is_mix_and_match ? `🔀 Mix & Match Delivery (${r.vendor_count} Kitchens)` : `⚡ Single-Kitchen Express (${r.stop_breakdown[0]?.vendor_name})`}</strong>
      <div class="muted-xs" style="margin-top:4px;color:var(--text-secondary);">
        Max parallel prep: <strong>${r.parallel_prep_mins} mins</strong> + multi-stop route <strong>${r.total_route_km} km</strong> (+${r.handoff_mins}m handoff)
      </div>
      <div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;">
        ${r.stop_breakdown.map((s, i) => `<div class="muted-xs">Stop ${i + 1}: <strong>${esc(s.vendor_name)}</strong> (${s.distance_km} km · ${s.prep_mins}m prep · ${s.item_count} item)</div>`).join("")}
      </div>
    </div>`;

  $("cartItemsList").innerHTML = c.items
    .map(
      (i) => `
      <div class="card" style="padding:10px;background:var(--surface-subtle);display:grid;grid-template-columns:56px 1fr;gap:10px;">
        <img src="${esc(i.image_url)}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:8px;" />
        <div>
          <div style="font-weight:700;font-size:0.84rem;">${esc(i.name)}</div>
          <div class="muted-xs">${esc(i.vendor_name)} · ${fmt(i.unit_price)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
            <div class="qty-stepper">
              <button onclick="setCartQty('${esc(i.item_id)}', ${i.quantity - 1})">−</button>
              <span>${i.quantity}</span>
              <button onclick="setCartQty('${esc(i.item_id)}', ${i.quantity + 1})">+</button>
            </div>
            <strong class="mono">${fmt(i.line_total)}</strong>
          </div>
        </div>
      </div>`
    )
    .join("");

  $("deliveryPartnerPicker").innerHTML = `
    <div style="font-size:0.8rem;font-weight:700;margin-bottom:6px;">🚚 Choose Canadian / US Delivery Partner:</div>
    <div style="display:flex;flex-direction:column;gap:7px;">
      ${r.partner_quotes
        .map(
          (q) => `
          <div class="partner-option ${ck.selectedPartnerId === q.partner_id ? "selected" : ""}" onclick="pickDeliveryPartner('${esc(q.partner_id)}')">
            <div>
              <strong style="font-size:0.84rem;">${esc(q.name)}</strong>
              <div class="muted-xs">ETA: <strong>${esc(q.eta_label)}</strong> · ${esc(q.coverage)}</div>
            </div>
            <strong class="mono">${q.delivery_fee === 0 ? "FREE" : fmt(q.delivery_fee)}</strong>
          </div>`
        )
        .join("")}
    </div>`;
}

window.pickDeliveryPartner = (pid) => {
  ck.selectedPartnerId = pid;
  renderCart();
};

function updateCheckoutBreakdown() {
  const c = ck.cart;
  if (!c || !c.items.length) return;
  const quote = c.routing.partner_quotes.find((q) => q.partner_id === ck.selectedPartnerId) || c.routing.partner_quotes[0];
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

  $("checkoutEtaSummary").innerHTML = `
    <div class="badge badge-blue" style="padding:6px 12px;">🚚 ${esc(quote.name)} · Est. ${esc(quote.eta_label)} · ${c.routing.vendor_count} Kitchen(s) · ${c.routing.total_route_km} km</div>`;

  $("checkoutPriceBreakdown").innerHTML = `
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>Food Subtotal</span><span class="mono">${fmt(c.subtotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;" class="text-emerald"><span>Loyalty + Promo Discount</span><span class="mono">-${fmt(totalDisc)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>Delivery Fee (${esc(quote.short)})</span><span class="mono">${fmt(quote.delivery_fee)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>${esc(taxInfo.label)}</span><span class="mono">${fmt(tax)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><span>Driver Tip</span><span class="mono">${fmt(tip)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:1.05rem;font-weight:800;margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
      <span>Total Charge</span><span class="mono text-emerald">${fmt(grand)}</span>
    </div>`;
}

async function openProfileModal() {
  const u = activeUser();
  if (!u) return;
  $("profHeaderName").textContent = `👤 ${u.name} — ${u.loyalty_tier} Member`;
  $("profHeaderMeta").textContent = `${u.email} · ${u.orders_count} Orders · Lifetime Spend ${fmt(u.lifetime_spend)} · ${u.loyalty_points} pts · Voucher Credit ${fmt(u.voucher_credit_cad)}`;

  $("profileOffersCard").innerHTML = `
    <div class="card" style="background:var(--emerald-bg);border-color:var(--emerald);">
      <strong>🎁 Your Personalized Loyalty Offers (Based on Order History)</strong>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        ${(u.personal_offers || []).map((o) => `<span class="badge badge-emerald"><code>${esc(o.code)}</code> — ${esc(o.label)}</span>`).join("")}
      </div>
    </div>`;

  const [orders, caterings] = await Promise.all([
    api(`/api/orders?user_id=${encodeURIComponent(u.user_id)}`),
    api(`/api/catering?user_id=${encodeURIComponent(u.user_id)}`),
  ]);

  $("userOrdersHistory").innerHTML = orders.length
    ? orders
        .map(
          (o) => `
          <div class="card" style="margin-bottom:10px;background:var(--surface-subtle);">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
              <div><strong class="mono">${esc(o.order_number)}</strong> · <span class="badge badge-blue">${esc(o.delivery_partner_name)}</span> ${o.is_mix_and_match ? `<span class="badge badge-amber">Mix & Match</span>` : ""}</div>
              <span class="badge ${o.status === "DELIVERED" ? "badge-emerald" : o.status === "CANCELLED" ? "badge-rose" : "badge-primary"}">${esc(o.status)}</span>
            </div>
            <div class="muted-xs" style="margin-top:5px;">
              ${o.items.map((i) => `${i.quantity}x ${esc(i.name)} (${esc(i.vendor_name)})`).join(" · ")}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;flex-wrap:wrap;gap:8px;">
              <span class="mono" style="font-size:0.84rem;">Paid <strong>${fmt(o.grand_total)}</strong> (Tax ${fmt(o.tax_amount)}, Tip ${fmt(o.driver_tip)})${o.refund_amount > 0 ? ` · <span class="text-emerald">Refunded ${fmt(o.refund_amount)}</span>` : ""}</span>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-outline btn-xs" onclick="rateOrder('${esc(o.order_number)}', '${esc(o.vendor_splits[0]?.vendor_id || "")}')">⭐ Leave Review</button>
                <button class="btn btn-danger btn-xs" onclick="reportIssue('${esc(o.order_number)}', '${esc(o.vendor_splits[0]?.vendor_id || "")}')">🛡️ Report Issue / Refund</button>
              </div>
            </div>
          </div>`
        )
        .join("")
    : `<div class="empty-box">No orders placed yet under this profile.</div>`;

  $("userCateringHistory").innerHTML = caterings.length
    ? caterings
        .map(
          (c) => `
          <div class="card" style="margin-bottom:8px;background:var(--surface-subtle);">
            <div style="display:flex;justify-content:space-between;">
              <strong class="mono">${esc(c.booking_number)} — ${esc(c.event_type)} (${c.guest_count} guests)</strong>
              <span class="badge badge-emerald">${esc(c.status)}</span>
            </div>
            <div class="muted-xs" style="margin-top:4px;">${esc(c.vendor_name)} · ${esc(c.service_style)} · ${esc(c.event_date)} at ${esc(c.event_time)} · Paid ${fmt(c.amount_paid_now)} / Total ${fmt(c.total_amount)}</div>
          </div>`
        )
        .join("")
    : `<div class="empty-box">No catering pre-bookings yet.</div>`;

  $("profileModal").classList.remove("hidden");
}

window.rateOrder = async (orderId, vendorId) => {
  const u = activeUser();
  const ratingStr = prompt("Rate this kitchen from 1 to 5 stars:", "5");
  if (!ratingStr) return;
  const comment = prompt("Share your food & delivery remark:", "Fresh, delicious, and delivered right on time!");
  if (!comment) return;
  try {
    await api("/api/reviews", {
      method: "POST",
      body: JSON.stringify({ order_id: orderId, vendor_id: vendorId, user_id: u.user_id, customer_name: u.name, rating: Math.min(5, Math.max(1, Number(ratingStr))), comment }),
    });
    toast("Thank you! Review saved & vendor rating updated.");
    await refreshAll();
  } catch (err) {
    toast(err.message, true);
  }
};

window.reportIssue = async (orderId, vendorId) => {
  const u = activeUser();
  const type = prompt(
    "Issue type (MISJUDGED_OR_WRONG_FOOD, MISSING_ITEM, QUALITY_OR_COLD_FOOD, DELIVERY_DELAY, PAYMENT_ISSUE, CANCELLATION_REFUND):",
    "MISJUDGED_OR_WRONG_FOOD"
  );
  if (!type) return;
  const desc = prompt("Describe what happened (our Service Guarantee team & Admin will resolve & learn from it):", "Item arrived cooler than expected / wrong spice level.");
  if (!desc) return;
  try {
    const t = await api("/api/disputes", {
      method: "POST",
      body: JSON.stringify({ order_id: orderId, user_id: u.user_id, vendor_id: vendorId, issue_type: type.trim(), description: desc, requested_resolution: "PARTIAL_REFUND" }),
    });
    toast(`Service Guarantee Ticket ${t.ticket_number} opened! Admin notified.`);
    await openProfileModal();
  } catch (err) {
    toast(err.message, true);
  }
};

function bindEvents() {
  document.querySelectorAll(".seg-btn").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeChoice)));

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
    refreshAll();
  });

  $("btnApplyLocation").addEventListener("click", () => {
    ck.lat = Number($("custLat").value);
    ck.lng = Number($("custLng").value);
    refreshAll();
    toast(`Ranked kitchens nearest to (${ck.lat.toFixed(4)}, ${ck.lng.toFixed(4)})`);
  });

  $("btnUseGps").addEventListener("click", () => {
    if (!navigator.geolocation) {
      toast("Browser GPS unavailable — choose a city preset or enter lat/lng.", true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        ck.lat = Number(pos.coords.latitude.toFixed(4));
        ck.lng = Number(pos.coords.longitude.toFixed(4));
        $("custLat").value = ck.lat;
        $("custLng").value = ck.lng;
        refreshAll();
        toast("GPS location detected! Kitchens ranked by nearest distance.");
      },
      () => toast("GPS permission denied — using selected city coordinates.", true)
    );
  });

  $("activeUserSelect").addEventListener("change", (e) => {
    ck.activeUserId = e.target.value;
    renderUserSelect();
    refreshAll();
  });

  let timer = null;
  $("menuSearchInput").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refreshMenuOnly, 180); });
  ["filter247", "filterFrozen", "filterCatering"].forEach((id) => $(id).addEventListener("change", refreshMenuOnly));
  $("btnClearVendorFilter").addEventListener("click", () => { ck.selectedVendorId = null; renderVendors(); refreshMenuOnly(); });

  $("btnOpenCart").addEventListener("click", () => $("cartDrawer").classList.remove("hidden"));
  $("mobileMenuBar").addEventListener("click", () => $("cartDrawer").classList.remove("hidden"));
  $("btnOpenCatering").addEventListener("click", () => $("cateringModal").classList.remove("hidden"));
  $("btnOpenProfile").addEventListener("click", openProfileModal);
  $("btnToggleNewUser").addEventListener("click", () => $("newUserForm").classList.toggle("hidden"));

  document.querySelectorAll("#builderTipPills .tip-pill").forEach((b) => {
    b.addEventListener("click", () => {
      ck.tipPct = Number(b.dataset.tipPct);
      renderLiveMenuBuilder();
    });
  });

  $("btnApplyBuilderPromo").addEventListener("click", () => {
    ck.promoCode = $("builderPromoInput").value.trim().toUpperCase();
    renderLiveMenuBuilder();
    toast(ck.promoCode && ck.meta?.promo_codes?.[ck.promoCode] ? `Promo ${ck.promoCode} applied!` : "Checked promo code (try WELCOME10 or PARTY15).");
  });

  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden")));
  ["cartDrawer", "checkoutModal", "cateringModal", "profileModal", "dishDetailModal"].forEach((id) => {
    $(id).addEventListener("click", (e) => { if (e.target.id === id) $(id).classList.add("hidden"); });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      ["cartDrawer", "checkoutModal", "cateringModal", "profileModal", "dishDetailModal"].forEach((id) => $(id).classList.add("hidden"));
    }
  });

  const openCheckoutFlow = () => {
    const u = activeUser();
    const p = computeLivePricing();
    if (u) {
      $("chkName").value = u.name;
      $("chkEmail").value = u.email;
      $("chkAddress").value = u.default_address;
      $("chkCity").value = u.city;
      $("chkRegion").value = u.region;
    }
    if (p) $("chkTip").value = p.tipAmount.toFixed(2);
    if (ck.promoCode) $("chkPromo").value = ck.promoCode;
    $("cartDrawer").classList.add("hidden");
    updateCheckoutBreakdown();
    $("checkoutModal").classList.remove("hidden");
  };

  $("btnProceedCheckout").addEventListener("click", openCheckoutFlow);
  $("btnBuilderCheckout").addEventListener("click", openCheckoutFlow);

  ["chkRegion", "chkPromo", "chkTip"].forEach((id) => $(id).addEventListener("input", updateCheckoutBreakdown));

  $("checkoutForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const last4 = ($("chkCardNumber").value.replace(/\D/g, "").slice(-4) || "4242").padStart(4, "4");
      const order = await api("/api/checkout", {
        method: "POST",
        body: JSON.stringify({
          user_id: ck.activeUserId,
          customer_name: $("chkName").value.trim(),
          customer_email: $("chkEmail").value.trim(),
          delivery_address: $("chkAddress").value.trim(),
          city: $("chkCity").value.trim(),
          region: $("chkRegion").value,
          customer_lat: ck.lat,
          customer_lng: ck.lng,
          delivery_partner_id: ck.selectedPartnerId,
          tip_amount: Number($("chkTip").value || 0),
          promo_code: $("chkPromo").value.trim(),
          card_brand: $("chkCardBrand").value,
          card_last4: last4,
          special_instructions: $("chkInstructions").value.trim(),
        }),
      });
      $("checkoutModal").classList.add("hidden");
      toast(`🎉 Order ${order.order_number} confirmed! ${order.delivery_partner_name} (${order.eta_label})`);
      ck.users = await api("/api/users");
      renderUserSelect();
      await refreshAll();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("cateringForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const u = activeUser();
    try {
      const booking = await api("/api/catering", {
        method: "POST",
        body: JSON.stringify({
          user_id: u.user_id,
          vendor_id: $("catVendor").value,
          customer_name: u.name,
          customer_email: u.email,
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

  $("newUserForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const created = await api("/api/users", {
        method: "POST",
        body: JSON.stringify({
          name: $("newUsrName").value.trim(),
          email: $("newUsrEmail").value.trim(),
          city: $("newUsrCity").value.trim(),
          default_address: $("newUsrAddr").value.trim(),
          region: ck.region,
          lat: ck.lat,
          lng: ck.lng,
        }),
      });
      ck.users = await api("/api/users");
      ck.activeUserId = created.user_id;
      $("newUserForm").classList.add("hidden");
      $("newUserForm").reset();
      renderUserSelect();
      toast(`Welcome ${created.name}! Profile created with $5 starter voucher.`);
      await openProfileModal();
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
