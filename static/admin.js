/* CloudKitchen — Admin Control Center & Executive Reports Controller (/admin) */

const adm = { analytics: null, vendors: [], orders: [], disputes: [], reviews: [], charts: {} };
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
  if (adm.analytics) renderCharts();
}

function palette() {
  const s = getComputedStyle(document.documentElement);
  return {
    text: s.getPropertyValue("--text-secondary").trim() || "#cbd5e1",
    grid: s.getPropertyValue("--border").trim() || "rgba(148,163,184,0.18)",
    primary: s.getPropertyValue("--primary").trim() || "#f97316",
    blue: s.getPropertyValue("--blue").trim() || "#339af0",
    emerald: s.getPropertyValue("--emerald").trim() || "#20c997",
    violet: s.getPropertyValue("--violet").trim() || "#9775fa",
  };
}

async function loadAdmin() {
  try {
    const [analytics, vendors, orders, disputes, reviews] = await Promise.all([
      api("/api/admin/analytics"),
      api("/api/vendors?include_all=true"),
      api("/api/orders"),
      api("/api/disputes"),
      api("/api/reviews"),
    ]);
    adm.analytics = analytics;
    adm.vendors = vendors;
    adm.orders = orders;
    adm.disputes = disputes;
    adm.reviews = reviews;

    $("dbBackendLabel").textContent = `Database: ${analytics.db_backend.toUpperCase()} · Full Governance & P&L`;
    renderKpis();
    renderCharts();
    renderVendors();
    renderOrders();
    renderDisputes();
    renderLearningAndReviews();
  } catch (err) {
    toast(err.message, true);
  }
}

function renderKpis() {
  const k = adm.analytics.kpis;
  $("adminKpis").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Total GMV (Orders + Catering)</div><div class="kpi-val mono">${fmt(k.total_gmv)}</div><div class="kpi-sub">${k.total_orders} orders (${k.mix_and_match_orders} mix&amp;match) · ${k.catering_bookings} catering</div></div>
    <div class="kpi-card"><div class="kpi-label">Net Platform Profit (Your Cut)</div><div class="kpi-val mono text-emerald">${fmt(k.net_platform_profit)}</div><div class="kpi-sub">Margin ${k.profit_margin_pct}% · Commission ${fmt(k.commission_earned)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Total Vendor Payouts</div><div class="kpi-val mono text-primary">${fmt(k.vendor_payouts)}</div><div class="kpi-sub">${k.active_vendors} active · ${k.revoked_vendors} revoked/susp</div></div>
    <div class="kpi-card"><div class="kpi-label">Delivery Fleet Payouts</div><div class="kpi-val mono">${fmt(k.delivery_payouts)}</div><div class="kpi-sub">Skip · Uber Eats · DoorDash · Fleet</div></div>
    <div class="kpi-card"><div class="kpi-label">GST/HST Tax &amp; Refunds</div><div class="kpi-val mono">${fmt(k.tax_collected)}</div><div class="kpi-sub">Refunds issued: ${fmt(k.total_refunds)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Customer CSAT &amp; Open Issues</div><div class="kpi-val mono text-amber">★ ${k.avg_csat}</div><div class="kpi-sub">${k.open_disputes} open dispute ticket(s)</div></div>
  `;

  $("vendorLeaderboardBody").innerHTML = (adm.analytics.by_vendor || [])
    .map((v) => `<tr><td><strong>${esc(v.vendor_name)}</strong></td><td class="mono">${v.orders}</td><td class="mono">${fmt(v.gross)}</td><td class="mono text-emerald"><strong>${fmt(v.platform_cut)}</strong></td><td class="mono">${fmt(v.vendor_payout)}</td></tr>`)
    .join("");
}

function renderCharts() {
  const a = adm.analytics;
  const p = palette();

  if (adm.charts.daily) adm.charts.daily.destroy();
  adm.charts.daily = new Chart($("chartDaily"), {
    type: "bar",
    data: {
      labels: a.daily_series.map((d) => d.date),
      datasets: [
        { label: "Gross Order GMV ($)", data: a.daily_series.map((d) => d.gmv), backgroundColor: p.blue, borderRadius: 6 },
        { label: "Vendor Payout ($)", data: a.daily_series.map((d) => d.vendor_payout), backgroundColor: p.primary, borderRadius: 6 },
        { label: "Platform Profit ($)", data: a.daily_series.map((d) => d.platform_profit), backgroundColor: p.emerald, borderRadius: 6 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: p.text } } },
      scales: { x: { ticks: { color: p.text }, grid: { display: false } }, y: { ticks: { color: p.text, callback: (v) => `$${v}` }, grid: { color: p.grid } } },
    },
  });

  if (adm.charts.delivery) adm.charts.delivery.destroy();
  adm.charts.delivery = new Chart($("chartDelivery"), {
    type: "doughnut",
    data: {
      labels: a.by_delivery_partner.map((d) => `${d.name} (${d.orders})`),
      datasets: [{ data: a.by_delivery_partner.map((d) => d.payout), backgroundColor: a.by_delivery_partner.map((d) => d.color), borderWidth: 0 }],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "right", labels: { color: p.text } } } },
  });

  if (adm.charts.cats) adm.charts.cats.destroy();
  adm.charts.cats = new Chart($("chartCategories"), {
    type: "bar",
    data: {
      labels: a.by_category.map((c) => c.category),
      datasets: [{ label: "Food Sales ($)", data: a.by_category.map((c) => c.revenue), backgroundColor: p.violet, borderRadius: 6 }],
    },
    options: {
      indexAxis: "y", responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { x: { ticks: { color: p.text, callback: (v) => `$${v}` }, grid: { color: p.grid } }, y: { ticks: { color: p.text }, grid: { display: false } } },
    },
  });
}

function renderVendors() {
  $("adminVendorsBody").innerHTML = adm.vendors
    .map(
      (v) => `
      <tr>
        <td>
          <strong>${esc(v.name)}</strong>
          <div class="muted-xs">${esc(v.owner_name)} · ${esc(v.owner_email)}</div>
          ${v.revocation_reason ? `<div class="muted-xs text-rose">Note: ${esc(v.revocation_reason)}</div>` : ""}
        </td>
        <td>
          <div>${esc(v.business_type)}</div>
          <div class="muted-xs mono">${esc(v.city)}, ${esc(v.region)} (${v.geo.lat.toFixed(3)}, ${v.geo.lng.toFixed(3)})</div>
        </td>
        <td class="mono">
          ★ ${v.rating} (${v.review_count})<br/>
          <span class="${v.complaints_count >= 2 ? "text-rose" : "muted-xs"}">${v.complaints_count} complaint(s) · ${v.on_time_rate}% on-time</span>
        </td>
        <td class="mono"><strong>${v.commission_pct}%</strong></td>
        <td><span class="badge ${v.status === "ACTIVE" ? "badge-emerald" : v.status === "SUSPENDED" ? "badge-amber" : "badge-rose"}">${esc(v.status)}</span></td>
        <td>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${v.status === "ACTIVE"
              ? `<button class="btn btn-outline btn-xs" onclick="governVendor('${esc(v.vendor_id)}', 'SUSPENDED')">Suspend</button>
                 <button class="btn btn-danger btn-xs" onclick="governVendor('${esc(v.vendor_id)}', 'REVOKED')">Revoke</button>`
              : `<button class="btn btn-emerald btn-xs" onclick="governVendor('${esc(v.vendor_id)}', 'ACTIVE')">Reinstate</button>`}
            <button class="btn btn-outline btn-xs" onclick="editCommission('${esc(v.vendor_id)}', ${v.commission_pct})">Edit %</button>
          </div>
        </td>
      </tr>`
    )
    .join("");
}

window.governVendor = async (vid, status) => {
  const reason = status === "ACTIVE" ? "Reinstated after quality review" : prompt(`Reason to mark vendor ${status} (logged to audit & learning feed):`, "Multiple customer quality remarks");
  if (reason === null) return;
  try {
    await api(`/api/admin/vendors/${vid}/governance`, { method: "PATCH", body: JSON.stringify({ status, reason }) });
    toast(`Vendor ${vid} updated → ${status}`);
    await loadAdmin();
  } catch (err) {
    toast(err.message, true);
  }
};

window.editCommission = async (vid, current) => {
  const nxt = prompt("Set agreed platform commission % (5 - 35):", String(current));
  if (!nxt) return;
  try {
    await api(`/api/admin/vendors/${vid}/governance`, { method: "PATCH", body: JSON.stringify({ status: "ACTIVE", commission_pct: Number(nxt) }) });
    toast(`Commission updated to ${nxt}%`);
    await loadAdmin();
  } catch (err) {
    toast(err.message, true);
  }
};

function renderOrders() {
  $("adminOrdersBody").innerHTML = adm.orders
    .map(
      (o) => `
      <tr>
        <td><strong class="mono">${esc(o.order_number)}</strong><div class="muted-xs">${o.is_mix_and_match ? "🔀 Mix & Match" : "Single"}</div></td>
        <td><div>${esc(o.customer_name)}</div><div class="muted-xs">${esc(o.delivery_partner_name)}</div></td>
        <td class="mono"><strong>${fmt(o.grand_total)}</strong></td>
        <td class="mono text-emerald"><strong>${fmt(o.net_platform_profit)}</strong></td>
        <td class="mono">${fmt(o.vendor_payout_total)}<div class="muted-xs">${(o.vendor_splits || []).length} kitchen(s)</div></td>
        <td class="mono">${fmt(o.delivery_payout_total)}</td>
        <td class="mono muted-xs">Tax: ${fmt(o.tax_amount)}<br/>Ref: ${fmt(o.refund_amount)}</td>
        <td><span class="badge ${o.status === "DELIVERED" ? "badge-emerald" : o.status === "CANCELLED" ? "badge-rose" : "badge-blue"}">${esc(o.status)}</span></td>
        <td><button class="btn btn-outline btn-xs" onclick="inspectOrder('${esc(o.order_number)}')">Inspect Split</button></td>
      </tr>`
    )
    .join("");
}

window.inspectOrder = (ordNum) => {
  const o = adm.orders.find((x) => x.order_number === ordNum);
  if (!o) return;
  $("traceTitle").textContent = `${o.order_number} — ${o.customer_name}`;
  $("traceSub").textContent = `${o.delivery_address} · ${o.delivery_partner_name} · ${o.eta_label}`;
  $("traceBody").innerHTML = `
    <div class="kpi-grid" style="margin-bottom:12px;">
      <div class="kpi-card"><div class="kpi-label">Customer Paid</div><div class="kpi-val mono">${fmt(o.grand_total)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Platform Profit</div><div class="kpi-val mono text-emerald">${fmt(o.net_platform_profit)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Vendor Payouts</div><div class="kpi-val mono">${fmt(o.vendor_payout_total)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Delivery Team</div><div class="kpi-val mono">${fmt(o.delivery_payout_total)}</div></div>
    </div>
    <h4 style="margin-bottom:6px;">Per-Kitchen Settlement Split</h4>
    <table class="data-table" style="margin-bottom:14px;">
      <thead><tr><th>Kitchen</th><th>Food Gross</th><th>Comm %</th><th>Platform Cut</th><th>Kitchen Payout</th></tr></thead>
      <tbody>${(o.vendor_splits || []).map((s) => `<tr><td>${esc(s.vendor_name)}</td><td class="mono">${fmt(s.gross_food)}</td><td class="mono">${s.commission_pct}%</td><td class="mono text-emerald">${fmt(s.platform_cut)}</td><td class="mono"><strong>${fmt(s.vendor_payout)}</strong></td></tr>`).join("")}</tbody>
    </table>
    <h4>End-to-End Audit Timeline</h4>
    <div class="timeline">
      ${(o.events || []).map((e) => `<div class="timeline-item"><strong>${esc(e.stage)}</strong> · <span class="muted-xs">${esc(e.actor)} · ${esc(e.created_at)}</span><div style="margin-top:2px;">${esc(e.message)}</div></div>`).join("")}
    </div>`;
  $("traceModal").classList.remove("hidden");
};

function renderDisputes() {
  $("adminDisputesBody").innerHTML = adm.disputes
    .map(
      (d) => `
      <tr>
        <td><strong class="mono">${esc(d.ticket_number)}</strong><div class="muted-xs mono">${esc(d.order_id)}</div></td>
        <td><div>${esc(d.customer_name)}</div><div class="muted-xs">${esc(d.vendor_name)}</div></td>
        <td><span class="badge badge-rose">${esc(d.issue_type)}</span><div class="muted-xs" style="margin-top:3px;">${esc(d.description)}</div></td>
        <td class="muted-xs">${esc(d.requested_resolution)}</td>
        <td><span class="badge ${d.status === "RESOLVED" ? "badge-emerald" : "badge-amber"}">${esc(d.status)}</span>${d.refund_issued > 0 ? `<div class="muted-xs mono">Refunded ${fmt(d.refund_issued)}</div>` : ""}</td>
        <td>
          ${d.status === "OPEN"
            ? `<div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-emerald btn-xs" onclick="resolveTicket('${esc(d.ticket_number)}', 'PARTIAL_REFUND_50')">50% Refund</button>
                <button class="btn btn-danger btn-xs" onclick="resolveTicket('${esc(d.ticket_number)}', 'FULL_REFUND')">Full Refund</button>
                <button class="btn btn-blue btn-xs" onclick="resolveTicket('${esc(d.ticket_number)}', 'LOYALTY_VOUCHER')">$10 Voucher</button>
              </div>`
            : `<span class="muted-xs">${esc(d.resolution)}</span>`}
        </td>
      </tr>`
    )
    .join("") || `<tr><td colspan="6" class="empty-box">Zero disputes! All customers satisfied.</td></tr>`;
}

window.resolveTicket = async (tkt, resolution) => {
  const lesson = prompt("Optional Continuous Learning Lesson for all partner kitchens:", "Double-check item accuracy & seal hot/cold containers before courier handoff.");
  if (lesson === null) return;
  try {
    await api(`/api/admin/disputes/${tkt}/resolve`, { method: "POST", body: JSON.stringify({ resolution, admin_note: "Resolved under Service Guarantee", learning_lesson: lesson }) });
    toast(`Ticket ${tkt} resolved via ${resolution} & logged to Learning Engine!`);
    await loadAdmin();
  } catch (err) {
    toast(err.message, true);
  }
};

function renderLearningAndReviews() {
  $("adminLearningList").innerHTML = (adm.analytics.learning_insights || [])
    .map((l) => `<div class="timeline-item"><strong>${esc(l.category)}</strong> · <span class="muted-xs">${esc(l.source_vendor)}</span><div style="margin-top:3px;">${esc(l.lesson)}</div><div class="muted-xs text-emerald" style="margin-top:2px;">${esc(l.impact)}</div></div>`)
    .join("");
  $("adminReviewsList").innerHTML = adm.reviews
    .map((r) => `<div class="timeline-item"><strong>★ ${r.rating} · ${esc(r.vendor_name)}</strong> <span class="muted-xs">by ${esc(r.customer_name)} (${esc(r.order_id)})</span><div style="margin-top:3px;">"${esc(r.comment)}"</div></div>`)
    .join("");
}

document.addEventListener("DOMContentLoaded", () => {
  setTheme(localStorage.getItem("ck_theme") || "night");
  document.querySelectorAll(".seg-btn").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeChoice)));
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((x) => x.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $(`tab-${b.dataset.tab}`).classList.add("active");
      if (b.dataset.tab === "reports") renderCharts();
    });
  });
  $("btnCloseTrace").addEventListener("click", () => $("traceModal").classList.add("hidden"));
  $("traceModal").addEventListener("click", (e) => { if (e.target.id === "traceModal") $("traceModal").classList.add("hidden"); });
  loadAdmin();
});
