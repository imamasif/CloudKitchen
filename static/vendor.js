/* CloudKitchen — Company / Vendor Manager Portal Controller (/vendor) */

const vp = { meta: null, vendors: [], activeVendorId: null };
const $ = (id) => document.getElementById(id);
const fmt = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

let tTimer = null;
function toast(msg, isError = false) {
  const el = $("toast");
  el.textContent = msg;
  el.style.borderColor = isError ? "var(--rose)" : "var(--emerald)";
  el.classList.remove("hidden");
  clearTimeout(tTimer);
  tTimer = setTimeout(() => el.classList.add("hidden"), 4000);
}

async function api(url, opts = {}) {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...opts });
  const txt = await res.text();
  const data = txt ? JSON.parse(txt) : null;
  if (!res.ok) throw new Error(data?.detail || `Error (${res.status})`);
  return data;
}

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("ck_theme", theme);
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.themeChoice === theme));
}

async function loadVendorPortal() {
  const [meta, vendors] = await Promise.all([api("/api/meta"), api("/api/vendors?include_all=true")]);
  vp.meta = meta;
  vp.vendors = vendors;
  if (!vp.activeVendorId && vendors.length) vp.activeVendorId = vendors[0].vendor_id;

  $("vendorSelector").innerHTML = vendors
    .map((v) => `<option value="${esc(v.vendor_id)}" ${v.vendor_id === vp.activeVendorId ? "selected" : ""}>${esc(v.name)} [${esc(v.status)}]</option>`)
    .join("");
  $("dishCategory").innerHTML = meta.categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  $("regType").innerHTML = meta.business_types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
  $("regRegion").innerHTML = Object.entries(meta.regions).map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`).join("");

  await refreshActiveVendor();
}

async function refreshActiveVendor() {
  const v = vp.vendors.find((x) => x.vendor_id === vp.activeVendorId);
  if (!v) return;
  const [menu, orders, caterings, reviews, analytics] = await Promise.all([
    api(`/api/menu?vendor_id=${encodeURIComponent(v.vendor_id)}&include_unavailable=true`),
    api(`/api/orders?vendor_id=${encodeURIComponent(v.vendor_id)}`),
    api(`/api/catering?vendor_id=${encodeURIComponent(v.vendor_id)}`),
    api(`/api/reviews?vendor_id=${encodeURIComponent(v.vendor_id)}`),
    api("/api/admin/analytics"),
  ]);

  let payoutSum = 0;
  orders.forEach((o) => {
    const sp = (o.vendor_splits || []).find((s) => s.vendor_id === v.vendor_id);
    if (sp && o.status !== "CANCELLED") payoutSum += Number(sp.vendor_payout || 0);
  });
  caterings.forEach((c) => { if (c.status !== "CANCELLED") payoutSum += Number(c.vendor_payout || 0); });

  $("vendorKpis").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Kitchen Status</div><div class="kpi-val ${v.status === "ACTIVE" ? "text-emerald" : "text-rose"}">${esc(v.status)}</div><div class="kpi-sub">${esc(v.business_type)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Total Kitchen Payout</div><div class="kpi-val mono text-emerald">${fmt(payoutSum)}</div><div class="kpi-sub">Platform Commission: ${v.commission_pct}%</div></div>
    <div class="kpi-card"><div class="kpi-label">Customer Rating</div><div class="kpi-val mono text-amber">★ ${v.rating}</div><div class="kpi-sub">${v.review_count} reviews · ${v.complaints_count} issue(s)</div></div>
    <div class="kpi-card"><div class="kpi-label">On-Time Delivery Rate</div><div class="kpi-val mono">${v.on_time_rate}%</div><div class="kpi-sub">${v.is_24_7 ? "24/7 Active" : esc(v.schedule_hours)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Active Menu Dishes</div><div class="kpi-val mono">${menu.length}</div><div class="kpi-sub">${v.city}, ${v.region}</div></div>
  `;

  $("vendorDishCount").textContent = String(menu.length);
  $("vendorMenuBody").innerHTML = menu
    .map(
      (m) => `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:9px;">
            <img src="${esc(m.image_url)}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px;" />
            <div>
              <strong>${esc(m.name)}</strong>
              <div class="muted-xs">${m.image_source === "builtin_studio" ? "✨ Built-in Studio Photo" : "📸 Vendor Photo"} ${m.is_frozen_uncooked ? "· ❄️ Frozen" : ""}</div>
            </div>
          </div>
        </td>
        <td>${esc(m.category)}</td>
        <td class="mono"><strong>${fmt(m.effective_price)}</strong>${m.discount_pct > 0 ? `<div class="muted-xs">-${m.discount_pct}%</div>` : ""}</td>
        <td class="mono">${m.prep_mins}m</td>
        <td><span class="badge ${m.available ? "badge-emerald" : "badge-rose"}">${m.available ? "LIVE" : "PAUSED"}</span></td>
        <td>
          <button class="btn btn-outline btn-xs" onclick="toggleDishAvail('${esc(m.item_id)}', ${!m.available})">${m.available ? "Pause" : "Enable"}</button>
        </td>
      </tr>`
    )
    .join("") || `<tr><td colspan="6" class="empty-box">No dishes yet — add your first dish on the left!</td></tr>`;

  $("vendorOrdersBody").innerHTML = orders
    .map((o) => {
      const sp = (o.vendor_splits || []).find((s) => s.vendor_id === v.vendor_id) || { gross_food: 0, platform_cut: 0, vendor_payout: 0 };
      const myItems = (o.items || []).filter((i) => i.vendor_id === v.vendor_id);
      const nextMap = o.fulfillment_mode === "SELF_PICKUP" ? { ACCEPTED: "PREPARING", PREPARING: "READY_FOR_PICKUP", READY_FOR_PICKUP: "PICKED_UP" } : { ACCEPTED: "PREPARING", PREPARING: "READY_FOR_PICKUP", READY_FOR_PICKUP: "OUT_FOR_DELIVERY", OUT_FOR_DELIVERY: "DELIVERED" };
      const nxt = nextMap[o.status];
      return `
        <tr>
          <td><strong class="mono">${esc(o.order_number)}</strong><div class="muted-xs">${o.is_mix_and_match ? "🔀 Mix & Match" : "Single Kitchen"}</div></td>
          <td>${myItems.map((i) => `${i.quantity}x ${esc(i.name)}`).join("<br/>")}</td>
          <td><div>${esc(o.customer_name)}</div><div class="muted-xs">${esc(o.delivery_partner_name)}</div></td>
          <td class="mono">${fmt(sp.gross_food)}</td>
          <td class="mono text-amber">-${fmt(sp.platform_cut)} (${sp.commission_pct}%)</td>
          <td class="mono text-emerald"><strong>${fmt(sp.vendor_payout)}</strong></td>
          <td><span class="badge ${o.status === "DELIVERED" ? "badge-emerald" : "badge-primary"}">${esc(o.status)}</span></td>
          <td>${nxt ? `<button class="btn btn-primary btn-xs" onclick="advanceOrder('${esc(o.order_number)}', '${nxt}')">Mark ${nxt.replace(/_/g, " ")}</button>` : "<span class='muted-xs'>Done</span>"}</td>
        </tr>`;
    })
    .join("") || `<tr><td colspan="8" class="empty-box">No orders for this kitchen yet.</td></tr>`;

  $("vendorCateringBody").innerHTML = caterings
    .map(
      (c) => `
      <tr>
        <td class="mono"><strong>${esc(c.booking_number)}</strong></td>
        <td><strong>${esc(c.event_type)}</strong><div class="muted-xs">${esc(c.event_date)} · ${esc(c.event_time)}</div></td>
        <td>${c.guest_count} guests<div class="muted-xs">${esc(c.service_style)}</div></td>
        <td>${esc(c.customer_name)}<div class="muted-xs">${esc(c.venue_address)}</div></td>
        <td class="mono text-emerald"><strong>${fmt(c.vendor_payout)}</strong></td>
        <td><span class="badge badge-blue">${esc(c.status)}</span></td>
        <td>
          ${c.status === "PRE_BOOKED" ? `<button class="btn btn-emerald btn-xs" onclick="updateCatering('${esc(c.booking_number)}', 'CONFIRMED')">Confirm</button>` : ""}
          ${c.status === "CONFIRMED" ? `<button class="btn btn-primary btn-xs" onclick="updateCatering('${esc(c.booking_number)}', 'DELIVERED')">Mark Delivered</button>` : ""}
        </td>
      </tr>`
    )
    .join("") || `<tr><td colspan="7" class="empty-box">No catering bookings yet.</td></tr>`;

  $("vendorReviewsList").innerHTML = reviews.length
    ? reviews.map((r) => `<div class="timeline-item"><strong>★ ${r.rating} — ${esc(r.customer_name)}</strong><div class="muted" style="margin-top:3px;">"${esc(r.comment)}"</div></div>`).join("")
    : `<div class="empty-box">No customer reviews yet.</div>`;

  $("vendorLearningList").innerHTML = (analytics.learning_insights || [])
    .map((l) => `<div class="timeline-item"><strong>${esc(l.category)} · ${esc(l.source_vendor)}</strong><div style="margin-top:3px;">${esc(l.lesson)}</div><div class="muted-xs text-emerald" style="margin-top:3px;">${esc(l.impact)}</div></div>`)
    .join("");
}

window.toggleDishAvail = async (itemId, avail) => {
  await api(`/api/menu/${itemId}`, { method: "PATCH", body: JSON.stringify({ available: avail }) });
  toast(avail ? "Dish is LIVE on storefront." : "Dish paused.");
  await refreshActiveVendor();
};

window.advanceOrder = async (ord, status) => {
  await api(`/api/orders/${ord}/status`, { method: "POST", body: JSON.stringify({ status, actor: "VendorKitchen" }) });
  toast(`Order ${ord} → ${status}`);
  await refreshActiveVendor();
};

window.updateCatering = async (bn, status) => {
  await api(`/api/catering/${bn}`, { method: "PATCH", body: JSON.stringify({ status }) });
  toast(`Catering ${bn} → ${status}`);
  await refreshActiveVendor();
};

document.addEventListener("DOMContentLoaded", () => {
  setTheme(localStorage.getItem("ck_theme") || "night");
  document.querySelectorAll(".seg-btn").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeChoice)));
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((x) => x.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $(`tab-${b.dataset.tab}`).classList.add("active");
    });
  });

  $("vendorSelector").addEventListener("change", (e) => {
    vp.activeVendorId = e.target.value;
    refreshActiveVendor();
  });

  $("addDishForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const created = await api("/api/menu", {
        method: "POST",
        body: JSON.stringify({
          vendor_id: vp.activeVendorId,
          name: $("dishName").value.trim(),
          category: $("dishCategory").value,
          serving_size: $("dishServing").value.trim(),
          price: Number($("dishPrice").value),
          discount_pct: Number($("dishDiscount").value || 0),
          prep_mins: Number($("dishPrep").value || 20),
          dietary_tags: $("dishTags").value.split(",").map((s) => s.trim()).filter(Boolean),
          image_url: $("dishImage").value.trim(),
          video_url: $("dishVideo").value.trim(),
          description: $("dishDesc").value.trim(),
          is_frozen_uncooked: $("dishFrozen").checked,
          is_catering_available: $("dishCatering").checked,
          is_24_7: $("dish247").checked,
        }),
      });
      $("addDishForm").reset();
      toast(`Published "${created.name}" (${created.image_source === "builtin_studio" ? "Built-in Studio Food Photo auto-assigned!" : "Vendor photo used"})`);
      await refreshActiveVendor();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("registerVendorForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const created = await api("/api/vendors", {
        method: "POST",
        body: JSON.stringify({
          name: $("regName").value.trim(),
          business_type: $("regType").value,
          owner_name: $("regOwner").value.trim(),
          owner_email: $("regEmail").value.trim(),
          phone: $("regPhone").value.trim(),
          commission_pct: Number($("regComm").value),
          address: $("regAddr").value.trim(),
          city: $("regCity").value.trim(),
          region: $("regRegion").value,
          lat: Number($("regLat").value),
          lng: Number($("regLng").value),
          schedule_hours: $("reg247").checked ? "Open 24/7" : `Mon-Fri ${$("regWeekdayHrs").value.trim()} · Sat-Sun ${$("regWeekendHrs").value.trim()}`,
          weekly_hours: $("reg247").checked
            ? { Mon: "Open 24 Hours", Tue: "Open 24 Hours", Wed: "Open 24 Hours", Thu: "Open 24 Hours", Fri: "Open 24 Hours", Sat: "Open 24 Hours", Sun: "Open 24 Hours" }
            : { Mon: $("regWeekdayHrs").value.trim(), Tue: $("regWeekdayHrs").value.trim(), Wed: $("regWeekdayHrs").value.trim(), Thu: $("regWeekdayHrs").value.trim(), Fri: $("regWeekdayHrs").value.trim(), Sat: $("regWeekendHrs").value.trim(), Sun: $("regWeekendHrs").value.trim() },
          pickup_instructions: $("regPickupNotes").value.trim(),
          bio: $("regBio").value.trim(),
          is_24_7: $("reg247").checked,
          supports_catering: $("regCatering").checked,
          supports_frozen_bulk: $("regFrozen").checked,
        }),
      });
      vp.activeVendorId = created.vendor_id;
      $("regSuccessTitle").textContent = `${created.name} is Now Live!`;
      $("regSuccessSub").textContent = `Synced with CloudKitchen 24/7 Fleet & delivery partners in ${created.city}.`;
      $("regSuccessBanner").classList.remove("hidden");
      toast(`🎉 Welcome ${created.name}! Your kitchen is now LIVE across CloudKitchen.`);
      await loadVendorPortal();
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.querySelectorAll(".m-switch-card[data-switch-target]").forEach((card) => {
    const toggle = () => {
      const cb = $(card.dataset.switchTarget);
      if (!cb) return;
      cb.checked = !cb.checked;
      card.classList.toggle("active", cb.checked);
      card.setAttribute("aria-checked", String(cb.checked));
    };
    card.addEventListener("click", toggle);
    card.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); } });
  });

  loadVendorPortal();
});
