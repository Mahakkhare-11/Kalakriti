/* KalaKriti v2.0 — Real-World E-Commerce Pages (Shop, PDP, Wishlist, Checkout, Invoice, Orders, Profile, Contact) */

window.KKPages = {
  /* =========================================================
     FULL SHOP CATALOG WITH SIDEBAR FILTERS
     ========================================================= */
  async renderShop(app) {
    const KK = window.KK;
    const f = KK.state.shop;
    const qs = new URLSearchParams();
    if (f.category && f.category !== "All") qs.set("category", f.category);
    if (f.q) qs.set("q", f.q);
    if (f.sort) qs.set("sort", f.sort);
    if (f.minPrice) qs.set("min_price", f.minPrice);
    if (f.maxPrice) qs.set("max_price", f.maxPrice);
    if (f.inStock) qs.set("in_stock", "1");
    if (f.featured) qs.set("featured", "1");

    const data = await KK.api(`/api/products?${qs.toString()}`);
    const products = data.products || [];
    const categories = ["All", ...(KK.state.meta?.categories || [])];

    app.innerHTML = `
      <div class="container section-tight">
        <div class="breadcrumbs"><a href="#/">Home</a> <span>/</span> <span>Shop All Handicrafts</span></div>
        <div class="section-head">
          <div>
            <h2>Handcrafted Catalog</h2>
            <p>Showing <strong>${products.length}</strong> QC-verified crafts from Indian artisan clusters.</p>
          </div>
          <div class="search-controls">
            <input class="input search-input" id="shop-search" type="search" placeholder="Search Madhubani, brass, Jaipur..." value="${KK.esc(f.q)}" />
            <select class="select sort-select" id="shop-sort">
              <option value="featured" ${f.sort === "featured" ? "selected" : ""}>Sort: Featured</option>
              <option value="popular" ${f.sort === "popular" ? "selected" : ""}>Most Viewed</option>
              <option value="rating" ${f.sort === "rating" ? "selected" : ""}>Top Rated</option>
              <option value="newest" ${f.sort === "newest" ? "selected" : ""}>Newest Arrivals</option>
              <option value="price_asc" ${f.sort === "price_asc" ? "selected" : ""}>Price: Low → High</option>
              <option value="price_desc" ${f.sort === "price_desc" ? "selected" : ""}>Price: High → Low</option>
            </select>
          </div>
        </div>

        <div class="shop-layout">
          <aside class="filter-sidebar">
            <div class="filter-section">
              <h4>Category</h4>
              <div class="filter-list">
                ${categories.map((c) => `
                  <button class="filter-option ${f.category === c ? "active" : ""}" data-scat="${KK.esc(c)}">
                    <span>${KK.esc(c)}</span>
                  </button>
                `).join("")}
              </div>
            </div>
            <div class="filter-section">
              <h4>Price Range (₹)</h4>
              <div style="display:flex;gap:8px;margin-bottom:8px;">
                <input class="input" id="f-min" type="number" min="0" placeholder="Min" value="${KK.esc(f.minPrice)}" />
                <input class="input" id="f-max" type="number" min="0" placeholder="Max" value="${KK.esc(f.maxPrice)}" />
              </div>
              <button class="btn btn-outline btn-xs" style="width:100%;" id="apply-price-btn">Apply Price</button>
            </div>
            <div class="filter-section">
              <h4>Availability</h4>
              <label style="display:flex;gap:8px;align-items:center;font-size:0.88rem;margin-bottom:8px;cursor:pointer;">
                <input type="checkbox" id="f-instock" ${f.inStock ? "checked" : ""} /> In Stock Only
              </label>
              <label style="display:flex;gap:8px;align-items:center;font-size:0.88rem;cursor:pointer;">
                <input type="checkbox" id="f-featured" ${f.featured ? "checked" : ""} /> Featured Spotlights
              </label>
            </div>
            <button class="btn btn-outline btn-sm" style="width:100%;" id="reset-filters-btn">Reset All Filters</button>
          </aside>

          <div>
            ${products.length === 0 ? `
              <div class="panel empty-state">
                <h3>No crafts match those filters</h3>
                <p>Try widening your price range or clearing filters.</p>
                <button class="btn btn-primary btn-sm" id="empty-reset-btn" style="margin-top:12px;">Reset Filters</button>
              </div>
            ` : `
              <div class="shop-grid-3">${products.map((p) => KK.renderProductCard(p)).join("")}</div>
            `}
          </div>
        </div>
      </div>
    `;

    KK.bindProductCardActions(app);
    const reset = () => {
      KK.state.shop = { category: "All", q: "", sort: "featured", minPrice: "", maxPrice: "", inStock: false, featured: false };
      this.renderShop(app);
    };
    document.getElementById("reset-filters-btn").addEventListener("click", reset);
    document.getElementById("empty-reset-btn")?.addEventListener("click", reset);
    app.querySelectorAll("[data-scat]").forEach((b) => {
      b.addEventListener("click", () => { KK.state.shop.category = b.dataset.scat; this.renderShop(app); });
    });
    document.getElementById("shop-sort").addEventListener("change", (e) => {
      KK.state.shop.sort = e.target.value;
      this.renderShop(app);
    });
    let t = null;
    document.getElementById("shop-search").addEventListener("input", (e) => {
      clearTimeout(t);
      t = setTimeout(() => { KK.state.shop.q = e.target.value.trim(); this.renderShop(app); }, 260);
    });
    document.getElementById("apply-price-btn").addEventListener("click", () => {
      KK.state.shop.minPrice = document.getElementById("f-min").value;
      KK.state.shop.maxPrice = document.getElementById("f-max").value;
      this.renderShop(app);
    });
    document.getElementById("f-instock").addEventListener("change", (e) => {
      KK.state.shop.inStock = e.target.checked;
      this.renderShop(app);
    });
    document.getElementById("f-featured").addEventListener("change", (e) => {
      KK.state.shop.featured = e.target.checked;
      this.renderShop(app);
    });
  },

  /* =========================================================
     DEDICATED PRODUCT DETAIL PAGE (#/product/:id)
     ========================================================= */
  async renderProductDetail(app, id) {
    const KK = window.KK;
    const data = await KK.api(`/api/products/${id}`);
    const p = data.product;
    const off = KK.discountPct(p.price, p.mrp);
    const saved = KK.state.wishlistIds.has(p.id) || p.in_wishlist;
    const isCustomer = KK.state.user?.role === "customer";

    const counts = [5, 4, 3, 2, 1].map((star) => p.reviews.filter((r) => r.rating === star).length);

    app.innerHTML = `
      <div class="container section-tight">
        <div class="breadcrumbs">
          <a href="#/">Home</a> <span>/</span>
          <a href="#/shop">Shop</a> <span>/</span>
          <span>${KK.esc(p.category)}</span> <span>/</span>
          <strong>${KK.esc(p.title)}</strong>
        </div>

        <div class="pdp-layout">
          <div class="pdp-image-card">
            <img src="${KK.esc(p.image_url)}" alt="${KK.esc(p.title)}" />
          </div>

          <div class="pdp-info">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <span class="tag tag-sand">${KK.esc(p.category)}</span>
              ${p.featured ? `<span class="tag tag-featured">★ Featured</span>` : ""}
              <span class="tag tag-qc">✓ Bhopal Hub QC Verified</span>
              <span class="tag tag-sand">${p.views_count || 1} views</span>
            </div>

            <h1>${KK.esc(p.title)}</h1>
            <p style="font-size:0.9rem;color:var(--ink-muted);">
              Crafted by <a href="#/artisan/${p.seller_id}" style="color:var(--terracotta);font-weight:700;">${KK.esc(p.studio_name)}</a>
              (${KK.esc(p.origin)})
              ${p.seller_premium ? `<span class="tag tag-premium" style="margin-left:6px;">★ Premium Artisan</span>` : ""}
            </p>

            ${p.review_count > 0 ? `<div style="margin-top:8px;font-size:0.9rem;color:#b86b16;"><strong>${"★".repeat(Math.round(p.avg_rating))}</strong> <span style="color:var(--ink);font-weight:600;">${p.avg_rating}</span> <span style="color:var(--ink-muted);">(${p.review_count} verified reviews)</span></div>` : ""}

            <div class="pdp-price-row">
              <span class="big-price">${KK.inr(p.price)}</span>
              ${off > 0 ? `<span class="mrp" style="font-size:1.1rem;">${KK.inr(p.mrp)}</span><span class="tag tag-approved">${off}% OFF</span>` : ""}
              <span style="font-size:0.8rem;color:var(--ink-muted);">Inclusive of artisan taxes · +₹49 QC &amp; handling per order</span>
            </div>

            <p style="color:var(--ink-soft);font-size:0.97rem;line-height:1.65;">${KK.esc(p.description)}</p>

            <div class="pdp-actions">
              <div class="qty-control" style="height:44px;">
                <button id="pdp-minus" style="height:100%;width:36px;">−</button>
                <span id="pdp-qty" style="font-size:1rem;padding:0 14px;">1</span>
                <button id="pdp-plus" style="height:100%;width:36px;">+</button>
              </div>
              <button class="btn btn-primary" style="flex:1;" id="pdp-add-btn" ${p.stock <= 0 ? "disabled" : ""}>Add to Basket</button>
              <button class="btn btn-dark" id="pdp-buy-btn" ${p.stock <= 0 ? "disabled" : ""}>Buy Now</button>
              <button class="btn btn-outline" id="pdp-wish-btn">${saved ? "♥ Saved" : "♡ Save"}</button>
            </div>
            <p style="font-size:0.82rem;color:${p.stock <= 3 && p.stock > 0 ? "var(--terracotta)" : "var(--sage)"};font-weight:600;">
              ${p.stock > 0 ? (p.stock <= 3 ? `Hurry — only ${p.stock} handcrafted pieces left!` : `${p.stock} pieces ready · Artisan dispatches to hub in ${p.dispatch_days || 3} days`) : "Out of stock"}
            </p>

            <div class="pincode-box">
              <strong style="font-size:0.88rem;">Check Delivery &amp; QC Transit Estimate</strong>
              <form class="pincode-form" id="pin-form">
                <input class="input" id="pin-input" maxlength="6" placeholder="Enter 6-digit pincode (e.g. 462016)" />
                <button class="btn btn-outline btn-sm" type="submit">Check</button>
              </form>
              <div class="pincode-result" id="pin-result"></div>
            </div>

            <div class="qc-box">
              <strong>Why KalaKriti is Safer Than Direct Shipping:</strong><br />
              Artisan → Bhopal Collection Centre → 4-Point Authenticity, Finish, Packaging &amp; Seal Check → Insured Delivery to Your Doorstep.
            </div>

            <div class="spec-table">
              <div class="spec-row"><span>Origin Cluster</span><span>${KK.esc(p.origin)}</span></div>
              <div class="spec-row"><span>Materials</span><span>${KK.esc(p.materials || "Traditional handcrafted materials")}</span></div>
              <div class="spec-row"><span>Dimensions</span><span>${KK.esc(p.dimensions || "Standard handmade size")}</span></div>
              <div class="spec-row"><span>Care Instructions</span><span>${KK.esc(p.care_instructions || "Wipe gently with a dry cloth")}</span></div>
            </div>
          </div>
        </div>

        <section style="margin-top:46px;padding-top:32px;border-top:1px solid var(--border);">
          <h2 style="margin-bottom:18px;">Customer Reviews (${p.review_count})</h2>
          <div class="rating-summary">
            <div style="text-align:center;">
              <div style="font-family:var(--font-display);font-size:2.6rem;font-weight:700;color:var(--ink);">${p.avg_rating || "—"}</div>
              <div style="color:#b86b16;">${"★".repeat(Math.round(p.avg_rating || 0))}${"☆".repeat(5 - Math.round(p.avg_rating || 0))}</div>
              <small style="color:var(--ink-muted);">${p.review_count} total reviews</small>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${[5, 4, 3, 2, 1].map((star, idx) => {
                const pct = p.review_count ? Math.round((counts[idx] / p.review_count) * 100) : 0;
                return `<div style="display:flex;align-items:center;gap:10px;font-size:0.82rem;">
                  <span style="width:28px;">${star} ★</span>
                  <div class="rev-track" style="flex:1;height:8px;"><div class="rev-fill ochre" style="width:${pct}%"></div></div>
                  <span style="width:28px;color:var(--ink-muted);">${counts[idx]}</span>
                </div>`;
              }).join("")}
            </div>
          </div>

          ${isCustomer ? `
            <form id="pdp-review-form" class="panel" style="background:var(--bg-soft);">
              <h4 style="margin-bottom:12px;">Write a Review</h4>
              <div class="form-grid">
                <div class="form-group"><label>Rating</label>
                  <select class="select" name="rating">
                    <option value="5">★★★★★ — Exceptional Craft</option>
                    <option value="4">★★★★☆ — Very Good</option>
                    <option value="3">★★★☆☆ — Good</option>
                    <option value="2">★★☆☆☆ — Fair</option>
                    <option value="1">★☆☆☆☆ — Needs Improvement</option>
                  </select>
                </div>
                <div class="form-group"><label>Headline</label><input class="input" name="title" placeholder="e.g., Authentic handmade detailing" /></div>
              </div>
              <div class="form-group"><label>Your Review</label><textarea class="textarea" name="comment" rows="2" required placeholder="Share your experience with the craft and hub QC packaging..."></textarea></div>
              <button class="btn btn-dark btn-sm" type="submit">Submit Review</button>
            </form>
          ` : ""}

          ${p.reviews.length === 0 ? `<p style="color:var(--ink-muted);">No reviews yet — be the first to share your thoughts!</p>` : `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;">
              ${p.reviews.map((r) => `
                <div class="panel" style="margin-bottom:0;">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <span style="color:#b86b16;">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</span>
                    ${r.verified_purchase ? `<span class="tag tag-approved">✓ Verified Buyer</span>` : ""}
                  </div>
                  ${r.title ? `<strong style="display:block;margin-bottom:4px;">${KK.esc(r.title)}</strong>` : ""}
                  <p style="font-size:0.9rem;color:var(--ink-soft);margin-bottom:8px;">${KK.esc(r.comment)}</p>
                  <small style="color:var(--ink-muted);">${KK.esc(r.customer_name)} · ${KK.esc(r.customer_city || "India")} · ${KK.formatDate(r.created_at).slice(0, 10)}</small>
                </div>
              `).join("")}
            </div>
          `}
        </section>

        ${p.related?.length ? `
          <section style="margin-top:46px;">
            <h2 style="margin-bottom:18px;">You May Also Like</h2>
            <div class="product-grid">
              ${p.related.map((rp) => KK.renderProductCard({ ...rp, stock: 5, review_count: 0 })).join("")}
            </div>
          </section>
        ` : ""}
      </div>
    `;

    let qty = 1;
    const qtyEl = document.getElementById("pdp-qty");
    document.getElementById("pdp-minus").addEventListener("click", () => { qty = Math.max(1, qty - 1); qtyEl.textContent = qty; });
    document.getElementById("pdp-plus").addEventListener("click", () => { qty = Math.min(Math.max(1, p.stock), qty + 1); qtyEl.textContent = qty; });
    document.getElementById("pdp-add-btn").addEventListener("click", () => KK.addToCart(p.id, qty, false));
    document.getElementById("pdp-buy-btn").addEventListener("click", () => KK.addToCart(p.id, qty, true));
    document.getElementById("pdp-wish-btn").addEventListener("click", async (e) => {
      await KK.toggleWishlist(p.id);
      e.target.textContent = KK.state.wishlistIds.has(p.id) ? "♥ Saved" : "♡ Save";
    });
    document.getElementById("pin-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = document.getElementById("pin-input").value.trim();
      const out = document.getElementById("pin-result");
      const res = await KK.api(`/api/delivery-estimate?pincode=${encodeURIComponent(pin)}`);
      if (!res.valid) { out.style.color = "var(--danger)"; out.textContent = res.error; return; }
      out.style.color = "var(--sage)";
      out.textContent = `✓ Deliverable to ${res.pincode} via ${res.zone} · Est. ${res.estimated_by} (COD available)`;
    });
    document.getElementById("pdp-review-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await KK.api(`/api/products/${p.id}/reviews`, {
          method: "POST",
          body: { rating: Number(fd.get("rating")), title: fd.get("title"), comment: fd.get("comment") },
        });
        KK.toast("Review posted! Thank you.", "success");
        this.renderProductDetail(app, id);
      } catch (err) {
        KK.toast(err.message, "error");
      }
    });
    KK.bindProductCardActions(app);
  },

  /* =========================================================
     ARTISAN STOREFRONT PAGE (#/artisan/:id)
     ========================================================= */
  async renderArtisanDetail(app, id) {
    const KK = window.KK;
    const data = await KK.api(`/api/artisans/${id}`);
    const a = data.artisan;
    app.innerHTML = `
      <div class="container section-tight">
        <div class="breadcrumbs"><a href="#/">Home</a> <span>/</span> <a href="#/artisans">Artisans</a> <span>/</span> <strong>${KK.esc(a.studio_name)}</strong></div>
        <div class="sand-card" style="margin-bottom:28px;display:flex;gap:18px;align-items:center;flex-wrap:wrap;">
          <div class="artisan-avatar" style="width:72px;height:72px;font-size:1.8rem;">${KK.esc(a.name[0])}</div>
          <div style="flex:1;min-width:240px;">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px;">
              <h2>${KK.esc(a.studio_name)}</h2>
              <span class="tag tag-approved">✓ Verified Artisan</span>
              ${a.premium_member ? `<span class="tag tag-premium">★ Premium</span>` : ""}
            </div>
            <p style="font-size:0.88rem;color:var(--terracotta);font-weight:600;">${KK.esc(a.name)} · ${KK.esc(a.city)} · ${KK.esc(a.craft_specialty)}</p>
            <p style="font-size:0.93rem;color:var(--ink-soft);margin-top:6px;">${KK.esc(a.bio)}</p>
          </div>
        </div>
        <h3 style="margin-bottom:16px;">Crafts by ${KK.esc(a.studio_name)} (${data.products.length})</h3>
        <div class="product-grid">${data.products.map((p) => KK.renderProductCard(p)).join("")}</div>
      </div>
    `;
    KK.bindProductCardActions(app);
  },

  /* =========================================================
     WISHLIST PAGE (#/wishlist)
     ========================================================= */
  async renderWishlist(app) {
    const KK = window.KK;
    if (!KK.state.user) { KK.showAuthModal("login"); app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Please sign in to view your wishlist</h3></div></div>`; return; }
    const data = await KK.api("/api/wishlist");
    app.innerHTML = `
      <div class="container section">
        <div class="section-head">
          <div><h2>Saved Wishlist (${data.items.length})</h2><p>Handmade crafts you loved and saved for later.</p></div>
          <a class="btn btn-outline btn-sm" href="#/shop">Continue Shopping</a>
        </div>
        ${data.items.length === 0 ? `<div class="panel empty-state"><h3>Your wishlist is empty</h3><p>Tap the ♡ icon on any craft to save it here.</p></div>` : `
          <div class="product-grid">${data.items.map((p) => KK.renderProductCard(p)).join("")}</div>
        `}
      </div>
    `;
    KK.bindProductCardActions(app);
  },

  /* =========================================================
     FULL MULTI-STEP CHECKOUT PAGE (#/checkout)
     ========================================================= */
  async renderCheckout(app) {
    const KK = window.KK;
    if (!KK.state.user || KK.state.user.role !== "customer") {
      app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Sign in as a Customer to checkout</h3><button class="btn btn-primary btn-sm" id="ck-login" style="margin-top:12px;">Sign In</button></div></div>`;
      document.getElementById("ck-login")?.addEventListener("click", () => KK.showAuthModal("login"));
      return;
    }
    const [cart, addrData, couponData] = await Promise.all([
      KK.api("/api/cart"),
      KK.api("/api/addresses"),
      KK.api("/api/coupons/active"),
    ]);
    KK.state.cart = cart;
    if (!cart.items.length) {
      app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Your basket is empty</h3><a class="btn btn-primary btn-sm" href="#/shop" style="margin-top:12px;">Browse Crafts</a></div></div>`;
      return;
    }

    const addresses = addrData.addresses || [];
    const defAddr = addresses.find((a) => a.is_default) || addresses[0];
    let selectedPay = "UPI";
    let appliedCoupon = KK.state.checkoutCoupon;
    // Re-validate coupon subtotal mismatch
    if (appliedCoupon) {
      try {
        appliedCoupon = await KK.api("/api/coupons/apply", { method: "POST", body: { code: appliedCoupon.code, subtotal: cart.subtotal } });
      } catch (_) {
        appliedCoupon = null;
        KK.state.checkoutCoupon = null;
      }
    }
    const disc = appliedCoupon ? appliedCoupon.discount_amount : 0;
    const grandTotal = Math.max(0, cart.subtotal - disc) + cart.handling_fee;

    app.innerHTML = `
      <div class="container section-tight">
        <div class="breadcrumbs"><a href="#/">Home</a> <span>/</span> <a href="#/shop">Shop</a> <span>/</span> <strong>Secure Checkout</strong></div>
        <h2 style="margin-bottom:20px;">Checkout &amp; Hub QC Scheduling</h2>

        <form id="full-checkout-form" class="checkout-layout">
          <div>
            <div class="panel">
              <div class="panel-head"><h3>1. Delivery Address</h3><a class="link-btn" href="#/profile">Manage saved addresses →</a></div>
              ${addresses.length ? `
                <div class="addr-grid">
                  ${addresses.map((a, i) => `
                    <div class="addr-card ${(defAddr && a.id === defAddr.id) || (!defAddr && i === 0) ? "selected" : ""}"
                         data-pick-addr='${KK.esc(JSON.stringify(a))}'>
                      <span class="tag tag-sand" style="margin-bottom:6px;">${KK.esc(a.label)}</span>
                      <strong style="display:block;font-size:0.9rem;">${KK.esc(a.recipient_name)}</strong>
                      <div style="font-size:0.82rem;color:var(--ink-soft);">${KK.esc(a.address_line)}, ${KK.esc(a.city)} ${KK.esc(a.pincode)}</div>
                      <div style="font-size:0.8rem;color:var(--ink-muted);margin-top:4px;">${KK.esc(a.phone)}</div>
                    </div>
                  `).join("")}
                </div>
              ` : ""}
              <div class="form-grid">
                <div class="form-group"><label>Recipient Name</label><input class="input" name="shipping_name" id="ck-name" required value="${KK.esc(defAddr?.recipient_name || KK.state.user.name)}" /></div>
                <div class="form-group"><label>Phone Number</label><input class="input" name="shipping_phone" id="ck-phone" required value="${KK.esc(defAddr?.phone || KK.state.user.phone)}" /></div>
              </div>
              <div class="form-group"><label>Full Street Address</label><input class="input" name="shipping_address" id="ck-addr" required value="${KK.esc(defAddr?.address_line || KK.state.user.address)}" /></div>
              <div class="form-grid">
                <div class="form-group"><label>City &amp; State</label><input class="input" name="shipping_city" id="ck-city" required value="${KK.esc(defAddr ? `${defAddr.city}${defAddr.state ? ", " + defAddr.state : ""}` : KK.state.user.city)}" /></div>
                <div class="form-group"><label>Pincode</label><input class="input" name="shipping_pincode" id="ck-pin" maxlength="6" value="${KK.esc(defAddr?.pincode || "462016")}" /></div>
              </div>
            </div>

            <div class="panel">
              <h3 style="margin-bottom:14px;">2. Payment Method</h3>
              <div class="pay-tabs">
                <button type="button" class="pay-tab active" data-pay="UPI">UPI / QR</button>
                <button type="button" class="pay-tab" data-pay="Card">Card</button>
                <button type="button" class="pay-tab" data-pay="COD">Cash on Delivery</button>
              </div>
              <div id="pay-panel-UPI" class="upi-qr-box">
                <svg viewBox="0 0 64 64" width="68" height="68" fill="#351F1B">
                  <rect width="64" height="64" rx="6" fill="#fff" stroke="#d9c2a3" />
                  <rect x="8" y="8" width="16" height="16" rx="2" /><rect x="12" y="12" width="8" height="8" fill="#fff" />
                  <rect x="40" y="8" width="16" height="16" rx="2" /><rect x="44" y="12" width="8" height="8" fill="#fff" />
                  <rect x="8" y="40" width="16" height="16" rx="2" /><rect x="12" y="44" width="8" height="8" fill="#fff" />
                  <rect x="30" y="12" width="4" height="4" /><rect x="28" y="28" width="8" height="8" /><rect x="42" y="34" width="10" height="4" /><rect x="40" y="44" width="14" height="10" />
                </svg>
                <div>
                  <strong>Instant Demo UPI Payment</strong>
                  <p style="font-size:0.83rem;color:var(--ink-soft);">Pay to <code>kalakriti@upi</code> (simulated — no real money charged).</p>
                  <input class="input" style="margin-top:8px;" placeholder="yourname@okaxis (optional)" />
                </div>
              </div>
              <div id="pay-panel-Card" class="hidden">
                <div class="form-grid">
                  <div class="form-group"><label>Card Number (Demo)</label><input class="input" placeholder="4111 •••• •••• 1111" /></div>
                  <div class="form-group"><label>Expiry / CVV</label><input class="input" placeholder="12/29 · 123" /></div>
                </div>
              </div>
              <div id="pay-panel-COD" class="hidden alert-banner info" style="margin-bottom:0;">
                <span>Pay with cash or UPI when our insured delivery partner hands over your QC-sealed parcel.</span>
              </div>
            </div>
          </div>

          <aside class="panel" style="position:sticky;top:90px;">
            <h3 style="margin-bottom:14px;">Order Summary (${cart.count})</h3>
            <div style="max-height:240px;overflow-y:auto;margin-bottom:14px;">
              ${cart.items.map((item) => `
                <div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #f0e6d6;">
                  <img src="${KK.esc(item.image_url)}" style="width:46px;height:46px;border-radius:8px;object-fit:cover;" />
                  <div style="flex:1;font-size:0.84rem;"><strong>${KK.esc(item.title)}</strong><div style="color:var(--ink-muted);">Qty ${item.quantity}</div></div>
                  <strong style="font-size:0.88rem;">${KK.inr(item.price * item.quantity)}</strong>
                </div>
              `).join("")}
            </div>

            <div style="margin-bottom:12px;">
              <label style="font-size:0.82rem;font-weight:600;display:block;margin-bottom:6px;">Promo Coupon</label>
              <div class="coupon-row">
                <input class="input" id="coupon-input" placeholder="Enter promo code" value="${KK.esc(appliedCoupon?.code || "")}" />
                <button type="button" class="btn btn-outline btn-sm" id="apply-coupon-btn">Apply</button>
              </div>
              <div class="coupon-chips">
                ${(couponData.coupons || []).map((c) => `
                  <button type="button" class="coupon-chip" data-chip="${KK.esc(c.code)}" title="${KK.esc(c.description)}">${KK.esc(c.code)}</button>
                `).join("")}
              </div>
              <div id="coupon-msg" style="font-size:0.8rem;color:var(--sage);">${appliedCoupon ? `✓ ${KK.esc(appliedCoupon.code)} applied (−${KK.inr(disc)})` : ""}</div>
            </div>

            <div class="summary-line"><span>Items Subtotal</span><span>${KK.inr(cart.subtotal)}</span></div>
            ${disc > 0 ? `<div class="summary-line" style="color:var(--sage);"><span>Coupon Discount</span><span>−${KK.inr(disc)}</span></div>` : ""}
            <div class="summary-line"><span>Hub QC &amp; Packaging Fee</span><span>${KK.inr(cart.handling_fee)}</span></div>
            <div class="summary-line total"><span>Total Payable</span><span>${KK.inr(grandTotal)}</span></div>

            <button class="btn btn-primary" style="width:100%;margin-top:14px;" type="submit">Place Order · ${KK.inr(grandTotal)}</button>
            <p style="font-size:0.75rem;color:var(--ink-muted);text-align:center;margin-top:8px;">Protected by KalaKriti 4-Point Bhopal Hub QC Guarantee</p>
          </aside>
        </form>
      </div>
    `;

    app.querySelectorAll("[data-pick-addr]").forEach((card) => {
      card.addEventListener("click", () => {
        app.querySelectorAll(".addr-card").forEach((c) => c.classList.remove("selected"));
        card.classList.add("selected");
        const a = JSON.parse(card.dataset.pickAddr);
        document.getElementById("ck-name").value = a.recipient_name;
        document.getElementById("ck-phone").value = a.phone;
        document.getElementById("ck-addr").value = a.address_line;
        document.getElementById("ck-city").value = `${a.city}${a.state ? ", " + a.state : ""}`;
        document.getElementById("ck-pin").value = a.pincode || "";
      });
    });

    app.querySelectorAll("[data-pay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedPay = btn.dataset.pay;
        app.querySelectorAll(".pay-tab").forEach((b) => b.classList.toggle("active", b === btn));
        ["UPI", "Card", "COD"].forEach((k) => document.getElementById(`pay-panel-${k}`).classList.toggle("hidden", k !== selectedPay));
      });
    });

    const applyCoupon = async (code) => {
      const msg = document.getElementById("coupon-msg");
      if (!code) { KK.state.checkoutCoupon = null; this.renderCheckout(app); return; }
      try {
        const res = await KK.api("/api/coupons/apply", { method: "POST", body: { code, subtotal: cart.subtotal } });
        KK.state.checkoutCoupon = res;
        KK.toast(`Coupon ${res.code} saved you ${KK.inr(res.discount_amount)}!`, "success");
        this.renderCheckout(app);
      } catch (err) {
        msg.style.color = "var(--danger)";
        msg.textContent = err.message;
      }
    };
    document.getElementById("apply-coupon-btn").addEventListener("click", () => applyCoupon(document.getElementById("coupon-input").value.trim()));
    app.querySelectorAll("[data-chip]").forEach((chip) => {
      chip.addEventListener("click", () => { document.getElementById("coupon-input").value = chip.dataset.chip; applyCoupon(chip.dataset.chip); });
    });

    document.getElementById("full-checkout-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await KK.api("/api/orders", {
          method: "POST",
          body: {
            ...Object.fromEntries(fd.entries()),
            payment_method: selectedPay,
            coupon_code: KK.state.checkoutCoupon?.code || "",
          },
        });
        KK.state.checkoutCoupon = null;
        await KK.refreshSession();
        KK.toast(`Order ${res.order_code} confirmed! Seller alerted.`, "success");
        KK.go(`invoice/${res.order_code}`);
      } catch (err) {
        KK.toast(err.message, "error");
      }
    });
  },

  /* =========================================================
     PRINTABLE GST INVOICE PAGE (#/invoice/:order_code)
     ========================================================= */
  async renderInvoice(app, orderCode) {
    const KK = window.KK;
    const data = await KK.api(`/api/orders/${orderCode}`);
    const o = data.order;
    app.innerHTML = `
      <div class="container section">
        <div style="max-width:820px;margin:0 auto 14px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;" class="no-print">
          <a class="btn btn-outline btn-sm" href="#/orders">← Back to My Orders</a>
          <button class="btn btn-primary btn-sm" id="print-invoice-btn">Print / Save PDF Invoice</button>
        </div>

        <div class="invoice-sheet">
          <div class="invoice-top">
            <div>
              <h2 style="font-size:1.75rem;color:var(--ink);">KalaKriti Marketplace</h2>
              <p style="font-size:0.84rem;color:var(--ink-soft);">Collection &amp; QC Centre: MP Nagar Zone II, Bhopal (M.P.)<br />support@kalakriti.in · +91 755 240 1014</p>
            </div>
            <div style="text-align:right;">
              <span class="tag tag-approved" style="margin-bottom:6px;">TAX INVOICE / RECEIPT</span>
              <div><strong>${KK.esc(o.order_code)}</strong></div>
              <div style="font-size:0.82rem;color:var(--ink-muted);">Date: ${KK.formatDate(o.created_at)}</div>
              <div style="font-size:0.82rem;color:var(--ink-muted);">Ref: ${KK.esc(o.payment_ref || o.payment_method)}</div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:22px;font-size:0.88rem;">
            <div>
              <strong style="color:var(--terracotta);">Bill / Ship To:</strong><br />
              <strong>${KK.esc(o.shipping_name)}</strong><br />
              ${KK.esc(o.shipping_address)}<br />
              ${KK.esc(o.shipping_city)} ${KK.esc(o.shipping_pincode)}<br />
              Phone: ${KK.esc(o.shipping_phone)}
            </div>
            <div style="text-align:right;">
              <strong style="color:var(--terracotta);">Payment Info:</strong><br />
              Method: ${KK.esc(o.payment_method)}<br />
              Status: <strong>${o.payment_status === "paid" ? "PAID" : "PENDING (COD)"}</strong><br />
              QC Guarantee: Included (Bhopal Hub)
            </div>
          </div>

          <table style="margin-bottom:20px;">
            <thead><tr><th>Craft Item</th><th>Artisan Studio</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr></thead>
            <tbody>
              ${o.items.map((i) => `
                <tr>
                  <td>
                    <strong>${KK.esc(i.product_title)}</strong>
                    ${i.qc_seal_id ? `<div style="font-size:0.75rem;color:var(--sage);">QC Seal: ${KK.esc(i.qc_seal_id)}</div>` : ""}
                  </td>
                  <td>${KK.esc(i.studio_name)}</td>
                  <td>${i.quantity}</td>
                  <td>${KK.inr(i.unit_price)}</td>
                  <td><strong>${KK.inr(i.gross_amount)}</strong></td>
                </tr>
              `).join("")}
            </tbody>
          </table>

          <div style="max-width:300px;margin-left:auto;">
            <div class="summary-line"><span>Subtotal</span><span>${KK.inr(o.subtotal)}</span></div>
            ${o.discount_amount > 0 ? `<div class="summary-line" style="color:var(--sage);"><span>Coupon (${KK.esc(o.coupon_code)})</span><span>−${KK.inr(o.discount_amount)}</span></div>` : ""}
            <div class="summary-line"><span>Hub QC &amp; Packaging Fee</span><span>${KK.inr(o.handling_fee)}</span></div>
            <div class="summary-line total"><span>Total Paid</span><span>${KK.inr(o.total_amount)}</span></div>
          </div>

          <p style="margin-top:26px;padding-top:14px;border-top:1px solid #f0e6d6;font-size:0.78rem;color:var(--ink-muted);text-align:center;">
            Thank you for supporting authentic Indian artisans! This is a computer-generated receipt for KalaKriti.
          </p>
        </div>
      </div>
    `;
    document.getElementById("print-invoice-btn").addEventListener("click", () => window.print());
  },

  /* =========================================================
     CUSTOMER ORDERS (#/orders) WITH CANCEL, CONFIRM, RETURN & INVOICE
     ========================================================= */
  async renderOrders(app) {
    const KK = window.KK;
    if (!KK.state.user || KK.state.user.role !== "customer") {
      app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Please sign in as a Customer</h3></div></div>`;
      return;
    }
    const data = await KK.api("/api/orders/mine");
    const orders = data.orders || [];
    app.innerHTML = `
      <div class="container section">
        <div class="section-head">
          <div><h2>My Orders &amp; 10-Step Live Tracking</h2><p>Track, download invoices, cancel before dispatch, or request post-delivery support.</p></div>
          <a class="btn btn-outline btn-sm" href="#/shop">Shop More</a>
        </div>
        ${orders.length === 0 ? `<div class="panel empty-state"><h3>No orders yet</h3><p>Place your first order to track every step live!</p></div>` : orders.map((order) => `
          <div class="order-card">
            <div class="order-card-head">
              <div>
                <strong style="font-size:1.05rem;">${KK.esc(order.order_code)}</strong>
                <span style="color:var(--ink-muted);font-size:0.83rem;margin-left:8px;">${KK.formatDate(order.created_at)}</span>
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <span class="tag tag-sand">${KK.esc(order.payment_method)} · ${order.payment_status === "paid" ? "Paid" : "COD"}</span>
                ${order.coupon_code ? `<span class="tag tag-approved">${KK.esc(order.coupon_code)} (−${KK.inr(order.discount_amount)})</span>` : ""}
                <strong>${KK.inr(order.total_amount)}</strong>
                <a class="btn btn-outline btn-xs" href="#/invoice/${KK.esc(order.order_code)}">Invoice</a>
              </div>
            </div>
            ${order.items.map((item) => `
              <div class="order-item-block">
                <div class="order-item-top">
                  <div class="order-item-media">
                    <a href="#/product/${item.product_id}"><img src="${KK.esc(item.product_image)}" alt="${KK.esc(item.product_title)}" /></a>
                    <div>
                      <a href="#/product/${item.product_id}" style="font-weight:700;">${KK.esc(item.product_title)}</a>
                      <div style="font-size:0.82rem;color:var(--ink-muted);">${KK.esc(item.studio_name)} · Qty ${item.quantity} · ${KK.inr(item.gross_amount)}</div>
                    </div>
                  </div>
                  <div class="row-actions" style="align-items:center;">
                    ${KK.statusBadge(item.status)}
                    ${item.status === "ordered" ? `<button class="btn btn-danger-outline btn-xs" data-cancel-item="${item.id}">Cancel</button>` : ""}
                    ${item.status === "out_for_delivery" ? `<button class="btn btn-sage btn-xs" data-confirm-item="${item.id}">Confirm Received</button>` : ""}
                    ${["delivered", "payout_released"].includes(item.status) ? `<button class="btn btn-outline btn-xs" data-return-item="${item.id}">Request Return</button>` : ""}
                  </div>
                </div>
                ${KK.renderMiniTracker(item)}
                ${item.qc_notes ? `<div class="qc-box" style="margin:6px 0 0;"><strong>QC Hub Note ${item.qc_seal_id ? `(Seal: ${KK.esc(item.qc_seal_id)})` : ""}:</strong> ${KK.esc(item.qc_notes)}</div>` : ""}
                <div class="event-log">
                  ${item.events.slice(-4).map((ev) => `<div class="event-entry"><span><strong>Step ${ev.step_number}:</strong> ${KK.esc(ev.note)}</span><span style="white-space:nowrap;">${KK.formatDate(ev.created_at)}</span></div>`).join("")}
                </div>
              </div>
            `).join("")}
          </div>
        `).join("")}
      </div>
    `;

    app.querySelectorAll("[data-cancel-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const reason = prompt("Reason for cancelling this order?", "Changed my mind");
        if (reason === null) return;
        try {
          await KK.api(`/api/order-items/${btn.dataset.cancelItem}/cancel`, { method: "POST", body: { reason } });
          KK.toast("Order cancelled and stock restored.", "info");
          this.renderOrders(app);
        } catch (err) { KK.toast(err.message, "error"); }
      });
    });
    app.querySelectorAll("[data-confirm-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await KK.api(`/api/order-items/${btn.dataset.confirmItem}/confirm-received`, { method: "POST" });
          KK.toast("Thank you for confirming receipt!", "success");
          this.renderOrders(app);
        } catch (err) { KK.toast(err.message, "error"); }
      });
    });
    app.querySelectorAll("[data-return-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const reason = prompt("Please describe the issue or reason for return:", "");
        if (!reason) return;
        try {
          await KK.api(`/api/order-items/${btn.dataset.returnItem}/return`, { method: "POST", body: { reason } });
          KK.toast("Return request sent to KalaKriti Admin Hub.", "success");
          this.renderOrders(app);
        } catch (err) { KK.toast(err.message, "error"); }
      });
    });
  },

  /* =========================================================
     ACCOUNT PROFILE, PASSWORD & SAVED ADDRESSES (#/profile)
     ========================================================= */
  async renderProfile(app) {
    const KK = window.KK;
    if (!KK.state.user) { KK.showAuthModal("login"); app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Please sign in</h3></div></div>`; return; }
    const u = KK.state.user;
    const addrData = await KK.api("/api/addresses");
    const addresses = addrData.addresses || [];

    app.innerHTML = `
      <div class="container section">
        <h2 style="margin-bottom:20px;">Account Settings &amp; Saved Addresses</h2>
        <div class="checkout-layout">
          <div>
            <div class="panel">
              <h3 style="margin-bottom:14px;">Profile Details</h3>
              <form id="profile-form">
                <div class="form-grid">
                  <div class="form-group"><label>Full Name</label><input class="input" name="name" required value="${KK.esc(u.name)}" /></div>
                  <div class="form-group"><label>Email (read-only)</label><input class="input" disabled value="${KK.esc(u.email)}" /></div>
                  <div class="form-group"><label>Phone</label><input class="input" name="phone" value="${KK.esc(u.phone)}" /></div>
                  <div class="form-group"><label>City</label><input class="input" name="city" value="${KK.esc(u.city)}" /></div>
                </div>
                ${u.role === "seller" ? `
                  <div class="form-grid">
                    <div class="form-group"><label>Studio Name</label><input class="input" name="studio_name" value="${KK.esc(u.studio_name)}" /></div>
                    <div class="form-group"><label>Craft Specialty</label><input class="input" name="craft_specialty" value="${KK.esc(u.craft_specialty)}" /></div>
                  </div>
                  <div class="form-group"><label>Studio Bio</label><textarea class="textarea" name="bio" rows="2">${KK.esc(u.bio)}</textarea></div>
                ` : ""}
                <button class="btn btn-primary btn-sm" type="submit">Save Profile Changes</button>
              </form>
            </div>

            <div class="panel">
              <h3 style="margin-bottom:14px;">Change Password</h3>
              <form id="pw-form" class="form-grid">
                <div class="form-group"><label>Current Password</label><input class="input" name="current_password" type="password" required /></div>
                <div class="form-group"><label>New Password (6+ chars)</label><input class="input" name="new_password" type="password" minlength="6" required /></div>
                <div><button class="btn btn-dark btn-sm" type="submit">Update Password</button></div>
              </form>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Saved Addresses (${addresses.length})</h3><button class="btn btn-primary btn-xs" id="add-addr-btn">+ Add Address</button></div>
            ${addresses.length === 0 ? `<p style="color:var(--ink-muted);font-size:0.9rem;">No saved addresses yet.</p>` : addresses.map((a) => `
              <div class="addr-card ${a.is_default ? "selected" : ""}" style="margin-bottom:10px;cursor:default;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <span class="tag tag-sand">${KK.esc(a.label)}${a.is_default ? " · Default" : ""}</span>
                  <button class="logout-btn" data-del-addr="${a.id}">Delete</button>
                </div>
                <strong>${KK.esc(a.recipient_name)}</strong>
                <div style="font-size:0.84rem;color:var(--ink-soft);">${KK.esc(a.address_line)}, ${KK.esc(a.city)}, ${KK.esc(a.state)} ${KK.esc(a.pincode)}</div>
                <div style="font-size:0.8rem;color:var(--ink-muted);">${KK.esc(a.phone)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;

    document.getElementById("profile-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await KK.api("/api/profile", { method: "PUT", body: Object.fromEntries(new FormData(e.target).entries()) });
        KK.state.user = res.user;
        KK.updateNavbar();
        KK.toast("Profile updated!", "success");
      } catch (err) { KK.toast(err.message, "error"); }
    });
    document.getElementById("pw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await KK.api("/api/profile/password", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) });
        e.target.reset();
        KK.toast("Password updated successfully!", "success");
      } catch (err) { KK.toast(err.message, "error"); }
    });
    app.querySelectorAll("[data-del-addr]").forEach((b) => {
      b.addEventListener("click", async () => {
        await KK.api(`/api/addresses/${b.dataset.delAddr}`, { method: "DELETE" });
        KK.toast("Address deleted.");
        this.renderProfile(app);
      });
    });
    document.getElementById("add-addr-btn").addEventListener("click", () => {
      KK.openModal(`
        <h3 style="margin-bottom:14px;">Add Delivery Address</h3>
        <form id="new-addr-form">
          <div class="form-grid">
            <div class="form-group"><label>Label</label><select class="select" name="label"><option>Home</option><option>Office</option><option>College</option><option>Other</option></select></div>
            <div class="form-group"><label>Recipient Name</label><input class="input" name="recipient_name" required value="${KK.esc(u.name)}" /></div>
            <div class="form-group"><label>Phone</label><input class="input" name="phone" required value="${KK.esc(u.phone)}" /></div>
            <div class="form-group"><label>Pincode</label><input class="input" name="pincode" maxlength="6" required /></div>
          </div>
          <div class="form-group"><label>Street Address</label><input class="input" name="address_line" required /></div>
          <div class="form-grid">
            <div class="form-group"><label>City</label><input class="input" name="city" required /></div>
            <div class="form-group"><label>State</label><input class="input" name="state" required value="Madhya Pradesh" /></div>
          </div>
          <label style="display:flex;gap:8px;align-items:center;margin-bottom:14px;font-size:0.88rem;"><input type="checkbox" name="is_default" checked /> Set as default delivery address</label>
          <button class="btn btn-primary" style="width:100%;" type="submit">Save Address</button>
        </form>
      `);
      document.getElementById("new-addr-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const body = Object.fromEntries(fd.entries());
        body.is_default = !!fd.get("is_default");
        await KK.api("/api/addresses", { method: "POST", body });
        KK.closeModal();
        KK.toast("Address saved!", "success");
        this.renderProfile(app);
      });
    });
  },

  /* =========================================================
     SUPPORT / CONTACT & FAQ PAGE (#/contact)
     ========================================================= */
  renderContact(app) {
    const KK = window.KK;
    const u = KK.state.user;
    app.innerHTML = `
      <div class="container section">
        <div class="section-head">
          <div><h2>Help, FAQ &amp; Bhopal Collection Hub Support</h2><p>Questions about orders, QC checks, bulk gifting, or artisan onboarding? Send a message straight to Admin.</p></div>
        </div>
        <div class="checkout-layout">
          <div>
            <h3 style="margin-bottom:12px;">Frequently Asked Questions</h3>
            <details class="faq-item" open><summary>Why don't sellers ship directly to customers?</summary><p>Every craft first reaches our Bhopal Collection Centre for a 4-point check (authenticity, finish, protective packaging &amp; QC seal) so customers receive genuine, damage-free handmade art every time.</p></details>
            <details class="faq-item"><summary>What does the ₹49 handling fee cover?</summary><p>It covers hub intake, quality verification by trained staff, double-walled protective packaging, and the signed KalaKriti authenticity seal card.</p></details>
            <details class="faq-item"><summary>How do artisan commissions and payouts work?</summary><p>Standard commission is 10% (₹100 on a ₹1,000 sale → ₹900 paid to the artisan). Premium Artisan Members pay only 7% plus get free Featured promotions.</p></details>
            <details class="faq-item"><summary>Can I cancel or return an order?</summary><p>Yes! You can cancel any order item directly from <strong>My Orders</strong> before the seller dispatches it to the hub. After delivery, you can raise a Return/Issue request directly for Admin review.</p></details>
          </div>
          <div class="panel">
            <h3 style="margin-bottom:12px;">Send an Inquiry</h3>
            <form id="support-form">
              <div class="form-grid">
                <div class="form-group"><label>Your Name</label><input class="input" name="name" required value="${KK.esc(u?.name || "")}" /></div>
                <div class="form-group"><label>Email</label><input class="input" name="email" type="email" required value="${KK.esc(u?.email || "")}" /></div>
              </div>
              <div class="form-group"><label>Topic</label><input class="input" name="subject" required placeholder="e.g., Bulk Diwali Gifting / Order Help" /></div>
              <div class="form-group"><label>Message</label><textarea class="textarea" name="message" rows="4" required placeholder="How can our Bhopal Hub team help you?"></textarea></div>
              <button class="btn btn-primary" style="width:100%;" type="submit">Submit to KalaKriti Support</button>
            </form>
            <div style="margin-top:18px;padding-top:14px;border-top:1px solid #f0e6d6;font-size:0.84rem;color:var(--ink-soft);">
              <strong>Collection Centre:</strong> MP Nagar Zone II, Bhopal (M.P.)<br />
              <strong>Helpline:</strong> +91 755 240 1014 · support@kalakriti.in
            </div>
          </div>
        </div>
      </div>
    `;
    document.getElementById("support-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await KK.api("/api/support", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) });
        e.target.reset();
        KK.toast("Message sent! Our Admin Hub team received your inquiry.", "success");
      } catch (err) { KK.toast(err.message, "error"); }
    });
  },
};
