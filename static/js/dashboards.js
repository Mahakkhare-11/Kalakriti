/* KalaKriti v2.0 — Seller Studio & Admin Collection Centre Hub (Full Production Consoles) */

window.KKDash = {
  /* =========================================================
     SELLER / ARTISAN STUDIO (#/seller/:tab)
     ========================================================= */
  async renderSeller(app, tab = "overview") {
    const KK = window.KK;
    if (!KK.state.user || KK.state.user.role !== "seller") {
      app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Sign in as an Artisan / Seller to access Seller Studio</h3></div></div>`;
      return;
    }

    const dash = await KK.api("/api/seller/dashboard");
    const s = dash.seller;
    const commPct = Math.round(dash.commission_rate * 100);
    let tabBody = "";

    if (tab === "overview") {
      const ordersData = await KK.api("/api/seller/orders");
      const actionNeeded = ordersData.items.filter((i) => i.status === "ordered" || i.status === "qc_failed");
      tabBody = `
        <div class="kpi-grid">
          <div class="kpi-card accent"><span>New Order Alerts</span><strong>${dash.orders.new_alerts}</strong><small>Send to Bhopal Hub</small></div>
          <div class="kpi-card"><span>Live Listings</span><strong>${dash.products.approved} / ${dash.products.total}</strong><small>${dash.products.pending} awaiting approval</small></div>
          <div class="kpi-card dark"><span>Paid Earnings</span><strong>${KK.inr(dash.orders.paid_earnings)}</strong><small>After ${commPct}% fee</small></div>
          <div class="kpi-card"><span>Pending Payouts</span><strong>${KK.inr(dash.orders.pending_earnings)}</strong><small>${dash.orders.in_transit} in QC / delivery</small></div>
        </div>
        ${actionNeeded.length ? `
          <div class="panel">
            <div class="panel-head"><h3>Orders Needing Dispatch to Collection Centre</h3><span class="tag tag-info">${actionNeeded.length} action needed</span></div>
            ${actionNeeded.map((item) => this.renderSellerOrderCard(item)).join("")}
          </div>
        ` : `<div class="panel empty-state"><h3>All caught up!</h3><p>No pending dispatches right now.</p></div>`}
        ${!s.premium_member ? `
          <div class="dark-calc-card" style="flex-direction:row;align-items:center;gap:24px;flex-wrap:wrap;">
            <div style="flex:1;min-width:260px;">
              <h3>Upgrade to Premium Artisan Membership</h3>
              <p style="font-size:0.92rem;color:rgba(252,246,235,0.82);margin-top:6px;">
                Lower commission to <strong>7%</strong> (instead of 10%), get <strong>free Featured promotions</strong> (normally ₹199), and priority QC checks.
              </p>
            </div>
            <button class="btn btn-primary" id="upgrade-premium-btn">Activate for ₹499/mo</button>
          </div>
        ` : `<div class="alert-banner success"><span><strong>★ Premium Membership Active</strong> — 7% commission, free Featured promotions &amp; priority QC checks until ${KK.esc(s.premium_until || "next month")}.</span></div>`}
      `;
    } else if (tab === "products") {
      const data = await KK.api("/api/seller/products");
      tabBody = `
        <div class="panel">
          <div class="panel-head">
            <h3>My Handcrafted Listings (${data.products.length})</h3>
            <button class="btn btn-primary btn-sm" id="btn-upload-product">+ Upload New Craft</button>
          </div>
          ${data.products.length === 0 ? `<div class="empty-state"><h3>No listings yet</h3></div>` : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Craft</th><th>Category</th><th>Price / MRP</th><th>Stock</th><th>Views</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  ${data.products.map((p) => `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:10px;">
                          <img class="thumb-sm" src="${KK.esc(p.image_url)}" alt="${KK.esc(p.title)}" />
                          <div>
                            <strong>${KK.esc(p.title)}</strong>
                            ${p.featured ? `<div><span class="tag tag-featured" style="margin-top:2px;">★ Featured</span></div>` : ""}
                            ${p.rejection_reason ? `<div style="font-size:0.75rem;color:var(--danger);">${KK.esc(p.rejection_reason)}</div>` : ""}
                          </div>
                        </div>
                      </td>
                      <td>${KK.esc(p.category)}</td>
                      <td><strong>${KK.inr(p.price)}</strong>${p.mrp ? ` <span class="mrp">${KK.inr(p.mrp)}</span>` : ""}</td>
                      <td>${p.stock}</td>
                      <td>${p.views_count || 0}</td>
                      <td><span class="tag ${p.verification_status === "approved" ? "tag-approved" : p.verification_status === "rejected" ? "tag-rejected" : "tag-pending"}">${KK.esc(p.verification_status)}</span></td>
                      <td>
                        <div class="row-actions">
                          <button class="btn btn-outline btn-xs" data-edit-prod='${KK.esc(JSON.stringify(p))}'>Edit</button>
                          ${p.verification_status === "approved" && !p.featured ? `<button class="btn btn-outline btn-xs" data-promote="${p.id}">Promote ${s.premium_member ? "(Free)" : "(₹199)"}</button>` : ""}
                          <button class="btn btn-danger-outline btn-xs" data-del-prod="${p.id}">Delete</button>
                        </div>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    } else if (tab === "orders") {
      const data = await KK.api("/api/seller/orders");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>Order Alerts &amp; Hub Dispatches (${data.items.length})</h3><span class="tag tag-sand">Ship only to Bhopal Collection Centre</span></div>
          ${data.items.length === 0 ? `<div class="empty-state"><h3>No orders yet</h3></div>` : data.items.map((item) => this.renderSellerOrderCard(item)).join("")}
        </div>
      `;
    } else if (tab === "earnings") {
      const data = await KK.api("/api/seller/earnings");
      tabBody = `
        <div class="kpi-grid">
          <div class="kpi-card"><span>Gross Craft Sales</span><strong>${KK.inr(dash.orders.gross_sales)}</strong></div>
          <div class="kpi-card"><span>Commission Rate</span><strong>${commPct}%</strong><small>${s.premium_member ? "Premium Rate" : "Standard Rate"}</small></div>
          <div class="kpi-card dark"><span>Net Paid to You</span><strong>${KK.inr(dash.orders.paid_earnings)}</strong></div>
          <div class="kpi-card accent"><span>Pending Release</span><strong>${KK.inr(dash.orders.pending_earnings)}</strong></div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Earnings &amp; Commission Ledger</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Order</th><th>Craft</th><th>Gross</th><th>Commission</th><th>You Receive</th><th>Status</th></tr></thead>
              <tbody>
                ${data.items.map((i) => `
                  <tr>
                    <td><strong>${KK.esc(i.order_code)}</strong></td>
                    <td>${KK.esc(i.product_title)}</td>
                    <td>${KK.inr(i.gross_amount)}</td>
                    <td style="color:var(--terracotta);">−${KK.inr(i.commission_amount)} (${Math.round(i.commission_rate * 100)}%)</td>
                    <td><strong>${KK.inr(i.seller_payout)}</strong></td>
                    <td><span class="tag ${i.payout_status === "released" ? "tag-success" : i.payout_status === "cancelled" ? "tag-danger" : "tag-pending"}">${KK.esc(i.payout_status)}</span></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    app.innerHTML = `
      <div class="container section-tight">
        <div class="dash-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <h2>${KK.esc(s.studio_name)}</h2>
              <span class="tag ${s.verified ? "tag-approved" : "tag-pending"}">${s.verified ? "✓ Verified Artisan" : "Verification Pending"}</span>
              ${s.premium_member ? `<span class="tag tag-premium">★ Premium (${commPct}% fee)</span>` : ""}
            </div>
            <p style="color:var(--ink-soft);font-size:0.92rem;">${KK.esc(s.name)} · ${KK.esc(s.city)} · ${KK.esc(s.craft_specialty || "Indian Handicrafts")}</p>
          </div>
          <button class="btn btn-primary btn-sm" id="hdr-upload-btn">+ Upload Craft</button>
        </div>
        ${!s.verified ? `<div class="alert-banner warn"><span><strong>Awaiting Admin Verification:</strong> Upload crafts now; they go live once Admin verifies your studio and listings.</span></div>` : ""}
        <div class="dash-tabs">
          <a class="dash-tab ${tab === "overview" ? "active" : ""}" href="#/seller/overview">Overview</a>
          <a class="dash-tab ${tab === "products" ? "active" : ""}" href="#/seller/products">My Products <span class="tab-count">${dash.products.total}</span></a>
          <a class="dash-tab ${tab === "orders" ? "active" : ""}" href="#/seller/orders">Orders &amp; Dispatch ${dash.orders.new_alerts > 0 ? `<span class="tab-count">${dash.orders.new_alerts}</span>` : ""}</a>
          <a class="dash-tab ${tab === "earnings" ? "active" : ""}" href="#/seller/earnings">Earnings &amp; Ledger</a>
          <a class="dash-tab" href="#/profile">Studio Profile</a>
        </div>
        ${tabBody}
      </div>
    `;

    document.getElementById("hdr-upload-btn")?.addEventListener("click", () => this.showProductFormModal(null));
    document.getElementById("btn-upload-product")?.addEventListener("click", () => this.showProductFormModal(null));
    document.getElementById("upgrade-premium-btn")?.addEventListener("click", async () => {
      try {
        await KK.api("/api/seller/membership/upgrade", { method: "POST" });
        await KK.refreshSession();
        KK.toast("Welcome to Premium! Commission lowered to 7%.", "success");
        this.renderSeller(app, tab);
      } catch (err) { KK.toast(err.message, "error"); }
    });
    app.querySelectorAll("[data-edit-prod]").forEach((btn) => {
      btn.addEventListener("click", () => this.showProductFormModal(JSON.parse(btn.dataset.editProd)));
    });
    app.querySelectorAll("[data-promote]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const res = await KK.api(`/api/seller/products/${btn.dataset.promote}/promote`, { method: "POST" });
          KK.toast(res.fee_charged ? `Featured! ₹${res.fee_charged} promotion recorded.` : "Featured for free (Premium benefit)!", "success");
          this.renderSeller(app, tab);
        } catch (err) { KK.toast(err.message, "error"); }
      });
    });
    app.querySelectorAll("[data-del-prod]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this craft listing?")) return;
        await KK.api(`/api/seller/products/${btn.dataset.delProd}`, { method: "DELETE" });
        KK.toast("Listing deleted.");
        this.renderSeller(app, tab);
      });
    });
    app.querySelectorAll("[data-ship-center]").forEach((btn) => {
      btn.addEventListener("click", () => this.showShipToCenterModal(btn.dataset.shipCenter, btn.dataset.title));
    });
  },

  renderSellerOrderCard(item) {
    const KK = window.KK;
    const canShip = item.status === "ordered" || item.status === "qc_failed";
    return `
      <div class="order-item-block">
        <div class="order-item-top">
          <div class="order-item-media">
            <img src="${KK.esc(item.product_image)}" alt="${KK.esc(item.product_title)}" />
            <div>
              <strong>${KK.esc(item.product_title)}</strong>
              <div style="font-size:0.82rem;color:var(--ink-muted);">${KK.esc(item.order_code)} · Customer in ${KK.esc(item.shipping_city)} · Qty ${item.quantity}</div>
              <div style="font-size:0.82rem;color:var(--ink-soft);">Price: ${KK.inr(item.gross_amount)} → You earn <strong>${KK.inr(item.seller_payout)}</strong> (${Math.round(item.commission_rate * 100)}% fee)</div>
            </div>
          </div>
          <div class="row-actions" style="align-items:center;">
            ${KK.statusBadge(item.status)}
            ${canShip ? `<button class="btn btn-primary btn-xs" data-ship-center="${item.id}" data-title="${KK.esc(item.product_title)}">Send to Collection Centre</button>` : ""}
          </div>
        </div>
        ${KK.renderMiniTracker(item)}
        ${item.qc_notes ? `<div class="qc-box" style="margin:6px 0 0;"><strong>QC Feedback:</strong> ${KK.esc(item.qc_notes)}</div>` : ""}
      </div>
    `;
  },

  showProductFormModal(existing = null) {
    const KK = window.KK;
    let selectedPreset = existing ? existing.image_url : KK.PRESET_IMAGES[0].url;
    let uploadedDataUrl = "";
    const categories = KK.state.meta?.categories || ["Painting", "Pottery"];

    KK.openModal(`
      <h2 style="margin-bottom:6px;">${existing ? "Edit Handcrafted Listing" : "Upload New Handcrafted Product"}</h2>
      <p style="font-size:0.88rem;color:var(--ink-soft);margin-bottom:16px;">${existing ? "Update pricing, stock, dimensions, or craft image." : "New products enter the Admin verification queue before going live."}</p>
      <form id="prod-form">
        <div class="form-grid">
          <div class="form-group"><label>Title</label><input class="input" name="title" required value="${KK.esc(existing?.title || "")}" /></div>
          <div class="form-group"><label>Category</label>
            <select class="select" name="category">${categories.map((c) => `<option value="${KK.esc(c)}" ${existing?.category === c ? "selected" : ""}>${KK.esc(c)}</option>`).join("")}</select>
          </div>
          <div class="form-group"><label>Selling Price (₹)</label><input class="input" name="price" type="number" min="50" required value="${existing?.price || ""}" /></div>
          <div class="form-group"><label>MRP (₹, optional)</label><input class="input" name="mrp" type="number" min="50" value="${existing?.mrp || ""}" /></div>
          <div class="form-group"><label>Stock Qty</label><input class="input" name="stock" type="number" min="0" required value="${existing?.stock ?? 5}" /></div>
          <div class="form-group"><label>Dispatch Days to Hub</label><input class="input" name="dispatch_days" type="number" min="1" max="14" value="${existing?.dispatch_days || 3}" /></div>
          <div class="form-group"><label>Materials</label><input class="input" name="materials" value="${KK.esc(existing?.materials || "")}" /></div>
          <div class="form-group"><label>Dimensions</label><input class="input" name="dimensions" value="${KK.esc(existing?.dimensions || "")}" placeholder="e.g., 12 × 16 in" /></div>
          <div class="form-group"><label>Origin City</label><input class="input" name="origin" value="${KK.esc(existing?.origin || KK.state.user.city)}" /></div>
          <div class="form-group"><label>Care Instructions</label><input class="input" name="care_instructions" value="${KK.esc(existing?.care_instructions || "Wipe gently with a dry soft cloth.")}" /></div>
        </div>
        <div class="form-group"><label>Description</label><textarea class="textarea" name="description" rows="3" required>${KK.esc(existing?.description || "")}</textarea></div>
        <div class="form-group">
          <label>Upload New Photo (or pick a sample)</label>
          <input class="input" type="file" id="prod-file-input" accept="image/png,image/jpeg,image/webp" />
          <div class="preset-grid">
            ${KK.PRESET_IMAGES.slice(0, 8).map((img) => `
              <button type="button" class="preset-thumb ${selectedPreset === img.url ? "active" : ""}" data-preset="${KK.esc(img.url)}" title="${KK.esc(img.label)}">
                <img src="${KK.esc(img.url)}" alt="${KK.esc(img.label)}" />
              </button>
            `).join("")}
          </div>
        </div>
        <button class="btn btn-primary" style="width:100%;" type="submit">${existing ? "Save Changes" : "Submit for Admin Verification"}</button>
      </form>
    `, true);

    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedPreset = btn.dataset.preset;
        uploadedDataUrl = "";
        document.querySelectorAll(".preset-thumb").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    document.getElementById("prod-file-input").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { uploadedDataUrl = reader.result; document.querySelectorAll(".preset-thumb").forEach((b) => b.classList.remove("active")); };
      reader.readAsDataURL(file);
    });
    document.getElementById("prod-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = {
        ...Object.fromEntries(fd.entries()),
        price: Number(fd.get("price")),
        mrp: fd.get("mrp") ? Number(fd.get("mrp")) : 0,
        stock: Number(fd.get("stock")),
        dispatch_days: Number(fd.get("dispatch_days") || 3),
        image_url: selectedPreset,
        image_data: uploadedDataUrl,
      };
      try {
        if (existing) {
          await KK.api(`/api/seller/products/${existing.id}`, { method: "PUT", body });
          KK.toast("Listing updated!", "success");
        } else {
          await KK.api("/api/seller/products", { method: "POST", body });
          KK.toast("Craft submitted for Admin verification!", "success");
        }
        KK.closeModal();
        KK.go("seller/products");
      } catch (err) { KK.toast(err.message, "error"); }
    });
  },

  showShipToCenterModal(itemId, title) {
    const KK = window.KK;
    const defaultSlip = `BPL-HUB-${String(itemId).padStart(4, "0")}`;
    KK.openModal(`
      <h2 style="margin-bottom:6px;">Dispatch to Collection Centre</h2>
      <p style="font-size:0.9rem;color:var(--ink-soft);margin-bottom:16px;">Sending <strong>${KK.esc(title)}</strong> to <strong>KalaKriti Bhopal Collection Centre</strong>.</p>
      <form id="ship-center-form">
        <div class="form-group"><label>Courier / Dispatch Slip #</label><input class="input" name="shipping_slip" required value="${defaultSlip}" /></div>
        <div class="form-group"><label>Packaging Note</label><textarea class="textarea" name="note" rows="2" placeholder="Bubble/kraft wrap & authenticity card included."></textarea></div>
        <button class="btn btn-primary" style="width:100%;" type="submit">Confirm Dispatch to Hub (Step 6)</button>
      </form>
    `);
    document.getElementById("ship-center-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await KK.api(`/api/seller/order-items/${itemId}/ship-to-center`, { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) });
        KK.closeModal();
        KK.toast("Dispatched to Bhopal Hub for QC check!", "success");
        KK.render();
      } catch (err) { KK.toast(err.message, "error"); }
    });
  },

  /* =========================================================
     ADMIN · COLLECTION CENTRE, USERS, COUPONS & TICKETS (#/admin/:tab)
     ========================================================= */
  async renderAdmin(app, tab = "overview") {
    const KK = window.KK;
    if (!KK.state.user || KK.state.user.role !== "admin") {
      app.innerHTML = `<div class="container section"><div class="panel empty-state"><h3>Admin access required</h3></div></div>`;
      return;
    }

    const dash = await KK.api("/api/admin/dashboard");
    const q = dash.queues;
    const rev = dash.revenue;
    let tabBody = "";

    if (tab === "overview") {
      const maxRev = Math.max(rev.commission, rev.handling_fee, rev.featured_promotion, rev.premium_membership, 1);
      tabBody = `
        <div class="kpi-grid">
          <div class="kpi-card dark"><span>Platform Revenue</span><strong>${KK.inr(rev.total)}</strong><small>+${KK.inr(rev.projected_commission)} projected fee</small></div>
          <div class="kpi-card accent"><span>Awaiting QC Check</span><strong>${q.qc_queue}</strong><small>At Bhopal Collection Hub</small></div>
          <div class="kpi-card"><span>Pending Approvals</span><strong>${q.pending_sellers + q.pending_products}</strong><small>${q.pending_sellers} sellers · ${q.pending_products} crafts</small></div>
          <div class="kpi-card"><span>Open Support / Returns</span><strong>${q.open_tickets}</strong><small>${q.total_users} total users</small></div>
        </div>
        <div class="bm-layout">
          <div class="panel">
            <div class="panel-head"><h3>Business Model Revenue Streams</h3><span class="tag tag-sand">Live SQLite</span></div>
            <div class="rev-bars">
              <div class="rev-bar-row"><div class="rev-bar-label"><span>Commission (10% / 7% Pro)</span><span>${KK.inr(rev.commission)}</span></div><div class="rev-track"><div class="rev-fill" style="width:${Math.max(4, Math.round((rev.commission / maxRev) * 100))}%"></div></div></div>
              <div class="rev-bar-row"><div class="rev-bar-label"><span>Order Handling &amp; QC (₹49)</span><span>${KK.inr(rev.handling_fee)}</span></div><div class="rev-track"><div class="rev-fill sage" style="width:${Math.max(4, Math.round((rev.handling_fee / maxRev) * 100))}%"></div></div></div>
              <div class="rev-bar-row"><div class="rev-bar-label"><span>Featured Promotions (₹199)</span><span>${KK.inr(rev.featured_promotion)}</span></div><div class="rev-track"><div class="rev-fill ochre" style="width:${Math.max(4, Math.round((rev.featured_promotion / maxRev) * 100))}%"></div></div></div>
              <div class="rev-bar-row"><div class="rev-bar-label"><span>Premium Memberships (₹499)</span><span>${KK.inr(rev.premium_membership)}</span></div><div class="rev-track"><div class="rev-fill dark" style="width:${Math.max(4, Math.round((rev.premium_membership / maxRev) * 100))}%"></div></div></div>
            </div>
          </div>
          <div class="sand-card">
            <h3>Quick Hub Actions</h3>
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
              <a class="btn btn-primary btn-sm" href="#/admin/qc">Inspect QC Queue (${q.qc_queue})</a>
              <a class="btn btn-dark btn-sm" href="#/admin/products">Verify Products (${q.pending_products})</a>
              <a class="btn btn-outline btn-sm" href="#/admin/sellers">Verify Artisans (${q.pending_sellers})</a>
              <a class="btn btn-outline btn-sm" href="#/admin/coupons">Manage Promo Coupons</a>
              <a class="btn btn-outline btn-sm" href="#/admin/tickets">Support &amp; Returns (${q.open_tickets})</a>
            </div>
            <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-accent);font-size:0.84rem;">
              Total GMV: <strong>${KK.inr(rev.total_gmv)}</strong> · Paid to Artisans: <strong>${KK.inr(rev.seller_payouts)}</strong>
            </div>
          </div>
        </div>
      `;
    } else if (tab === "qc") {
      const stage = this._adminStage || "all";
      const data = await KK.api(`/api/admin/orders?status=${stage}`);
      tabBody = `
        <div class="panel">
          <div class="panel-head">
            <h3>QC, Dispatch, Delivery &amp; Payout Pipeline</h3>
            <select class="select sort-select" id="admin-stage-filter">
              <option value="all" ${stage === "all" ? "selected" : ""}>All Stages</option>
              <option value="sent_to_center" ${stage === "sent_to_center" ? "selected" : ""}>Awaiting QC (6→7)</option>
              <option value="qc_passed" ${stage === "qc_passed" ? "selected" : ""}>Ready Dispatch (7→8)</option>
              <option value="out_for_delivery" ${stage === "out_for_delivery" ? "selected" : ""}>Delivering (8→9)</option>
              <option value="delivered" ${stage === "delivered" ? "selected" : ""}>Ready Payout (9→10)</option>
              <option value="return_requested" ${stage === "return_requested" ? "selected" : ""}>Return Requests</option>
              <option value="cancelled" ${stage === "cancelled" ? "selected" : ""}>Cancelled</option>
            </select>
          </div>
          ${data.items.length === 0 ? `<div class="empty-state"><h3>No orders in this stage</h3></div>` : data.items.map((item) => `
            <div class="order-item-block">
              <div class="order-item-top">
                <div class="order-item-media">
                  <img src="${KK.esc(item.product_image)}" alt="${KK.esc(item.product_title)}" />
                  <div>
                    <strong>${KK.esc(item.product_title)}</strong>
                    <div style="font-size:0.82rem;color:var(--ink-muted);">${KK.esc(item.order_code)} · ${KK.esc(item.studio_name)} → ${KK.esc(item.shipping_name)} (${KK.esc(item.shipping_city)})</div>
                    <div style="font-size:0.8rem;color:var(--ink-soft);">Gross ${KK.inr(item.gross_amount)} · Fee ${KK.inr(item.commission_amount)} · Payout <strong>${KK.inr(item.seller_payout)}</strong></div>
                  </div>
                </div>
                <div class="row-actions" style="align-items:center;">
                  ${KK.statusBadge(item.status)}
                  ${item.status === "sent_to_center" ? `<button class="btn btn-primary btn-xs" data-qc-id="${item.id}" data-qc-title="${KK.esc(item.product_title)}">Inspect QC</button>` : ""}
                  ${item.status === "qc_passed" ? `<button class="btn btn-dark btn-xs" data-dispatch="${item.id}">Dispatch (Step 8)</button>` : ""}
                  ${item.status === "out_for_delivery" ? `<button class="btn btn-sage btn-xs" data-deliver="${item.id}">Mark Delivered (9)</button>` : ""}
                  ${item.status === "delivered" ? `<button class="btn btn-primary btn-xs" data-payout="${item.id}" data-amt="${item.seller_payout}">Release ${KK.inr(item.seller_payout)}</button>` : ""}
                  <a class="btn btn-outline btn-xs" href="#/invoice/${KK.esc(item.order_code)}">Invoice</a>
                </div>
              </div>
              ${KK.renderMiniTracker(item)}
              ${item.qc_notes ? `<div class="qc-box" style="margin:6px 0 0;"><strong>QC Record ${item.qc_seal_id ? `(${KK.esc(item.qc_seal_id)})` : ""}:</strong> ${KK.esc(item.qc_notes)}</div>` : ""}
            </div>
          `).join("")}
        </div>
      `;
    } else if (tab === "products") {
      const data = await KK.api("/api/admin/products");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>Product Verification (${data.products.length})</h3></div>
          ${data.products.length === 0 ? `<div class="empty-state"><h3>No products submitted yet</h3></div>` : `
          <div class="table-wrap"><table><thead><tr><th>Craft</th><th>Artisan</th><th>Price</th><th>Status</th><th>Actions</th></tr></thead><tbody>
            ${data.products.map((p) => `
              <tr>
                <td><div style="display:flex;align-items:center;gap:10px;"><img class="thumb-sm" src="${KK.esc(p.image_url)}" /><div><strong>${KK.esc(p.title)}</strong><div style="font-size:0.78rem;color:var(--ink-muted);">${KK.esc(p.category)}</div></div></div></td>
                <td>${KK.esc(p.studio_name)}</td>
                <td><strong>${KK.inr(p.price)}</strong></td>
                <td><span class="tag ${p.verification_status === "approved" ? "tag-approved" : p.verification_status === "rejected" ? "tag-rejected" : "tag-pending"}">${KK.esc(p.verification_status)}</span></td>
                <td><div class="row-actions">${p.verification_status !== "approved" ? `<button class="btn btn-sage btn-xs" data-approve-prod="${p.id}">Approve</button>` : ""}${p.verification_status !== "rejected" ? `<button class="btn btn-danger-outline btn-xs" data-reject-prod="${p.id}">Reject</button>` : ""}</div></td>
              </tr>
            `).join("")}
          </tbody></table></div>
          `}
        </div>
      `;
    } else if (tab === "sellers") {
      const data = await KK.api("/api/admin/sellers");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>Artisan Verification (${data.sellers.length})</h3></div>
          ${data.sellers.length === 0 ? `<div class="empty-state"><h3>No artisan studios registered yet</h3></div>` : `
          <div class="table-wrap"><table><thead><tr><th>Studio</th><th>Specialty</th><th>Crafts</th><th>Status</th><th>Paid</th><th>Action</th></tr></thead><tbody>
            ${data.sellers.map((s) => `
              <tr>
                <td><strong>${KK.esc(s.studio_name)}</strong><div style="font-size:0.79rem;color:var(--ink-muted);">${KK.esc(s.name)} · ${KK.esc(s.city)}</div></td>
                <td>${KK.esc(s.craft_specialty)}</td>
                <td>${s.product_count}</td>
                <td><span class="tag ${s.verified ? "tag-approved" : "tag-pending"}">${s.verified ? "Verified" : "Pending"}</span> ${s.premium_member ? `<span class="tag tag-premium">Pro</span>` : ""}</td>
                <td><strong>${KK.inr(s.total_paid)}</strong></td>
                <td><button class="btn ${s.verified ? "btn-outline" : "btn-sage"} btn-xs" data-verify-seller="${s.id}" data-next="${s.verified ? "0" : "1"}">${s.verified ? "Revoke" : "Verify Artisan"}</button></td>
              </tr>
            `).join("")}
          </tbody></table></div>
          `}
        </div>
      `;
    } else if (tab === "coupons") {
      const data = await KK.api("/api/admin/coupons");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>Promo Coupons Manager</h3><button class="btn btn-primary btn-sm" id="new-coupon-btn">+ Create Coupon</button></div>
          ${data.coupons.length === 0 ? `<div class="empty-state"><h3>No promo coupons yet</h3><p>Click + Create Coupon to launch your first offer.</p></div>` : `
          <div class="table-wrap"><table><thead><tr><th>Code</th><th>Offer</th><th>Min Order</th><th>Used</th><th>Status</th><th>Actions</th></tr></thead><tbody>
            ${data.coupons.map((c) => `
              <tr>
                <td><strong style="letter-spacing:0.04em;">${KK.esc(c.code)}</strong></td>
                <td>${KK.esc(c.description)}</td>
                <td>${KK.inr(c.min_order)}</td>
                <td>${c.usage_count}${c.usage_limit ? ` / ${c.usage_limit}` : ""}</td>
                <td><span class="tag ${c.active ? "tag-approved" : "tag-sand"}">${c.active ? "Active" : "Paused"}</span></td>
                <td><div class="row-actions"><button class="btn btn-outline btn-xs" data-toggle-coupon="${c.id}">${c.active ? "Pause" : "Activate"}</button><button class="btn btn-danger-outline btn-xs" data-del-coupon="${c.id}">Delete</button></div></td>
              </tr>
            `).join("")}
          </tbody></table></div>
          `}
        </div>
      `;
    } else if (tab === "tickets") {
      const data = await KK.api("/api/admin/tickets");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>Support Inquiries &amp; Return Requests (${data.tickets.length})</h3></div>
          ${data.tickets.length === 0 ? `<div class="empty-state"><h3>No tickets</h3></div>` : data.tickets.map((t) => `
            <div class="order-item-block">
              <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
                <div><strong>${KK.esc(t.subject)}</strong> <span class="tag ${t.type === "return" ? "tag-danger" : "tag-info"}">${KK.esc(t.type)}</span></div>
                <span class="tag ${t.status === "resolved" ? "tag-success" : "tag-pending"}">${KK.esc(t.status)}</span>
              </div>
              <p style="font-size:0.88rem;color:var(--ink-soft);margin-bottom:6px;">${KK.esc(t.message)}</p>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:0.8rem;color:var(--ink-muted);">
                <span>From: ${KK.esc(t.name)} (${KK.esc(t.email)}) · ${KK.formatDate(t.created_at)}</span>
                ${t.status !== "resolved" ? `<button class="btn btn-sage btn-xs" data-resolve-ticket="${t.id}">Mark Resolved</button>` : `<span>Note: ${KK.esc(t.admin_note)}</span>`}
              </div>
            </div>
          `).join("")}
        </div>
      `;
    } else if (tab === "users") {
      const data = await KK.api("/api/admin/users");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>All Registered Users (${data.users.length})</h3></div>
          <div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>City</th><th>Status</th><th>Action</th></tr></thead><tbody>
            ${data.users.map((u) => `
              <tr>
                <td><strong>${KK.esc(u.name)}</strong>${u.studio_name ? `<div style="font-size:0.78rem;color:var(--ink-muted);">${KK.esc(u.studio_name)}</div>` : ""}</td>
                <td>${KK.esc(u.email)}</td>
                <td><span class="tag tag-sand">${KK.esc(u.role)}</span></td>
                <td>${KK.esc(u.city || "—")}</td>
                <td><span class="tag ${u.active ? "tag-approved" : "tag-danger"}">${u.active ? "Active" : "Suspended"}</span></td>
                <td>${u.role !== "admin" ? `<button class="btn btn-outline btn-xs" data-toggle-user="${u.id}">${u.active ? "Suspend" : "Restore"}</button>` : "—"}</td>
              </tr>
            `).join("")}
          </tbody></table></div>
        </div>
      `;
    } else if (tab === "revenue") {
      const data = await KK.api("/api/admin/revenue");
      tabBody = `
        <div class="panel">
          <div class="panel-head"><h3>Platform Revenue &amp; Payout Ledger</h3></div>
          ${data.transactions.length === 0 ? `<div class="empty-state"><h3>No transactions yet</h3><p>Platform fees, promotions, memberships, and payouts will appear here.</p></div>` : `
          <div class="table-wrap"><table><thead><tr><th>Date</th><th>Stream</th><th>Description</th><th>Artisan</th><th>Amount</th></tr></thead><tbody>
            ${data.transactions.map((t) => `
              <tr>
                <td style="white-space:nowrap;">${KK.formatDate(t.created_at)}</td>
                <td><span class="tag ${t.type === "seller_payout" ? "tag-sand" : "tag-info"}">${KK.esc(t.type.replace("_", " "))}</span></td>
                <td>${KK.esc(t.description)}</td>
                <td>${KK.esc(t.studio_name || "—")}</td>
                <td><strong style="color:${t.type === "seller_payout" ? "var(--ink-muted)" : "var(--sage)"};">${t.type === "seller_payout" ? "−" : "+"}${KK.inr(t.amount)}</strong></td>
              </tr>
            `).join("")}
          </tbody></table></div>
          `}
        </div>
      `;
    }

    app.innerHTML = `
      <div class="container section-tight">
        <div class="dash-header">
          <div><h2>KalaKriti Admin &amp; Collection Centre Hub</h2><p style="color:var(--ink-soft);font-size:0.92rem;">Bhopal Central Hub — QC, Verification, Coupons, Returns, Users &amp; Revenue</p></div>
          <span class="tag tag-approved">Hub Online</span>
        </div>
        <div class="dash-tabs">
          <a class="dash-tab ${tab === "overview" ? "active" : ""}" href="#/admin/overview">Overview</a>
          <a class="dash-tab ${tab === "qc" ? "active" : ""}" href="#/admin/qc">QC &amp; Orders ${q.qc_queue > 0 ? `<span class="tab-count">${q.qc_queue}</span>` : ""}</a>
          <a class="dash-tab ${tab === "products" ? "active" : ""}" href="#/admin/products">Products ${q.pending_products > 0 ? `<span class="tab-count">${q.pending_products}</span>` : ""}</a>
          <a class="dash-tab ${tab === "sellers" ? "active" : ""}" href="#/admin/sellers">Artisans ${q.pending_sellers > 0 ? `<span class="tab-count">${q.pending_sellers}</span>` : ""}</a>
          <a class="dash-tab ${tab === "coupons" ? "active" : ""}" href="#/admin/coupons">Coupons</a>
          <a class="dash-tab ${tab === "tickets" ? "active" : ""}" href="#/admin/tickets">Support &amp; Returns ${q.open_tickets > 0 ? `<span class="tab-count">${q.open_tickets}</span>` : ""}</a>
          <a class="dash-tab ${tab === "users" ? "active" : ""}" href="#/admin/users">Users</a>
          <a class="dash-tab ${tab === "revenue" ? "active" : ""}" href="#/admin/revenue">Ledger</a>
        </div>
        ${tabBody}
      </div>
    `;

    document.getElementById("admin-stage-filter")?.addEventListener("change", (e) => { this._adminStage = e.target.value; this.renderAdmin(app, tab); });
    app.querySelectorAll("[data-qc-id]").forEach((b) => b.addEventListener("click", () => this.showQCModal(b.dataset.qcId, b.dataset.qcTitle)));
    app.querySelectorAll("[data-dispatch]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/order-items/${b.dataset.dispatch}/dispatch`, { method: "POST", body: {} }); KK.toast("Dispatched (Step 8)!", "success"); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-deliver]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/order-items/${b.dataset.deliver}/deliver`, { method: "POST", body: {} }); KK.toast("Marked delivered (Step 9)!", "success"); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-payout]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/order-items/${b.dataset.payout}/payout`, { method: "POST", body: {} }); KK.toast(`Payout ${KK.inr(b.dataset.amt)} released (Step 10)!`, "success"); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-approve-prod]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/products/${b.dataset.approveProd}/verify`, { method: "POST", body: { action: "approve" } }); KK.toast("Product approved!", "success"); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-reject-prod]").forEach((b) => b.addEventListener("click", async () => { const reason = prompt("Rejection reason:", "Please upload clearer handmade photos."); if (reason === null) return; await KK.api(`/api/admin/products/${b.dataset.rejectProd}/verify`, { method: "POST", body: { action: "reject", reason } }); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-verify-seller]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/sellers/${b.dataset.verifySeller}/verify`, { method: "POST", body: { verified: b.dataset.next === "1" } }); KK.toast("Seller status updated.", "success"); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-toggle-user]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/users/${b.dataset.toggleUser}/toggle-active`, { method: "POST" }); KK.toast("User status updated."); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-toggle-coupon]").forEach((b) => b.addEventListener("click", async () => { await KK.api(`/api/admin/coupons/${b.dataset.toggleCoupon}/toggle`, { method: "POST" }); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-del-coupon]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Delete coupon?")) return; await KK.api(`/api/admin/coupons/${b.dataset.delCoupon}`, { method: "DELETE" }); this.renderAdmin(app, tab); }));
    app.querySelectorAll("[data-resolve-ticket]").forEach((b) => b.addEventListener("click", async () => { const note = prompt("Resolution note for user:", "Resolved and processed by Bhopal Hub."); if (note === null) return; await KK.api(`/api/admin/tickets/${b.dataset.resolveTicket}/resolve`, { method: "POST", body: { admin_note: note } }); KK.toast("Ticket resolved!", "success"); this.renderAdmin(app, tab); }));
    document.getElementById("new-coupon-btn")?.addEventListener("click", () => {
      KK.openModal(`
        <h3 style="margin-bottom:14px;">Create Promo Coupon</h3>
        <form id="new-coupon-form">
          <div class="form-grid">
            <div class="form-group"><label>Coupon Code</label><input class="input" name="code" required placeholder="DIWALI20" style="text-transform:uppercase;" /></div>
            <div class="form-group"><label>Type</label><select class="select" name="discount_type"><option value="percent">Percentage (%)</option><option value="flat">Flat Amount (₹)</option></select></div>
            <div class="form-group"><label>Discount Value</label><input class="input" name="discount_value" type="number" min="1" required /></div>
            <div class="form-group"><label>Min Order (₹)</label><input class="input" name="min_order" type="number" min="0" value="500" /></div>
            <div class="form-group"><label>Max Discount (₹, 0 = none)</label><input class="input" name="max_discount" type="number" min="0" value="300" /></div>
            <div class="form-group"><label>Usage Limit (0 = unlimited)</label><input class="input" name="usage_limit" type="number" min="0" value="100" /></div>
          </div>
          <div class="form-group"><label>Description</label><input class="input" name="description" placeholder="Festive 20% discount on handmade crafts" /></div>
          <button class="btn btn-primary" style="width:100%;" type="submit">Create Coupon</button>
        </form>
      `);
      document.getElementById("new-coupon-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await KK.api("/api/admin/coupons", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) });
          KK.closeModal();
          KK.toast("Coupon created!", "success");
          this.renderAdmin(app, "coupons");
        } catch (err) { KK.toast(err.message, "error"); }
      });
    });
  },

  showQCModal(itemId, title) {
    const KK = window.KK;
    KK.openModal(`
      <h2 style="margin-bottom:6px;">Quality &amp; Packaging Inspection (Step 7)</h2>
      <p style="font-size:0.9rem;color:var(--ink-soft);margin-bottom:16px;">Inspecting <strong>${KK.esc(title)}</strong> at Bhopal Collection Centre.</p>
      <form id="qc-form">
        <label class="checklist-item"><input type="checkbox" name="chk" value="authenticity" checked /><span>Authentic handmade craft (matches listing)</span></label>
        <label class="checklist-item"><input type="checkbox" name="chk" value="finish" checked /><span>Finish, color &amp; structural quality intact</span></label>
        <label class="checklist-item"><input type="checkbox" name="chk" value="packaging" checked /><span>Damage-proof inner &amp; outer packaging applied</span></label>
        <label class="checklist-item"><input type="checkbox" name="chk" value="labelling" checked /><span>KalaKriti QC Seal &amp; artisan card inserted</span></label>
        <div class="form-group" style="margin-top:10px;"><label>Inspection Notes</label><textarea class="textarea" name="notes" rows="2" placeholder="Record condition and packaging notes..."></textarea></div>
        <div style="display:flex;gap:10px;">
          <button class="btn btn-sage" style="flex:1;" type="button" id="qc-pass-btn">✓ Pass QC &amp; Apply Seal</button>
          <button class="btn btn-danger" type="button" id="qc-fail-btn">✕ Fail &amp; Return</button>
        </div>
      </form>
    `);
    const submit = async (result) => {
      const form = document.getElementById("qc-form");
      const checklist = [...form.querySelectorAll('input[name="chk"]:checked')].map((i) => i.value);
      const notes = form.querySelector("textarea").value.trim();
      try {
        const res = await KK.api(`/api/admin/order-items/${itemId}/qc`, { method: "POST", body: { result, checklist, notes } });
        KK.closeModal();
        KK.toast(result === "pass" ? `QC Passed! Seal ${res.qc_seal_id} applied.` : "QC Failed — Artisan alerted.", result === "pass" ? "success" : "info");
        KK.render();
      } catch (err) { KK.toast(err.message, "error"); }
    };
    document.getElementById("qc-pass-btn").addEventListener("click", () => submit("pass"));
    document.getElementById("qc-fail-btn").addEventListener("click", () => submit("fail"));
  },
};
