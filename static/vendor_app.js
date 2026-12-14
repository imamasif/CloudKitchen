/* CloudKitchen Partner Studio — React 18 Real-Time Vendor Portal (/vendor)
 * Features:
 *  1. Authenticated Multi-Tenant Vendor Session (useVendorAuth) -> redirects/links cleanly to /vendor/login
 *  2. Continuous React Live Order & Customer Cart Hook (useVendorLiveFeed, 3s polling + Web Audio Chime)
 *  3. Clear Advance Handoff Briefing (SkipTheDishes / Uber Eats / DoorDash / 24/7 Fleet vs Customer Self-Pickup)
 *  4. Complete Post-Cut Billing & Payout Statement Screen (useVendorBilling) + Invoice Modal + CSV Download
 */

(function () {
  "use strict";

  const React = window.React;
  const ReactDOM = window.ReactDOM;
  if (!React || !ReactDOM) {
    const root = document.getElementById("vendorReactRoot");
    if (root) {
      root.innerHTML = `<div style="padding:32px;text-align:center;"><h2>React runtime failed to load</h2><p>Please check your internet connection or <a href="/vendor/login">return to Vendor Sign In</a>.</p></div>`;
    }
    return;
  }

  const { useState, useEffect, useRef, useCallback, createElement: h } = React;

  const FALLBACK_IMG = "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85";
  const fmt = (n) => `$${Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtDate = (iso) => {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch {
      return iso;
    }
  };

  /* Pleasant 2-tone Web Audio kitchen bell chime when a brand-new order lands */
  function playKitchenChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      [880, 1174.66].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.16);
        gain.gain.setValueAtTime(0.001, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.16 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.16);
        osc.stop(now + i * 0.16 + 0.38);
      });
    } catch {
      // AudioContext may require a prior click gesture in some browsers
    }
  }

  async function apiFetch(url, token, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, { credentials: "same-origin", ...opts, headers });
    const txt = await res.text();
    const data = txt ? JSON.parse(txt) : null;
    if (!res.ok) {
      const err = new Error(data?.detail || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ==================== CUSTOM REACT HOOK #1: VENDOR AUTH ==================== */
  function useVendorAuth() {
    const [token, setToken] = useState(() => localStorage.getItem("ck_vendor_token") || "");
    const [vendor, setVendor] = useState(null);
    const [loading, setLoading] = useState(true);

    const checkSession = useCallback(async (tok) => {
      setLoading(true);
      try {
        const res = await apiFetch("/api/vendor/auth/me", tok);
        setVendor(res.vendor);
      } catch {
        setVendor(null);
        localStorage.removeItem("ck_vendor_token");
        setToken("");
      } finally {
        setLoading(false);
      }
    }, []);

    useEffect(() => {
      checkSession(token);
    }, [token, checkSession]);

    const signOut = useCallback(async () => {
      try {
        await apiFetch("/api/vendor/auth/logout", token, { method: "POST" });
      } catch {
        // ignore
      }
      localStorage.removeItem("ck_vendor_token");
      localStorage.removeItem("ck_vendor_name");
      setToken("");
      setVendor(null);
      window.location.href = "/vendor/login";
    }, [token]);

    return { token, vendor, loading, setToken, setVendor, signOut };
  }

  /* ==================== CUSTOM REACT HOOK #2: CONTINUOUS LIVE ORDER & CART FEED ==================== */
  function useVendorLiveFeed(token, enabled, { intervalMs = 3000, paused = false, soundEnabled = true } = {}) {
    const [feed, setFeed] = useState(null);
    const [error, setError] = useState("");
    const [lastSyncMs, setLastSyncMs] = useState(null);
    const [secondsAgo, setSecondsAgo] = useState(0);
    const [newOrderAlert, setNewOrderAlert] = useState(null);

    const initializedRef = useRef(false);
    const seenOrdersRef = useRef(new Set());
    const soundRef = useRef(soundEnabled);
    soundRef.current = soundEnabled;

    const fetchFeed = useCallback(async () => {
      if (!enabled) return;
      try {
        const data = await apiFetch("/api/vendor/me/live-feed", token);
        const currentIds = new Set((data.active_orders || []).map((o) => o.order_number));

        if (initializedRef.current) {
          const brandNew = (data.active_orders || []).filter((o) => !seenOrdersRef.current.has(o.order_number));
          if (brandNew.length > 0) {
            setNewOrderAlert({
              count: brandNew.length,
              latest: brandNew[0],
              at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
            });
            if (soundRef.current) playKitchenChime();
          }
        } else {
          initializedRef.current = true;
        }

        seenOrdersRef.current = currentIds;
        setFeed(data);
        setLastSyncMs(Date.now());
        setSecondsAgo(0);
        setError("");
      } catch (err) {
        setError(err.message);
      }
    }, [token, enabled]);

    // Continuous polling loop every 3 seconds
    useEffect(() => {
      if (!enabled) return undefined;
      fetchFeed();
      if (paused) return undefined;
      const pollId = setInterval(fetchFeed, intervalMs);
      return () => clearInterval(pollId);
    }, [enabled, paused, intervalMs, fetchFeed]);

    // Live "Synced Xs ago" counter
    useEffect(() => {
      if (!lastSyncMs) return undefined;
      const tickId = setInterval(() => {
        setSecondsAgo(Math.max(0, Math.floor((Date.now() - lastSyncMs) / 1000)));
      }, 1000);
      return () => clearInterval(tickId);
    }, [lastSyncMs]);

    return {
      feed,
      error,
      secondsAgo,
      newOrderAlert,
      dismissAlert: () => setNewOrderAlert(null),
      refreshNow: fetchFeed,
    };
  }

  /* ==================== CUSTOM REACT HOOK #3: BILLING & PAYOUT STATEMENT ==================== */
  function useVendorBilling(token, enabled, refreshCounter) {
    const [billing, setBilling] = useState(null);
    const [loading, setLoading] = useState(false);

    const loadBilling = useCallback(async () => {
      if (!enabled) return;
      setLoading(true);
      try {
        const data = await apiFetch("/api/vendor/me/billing", token);
        setBilling(data);
      } catch {
        // handled quietly
      } finally {
        setLoading(false);
      }
    }, [token, enabled]);

    useEffect(() => {
      loadBilling();
    }, [loadBilling, refreshCounter]);

    return { billing, loading, refreshBilling: loadBilling };
  }

  /* ==================== UNAUTHENTICATED GATE (DIRECTS TO /vendor/login) ==================== */
  function UnauthenticatedGate() {
    return h("div", { className: "vp-auth-page", style: { alignItems: "center", justifyContent: "center", padding: "24px" } },
      h("div", { className: "m-v7-card", style: { maxWidth: "490px", width: "100%", textAlign: "center" } },
        h("div", { className: "m-v7-icon-grad", style: { margin: "0 auto 14px" } }, "🔐"),
        h("h1", { style: { fontSize: "1.4rem", fontWeight: 800 } }, "Vendor Sign-In Required"),
        h("p", { className: "muted", style: { margin: "8px 0 20px" } },
          "Sign in to your registered kitchen account to receive real-time order alerts, view customer cart picks, see courier/self-pickup handoff details, and inspect your payout statements."
        ),
        h("div", { style: { display: "flex", flexDirection: "column", gap: "10px" } },
          h("a", { href: "/vendor/login", className: "m-btn-teal-grad", style: { textDecoration: "none" } }, "🔐 Go to Vendor Sign In / Register →"),
          h("a", { href: "/", className: "btn btn-outline btn-block" }, "← Back to Customer Food Website")
        )
      )
    );
  }

  /* ==================== SCREEN 1: LIVE ORDERS, CART RADAR & HANDOFF PREP ==================== */
  function LiveOrdersScreen({ feed, onAdvanceOrder, busyOrderId, onJumpBilling }) {
    const counts = feed?.counts || {};
    const activeOrders = feed?.active_orders || [];
    const liveCarts = feed?.live_cart_interest || [];
    const recentDone = feed?.recent_completed_orders || [];

    return h("div", null,
      /* Top Status KPI Strip */
      h("div", { className: "kpi-grid" },
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "New Orders to Cook"),
          h("div", { className: "kpi-val mono text-primary" }, counts.new_accepted ?? 0),
          h("div", { className: "kpi-sub" }, "Tap Start Preparing right away")
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "In Kitchen Prep"),
          h("div", { className: "kpi-val mono", style: { color: "var(--blue)" } }, counts.preparing ?? 0),
          h("div", { className: "kpi-sub" }, "Actively cooking now")
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "Ready for Handoff"),
          h("div", { className: "kpi-val mono text-emerald" }, counts.ready_for_handoff ?? 0),
          h("div", { className: "kpi-sub" }, "Awaiting courier or customer")
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "In Customer Carts Now"),
          h("div", { className: "kpi-val mono text-amber" }, counts.live_carts_items_count ?? 0),
          h("div", { className: "kpi-sub" }, `${counts.live_carts_count ?? 0} shopper(s) picking your items`)
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "Completed Orders"),
          h("div", { className: "kpi-val mono" }, counts.completed_total ?? 0),
          h("div", { className: "kpi-sub" },
            h("button", { type: "button", className: "footer-link", onClick: onJumpBilling, style: { color: "var(--primary)", fontWeight: 700 } }, "View Billing & Cut →")
          )
        )
      ),

      /* LIVE CUSTOMER CART RADAR (Early Heads-Up the moment a customer picks your dish!) */
      h("section", { className: "vp-cart-radar" },
        h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" } },
          h("div", null,
            h("strong", { style: { fontSize: "0.95rem" } }, "👀 Live Customer Cart Watch — Items Picked Right Now"),
            h("div", { className: "muted-xs" }, "The instant a customer adds any of your dishes to their shopping cart on CloudKitchen, you get an early heads-up here before payment completes.")
          ),
          h("span", { className: "badge badge-amber mono" }, `${liveCarts.length} Active Cart(s)`)
        ),
        liveCarts.length === 0
          ? h("div", { className: "muted-xs", style: { marginTop: "8px", fontStyle: "italic" } }, "No shoppers are holding your dishes in an unsubmitted cart right now — add one on the Customer Website (/) to watch it appear here within 3 seconds!")
          : h("div", { className: "vp-cart-radar-grid" },
              liveCarts.map((c) =>
                h("div", { key: c.cart_id, className: "vp-cart-chip" },
                  h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" } },
                    h("strong", { style: { fontSize: "0.84rem" } }, `🛒 ${c.shopper_label}`),
                    h("span", { className: "badge badge-amber mono" }, `Est. ${fmt(c.estimated_gross)}`)
                  ),
                  c.items.map((it) =>
                    h("div", { key: it.item_id, style: { fontSize: "0.8rem", display: "flex", justifyContent: "space-between", padding: "2px 0" } },
                      h("span", null, h("strong", null, `${it.quantity}× `), it.name),
                      h("span", { className: "muted-xs mono" }, `⏱ ${it.prep_mins}m`)
                    )
                  ),
                  h("div", { className: "muted-xs", style: { marginTop: "6px" } }, `Picked ${fmtDate(c.updated_at)} · Awaiting checkout`)
                )
              )
            )
      ),

      /* ACTIVE ORDERS TO PREPARE & HAND OFF NOW */
      h("div", { className: "card-head" },
        h("div", null,
          h("h2", null, `🔥 Active Kitchen Orders to Prepare & Hand Off (${activeOrders.length})`),
          h("p", { className: "muted" }, "Every ticket shows your exact dishes, who to hand the order to (Courier or Self-Pickup Customer), verification PIN, and your net payout after cut.")
        )
      ),

      activeOrders.length === 0
        ? h("div", { className: "card empty-box", style: { marginBottom: "22px" } },
            "All caught up! No active orders waiting right now. Keep this tab open — the continuous React hook checks every 3 seconds and chimes automatically on new orders."
          )
        : h("div", { className: "vp-ticket-grid", style: { marginBottom: "24px" } },
            activeOrders.map((o) => {
              const isPickup = o.fulfillment_mode === "SELF_PICKUP";
              const sp = o.my_split || {};
              return h("article", { key: o.order_number, className: `vp-ticket-card status-${o.status}` },
                /* Ticket Header */
                h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", flexWrap: "wrap" } },
                  h("div", null,
                    h("div", { style: { display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" } },
                      h("strong", { className: "mono", style: { fontSize: "1.02rem" } }, o.order_number),
                      h("span", { className: "vp-pin-badge" }, o.handoff_pin),
                      o.is_mix_and_match && h("span", { className: "badge badge-amber" }, `🔀 Mix & Match (+${o.other_kitchen_count})`)
                    ),
                    h("div", { className: "muted-xs", style: { marginTop: "3px" } }, `Placed ${fmtDate(o.created_at)} · Ready Target: `, h("strong", null, o.ready_at_time || `~${o.max_prep_mins}m`))
                  ),
                  h("span", { className: `badge ${o.status === "ACCEPTED" ? "badge-primary" : o.status === "READY_FOR_PICKUP" ? "badge-emerald" : "badge-blue"}` }, o.status.replace(/_/g, " "))
                ),

                /* ADVANCE HANDOFF BRIEFING: WHO TO PROVIDE THIS ORDER TO */
                h("div", { className: `vp-handoff-box ${isPickup ? "pickup" : "delivery"}` },
                  h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                    h("strong", { style: { fontSize: "0.86rem" } }, isPickup ? `🏃 HAND OFF TO CUSTOMER: ${o.customer_name}` : `🚚 HAND OFF TO COURIER: ${o.handoff_recipient}`),
                    h("span", { className: `badge ${isPickup ? "badge-emerald" : "badge-blue"}` }, o.handoff_badge)
                  ),
                  h("div", { className: "muted-xs", style: { marginTop: "5px", color: "var(--text-secondary)", lineHeight: 1.45 } }, o.handoff_instructions)
                ),

                /* EXACT ITEMS FOR THIS KITCHEN ONLY */
                h("div", { className: "vp-ticket-items" },
                  h("div", { className: "muted-xs", style: { fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" } }, `Items to Prepare (${o.my_items_count})`),
                  (o.my_items || []).map((it) =>
                    h("div", { key: it.item_id, className: "vp-ticket-item-row" },
                      h("div", { style: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0 } },
                        h("span", { className: "vp-qty-pill" }, `${it.quantity}×`),
                        h("div", null,
                          h("strong", { style: { fontSize: "0.86rem" } }, it.name),
                          h("div", { className: "muted-xs" }, `${it.category} · ⏱ ${it.prep_mins}m`)
                        )
                      ),
                      h("strong", { className: "mono" }, fmt(it.line_total))
                    )
                  )
                ),

                /* Special Kitchen Notes if provided */
                o.special_instructions && h("div", { className: "vp-note-alert" },
                  h("strong", null, "📝 Customer Kitchen Note: "), o.special_instructions
                ),

                /* Ticket Financial Split Preview (Gross / Cut / Your Net Payout) */
                h("div", { className: "vp-payout-strip" },
                  h("div", null, h("span", { className: "muted-xs" }, "Gross Food"), h("strong", { className: "mono" }, fmt(sp.gross_food))),
                  h("div", null, h("span", { className: "muted-xs" }, `Cut (${sp.commission_pct}%)`), h("strong", { className: "mono text-amber" }, `-${fmt(sp.platform_cut)}`)),
                  h("div", null, h("span", { className: "muted-xs" }, "Your Net Payout"), h("strong", { className: "mono text-emerald" }, fmt(sp.vendor_payout)))
                ),

                /* 1-Click Kitchen Action Button */
                o.next_status && h("button", {
                  type: "button",
                  className: o.status === "ACCEPTED" ? "m-btn-teal-grad" : "btn btn-primary btn-block",
                  disabled: busyOrderId === o.order_number,
                  onClick: () => onAdvanceOrder(o.order_number, o.next_status),
                }, busyOrderId === o.order_number ? "Updating..." : o.next_action_label)
              );
            })
          ),

      /* RECENTLY COMPLETED ORDERS */
      h("div", { className: "card" },
        h("div", { className: "card-head" },
          h("div", null,
            h("h3", null, `✅ Recently Handed Over & Completed Orders (${recentDone.length})`),
            h("p", { className: "muted" }, "Cleared orders automatically roll into your Billing & Payout Statement.")
          )
        ),
        h("div", { className: "table-wrap" },
          h("table", { className: "data-table" },
            h("thead", null,
              h("tr", null,
                h("th", null, "Order #"),
                h("th", null, "Dishes Prepared"),
                h("th", null, "Handed To"),
                h("th", null, "Gross"),
                h("th", null, "Platform Cut"),
                h("th", null, "Your Net Payout"),
                h("th", null, "Status")
              )
            ),
            h("tbody", null,
              recentDone.length === 0
                ? h("tr", null, h("td", { colSpan: 7, className: "empty-box" }, "No completed orders yet."))
                : recentDone.map((o) =>
                    h("tr", { key: o.order_number },
                      h("td", null, h("strong", { className: "mono" }, o.order_number), h("div", { className: "muted-xs" }, fmtDate(o.created_at))),
                      h("td", null, (o.my_items || []).map((i) => `${i.quantity}× ${i.name}`).join(", ")),
                      h("td", null, h("div", null, o.handoff_recipient), h("div", { className: "muted-xs" }, o.customer_name)),
                      h("td", { className: "mono" }, fmt(o.my_split?.gross_food)),
                      h("td", { className: "mono text-amber" }, `-${fmt(o.my_split?.platform_cut)} (${o.my_split?.commission_pct}%)`),
                      h("td", { className: "mono text-emerald" }, h("strong", null, fmt(o.my_split?.vendor_payout))),
                      h("td", null, h("span", { className: `badge ${o.status === "CANCELLED" ? "badge-rose" : "badge-emerald"}` }, o.status))
                    )
                  )
            )
          )
        )
      )
    );
  }

  /* ==================== SCREEN 2: COMPLETE BILLING & PAYOUT STATEMENT AFTER CUT ==================== */
  function BillingScreen({ billing, loading, token, onRefresh }) {
    const [filter, setFilter] = useState("ALL");
    const [selectedInvoice, setSelectedInvoice] = useState(null);

    const downloadCsv = async () => {
      try {
        const res = await fetch("/api/vendor/me/billing.csv", {
          credentials: "same-origin",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error("Failed to export statement CSV");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `cloudkitchen-billing-statement-${(billing?.vendor?.vendor_id || "kitchen").toLowerCase()}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (err) {
        alert(err.message);
      }
    };

    if (loading && !billing) {
      return h("div", { className: "card empty-box" }, "Loading your complete billing & payout ledger...");
    }

    const s = billing?.summary || {};
    const v = billing?.vendor || {};
    const rows = (billing?.line_items || []).filter((r) => {
      if (filter === "ALL") return true;
      if (filter === "ORDER" || filter === "CATERING") return r.record_type === filter;
      return r.settlement_status === filter;
    });

    return h("div", null,
      h("div", { className: "card-head" },
        h("div", null,
          h("h2", null, "💳 Complete Billing Details & Net Payout Statement"),
          h("p", { className: "muted" }, `${v.name || "Your Kitchen"} · Agreed CloudKitchen Commission: ${v.commission_pct ?? 15}% · ${s.payout_schedule || "Direct Deposit"}`)
        ),
        h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap" } },
          h("button", { type: "button", className: "btn btn-outline btn-sm", onClick: onRefresh }, "↻ Refresh Ledger"),
          h("button", { type: "button", className: "btn btn-emerald btn-sm", onClick: downloadCsv }, "⬇️ Download Billing CSV")
        )
      ),

      /* Financial KPI Summary */
      h("div", { className: "kpi-grid" },
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "Gross Food Sales"),
          h("div", { className: "kpi-val mono" }, fmt(s.gross_food_sales)),
          h("div", { className: "kpi-sub" }, `${s.orders_count || 0} Orders + ${s.catering_count || 0} Catering`)
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "CloudKitchen Commission Cut"),
          h("div", { className: "kpi-val mono text-amber" }, `-${fmt(s.platform_commission_total)}`),
          h("div", { className: "kpi-sub" }, `Effective Rate: ${s.effective_commission_pct ?? 15}%`)
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "Refund / Guarantee Adj."),
          h("div", { className: "kpi-val mono text-rose" }, `-${fmt(s.refund_adjustments_total)}`),
          h("div", { className: "kpi-sub" }, "Resolved dispute shares")
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "Total Net Payout (After Cut)"),
          h("div", { className: "kpi-val mono text-emerald" }, fmt(s.net_vendor_payout)),
          h("div", { className: "kpi-sub" }, "100% yours after platform cut")
        ),
        h("div", { className: "kpi-card" },
          h("div", { className: "kpi-label" }, "Cleared vs. Pending"),
          h("div", { className: "kpi-val mono text-emerald" }, fmt(s.cleared_payout_ready)),
          h("div", { className: "kpi-sub" }, `Pending In-Flight: ${fmt(s.pending_in_flight_payout)}`)
        )
      ),

      /* Filter Pills */
      h("div", { className: "cat-scroll", style: { marginBottom: "14px" } },
        [
          ["ALL", "All Transactions"],
          ["ORDER", "Food Orders"],
          ["CATERING", "Catering Bookings"],
          ["CLEARED", "Cleared for Payout"],
          ["PENDING", "Pending In-Flight"],
        ].map(([k, label]) =>
          h("button", {
            key: k,
            type: "button",
            className: `pill-btn ${filter === k ? "active" : ""}`,
            onClick: () => setFilter(k),
          }, label)
        )
      ),

      /* Full Line-by-Line Statement Table */
      h("div", { className: "card" },
        h("div", { className: "table-wrap" },
          h("table", { className: "data-table" },
            h("thead", null,
              h("tr", null,
                h("th", null, "Ref # & Date"),
                h("th", null, "Type & Fulfillment"),
                h("th", null, "Items Sold"),
                h("th", null, "Gross Sales"),
                h("th", null, "Our Cut (%)"),
                h("th", null, "Adj."),
                h("th", null, "Net Payout"),
                h("th", null, "Settlement"),
                h("th", null, "Invoice")
              )
            ),
            h("tbody", null,
              rows.length === 0
                ? h("tr", null, h("td", { colSpan: 9, className: "empty-box" }, "No billing transactions match this filter yet."))
                : rows.map((r) =>
                    h("tr", { key: r.ref_number },
                      h("td", null, h("strong", { className: "mono" }, r.ref_number), h("div", { className: "muted-xs" }, fmtDate(r.date))),
                      h("td", null, h("span", { className: "badge badge-subtle" }, r.record_type), h("div", { className: "muted-xs", style: { marginTop: "3px" } }, r.fulfillment_label)),
                      h("td", { style: { maxWidth: "240px" } }, h("div", { style: { fontSize: "0.82rem" } }, r.items_summary), h("div", { className: "muted-xs" }, `Customer: ${r.customer_name}`)),
                      h("td", { className: "mono" }, fmt(r.gross_amount)),
                      h("td", { className: "mono text-amber" }, `-${fmt(r.platform_cut)} (${r.commission_pct}%)`),
                      h("td", { className: "mono text-rose" }, r.adjustment > 0 ? `-${fmt(r.adjustment)}` : "$0.00"),
                      h("td", { className: "mono text-emerald" }, h("strong", null, fmt(r.net_payout))),
                      h("td", null, h("span", { className: `badge ${r.settlement_status === "CLEARED" ? "badge-emerald" : r.settlement_status === "CANCELLED" ? "badge-rose" : "badge-amber"}` }, r.settlement_status)),
                      h("td", null, h("button", { type: "button", className: "btn btn-outline btn-xs", onClick: () => setSelectedInvoice(r) }, "🧾 Invoice"))
                    )
                  )
            )
          )
        )
      ),

      /* Printable Order Payout Invoice Modal */
      selectedInvoice && h("div", { className: "modal-backdrop", onClick: (e) => { if (e.target === e.currentTarget) setSelectedInvoice(null); } },
        h("div", { className: "modal-card", style: { maxWidth: "620px" } },
          h("div", { className: "modal-head" },
            h("div", null,
              h("span", { className: "badge badge-emerald" }, `SETTLEMENT: ${selectedInvoice.settlement_status}`),
              h("h2", { style: { marginTop: "5px" } }, `🧾 Kitchen Payout Invoice — ${selectedInvoice.ref_number}`),
              h("p", { className: "muted" }, `${v.name} · ${fmtDate(selectedInvoice.date)}`)
            ),
            h("button", { type: "button", className: "btn btn-outline btn-sm", onClick: () => setSelectedInvoice(null) }, "✕")
          ),
          h("div", { className: "modal-body" },
            h("div", { className: "vp-invoice-box" },
              h("div", { style: { display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", fontSize: "0.84rem" } },
                h("div", null, h("strong", null, "Kitchen:"), ` ${v.name} (${v.vendor_id})`, h("div", { className: "muted-xs" }, v.address)),
                h("div", null, h("strong", null, "Fulfillment:"), ` ${selectedInvoice.fulfillment_label}`, h("div", { className: "muted-xs" }, `Customer: ${selectedInvoice.customer_name}`))
              ),
              h("hr", { className: "m-v7-divider" }),
              h("div", null,
                h("strong", { style: { fontSize: "0.82rem", display: "block", marginBottom: "6px" } }, "Items Sold by Your Kitchen"),
                (selectedInvoice.items_detail || []).map((it, idx) =>
                  h("div", { key: idx, style: { display: "flex", justifyContent: "space-between", fontSize: "0.84rem", padding: "3px 0" } },
                    h("span", null, `${it.quantity}× ${it.name}`),
                    h("span", { className: "mono" }, it.line_total ? fmt(it.line_total) : "Included")
                  )
                )
              ),
              h("hr", { className: "m-v7-divider" }),
              h("div", { style: { display: "flex", flexDirection: "column", gap: "6px", fontSize: "0.86rem" } },
                h("div", { style: { display: "flex", justifyContent: "space-between" } }, h("span", null, "Gross Food Sales"), h("strong", { className: "mono" }, fmt(selectedInvoice.gross_amount))),
                h("div", { style: { display: "flex", justifyContent: "space-between" }, className: "text-amber" }, h("span", null, `CloudKitchen Platform Commission (${selectedInvoice.commission_pct}%)`), h("strong", { className: "mono" }, `-${fmt(selectedInvoice.platform_cut)}`)),
                selectedInvoice.adjustment > 0 && h("div", { style: { display: "flex", justifyContent: "space-between" }, className: "text-rose" }, h("span", null, "Dispute / Guarantee Adjustment"), h("strong", { className: "mono" }, `-${fmt(selectedInvoice.adjustment)}`)),
                h("div", { className: "qsr-receipt-dashed" }),
                h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "1.05rem" } },
                  h("strong", null, "Net Payable to Your Kitchen"),
                  h("span", { className: "qsr-grand-total" }, fmt(selectedInvoice.net_payout))
                )
              )
            ),
            h("div", { style: { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "14px" } },
              h("button", { type: "button", className: "btn btn-outline btn-sm", onClick: () => window.print() }, "🖨️ Print Invoice"),
              h("button", { type: "button", className: "btn btn-primary btn-sm", onClick: () => setSelectedInvoice(null) }, "Done")
            )
          )
        )
      )
    );
  }

  /* ==================== SCREEN 3: MENU & DISH MANAGER ==================== */
  function MenuScreen({ token, categories, onNotify }) {
    const [menu, setMenu] = useState([]);
    const [form, setForm] = useState({
      name: "", category: categories[0] || "BBQ & Charcoal Grill", serving_size: "1 platter",
      price: "", discount_pct: "0", prep_mins: "20", dietary_tags: "Halal, Freshly Made",
      image_url: "", video_url: "", description: "",
      is_frozen_uncooked: false, is_catering_available: true, is_24_7: false,
    });
    const [saving, setSaving] = useState(false);

    const loadMenu = useCallback(async () => {
      try {
        const items = await apiFetch("/api/vendor/me/menu", token);
        setMenu(items);
      } catch (err) {
        onNotify(err.message, true);
      }
    }, [token, onNotify]);

    useEffect(() => { loadMenu(); }, [loadMenu]);

    const submitDish = async (e) => {
      e.preventDefault();
      setSaving(true);
      try {
        const created = await apiFetch("/api/vendor/me/menu", token, {
          method: "POST",
          body: JSON.stringify({
            ...form,
            price: Number(form.price),
            discount_pct: Number(form.discount_pct || 0),
            prep_mins: Number(form.prep_mins || 20),
            dietary_tags: form.dietary_tags.split(",").map((s) => s.trim()).filter(Boolean),
          }),
        });
        setForm((f) => ({ ...f, name: "", price: "", image_url: "", video_url: "", description: "" }));
        onNotify(`Published "${created.name}" (${created.image_source === "builtin_studio" ? "Studio Food Photo auto-assigned!" : "Custom photo used"})`);
        await loadMenu();
      } catch (err) {
        onNotify(err.message, true);
      } finally {
        setSaving(false);
      }
    };

    const toggleAvail = async (item) => {
      try {
        await apiFetch(`/api/vendor/me/menu/${item.item_id}`, token, {
          method: "PATCH",
          body: JSON.stringify({ available: !item.available }),
        });
        onNotify(item.available ? "Dish paused on storefront." : "Dish is LIVE on storefront.");
        await loadMenu();
      } catch (err) {
        onNotify(err.message, true);
      }
    };

    return h("div", { className: "grid-vendor-split" },
      h("div", { className: "card" },
        h("div", { className: "card-head" },
          h("div", null,
            h("h3", null, "➕ Publish New Dish"),
            h("p", { className: "muted" }, "Leave photo or video URL blank to auto-assign crisp Built-in Studio Food Photos & Videos.")
          )
        ),
        h("form", { className: "form-grid", onSubmit: submitDish },
          h("div", { className: "m-field-v7 full-span" },
            h("label", null, "Dish Name *"),
            h("div", { className: "m-input-box" }, h("input", { type: "text", required: true, placeholder: "e.g. Charcoal Malai Boti or Frozen Samosas (24 pcs)", value: form.name, onChange: (e) => setForm({ ...form, name: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7" },
            h("label", null, "Food Category"),
            h("div", { className: "m-input-box" },
              h("select", { value: form.category, onChange: (e) => setForm({ ...form, category: e.target.value }) },
                categories.map((c) => h("option", { key: c, value: c }, c))
              )
            )
          ),
          h("div", { className: "m-field-v7" },
            h("label", null, "Serving Size"),
            h("div", { className: "m-input-box" }, h("input", { type: "text", value: form.serving_size, onChange: (e) => setForm({ ...form, serving_size: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7" },
            h("label", null, "Price (CAD $) *"),
            h("div", { className: "m-input-box" }, h("input", { type: "number", step: "0.01", min: "1", required: true, placeholder: "18.99", value: form.price, onChange: (e) => setForm({ ...form, price: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7" },
            h("label", null, "Discount (%)"),
            h("div", { className: "m-input-box" }, h("input", { type: "number", min: "0", max: "50", value: form.discount_pct, onChange: (e) => setForm({ ...form, discount_pct: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7" },
            h("label", null, "Prep Mins"),
            h("div", { className: "m-input-box" }, h("input", { type: "number", min: "5", max: "180", required: true, value: form.prep_mins, onChange: (e) => setForm({ ...form, prep_mins: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7" },
            h("label", null, "Dietary Tags"),
            h("div", { className: "m-input-box" }, h("input", { type: "text", value: form.dietary_tags, onChange: (e) => setForm({ ...form, dietary_tags: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7 full-span" },
            h("label", null, "Photo URL (Optional — Built-in Studio Photo if blank)"),
            h("div", { className: "m-input-box" }, h("input", { type: "text", placeholder: "Leave blank for automatic studio photo", value: form.image_url, onChange: (e) => setForm({ ...form, image_url: e.target.value }) }))
          ),
          h("div", { className: "m-field-v7 full-span" },
            h("label", null, "Description"),
            h("div", { className: "m-input-box" }, h("input", { type: "text", placeholder: "Ingredients, spice level, heating tips...", value: form.description, onChange: (e) => setForm({ ...form, description: e.target.value }) }))
          ),
          h("div", { className: "full-span", style: { display: "flex", gap: "14px", flexWrap: "wrap" } },
            h("label", { className: "check-inline" }, h("input", { type: "checkbox", checked: form.is_frozen_uncooked, onChange: (e) => setForm({ ...form, is_frozen_uncooked: e.target.checked }) }), " ❄️ Frozen Uncooked"),
            h("label", { className: "check-inline" }, h("input", { type: "checkbox", checked: form.is_catering_available, onChange: (e) => setForm({ ...form, is_catering_available: e.target.checked }) }), " 🎉 Catering Ready"),
            h("label", { className: "check-inline" }, h("input", { type: "checkbox", checked: form.is_24_7, onChange: (e) => setForm({ ...form, is_24_7: e.target.checked }) }), " 🌙 24/7 Available")
          ),
          h("div", { className: "full-span" },
            h("button", { type: "submit", className: "m-btn-teal-grad", disabled: saving }, saving ? "Publishing..." : "➕ Publish Dish to Live Storefront")
          )
        )
      ),
      h("div", { className: "card" },
        h("div", { className: "card-head" },
          h("div", null, h("h3", null, `Published Dishes (${menu.length})`), h("p", { className: "muted" }, "Pause or enable dishes anytime."))
        ),
        h("div", { className: "table-wrap" },
          h("table", { className: "data-table" },
            h("thead", null, h("tr", null, h("th", null, "Dish"), h("th", null, "Category"), h("th", null, "Price"), h("th", null, "Prep"), h("th", null, "Status"), h("th", null, "Action"))),
            h("tbody", null,
              menu.length === 0
                ? h("tr", null, h("td", { colSpan: 6, className: "empty-box" }, "No dishes yet — publish your first dish on the left!"))
                : menu.map((m) =>
                    h("tr", { key: m.item_id },
                      h("td", null,
                        h("div", { style: { display: "flex", alignItems: "center", gap: "9px" } },
                          h("img", { src: m.image_url || FALLBACK_IMG, alt: m.name, style: { width: "42px", height: "42px", objectFit: "cover", borderRadius: "8px" } }),
                          h("div", null, h("strong", null, m.name), h("div", { className: "muted-xs" }, m.image_source === "builtin_studio" ? "✨ Studio Photo" : "📸 Custom Photo"))
                        )
                      ),
                      h("td", null, m.category),
                      h("td", { className: "mono" }, h("strong", null, fmt(m.effective_price))),
                      h("td", { className: "mono" }, `${m.prep_mins}m`),
                      h("td", null, h("span", { className: `badge ${m.available ? "badge-emerald" : "badge-rose"}` }, m.available ? "LIVE" : "PAUSED")),
                      h("td", null, h("button", { type: "button", className: "btn btn-outline btn-xs", onClick: () => toggleAvail(m) }, m.available ? "Pause" : "Enable"))
                    )
                  )
            )
          )
        )
      )
    );
  }

  /* ==================== SCREEN 4: CATERING PRE-BOOKINGS ==================== */
  function CateringScreen({ bookings, token, onNotify, onRefresh }) {
    const updateStatus = async (bookingNum, status) => {
      try {
        await apiFetch(`/api/vendor/me/catering/${bookingNum}`, token, {
          method: "PATCH",
          body: JSON.stringify({ status }),
        });
        onNotify(`Catering ${bookingNum} → ${status}`);
        onRefresh();
      } catch (err) {
        onNotify(err.message, true);
      }
    };

    return h("div", { className: "card" },
      h("div", { className: "card-head" },
        h("div", null,
          h("h2", null, `🎉 Catering & Frozen Bulk Pre-Bookings (${bookings.length})`),
          h("p", { className: "muted" }, "Confirm event dates, prepare trays, and track your net payout after platform cut.")
        )
      ),
      h("div", { className: "table-wrap" },
        h("table", { className: "data-table" },
          h("thead", null, h("tr", null, h("th", null, "Booking #"), h("th", null, "Event & Date"), h("th", null, "Guests & Style"), h("th", null, "Customer & Venue"), h("th", null, "Gross / Cut / Payout"), h("th", null, "Status"), h("th", null, "Action"))),
          h("tbody", null,
            bookings.length === 0
              ? h("tr", null, h("td", { colSpan: 7, className: "empty-box" }, "No catering pre-bookings for your kitchen yet."))
              : bookings.map((c) =>
                  h("tr", { key: c.booking_number },
                    h("td", { className: "mono" }, h("strong", null, c.booking_number)),
                    h("td", null, h("strong", null, c.event_type), h("div", { className: "muted-xs" }, `${c.event_date} · ${c.event_time}`)),
                    h("td", null, `${c.guest_count} guests`, h("div", { className: "muted-xs" }, c.service_style)),
                    h("td", null, c.customer_name, h("div", { className: "muted-xs" }, c.venue_address)),
                    h("td", { className: "mono" },
                      h("div", null, `Gross ${fmt(c.subtotal)}`),
                      h("div", { className: "muted-xs text-amber" }, `Cut -${fmt(c.platform_cut)}`),
                      h("strong", { className: "text-emerald" }, `Net ${fmt(c.vendor_payout)}`)
                    ),
                    h("td", null, h("span", { className: "badge badge-blue" }, c.status)),
                    h("td", null,
                      c.status === "PRE_BOOKED" && h("button", { type: "button", className: "btn btn-emerald btn-xs", onClick: () => updateStatus(c.booking_number, "CONFIRMED") }, "Confirm"),
                      c.status === "CONFIRMED" && h("button", { type: "button", className: "btn btn-primary btn-xs", onClick: () => updateStatus(c.booking_number, "DELIVERED") }, "Mark Delivered")
                    )
                  )
                )
          )
        )
      )
    );
  }

  /* ==================== SCREEN 5: REVIEWS, HOURS & PROFILE ==================== */
  function ReviewsProfileScreen({ vendor, token }) {
    const [data, setData] = useState({ reviews: [], learning_insights: [] });
    useEffect(() => {
      apiFetch("/api/vendor/me/reviews", token).then(setData).catch(() => {});
    }, [token]);

    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return h("div", { style: { display: "flex", flexDirection: "column", gap: "18px" } },
      h("div", { className: "card" },
        h("div", { className: "card-head" },
          h("div", null,
            h("h2", null, `🏪 ${vendor.name} — Kitchen Profile & Working Hours`),
            h("p", { className: "muted" }, `${vendor.business_type} · Owner: ${vendor.owner_name} (${vendor.owner_email}) · ${vendor.address}`)
          ),
          h("span", { className: "badge badge-emerald" }, `Agreed Commission: ${vendor.commission_pct}%`)
        ),
        h("div", { className: "hours-grid" },
          days.map((d) =>
            h("div", { key: d, className: "hours-cell" },
              h("strong", null, d),
              vendor.weekly_hours?.[d] || vendor.schedule_hours
            )
          )
        ),
        h("div", { className: "muted-xs", style: { marginTop: "10px" } }, `🏃 Customer Self-Pickup Instructions: ${vendor.pickup_instructions}`)
      ),
      h("div", { className: "grid-2" },
        h("div", { className: "card" },
          h("div", { className: "card-head" }, h("h3", null, `⭐ Customer Reviews (${data.reviews.length})`)),
          data.reviews.length === 0
            ? h("div", { className: "empty-box" }, "No customer reviews yet.")
            : h("div", { className: "timeline" },
                data.reviews.map((r, i) =>
                  h("div", { key: i, className: "timeline-item" },
                    h("strong", null, `★ ${r.rating} — ${r.customer_name}`),
                    h("div", { className: "muted", style: { marginTop: "3px" } }, `"${r.comment}"`)
                  )
                )
              )
        ),
        h("div", { className: "card" },
          h("div", { className: "card-head" }, h("h3", null, "🧠 Platform Continuous Learning Insights")),
          h("div", { className: "timeline" },
            (data.learning_insights || []).map((l, i) =>
              h("div", { key: i, className: "timeline-item" },
                h("strong", null, `${l.category} · ${l.source_vendor}`),
                h("div", { style: { marginTop: "3px" } }, l.lesson),
                h("div", { className: "muted-xs text-emerald", style: { marginTop: "3px" } }, l.impact)
              )
            )
          )
        )
      )
    );
  }

  /* ==================== MAIN AUTHENTICATED REACT APPSHELL ==================== */
  function VendorPortalApp() {
    const auth = useVendorAuth();
    const [screen, setScreen] = useState("live_orders");
    const [theme, setTheme] = useState(() => localStorage.getItem("ck_theme") || "white");
    const [paused, setPaused] = useState(false);
    const [soundOn, setSoundOn] = useState(true);
    const [navOpen, setNavOpen] = useState(false);
    const [busyOrderId, setBusyOrderId] = useState(null);
    const [billingTick, setBillingTick] = useState(0);
    const [categories, setCategories] = useState(["BBQ & Charcoal Grill", "Curry & Traditional", "Biryani & Rice"]);
    const [toastMsg, setToastMsg] = useState(null);

    useEffect(() => {
      document.documentElement.setAttribute("data-theme", theme);
      localStorage.setItem("ck_theme", theme);
    }, [theme]);

    useEffect(() => {
      apiFetch("/api/meta", "").then((m) => { if (m?.categories) setCategories(m.categories); }).catch(() => {});
    }, []);

    const notify = useCallback((msg, isError = false) => {
      setToastMsg({ msg, isError });
      setTimeout(() => setToastMsg((cur) => (cur?.msg === msg ? null : cur)), 4200);
    }, []);

    const isAuthed = Boolean(auth.vendor);
    const live = useVendorLiveFeed(auth.token, isAuthed, { intervalMs: 3000, paused, soundEnabled: soundOn });
    const billingHook = useVendorBilling(auth.token, isAuthed && (screen === "billing" || billingTick > 0), billingTick);

    const handleAdvanceOrder = async (orderNumber, nextStatus) => {
      setBusyOrderId(orderNumber);
      try {
        await apiFetch(`/api/vendor/me/orders/${encodeURIComponent(orderNumber)}/status`, auth.token, {
          method: "POST",
          body: JSON.stringify({ status: nextStatus, actor: auth.vendor.name }),
        });
        notify(`Order ${orderNumber} updated → ${nextStatus.replace(/_/g, " ")}!`);
        await live.refreshNow();
        setBillingTick((t) => t + 1);
      } catch (err) {
        notify(err.message, true);
      } finally {
        setBusyOrderId(null);
      }
    };

    if (auth.loading) {
      return h("div", { style: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" } },
        h("div", { className: "card", style: { textAlign: "center" } }, h("strong", null, "Verifying kitchen session..."))
      );
    }

    if (!auth.vendor) {
      return h(UnauthenticatedGate);
    }

    const v = live.feed?.vendor || auth.vendor;
    const counts = live.feed?.counts || {};

    return h("div", null,
      /* Top Partner AppShell Header */
      h("header", { className: "ck-appshell-header", role: "banner" },
        h("div", { className: "ck-header-bar" },
          h("div", { className: "ck-header-left" },
            h("button", { type: "button", className: "ck-burger-btn", onClick: () => setNavOpen(!navOpen), "aria-label": "Menu" }, "☰"),
            h("a", { href: "/vendor", className: "brand-link" },
              h("div", { className: "brand-mark" }, "👨‍🍳"),
              h("div", null,
                h("strong", null, v.name),
                h("span", null, `${v.business_type} · ${v.commission_pct}% Platform Cut · ${v.city}`)
              )
            )
          ),
          h("div", { className: "ck-header-right", style: { flexWrap: "wrap" } },
            /* Continuous React Hook Live Sync Status Pill */
            h("div", { className: `vp-live-pill ${paused ? "paused" : ""}`, title: "Continuous React Hook polling every 3s" },
              h("span", { className: "vp-pulse-dot" }),
              h("span", null, paused ? "SYNC PAUSED" : `LIVE HOOK · ${live.secondsAgo}s ago`)
            ),
            h("button", {
              type: "button",
              className: "btn btn-outline btn-xs",
              onClick: () => { setSoundOn(!soundOn); if (!soundOn) playKitchenChime(); },
              title: "Toggle audible chime on new orders",
            }, soundOn ? "🔔 Chime On" : "🔕 Muted"),
            h("button", {
              type: "button",
              className: "btn btn-outline btn-xs",
              onClick: () => setPaused(!paused),
            }, paused ? "▶ Resume" : "⏸ Pause"),
            h("div", { className: "m-segmented" },
              [["white", "☀️"], ["night", "🌙"], ["black", "⚫"]].map(([k, icon]) =>
                h("button", { key: k, type: "button", className: `seg-btn ${theme === k ? "active" : ""}`, onClick: () => setTheme(k) }, icon)
              )
            ),
            h("button", { type: "button", className: "btn btn-danger btn-xs", onClick: auth.signOut }, "Sign Out")
          )
        )
      ),

      h("div", { className: `ck-nav-backdrop ${navOpen ? "open" : ""}`, onClick: () => setNavOpen(false) }),

      /* Mantine AppShell Body: Left Navigation + Active Screen */
      h("div", { className: "ck-appshell-body" },
        h("aside", { className: `ck-left-nav ${navOpen ? "open" : ""}` },
          h("div", null,
            h("div", { className: "ck-nav-group-label" }, "Kitchen Operations"),
            h("div", { className: "ck-nav-list" },
              h("button", {
                type: "button",
                className: `ck-nav-item ${screen === "live_orders" ? "active" : ""}`,
                onClick: () => { setScreen("live_orders"); setNavOpen(false); },
              },
                h("span", { className: "ck-nav-left" }, h("span", null, "🔴"), h("span", null, "Live Orders & Prep")),
                h("span", { className: `badge ${(counts.active_total || 0) > 0 ? "badge-primary" : "badge-subtle"}` }, counts.active_total || 0)
              ),
              h("button", {
                type: "button",
                className: `ck-nav-item ${screen === "billing" ? "active" : ""}`,
                onClick: () => { setScreen("billing"); setBillingTick((t) => t + 1); setNavOpen(false); },
              },
                h("span", { className: "ck-nav-left" }, h("span", null, "💳"), h("span", null, "Billing & Payouts"))
              ),
              h("button", {
                type: "button",
                className: `ck-nav-item ${screen === "menu" ? "active" : ""}`,
                onClick: () => { setScreen("menu"); setNavOpen(false); },
              },
                h("span", { className: "ck-nav-left" }, h("span", null, "🍽️"), h("span", null, "Menu & Dishes")),
                h("span", { className: "badge badge-subtle" }, v.dish_count ?? 0)
              ),
              h("button", {
                type: "button",
                className: `ck-nav-item ${screen === "catering" ? "active" : ""}`,
                onClick: () => { setScreen("catering"); setNavOpen(false); },
              },
                h("span", { className: "ck-nav-left" }, h("span", null, "🎉"), h("span", null, "Catering Bookings")),
                h("span", { className: "badge badge-subtle" }, counts.pending_catering || 0)
              ),
              h("button", {
                type: "button",
                className: `ck-nav-item ${screen === "profile" ? "active" : ""}`,
                onClick: () => { setScreen("profile"); setNavOpen(false); },
              },
                h("span", { className: "ck-nav-left" }, h("span", null, "⭐"), h("span", null, "Reviews & Hours"))
              )
            )
          ),
          h("div", { style: { marginTop: "auto", display: "flex", flexDirection: "column", gap: "8px" } },
            h("div", { className: "m-inset-panel", style: { padding: "12px" } },
              h("strong", { style: { fontSize: "0.78rem", display: "block", marginBottom: "4px" } }, `Logged in: ${v.owner_name}`),
              h("div", { className: "muted-xs" }, v.owner_email),
              h("div", { className: "muted-xs", style: { marginTop: "4px" } }, `Status: `, h("strong", { className: "text-emerald" }, v.status), ` · ★ ${v.rating}`)
            ),
            h("a", { href: "/", target: "_blank", rel: "noopener", className: "btn btn-outline btn-xs", style: { textAlign: "center" } }, "🌐 View Customer Website ↗")
          )
        ),

        h("main", { className: "ck-main-canvas" },
          /* Real-time New Order Arrived Flash Alert Banner */
          live.newOrderAlert && h("div", { className: "vp-alert-banner" },
            h("div", null,
              h("strong", { style: { fontSize: "1rem", color: "var(--emerald)" } },
                `🔔 NEW ORDER ARRIVED (${live.newOrderAlert.at}) — ${live.newOrderAlert.latest.order_number}!`
              ),
              h("div", { className: "muted", style: { marginTop: "3px" } },
                `Hand off to: ${live.newOrderAlert.latest.handoff_recipient} · ${live.newOrderAlert.latest.my_items_count} item(s) · Your Net Payout: ${fmt(live.newOrderAlert.latest.my_split?.vendor_payout)}`
              )
            ),
            h("div", { style: { display: "flex", gap: "8px" } },
              screen !== "live_orders" && h("button", { type: "button", className: "btn btn-emerald btn-sm", onClick: () => { setScreen("live_orders"); live.dismissAlert(); } }, "View Order Now →"),
              h("button", { type: "button", className: "btn btn-outline btn-xs", onClick: live.dismissAlert }, "Dismiss")
            )
          ),

          live.error && h("div", { className: "vp-note-alert", style: { marginBottom: "14px" } }, `Sync notice: ${live.error}`),

          screen === "live_orders" && h(LiveOrdersScreen, {
            feed: live.feed,
            onAdvanceOrder: handleAdvanceOrder,
            busyOrderId,
            onJumpBilling: () => { setScreen("billing"); setBillingTick((t) => t + 1); },
          }),

          screen === "billing" && h(BillingScreen, {
            billing: billingHook.billing,
            loading: billingHook.loading,
            token: auth.token,
            onRefresh: () => setBillingTick((t) => t + 1),
          }),

          screen === "menu" && h(MenuScreen, {
            token: auth.token,
            categories,
            onNotify: notify,
          }),

          screen === "catering" && h(CateringScreen, {
            bookings: live.feed?.catering_bookings || [],
            token: auth.token,
            onNotify: notify,
            onRefresh: live.refreshNow,
          }),

          screen === "profile" && h(ReviewsProfileScreen, {
            vendor: v,
            token: auth.token,
          })
        )
      ),

      toastMsg && h("div", { className: "toast", style: { borderColor: toastMsg.isError ? "var(--rose)" : "var(--emerald)" } }, toastMsg.msg)
    );
  }

  const rootEl = document.getElementById("vendorReactRoot");
  if (rootEl) {
    ReactDOM.createRoot(rootEl).render(h(VendorPortalApp));
  }
})();
