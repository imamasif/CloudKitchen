/* CloudKitchen Partner Studio — Dedicated Vendor Login & Onboarding Controller (/vendor/login) */

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("ck_theme", theme);
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.themeChoice === theme));
}

function showError(msg) {
  const box = $("authErrorBox");
  if (!msg) {
    box.classList.add("hidden");
    box.textContent = "";
    return;
  }
  box.textContent = msg;
  box.classList.remove("hidden");
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const txt = await res.text();
  const data = txt ? JSON.parse(txt) : null;
  if (!res.ok) throw new Error(data?.detail || `Request failed (${res.status})`);
  return data;
}

async function performLogin(email, password) {
  showError("");
  const btn = $("btnSignIn");
  btn.disabled = true;
  try {
    const sess = await api("/api/vendor/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem("ck_vendor_token", sess.token);
    localStorage.setItem("ck_vendor_name", sess.vendor.name);
    window.location.href = "/vendor";
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
  }
}

async function bootLogin() {
  try {
    const [meta, demos] = await Promise.all([
      api("/api/meta"),
      api("/api/vendor/auth/demo-accounts"),
    ]);

    $("regType").innerHTML = meta.business_types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
    $("regRegion").innerHTML = Object.entries(meta.regions).map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`).join("");

    $("demoKitchensGrid").innerHTML = demos
      .map(
        (d) => `
        <button type="button" class="vp-demo-chip" data-demo-email="${esc(d.owner_email)}">
          <strong>👨‍🍳 ${esc(d.name)}</strong>
          <span>${esc(d.owner_email)}</span>
          <span style="color:var(--primary);font-weight:600;">${esc(d.city)} · ${d.commission_pct}% cut</span>
        </button>`
      )
      .join("");

    $("demoKitchensGrid").querySelectorAll(".vp-demo-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const email = chip.dataset.demoEmail;
        $("loginEmail").value = email;
        $("loginPassword").value = "Kitchen@123";
        performLogin(email, "Kitchen@123");
      });
    });

    // Check if already logged in
    const existingToken = localStorage.getItem("ck_vendor_token");
    try {
      const me = await api("/api/vendor/auth/me", {
        headers: existingToken ? { Authorization: `Bearer ${existingToken}` } : {},
      });
      if (me?.vendor) {
        $("alreadySignedInText").textContent = `Already signed in as ${me.vendor.name}`;
        $("alreadySignedInBox").classList.remove("hidden");
      }
    } catch {
      // Not signed in — normal
    }
  } catch (err) {
    showError(err.message);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setTheme(localStorage.getItem("ck_theme") || "white");
  document.querySelectorAll(".seg-btn").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeChoice)));

  document.querySelectorAll("#authModeSwitch button").forEach((btn) => {
    btn.addEventListener("click", () => {
      showError("");
      document.querySelectorAll("#authModeSwitch button").forEach((b) => b.classList.toggle("active", b === btn));
      const isReg = btn.dataset.mode === "register";
      $("panelLogin").classList.toggle("hidden", isReg);
      $("panelRegister").classList.toggle("hidden", !isReg);
    });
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

  $("vendorLoginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    performLogin($("loginEmail").value.trim(), $("loginPassword").value);
  });

  $("vendorRegisterForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const btn = $("btnRegisterGo");
    btn.disabled = true;
    try {
      const sess = await api("/api/vendor/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: $("regName").value.trim(),
          business_type: $("regType").value,
          owner_name: $("regOwner").value.trim(),
          owner_email: $("regEmail").value.trim(),
          password: $("regPassword").value,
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
          is_24_7: $("reg247").checked,
          supports_catering: $("regCatering").checked,
          supports_frozen_bulk: $("regFrozen").checked,
        }),
      });
      localStorage.setItem("ck_vendor_token", sess.token);
      localStorage.setItem("ck_vendor_name", sess.vendor.name);
      window.location.href = "/vendor";
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  bootLogin();
});
