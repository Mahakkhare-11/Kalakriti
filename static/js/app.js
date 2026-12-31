/* KalaKriti v2.0 — Core Store, Hash Router, Auth, Cart Drawer, Home & Shared Components */

window.KK = {
  state: {
    user: null,
    meta: null,
    wishlistIds: new Set(),
    cart: { items: [], subtotal: 0, handling_fee: 0, total: 0, count: 0 },
    unreadNotifications: 0,
    route: { page: "home", param: "" },
    shop: { category: "All", q: "", sort: "featured", minPrice: "", maxPrice: "", inStock: false, featured: false },
    checkoutCoupon: null, // { code, description, discount_amount }
    calcPrice: 1000,
    calcPremium: false,
  },

  STATUS_LABELS: {
    ordered: { text: "Order Placed · Seller Alerted", cls: "tag-info" },
    sent_to_center: { text: "At Collection Centre (QC Queue)", cls: "tag-pending" },
    qc_passed: { text: "QC & Packaging Passed", cls: "tag-approved" },
    qc_failed: { text: "QC Issue — Returned to Artisan", cls: "tag-danger" },
    out_for_delivery: { text: "KalaKriti Delivering", cls: "tag-info" },
    delivered: { text: "Delivered to Customer", cls: "tag-approved" },
    payout_released: { text: "Completed · Seller Paid", cls: "tag-success" },
    cancelled: { text: "Cancelled", cls: "tag-danger" },
    return_requested: { text: "Return / Issue Requested", cls: "tag-pending" },
    return_resolved: { text: "Return / Issue Resolved", cls: "tag-success" },
  },

  SHORT_STEPS: [
    "Seller Reg.", "Uploaded", "Verified", "Ordered", "Alerted",
    "To Centre", "QC Check", "Delivering", "Received", "Paid",
  ],

  PRESET_IMAGES: [
    { label: "Madhubani", url: "/static/images/madhubani_tree.jpg" },
    { label: "Terracotta", url: "/static/images/terracotta_lamp.jpg" },
    { label: "Dhokra Brass", url: "/static/images/dhokra_figurine.jpg" },
    { label: "Banarasi Silk", url: "/static/images/banarasi_dupatta.jpg" },
    { label: "Blue Pottery", url: "/static/images/blue_pottery_vase.jpg" },
    { label: "Rosewood", url: "/static/images/rosewood_elephant.jpg" },
    { label: "Warli Art", url: "/static/images/warli_frame.jpg" },
    { label: "Jute Tote", url: "/static/images/jute_tote.jpg" },
    { label: "Gond Art", url: "/static/images/gond_peacock.jpg" },
  ],

  esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  inr(amount) {
    return "₹" + Number(amount || 0).toLocaleString("en-IN");
  },

  discountPct(price, mrp) {
    if (!mrp || mrp <= price) return 0;
    return Math.round(((mrp - price) / mrp) * 100);
  },

  formatDate(ts) {
    if (!ts) return "";
    return String(ts).slice(0, 16).replace("T", " ");
  },

  async api(path, options = {}) {
    const cfg = {
      method: options.method || "GET",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      credentials: "same-origin",
    };
    if (options.body !== undefined) cfg.body = JSON.stringify(options.body);
    const res = await fetch(path, cfg);
    let data = {};
    try { data = await res.json(); } catch (_) { data = {}; }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  },

  toast(message, type = "info") {
    const stack = document.getElementById("toast-stack");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 3400);
  },

  openModal(html, wide = false) {
    const backdrop = document.getElementById("modal-backdrop");
    const dialog = document.getElementById("modal-dialog");
    dialog.classList.toggle("wide", wide);
    document.getElementById("modal-content").innerHTML = html;
    backdrop.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  },

  closeModal() {
    document.getElementById("modal-backdrop").classList.add("hidden");
    document.getElementById("modal-content").innerHTML = "";
    document.body.style.overflow = "";
  },

  statusBadge(status) {
    const info = this.STATUS_LABELS[status] || { text: status, cls: "tag-sand" };
    return `<span class="tag ${info.cls}">${this.esc(info.text)}</span>`;
  },

  renderMiniTracker(item) {
    if (item.status === "cancelled") {
      return `<div class="alert-banner warn" style="margin:10px 0 0;padding:9px 12px;font-size:0.84rem;"><span><strong>Order Cancelled:</strong> ${this.esc(item.cancel_reason || "Cancelled before dispatch.")} Stock was restored.</span></div>`;
    }
    const current = item.step_number || 5;
    const isIssue = item.status === "qc_failed";
    const isAllDone = item.status === "payout_released" || item.status === "return_resolved";
    return `
      <div class="mini-tracker" aria-label="10-step order workflow">
        ${this.SHORT_STEPS.map((label, idx) => {
          const num = idx + 1;
          let cls = "";
          if (isAllDone || num < current) cls = "done";
          else if (num === current) cls = isIssue ? "issue" : "current";
          return `
            <div class="mini-step ${cls}" title="Step ${num}: ${this.esc(label)}">
              <div class="mini-dot">${cls === "done" ? "✓" : isIssue && num === current ? "!" : num}</div>
              <span>${this.esc(label)}</span>
            </div>
          `;
        }).join("")}
      </div>
    `;
  },

  renderProductCard(p) {
    const saved = this.state.wishlistIds.has(p.id) || p.in_wishlist;
    const off = this.discountPct(p.price, p.mrp);
    return `
      <article class="product-card">
        <div class="product-media">
          <a href="#/product/${p.id}" style="display:block;width:100%;height:100%;">
            <img src="${this.esc(p.image_url)}" alt="${this.esc(p.title)}" loading="lazy" />
          </a>
          <div class="media-badges">
            ${p.featured ? `<span class="tag tag-featured">★ Featured</span>` : `<span></span>`}
            <span class="tag tag-qc">✓ QC Hub</span>
          </div>
          <button class="wish-btn ${saved ? "saved" : ""}" data-wish-toggle="${p.id}" title="${saved ? "Remove from Wishlist" : "Save to Wishlist"}">
            ${saved ? "♥" : "♡"}
          </button>
        </div>
        <div class="product-body">
          <div class="product-meta">
            <span>${this.esc(p.category)}</span>
            ${p.review_count > 0 ? `<span>★ ${p.avg_rating} (${p.review_count})</span>` : `<span>${this.esc((p.origin || "").split(",")[0])}</span>`}
          </div>
          <a class="product-title" href="#/product/${p.id}">${this.esc(p.title)}</a>
          <div class="product-seller">
            by ${this.esc(p.studio_name || "")}
            ${p.seller_premium ? `<span class="tag tag-premium" style="margin-left:4px;padding:1px 6px;">Pro</span>` : ""}
          </div>
          <div class="product-foot">
            <div class="price-wrap">
              <span class="price">${this.inr(p.price)}</span>
              ${off > 0 ? `<span class="mrp">${this.inr(p.mrp)}</span><span class="off-badge">${off}% off</span>` : ""}
            </div>
            ${p.stock > 0
              ? `<button class="btn btn-primary btn-xs" data-add-cart="${p.id}">Add</button>`
              : `<span class="tag tag-danger">Sold out</span>`
            }
          </div>
        </div>
      </article>
    `;
  },

  bindProductCardActions(container) {
    container.querySelectorAll("[data-add-cart]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.addToCart(Number(btn.dataset.addCart), 1);
      });
    });
    container.querySelectorAll("[data-wish-toggle]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await this.toggleWishlist(Number(btn.dataset.wishToggle), btn);
      });
    });
  },

  async toggleWishlist(productId, btnEl) {
    if (!this.state.user) {
      this.toast("Sign in to save crafts to your wishlist.", "info");
      this.showAuthModal("login");
      return;
    }
    try {
      const res = await this.api("/api/wishlist/toggle", { method: "POST", body: { product_id: productId } });
      if (res.saved) this.state.wishlistIds.add(productId);
      else this.state.wishlistIds.delete(productId);
      if (btnEl) {
        btnEl.classList.toggle("saved", res.saved);
        btnEl.textContent = res.saved ? "♥" : "♡";
      }
      this.updateNavbar();
      this.toast(res.saved ? "Saved to your wishlist!" : "Removed from wishlist.", res.saved ? "success" : "info");
    } catch (err) {
      this.toast(err.message, "error");
    }
  },

  /* ---------- ROUTER ---------- */
  parseHash() {
    const raw = (location.hash || "#/").replace(/^#\/?/, "");
    const [head, rest] = raw.split("?", 1)[0].split("/");
    const page = head || "home";
    return { page, param: rest ? decodeURIComponent(rest) : "" };
  },

  go(hashPath) {
    const target = hashPath.startsWith("#") ? hashPath : `#/${hashPath.replace(/^\/+/, "")}`;
    if (location.hash === target) this.handleRoute();
    else location.hash = target;
  },

  async handleRoute() {
    this.state.route = this.parseHash();
    document.getElementById("nav-links")?.classList.remove("open");
    document.getElementById("notif-popover")?.classList.add("hidden");
    document.getElementById("account-menu")?.classList.add("hidden");
    this.updateNavbar();
    window.scrollTo({ top: 0 });
    await this.render();
  },

  async refreshSession() {
    const data = await this.api("/api/auth/me");
    this.state.user = data.user;
    this.state.unreadNotifications = data.unread_notifications || 0;
    this.state.wishlistIds = new Set(data.wishlist_ids || []);
    this.updateNavbar(data.cart_count || 0);
  },

  updateNavbar(cartCount = this.state.cart.count) {
    const u = this.state.user;
    const isCust = u && u.role === "customer";
    document.getElementById("nav-orders").classList.toggle("hidden", !isCust);
    document.getElementById("nav-wishlist").classList.toggle("hidden", !isCust);
    document.getElementById("nav-seller").classList.toggle("hidden", !u || u.role !== "seller");
    document.getElementById("nav-admin").classList.toggle("hidden", !u || u.role !== "admin");
    document.getElementById("notif-toggle").classList.toggle("hidden", !u);
    document.getElementById("cart-toggle").classList.toggle("hidden", u && u.role !== "customer");

    const cartBadge = document.getElementById("cart-badge");
    cartBadge.textContent = cartCount;
    cartBadge.classList.toggle("hidden", !cartCount);

    const wishBadge = document.getElementById("wish-badge");
    wishBadge.textContent = this.state.wishlistIds.size;
    wishBadge.classList.toggle("hidden", !this.state.wishlistIds.size);

    const notifBadge = document.getElementById("notif-badge");
    notifBadge.textContent = this.state.unreadNotifications;
    notifBadge.classList.toggle("hidden", !this.state.unreadNotifications);

    const authSlot = document.getElementById("auth-slot");
    if (!u) {
      authSlot.innerHTML = `<button class="btn btn-primary btn-sm" id="open-login-btn">Sign In</button>`;
      document.getElementById("open-login-btn").addEventListener("click", () => this.showAuthModal("login"));
    } else {
      const initial = (u.name || "U").trim()[0].toUpperCase();
      authSlot.innerHTML = `
        <div class="account-wrap">
          <button class="user-pill" id="account-toggle" style="cursor:pointer;">
            <span class="user-avatar">${this.esc(initial)}</span>
            <span class="user-pill-info">
              <strong>${this.esc(u.name.split(" ")[0])}</strong>
              <small>${this.esc(u.role)}${u.premium_member ? " ★" : ""}</small>
            </span>
          </button>
          <div class="account-menu hidden" id="account-menu">
            <a href="#/profile">Profile &amp; Settings</a>
            ${isCust ? `<a href="#/orders">My Orders</a><a href="#/wishlist">Wishlist (${this.state.wishlistIds.size})</a>` : ""}
            ${u.role === "seller" ? `<a href="#/seller/overview">Seller Studio</a>` : ""}
            ${u.role === "admin" ? `<a href="#/admin/overview">Admin Hub</a>` : ""}
            <a href="#/contact">Help &amp; Support</a>
            <div class="divider"></div>
            <button id="menu-logout-btn" style="color:var(--danger);">Sign Out</button>
          </div>
        </div>
      `;
      document.getElementById("account-toggle").addEventListener("click", (e) => {
        e.stopPropagation();
        document.getElementById("account-menu").classList.toggle("hidden");
      });
      document.getElementById("menu-logout-btn").addEventListener("click", () => this.logout());
    }

    const activeRoute = this.state.route.page;
    document.querySelectorAll(".nav-btn[data-route]").forEach((el) => {
      el.classList.toggle("active", el.dataset.route === activeRoute);
    });
  },

  async render() {
    const app = document.getElementById("app");
    const { page, param } = this.state.route;
    try {
      if (page === "home") await this.renderHome(app);
      else if (page === "shop") await window.KKPages.renderShop(app);
      else if (page === "product") await window.KKPages.renderProductDetail(app, param);
      else if (page === "artisans") await this.renderArtisans(app);
      else if (page === "artisan") await window.KKPages.renderArtisanDetail(app, param);
      else if (page === "how-it-works") this.renderHowItWorks(app);
      else if (page === "contact") window.KKPages.renderContact(app);
      else if (page === "wishlist") await window.KKPages.renderWishlist(app);
      else if (page === "checkout") await window.KKPages.renderCheckout(app);
      else if (page === "orders") await window.KKPages.renderOrders(app);
      else if (page === "invoice") await window.KKPages.renderInvoice(app, param);
      else if (page === "profile") await window.KKPages.renderProfile(app);
      else if (page === "seller") await window.KKDash.renderSeller(app, param || "overview");
      else if (page === "admin") await window.KKDash.renderAdmin(app, param || "overview");
      else await this.renderHome(app);
    } catch (err) {
      app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Unable to load page</h3><p>${this.esc(err.message)}</p><a class="btn btn-primary btn-sm" href="#/" style="margin-top:14px;">Back to Home</a></div></div>`;
    }
  },

  /* ---------- HOME ---------- */
  async renderHome(app) {
    const [stats, featuredData, newData] = await Promise.all([
      this.api("/api/stats"),
      this.api("/api/products?featured=1"),
      this.api("/api/products?sort=newest"),
    ]);
    const featured = featuredData.products || [];
    const newest = (newData.products || []).slice(0, 8);
    const categories = this.state.meta?.categories || [];

    app.innerHTML = `
      <section class="hero">
        <img class="hero-bg" src="/static/images/hero_banner.jpg" alt="Artisan table with Indian handicrafts" />
        <div class="hero-scrim"></div>
        <div class="container hero-inner">
          <span class="hero-kicker">Collection-Centre Quality Verified</span>
          <h1>Authentic Indian Craft, <span>Checked Before</span> It Reaches You.</h1>
          <p>
            KalaKriti connects local Indian artisans directly with buyers nationwide.
            Every handmade piece passes a 4-point quality and protective packaging inspection
            at our Bhopal collection hub before final delivery.
          </p>
          <div class="hero-cta">
            <a class="btn btn-primary" href="#/shop">Shop All Crafts</a>
            <a class="btn btn-outline" href="#/how-it-works">10-Step Workflow</a>
            ${!this.state.user ? `<button class="btn btn-dark" id="hero-sell-btn">Sell as Artisan</button>` : ""}
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><strong>${stats.verified_artisans}+</strong><span>Verified Artisans</span></div>
            <div class="hero-stat"><strong>${stats.verified_products}</strong><span>Approved Handcrafts</span></div>
            <div class="hero-stat"><strong>100%</strong><span>Hub QC Inspected</span></div>
            <div class="hero-stat"><strong>${stats.qc_checked_orders}</strong><span>Orders Passed QC</span></div>
          </div>
        </div>
      </section>

      <section class="section-tight">
        <div class="container">
          <div class="section-head">
            <div>
              <h2>Explore by Craft Category</h2>
              <p>Traditional heritage crafts curated directly from regional artisan clusters.</p>
            </div>
            <a class="link-btn" href="#/shop">View full catalog →</a>
          </div>
          <div class="category-pills" style="margin-bottom:32px;">
            ${categories.map((c) => `
              <button class="pill" data-home-cat="${this.esc(c)}" style="padding:10px 20px;font-size:0.93rem;">${this.esc(c)}</button>
            `).join("")}
          </div>

          ${featured.length ? `
            <div class="section-head">
              <div>
                <h2>Featured Artisan Spotlights</h2>
                <p>Promoted authentic pieces handpicked from verified studios.</p>
              </div>
              <a class="btn btn-outline btn-sm" href="#/shop">Browse All (${stats.verified_products})</a>
            </div>
            <div class="product-grid" style="margin-bottom:44px;">
              ${featured.map((p) => this.renderProductCard(p)).join("")}
            </div>
          ` : ""}

          <div class="section-head">
            <div>
              <h2>Fresh From the Studio</h2>
              <p>Every item includes free Bhopal Hub QC inspection &amp; protective packaging.</p>
            </div>
            <a class="btn btn-outline btn-sm" href="#/shop">Filter &amp; Search →</a>
          </div>
          ${newest.length === 0 ? `
            <div class="panel empty-state">
              <h3>Welcome to KalaKriti — Fresh Marketplace</h3>
              <p>No crafts have been listed yet. Register an Artisan Studio, set up the Admin account to verify listings, and your handmade products will appear right here!</p>
              <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px;">
                <button class="btn btn-primary btn-sm" id="empty-register-seller">Register Artisan Studio</button>
                ${this.state.meta?.needs_admin_setup ? `<button class="btn btn-dark btn-sm" id="empty-setup-admin">First-Time Admin Setup</button>` : ""}
              </div>
            </div>
          ` : `
            <div class="product-grid">
              ${newest.map((p) => this.renderProductCard(p)).join("")}
            </div>
          `}
        </div>
      </section>

      <section class="section" style="background:var(--bg-soft);border-top:1px solid var(--border);border-bottom:1px solid var(--border);">
        <div class="container">
          <div class="role-grid" style="margin-bottom:28px;">
            <div class="sand-card">
              <h3>Admin · Central Hub</h3>
              <p>Verifies sellers and products, inspects every order at the collection centre, manages coupons, and releases payouts.</p>
            </div>
            <div class="sand-card">
              <h3>Seller / Artisan</h3>
              <p>Uploads and edits traditional handmade crafts, receives order alerts, ships to Bhopal Hub, and tracks net earnings.</p>
            </div>
            <div class="sand-card">
              <h3>Customer</h3>
              <p>Shops with wishlist, coupons &amp; saved addresses, downloads GST invoices, and tracks all 10 delivery steps live.</p>
            </div>
          </div>
          <div style="text-align:center;">
            <a class="btn btn-primary btn-sm" href="#/how-it-works">Try Live Business Model Calculator →</a>
          </div>
        </div>
      </section>
    `;

    this.bindProductCardActions(app);
    document.getElementById("hero-sell-btn")?.addEventListener("click", () => this.showAuthModal("register", "seller"));
    document.getElementById("empty-register-seller")?.addEventListener("click", () => this.showAuthModal("register", "seller"));
    document.getElementById("empty-setup-admin")?.addEventListener("click", () => this.showAuthModal("setup-admin"));
    app.querySelectorAll("[data-home-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.state.shop.category = btn.dataset.homeCat;
        this.go("shop");
      });
    });
  },

  /* ---------- HOW IT WORKS & BUSINESS MODEL ---------- */
  renderHowItWorks(app) {
    const steps = this.state.meta?.workflow_steps || [];
    const desc = {
      1: "Local artisan creates a Seller account with studio details.",
      2: "Artisan uploads handcrafted product photos, specs, and price.",
      3: "Admin verifies both the artisan profile and each listing.",
      4: "Customer browses verified crafts and places an order.",
      5: "Artisan receives an instant order alert inside Seller Studio.",
      6: "Seller sends the product to the KalaKriti Collection Centre.",
      7: "Hub inspects authenticity, finish, and protective packaging.",
      8: "KalaKriti ships the QC-sealed parcel to the customer.",
      9: "Customer receives authentic handmade craft with QC seal card.",
      10: "Seller receives net payout after transparent commission deduction.",
    };
    app.innerHTML = `
      <div class="container section">
        <div class="section-head">
          <div>
            <h2>Proposed System: 10-Step Order Workflow</h2>
            <p>Every KalaKriti order follows this transparent lifecycle from artisan to customer.</p>
          </div>
        </div>
        <div class="workflow-grid" style="margin-bottom:46px;">
          ${steps.map((s) => `
            <div class="wf-step ${[6, 7, 8].includes(s.step) ? "highlight" : ""}">
              <span class="wf-step-num">${s.step}</span>
              <strong>${this.esc(s.label)}</strong>
              <small>${this.esc(desc[s.step] || "")}</small>
            </div>
          `).join("")}
        </div>

        <div class="section-head">
          <div>
            <h2>Business Model &amp; Revenue Calculator</h2>
            <p>Four revenue streams keeping quality high and artisan commissions fair.</p>
          </div>
        </div>
        <div class="bm-layout">
          <div class="bm-cards">
            <div class="sand-card"><h3>Commission</h3><p><strong>10%</strong> on every successful sale (<strong>7%</strong> for Premium Member artisans).</p></div>
            <div class="sand-card"><h3>Order Handling Charges</h3><p>Flat <strong>₹49</strong> per order covering collection hub intake, QC inspection, and packaging.</p></div>
            <div class="sand-card"><h3>Featured Promotions</h3><p>Spotlighting approved listings at the top of the marketplace for <strong>₹199</strong>.</p></div>
            <div class="sand-card"><h3>Premium Membership</h3><p><strong>₹499 / month</strong> gives 7% commission, free Featured promotions &amp; priority QC.</p></div>
          </div>
          <div class="dark-calc-card">
            <div>
              <h3>Live Payout Example</h3>
              <div class="calc-row"><span>Product price</span><strong id="calc-price-out">${this.inr(this.state.calcPrice)}</strong></div>
              <div class="calc-row"><span id="calc-comm-label">Commission</span><strong id="calc-comm-out"></strong></div>
              <div class="calc-row"><span>Seller receives</span><strong class="accent" id="calc-payout-out"></strong></div>
            </div>
            <div class="calc-slider-wrap">
              <label><span>Adjust product price</span><span id="calc-slider-val">${this.inr(this.state.calcPrice)}</span></label>
              <input type="range" id="calc-slider" min="500" max="10000" step="100" value="${this.state.calcPrice}" />
              <label style="margin-top:10px;justify-content:flex-start;gap:8px;cursor:pointer;">
                <input type="checkbox" id="calc-premium" ${this.state.calcPremium ? "checked" : ""} />
                <span>Apply Premium Artisan rate (7%)</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    `;
    const update = () => {
      const price = Number(document.getElementById("calc-slider").value);
      const isPrem = document.getElementById("calc-premium").checked;
      this.state.calcPrice = price;
      this.state.calcPremium = isPrem;
      const comm = Math.round(price * (isPrem ? 0.07 : 0.10));
      document.getElementById("calc-price-out").textContent = this.inr(price);
      document.getElementById("calc-slider-val").textContent = this.inr(price);
      document.getElementById("calc-comm-label").textContent = `Commission (${isPrem ? "7% Premium" : "10% Standard"})`;
      document.getElementById("calc-comm-out").textContent = this.inr(comm);
      document.getElementById("calc-payout-out").textContent = this.inr(price - comm);
    };
    update();
    document.getElementById("calc-slider").addEventListener("input", update);
    document.getElementById("calc-premium").addEventListener("change", update);
  },

  /* ---------- ARTISANS DIRECTORY ---------- */
  async renderArtisans(app) {
    const data = await this.api("/api/artisans");
    app.innerHTML = `
      <div class="container section">
        <div class="section-head">
          <div>
            <h2>Verified Indian Artisans</h2>
            <p>Every studio is verified by KalaKriti Admin before their creations go live.</p>
          </div>
          ${!this.state.user ? `<button class="btn btn-primary btn-sm" id="join-artisan-btn">Register Your Studio</button>` : ""}
        </div>
        ${data.artisans.length === 0 ? `
          <div class="panel empty-state">
            <h3>No verified artisans yet</h3>
            <p>Once artisan studios register and are approved by Admin, they will be showcased here.</p>
          </div>
        ` : `
        <div class="artisan-grid">
          ${data.artisans.map((a) => `
            <div class="artisan-card">
              <div class="artisan-top">
                <div class="artisan-identity">
                  <div class="artisan-avatar">${this.esc(a.name[0])}</div>
                  <div>
                    <h3>${this.esc(a.studio_name)}</h3>
                    <small>${this.esc(a.name)} · ${this.esc(a.city)}</small>
                  </div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <span class="tag tag-approved">✓ Verified</span>
                  ${a.premium_member ? `<span class="tag tag-premium">★ Pro</span>` : ""}
                </div>
              </div>
              <p style="font-size:0.86rem;font-weight:600;color:var(--terracotta);">${this.esc(a.craft_specialty)}</p>
              <p style="font-size:0.9rem;color:var(--ink-soft);">${this.esc(a.bio)}</p>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
                <span class="tag tag-sand">${a.product_count} live crafts</span>
                <a class="btn btn-outline btn-xs" href="#/artisan/${a.id}">Visit Studio →</a>
              </div>
            </div>
          `).join("")}
        </div>
        `}
      </div>
    `;
    document.getElementById("join-artisan-btn")?.addEventListener("click", () => this.showAuthModal("register", "seller"));
  },

  /* ---------- AUTH MODAL ---------- */
  showAuthModal(mode = "login", defaultRole = "customer") {
    const needsAdmin = !!this.state.meta?.needs_admin_setup;
    this.openModal(`
      <h2 style="margin-bottom:6px;">${
        mode === "setup-admin"
          ? "First-Time Admin Setup"
          : mode === "login"
          ? "Sign in to KalaKriti"
          : "Create your KalaKriti account"
      }</h2>
      <p style="font-size:0.9rem;color:var(--ink-soft);margin-bottom:16px;">${
        mode === "setup-admin"
          ? "Create the initial Administrator account to manage verifications, Collection Centre QC, coupons, and orders. This setup closes permanently once created."
          : mode === "login"
          ? "Sign in as Customer, Artisan/Seller, or Admin."
          : "Join as a buyer or register your artisan craft studio."
      }</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:18px;">
        <button class="pill ${mode === "login" ? "active" : ""}" id="tab-login">Sign In</button>
        <button class="pill ${mode === "register" ? "active" : ""}" id="tab-register">Register</button>
        ${needsAdmin ? `<button class="pill ${mode === "setup-admin" ? "active" : ""}" id="tab-setup-admin">Admin Setup</button>` : ""}
      </div>
      ${mode === "setup-admin" ? `
        <form id="setup-admin-form">
          <div class="form-grid">
            <div class="form-group"><label>Admin Name</label><input class="input" name="name" required placeholder="Your full name" /></div>
            <div class="form-group"><label>Admin Email</label><input class="input" name="email" type="email" required placeholder="admin@yourdomain.com" /></div>
            <div class="form-group"><label>Password (6+ chars)</label><input class="input" name="password" type="password" minlength="6" required /></div>
            <div class="form-group"><label>City</label><input class="input" name="city" value="Bhopal, M.P." required /></div>
          </div>
          <div class="form-group"><label>Phone (optional)</label><input class="input" name="phone" placeholder="+91 ..." /></div>
          <button class="btn btn-dark" style="width:100%;" type="submit">Create Admin Account</button>
        </form>
      ` : mode === "login" ? `
        <form id="login-form">
          <div class="form-group"><label>Email</label><input class="input" name="email" type="email" required placeholder="Enter your email" /></div>
          <div class="form-group"><label>Password</label><input class="input" name="password" type="password" required placeholder="Enter your password" /></div>
          <button class="btn btn-primary" style="width:100%;" type="submit">Sign In</button>
        </form>
        ${needsAdmin ? `
          <div class="alert-banner info" style="margin-top:16px;margin-bottom:0;">
            <span><strong>New website detected!</strong> No Admin account exists yet. Click <strong>Admin Setup</strong> above to create your first Admin login.</span>
          </div>
        ` : ""}
      ` : `
        <form id="register-form">
          <div class="form-group"><label>Account Type</label>
            <select class="select" name="role" id="reg-role">
              <option value="customer" ${defaultRole === "customer" ? "selected" : ""}>Customer — Buy handmade crafts</option>
              <option value="seller" ${defaultRole === "seller" ? "selected" : ""}>Seller / Artisan — Sell crafts on KalaKriti</option>
            </select>
          </div>
          <div class="form-grid">
            <div class="form-group"><label>Full Name</label><input class="input" name="name" required /></div>
            <div class="form-group"><label>Email</label><input class="input" name="email" type="email" required /></div>
            <div class="form-group"><label>Password (6+ chars)</label><input class="input" name="password" type="password" minlength="6" required /></div>
            <div class="form-group"><label>City</label><input class="input" name="city" required /></div>
          </div>
          <div id="seller-extra" class="${defaultRole === "seller" ? "" : "hidden"}">
            <div class="form-grid">
              <div class="form-group"><label>Studio Name</label><input class="input" name="studio_name" /></div>
              <div class="form-group"><label>Craft Specialty</label><input class="input" name="craft_specialty" /></div>
            </div>
            <div class="form-group"><label>About your craft</label><textarea class="textarea" name="bio" rows="2"></textarea></div>
          </div>
          <button class="btn btn-primary" style="width:100%;" type="submit">Create Account</button>
        </form>
      `}
    `);

    document.getElementById("tab-login").addEventListener("click", () => this.showAuthModal("login"));
    document.getElementById("tab-register").addEventListener("click", () => this.showAuthModal("register", defaultRole));
    document.getElementById("tab-setup-admin")?.addEventListener("click", () => this.showAuthModal("setup-admin"));
    document.getElementById("login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await this.performLogin(fd.get("email"), fd.get("password"));
    });
    document.getElementById("setup-admin-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await this.api("/api/auth/setup-admin", { method: "POST", body: Object.fromEntries(fd.entries()) });
        this.state.meta = await this.api("/api/meta");
        await this.refreshSession();
        this.closeModal();
        this.toast("Admin account created! Welcome to KalaKriti Hub.", "success");
        this.go("admin/overview");
      } catch (err) {
        this.toast(err.message, "error");
      }
    });
    document.getElementById("reg-role")?.addEventListener("change", (e) => {
      document.getElementById("seller-extra").classList.toggle("hidden", e.target.value !== "seller");
    });
    document.getElementById("register-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await this.api("/api/auth/register", { method: "POST", body: Object.fromEntries(fd.entries()) });
        await this.refreshSession();
        this.closeModal();
        this.toast("Account created! Welcome to KalaKriti.", "success");
        this.go(this.state.user.role === "seller" ? "seller/overview" : "");
      } catch (err) {
        this.toast(err.message, "error");
      }
    });
  },

  async performLogin(email, password) {
    try {
      const data = await this.api("/api/auth/login", { method: "POST", body: { email, password } });
      await this.refreshSession();
      this.closeModal();
      this.toast(`Signed in as ${data.user.name} (${data.user.role})`, "success");
      if (data.user.role === "admin") this.go("admin/overview");
      else if (data.user.role === "seller") this.go("seller/overview");
      else this.render();
    } catch (err) {
      this.toast(err.message, "error");
    }
  },

  async logout() {
    await this.api("/api/auth/logout", { method: "POST" });
    this.state.user = null;
    this.state.wishlistIds = new Set();
    this.state.cart = { items: [], subtotal: 0, handling_fee: 0, total: 0, count: 0 };
    this.state.unreadNotifications = 0;
    this.updateNavbar(0);
    this.toast("Signed out.");
    this.go("");
  },

  /* ---------- CART DRAWER ---------- */
  async addToCart(productId, qty = 1, goCheckout = false) {
    if (!this.state.user) {
      this.toast("Please sign in as a Customer to purchase crafts.", "info");
      this.showAuthModal("login");
      return false;
    }
    if (this.state.user.role !== "customer") {
      this.toast("Switch to a Customer account to purchase items.", "info");
      return false;
    }
    try {
      const res = await this.api("/api/cart", { method: "POST", body: { product_id: productId, quantity: qty } });
      this.updateNavbar(res.count);
      if (goCheckout) {
        this.closeCart();
        this.go("checkout");
      } else {
        this.toast("Added to your craft basket!", "success");
      }
      return true;
    } catch (err) {
      this.toast(err.message, "error");
      return false;
    }
  },

  async openCart() {
    if (!this.state.user) { this.showAuthModal("login"); return; }
    document.getElementById("cart-backdrop").classList.remove("hidden");
    document.getElementById("cart-drawer").classList.remove("hidden");
    await this.loadCart();
  },

  closeCart() {
    document.getElementById("cart-backdrop").classList.add("hidden");
    document.getElementById("cart-drawer").classList.add("hidden");
  },

  async loadCart() {
    const data = await this.api("/api/cart");
    this.state.cart = data;
    this.updateNavbar(data.count);
    const body = document.getElementById("cart-body");
    const foot = document.getElementById("cart-foot");
    if (!data.items.length) {
      body.innerHTML = `<div class="empty-state"><h3>Your basket is empty</h3><p>Explore verified handmade crafts from Indian artisans.</p><a class="btn btn-primary btn-sm" href="#/shop" id="cart-shop-link" style="margin-top:12px;">Browse Shop</a></div>`;
      foot.innerHTML = "";
      document.getElementById("cart-shop-link")?.addEventListener("click", () => this.closeCart());
      return;
    }
    body.innerHTML = data.items.map((item) => `
      <div class="cart-item">
        <a href="#/product/${item.product_id}" class="cart-link"><img src="${this.esc(item.image_url)}" alt="${this.esc(item.title)}" /></a>
        <div style="flex:1;">
          <a href="#/product/${item.product_id}" class="cart-link" style="font-size:0.9rem;font-weight:600;display:block;">${this.esc(item.title)}</a>
          <small style="color:var(--ink-muted);display:block;margin-bottom:6px;">${this.esc(item.studio_name)}</small>
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div class="qty-control">
              <button data-qty-id="${item.id}" data-qty="${item.quantity - 1}">−</button>
              <span>${item.quantity}</span>
              <button data-qty-id="${item.id}" data-qty="${item.quantity + 1}">+</button>
            </div>
            <strong>${this.inr(item.price * item.quantity)}</strong>
          </div>
        </div>
        <button class="logout-btn" data-rm-cart="${item.id}">✕</button>
      </div>
    `).join("");

    foot.innerHTML = `
      <div class="summary-line"><span>Subtotal</span><span>${this.inr(data.subtotal)}</span></div>
      <div class="summary-line"><span>Handling &amp; Hub QC Check</span><span>${this.inr(data.handling_fee)}</span></div>
      <div class="summary-line total"><span>Total</span><span>${this.inr(data.total)}</span></div>
      <p style="font-size:0.75rem;color:var(--ink-muted);margin:6px 0 12px;">Promo codes created by Admin can be applied at checkout.</p>
      <button class="btn btn-primary" style="width:100%;" id="goto-checkout-btn">Proceed to Checkout →</button>
    `;

    body.querySelectorAll(".cart-link").forEach((a) => a.addEventListener("click", () => this.closeCart()));
    body.querySelectorAll("[data-qty-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await this.api(`/api/cart/${btn.dataset.qtyId}`, { method: "PUT", body: { quantity: Number(btn.dataset.qty) } });
        this.loadCart();
      });
    });
    body.querySelectorAll("[data-rm-cart]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await this.api(`/api/cart/${btn.dataset.rmCart}`, { method: "DELETE" });
        this.loadCart();
      });
    });
    document.getElementById("goto-checkout-btn").addEventListener("click", () => {
      this.closeCart();
      this.go("checkout");
    });
  },

  /* ---------- NOTIFICATIONS ---------- */
  async toggleNotifications() {
    const pop = document.getElementById("notif-popover");
    if (!pop.classList.contains("hidden")) { pop.classList.add("hidden"); return; }
    pop.classList.remove("hidden");
    const data = await this.api("/api/notifications");
    const list = document.getElementById("notif-list");
    if (!data.notifications.length) {
      list.innerHTML = `<div style="padding:24px;text-align:center;color:var(--ink-muted);font-size:0.88rem;">No notifications yet.</div>`;
      return;
    }
    list.innerHTML = data.notifications.map((n) => `
      <div class="notif-item ${n.is_read ? "" : "unread"}" data-nlink="${this.esc(n.link_tab || "")}">
        <strong>${this.esc(n.title)}</strong>
        <p>${this.esc(n.message)}</p>
        <time>${this.formatDate(n.created_at)}</time>
      </div>
    `).join("");
    list.querySelectorAll("[data-nlink]").forEach((el) => {
      el.addEventListener("click", () => {
        pop.classList.add("hidden");
        if (el.dataset.nlink) this.go(el.dataset.nlink);
      });
    });
  },

  async init() {
    window.addEventListener("hashchange", () => this.handleRoute());
    document.getElementById("mobile-menu-toggle").addEventListener("click", () => {
      document.getElementById("nav-links").classList.toggle("open");
    });
    document.getElementById("cart-toggle").addEventListener("click", () => this.openCart());
    document.getElementById("cart-close").addEventListener("click", () => this.closeCart());
    document.getElementById("cart-backdrop").addEventListener("click", () => this.closeCart());
    document.getElementById("modal-close").addEventListener("click", () => this.closeModal());
    document.getElementById("modal-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "modal-backdrop") this.closeModal();
    });
    document.getElementById("notif-toggle").addEventListener("click", () => this.toggleNotifications());
    document.getElementById("notif-read-all").addEventListener("click", async () => {
      await this.api("/api/notifications/read-all", { method: "POST" });
      this.state.unreadNotifications = 0;
      this.updateNavbar();
      document.querySelectorAll(".notif-item.unread").forEach((el) => el.classList.remove("unread"));
    });
    document.getElementById("newsletter-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("newsletter-email");
      try {
        const res = await this.api("/api/newsletter", { method: "POST", body: { email: input.value.trim() } });
        input.value = "";
        this.toast(res.message, "success");
      } catch (err) {
        this.toast(err.message, "error");
      }
    });
    document.addEventListener("click", (e) => {
      const pop = document.getElementById("notif-popover");
      const btn = document.getElementById("notif-toggle");
      if (!pop.classList.contains("hidden") && !pop.contains(e.target) && !btn.contains(e.target)) pop.classList.add("hidden");
      const accMenu = document.getElementById("account-menu");
      if (accMenu && !accMenu.classList.contains("hidden") && !e.target.closest(".account-wrap")) accMenu.classList.add("hidden");
    });

    this.state.meta = await this.api("/api/meta");
    await this.refreshSession();
    await this.handleRoute();
  },
};

document.addEventListener("DOMContentLoaded", () => window.KK.init());
