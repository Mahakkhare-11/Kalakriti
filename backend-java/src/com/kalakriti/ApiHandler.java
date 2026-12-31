package com.kalakriti;

import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Full REST API Controller for KalaKriti v2.0 in pure Java 25 + SQLite JDBC.
 */
public final class ApiHandler {
    private static final String SESSION_COOKIE = "kalakriti_session";
    private static final Pattern DATA_URL_RE = Pattern.compile("^data:image/(png|jpeg|jpg|webp);base64,(.+)$", Pattern.DOTALL);
    private static final Pattern EMAIL_RE = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    private final Path uploadDir;

    public ApiHandler(Path uploadDir) {
        this.uploadDir = uploadDir;
    }

    public void handle(HttpExchange ex) throws IOException {
        String method = ex.getRequestMethod().toUpperCase(Locale.ROOT);
        String path = ex.getRequestURI().getPath();
        Map<String, String> qs = parseQuery(ex.getRequestURI().getRawQuery());

        try {
            switch (method) {
                case "GET" -> handleGet(ex, path, qs);
                case "POST" -> handlePost(ex, path, readJsonBody(ex));
                case "PUT" -> handlePut(ex, path, readJsonBody(ex));
                case "DELETE" -> handleDelete(ex, path);
                default -> sendError(ex, 405, "Method not allowed.");
            }
        } catch (IllegalArgumentException e) {
            sendError(ex, 400, e.getMessage());
        } catch (Exception e) {
            e.printStackTrace();
            sendError(ex, 500, "Server error: " + e.getMessage());
        }
    }

    // ==================== GET ====================

    private void handleGet(HttpExchange ex, String path, Map<String, String> qs) throws Exception {
        try (Connection conn = Db.connect()) {
            if (path.equals("/api/meta")) {
                boolean needsAdminSetup = Db.queryInt(conn, "SELECT COUNT(*) FROM users WHERE role='admin'") == 0;
                sendJson(ex, 200, Json.mapOf(
                    "categories", Db.CATEGORIES,
                    "workflow_steps", Db.WORKFLOW_STEPS,
                    "backend", "Java 25 (Virtual Threads + SQLite JDBC)",
                    "needs_admin_setup", needsAdminSetup,
                    "business_model", Json.mapOf(
                        "standard_commission_rate", Db.STANDARD_COMMISSION_RATE,
                        "premium_commission_rate", Db.PREMIUM_COMMISSION_RATE,
                        "handling_fee", Db.HANDLING_FEE_FLAT,
                        "featured_promo_fee", Db.FEATURED_PROMO_FEE,
                        "premium_membership_fee", Db.PREMIUM_MEMBERSHIP_FEE
                    )
                ));
                return;
            }

            if (path.equals("/api/delivery-estimate")) {
                sendJson(ex, 200, estimateDelivery(qs.getOrDefault("pincode", "")));
                return;
            }

            if (path.equals("/api/coupons/active")) {
                var rows = Db.queryList(conn,
                    "SELECT code, description, discount_type, discount_value, min_order, max_discount FROM coupons WHERE active=1 ORDER BY min_order ASC");
                sendJson(ex, 200, Json.mapOf("coupons", rows));
                return;
            }

            if (path.equals("/api/stats")) {
                sendJson(ex, 200, Json.mapOf(
                    "verified_artisans", Db.queryInt(conn, "SELECT COUNT(*) FROM users WHERE role='seller' AND verified=1 AND active=1"),
                    "verified_products", Db.queryInt(conn, "SELECT COUNT(*) FROM products WHERE verification_status='approved'"),
                    "qc_checked_orders", Db.queryInt(conn, "SELECT COUNT(*) FROM order_items WHERE status IN ('qc_passed','out_for_delivery','delivered','payout_released')"),
                    "total_orders", Db.queryInt(conn, "SELECT COUNT(*) FROM orders")
                ));
                return;
            }

            if (path.equals("/api/auth/me")) {
                Map<String, Object> user = getCurrentUser(conn, ex);
                if (user == null) {
                    sendJson(ex, 200, Json.mapOf("user", null, "cart_count", 0, "wishlist_ids", List.of(), "unread_notifications", 0));
                    return;
                }
                int uid = Db.asInt(user.get("id"));
                int cartCount = Db.queryInt(conn, "SELECT COALESCE(SUM(quantity), 0) FROM cart_items WHERE user_id=?", uid);
                int unread = Db.queryInt(conn, "SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0", uid);
                var wRows = Db.queryList(conn, "SELECT product_id FROM wishlist WHERE user_id=?", uid);
                List<Integer> wIds = new ArrayList<>();
                for (var r : wRows) wIds.add(Db.asInt(r.get("product_id")));
                sendJson(ex, 200, Json.mapOf("user", user, "cart_count", cartCount, "wishlist_ids", wIds, "unread_notifications", unread));
                return;
            }

            if (path.equals("/api/products")) {
                String q = qs.getOrDefault("q", "").trim();
                String category = qs.getOrDefault("category", "").trim();
                String featured = qs.getOrDefault("featured", "");
                String inStock = qs.getOrDefault("in_stock", "");
                int minPrice = Db.asInt(qs.get("min_price"));
                int maxPrice = Db.asInt(qs.get("max_price"));
                String sort = qs.getOrDefault("sort", "featured").trim();
                String sellerId = qs.getOrDefault("seller_id", "");

                Set<Integer> wishSet = new HashSet<>();
                Map<String, Object> user = getCurrentUser(conn, ex);
                if (user != null) {
                    for (var r : Db.queryList(conn, "SELECT product_id FROM wishlist WHERE user_id=?", Db.asInt(user.get("id")))) {
                        wishSet.add(Db.asInt(r.get("product_id")));
                    }
                }

                StringBuilder sql = new StringBuilder("""
                    SELECT p.*, u.name AS seller_name, u.studio_name, u.city AS seller_city,
                           u.verified AS seller_verified, u.premium_member AS seller_premium,
                           COALESCE(ROUND(AVG(r.rating), 1), 0) AS avg_rating,
                           COUNT(DISTINCT r.id) AS review_count
                    FROM products p
                    JOIN users u ON u.id = p.seller_id
                    LEFT JOIN reviews r ON r.product_id = p.id
                    WHERE p.verification_status = 'approved' AND u.verified = 1 AND u.active = 1
                """);
                List<Object> params = new ArrayList<>();
                if (!q.isEmpty()) {
                    sql.append(" AND (p.title LIKE ? OR p.description LIKE ? OR p.origin LIKE ? OR p.materials LIKE ? OR u.studio_name LIKE ?)");
                    String like = "%" + q + "%";
                    for (int i = 0; i < 5; i++) params.add(like);
                }
                if (!category.isEmpty() && !"All".equals(category)) {
                    sql.append(" AND p.category = ?");
                    params.add(category);
                }
                if ("1".equals(featured)) sql.append(" AND p.featured = 1");
                if ("1".equals(inStock)) sql.append(" AND p.stock > 0");
                if (minPrice > 0) { sql.append(" AND p.price >= ?"); params.add(minPrice); }
                if (maxPrice > 0) { sql.append(" AND p.price <= ?"); params.add(maxPrice); }
                if (sellerId.matches("\\d+")) { sql.append(" AND p.seller_id = ?"); params.add(Integer.parseInt(sellerId)); }
                sql.append(" GROUP BY p.id");
                sql.append(switch (sort) {
                    case "price_asc" -> " ORDER BY p.price ASC";
                    case "price_desc" -> " ORDER BY p.price DESC";
                    case "popular" -> " ORDER BY p.views_count DESC, review_count DESC";
                    case "rating" -> " ORDER BY avg_rating DESC, review_count DESC";
                    case "newest" -> " ORDER BY p.created_at DESC";
                    default -> " ORDER BY p.featured DESC, u.premium_member DESC, p.created_at DESC";
                });

                var rows = Db.queryList(conn, sql.toString(), params.toArray());
                for (var r : rows) {
                    r.put("featured", Db.asBool(r.get("featured")));
                    r.put("seller_verified", Db.asBool(r.get("seller_verified")));
                    r.put("seller_premium", Db.asBool(r.get("seller_premium")));
                    r.put("in_wishlist", wishSet.contains(Db.asInt(r.get("id"))));
                }
                sendJson(ex, 200, Json.mapOf("products", rows));
                return;
            }

            Matcher mp = match("^/api/products/(\\d+)$", path);
            if (mp != null) {
                int pid = Integer.parseInt(mp.group(1));
                var row = Db.queryOne(conn, """
                    SELECT p.*, u.name AS seller_name, u.studio_name, u.city AS seller_city,
                           u.craft_specialty, u.bio AS seller_bio,
                           u.verified AS seller_verified, u.premium_member AS seller_premium
                    FROM products p JOIN users u ON u.id = p.seller_id WHERE p.id = ?
                """, pid);
                if (row == null) { sendError(ex, 404, "Product not found."); return; }
                Db.execute(conn, "UPDATE products SET views_count = views_count + 1 WHERE id=?", pid);
                row.put("views_count", Db.asInt(row.get("views_count")) + 1);
                row.put("featured", Db.asBool(row.get("featured")));
                row.put("seller_verified", Db.asBool(row.get("seller_verified")));
                row.put("seller_premium", Db.asBool(row.get("seller_premium")));

                Map<String, Object> user = getCurrentUser(conn, ex);
                boolean inWish = user != null && Db.queryOne(conn, "SELECT 1 FROM wishlist WHERE user_id=? AND product_id=?", Db.asInt(user.get("id")), pid) != null;
                row.put("in_wishlist", inWish);

                var reviews = Db.queryList(conn, """
                    SELECT r.*, u.name AS customer_name, u.city AS customer_city
                    FROM reviews r JOIN users u ON u.id = r.customer_id
                    WHERE r.product_id = ? ORDER BY r.created_at DESC
                """, pid);
                double sum = 0;
                for (var rev : reviews) {
                    rev.put("verified_purchase", Db.asBool(rev.get("verified_purchase")));
                    sum += Db.asInt(rev.get("rating"));
                }
                row.put("reviews", reviews);
                row.put("review_count", reviews.size());
                row.put("avg_rating", reviews.isEmpty() ? 0 : Math.round((sum / reviews.size()) * 10.0) / 10.0);

                var related = Db.queryList(conn, """
                    SELECT p.id, p.title, p.price, p.mrp, p.image_url, p.category, p.origin, u.studio_name
                    FROM products p JOIN users u ON u.id = p.seller_id
                    WHERE p.verification_status='approved' AND u.verified=1 AND p.id != ?
                    ORDER BY CASE WHEN p.category = ? THEN 0 ELSE 1 END, p.featured DESC LIMIT 4
                """, pid, Db.asStr(row.get("category")));
                row.put("related", related);
                sendJson(ex, 200, Json.mapOf("product", row));
                return;
            }

            if (path.equals("/api/artisans")) {
                var rows = Db.queryList(conn, """
                    SELECT u.id, u.name, u.studio_name, u.city, u.craft_specialty, u.bio,
                           u.premium_member, u.verified, u.created_at,
                           COUNT(CASE WHEN p.verification_status='approved' THEN 1 END) AS product_count
                    FROM users u LEFT JOIN products p ON p.seller_id = u.id
                    WHERE u.role='seller' AND u.verified=1 AND u.active=1
                    GROUP BY u.id ORDER BY u.premium_member DESC, product_count DESC
                """);
                for (var r : rows) {
                    r.put("premium_member", Db.asBool(r.get("premium_member")));
                    r.put("verified", Db.asBool(r.get("verified")));
                }
                sendJson(ex, 200, Json.mapOf("artisans", rows));
                return;
            }

            Matcher ma = match("^/api/artisans/(\\d+)$", path);
            if (ma != null) {
                int aid = Integer.parseInt(ma.group(1));
                var artisan = Db.queryOne(conn,
                    "SELECT id, name, studio_name, city, craft_specialty, bio, premium_member, verified, created_at FROM users WHERE id=? AND role='seller' AND verified=1", aid);
                if (artisan == null) { sendError(ex, 404, "Artisan not found."); return; }
                artisan.put("premium_member", Db.asBool(artisan.get("premium_member")));
                artisan.put("verified", Db.asBool(artisan.get("verified")));
                var prods = Db.queryList(conn,
                    "SELECT p.*, u.studio_name, u.premium_member AS seller_premium FROM products p JOIN users u ON u.id=p.seller_id WHERE p.seller_id=? AND p.verification_status='approved' ORDER BY p.featured DESC, p.created_at DESC", aid);
                sendJson(ex, 200, Json.mapOf("artisan", artisan, "products", prods));
                return;
            }

            if (path.equals("/api/wishlist")) {
                var user = requireUser(conn, ex); if (user == null) return;
                var rows = Db.queryList(conn, """
                    SELECT p.*, u.studio_name, u.name AS seller_name, w.created_at AS saved_at
                    FROM wishlist w JOIN products p ON p.id = w.product_id JOIN users u ON u.id = p.seller_id
                    WHERE w.user_id = ? ORDER BY w.created_at DESC
                """, Db.asInt(user.get("id")));
                for (var r : rows) r.put("in_wishlist", true);
                sendJson(ex, 200, Json.mapOf("items", rows));
                return;
            }

            if (path.equals("/api/addresses")) {
                var user = requireUser(conn, ex); if (user == null) return;
                var rows = Db.queryList(conn, "SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC, created_at DESC", Db.asInt(user.get("id")));
                for (var r : rows) r.put("is_default", Db.asBool(r.get("is_default")));
                sendJson(ex, 200, Json.mapOf("addresses", rows));
                return;
            }

            if (path.equals("/api/notifications")) {
                var user = requireUser(conn, ex); if (user == null) return;
                var rows = Db.queryList(conn, "SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 30", Db.asInt(user.get("id")));
                for (var r : rows) r.put("is_read", Db.asBool(r.get("is_read")));
                sendJson(ex, 200, Json.mapOf("notifications", rows));
                return;
            }

            if (path.equals("/api/cart")) {
                var user = requireUser(conn, ex); if (user == null) return;
                var items = Db.queryList(conn, """
                    SELECT c.id, c.quantity, c.product_id, p.title, p.price, p.mrp, p.stock, p.image_url, p.category, p.dispatch_days,
                           u.studio_name, u.name AS seller_name, u.premium_member AS seller_premium
                    FROM cart_items c JOIN products p ON p.id = c.product_id JOIN users u ON u.id = p.seller_id
                    WHERE c.user_id = ? ORDER BY c.created_at DESC
                """, Db.asInt(user.get("id")));
                int subtotal = 0, count = 0;
                for (var i : items) {
                    int qty = Db.asInt(i.get("quantity"));
                    subtotal += Db.asInt(i.get("price")) * qty;
                    count += qty;
                }
                int fee = items.isEmpty() ? 0 : Db.HANDLING_FEE_FLAT;
                sendJson(ex, 200, Json.mapOf("items", items, "subtotal", subtotal, "handling_fee", fee, "total", subtotal + fee, "count", count));
                return;
            }

            if (path.equals("/api/orders/mine")) {
                var user = requireUser(conn, ex); if (user == null) return;
                var orders = Db.queryList(conn, "SELECT * FROM orders WHERE customer_id=? ORDER BY created_at DESC", Db.asInt(user.get("id")));
                for (var order : orders) {
                    var items = Db.queryList(conn, """
                        SELECT oi.*, u.studio_name, u.name AS seller_name, u.city AS seller_city
                        FROM order_items oi JOIN users u ON u.id = oi.seller_id
                        WHERE oi.order_id = ? ORDER BY oi.id ASC
                    """, Db.asInt(order.get("id")));
                    attachEvents(conn, items);
                    order.put("items", items);
                }
                sendJson(ex, 200, Json.mapOf("orders", orders));
                return;
            }

            Matcher mo = match("^/api/orders/([A-Za-z0-9\\-]+)$", path);
            if (mo != null) {
                var user = requireUser(conn, ex); if (user == null) return;
                var order = Db.queryOne(conn, "SELECT * FROM orders WHERE order_code=?", mo.group(1));
                if (order == null) { sendError(ex, 404, "Order not found."); return; }
                if ("customer".equals(user.get("role")) && Db.asInt(order.get("customer_id")) != Db.asInt(user.get("id"))) {
                    sendError(ex, 403, "Access denied."); return;
                }
                var items = Db.queryList(conn, """
                    SELECT oi.*, u.studio_name, u.name AS seller_name, u.city AS seller_city
                    FROM order_items oi JOIN users u ON u.id = oi.seller_id
                    WHERE oi.order_id = ? ORDER BY oi.id ASC
                """, Db.asInt(order.get("id")));
                attachEvents(conn, items);
                order.put("items", items);
                sendJson(ex, 200, Json.mapOf("order", order));
                return;
            }

            // Seller GETs
            if (path.equals("/api/seller/dashboard")) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                int sid = Db.asInt(user.get("id"));
                var prodStats = Db.queryOne(conn, """
                    SELECT COUNT(*) AS total,
                           SUM(CASE WHEN verification_status='approved' THEN 1 ELSE 0 END) AS approved,
                           SUM(CASE WHEN verification_status='pending' THEN 1 ELSE 0 END) AS pending,
                           SUM(CASE WHEN featured=1 THEN 1 ELSE 0 END) AS featured
                    FROM products WHERE seller_id=?
                """, sid);
                var ordStats = Db.queryOne(conn, """
                    SELECT COUNT(*) AS total_orders,
                           SUM(CASE WHEN status='ordered' THEN 1 ELSE 0 END) AS new_alerts,
                           SUM(CASE WHEN status IN ('sent_to_center','qc_passed','out_for_delivery') THEN 1 ELSE 0 END) AS in_transit,
                           SUM(CASE WHEN status='qc_failed' THEN 1 ELSE 0 END) AS qc_issues,
                           COALESCE(SUM(CASE WHEN status != 'cancelled' THEN gross_amount ELSE 0 END), 0) AS gross_sales,
                           COALESCE(SUM(CASE WHEN status != 'cancelled' THEN commission_amount ELSE 0 END), 0) AS total_commission,
                           COALESCE(SUM(CASE WHEN payout_status='released' THEN seller_payout ELSE 0 END), 0) AS paid_earnings,
                           COALESCE(SUM(CASE WHEN payout_status='pending' AND status != 'cancelled' THEN seller_payout ELSE 0 END), 0) AS pending_earnings
                    FROM order_items WHERE seller_id=?
                """, sid);
                zeroNulls(prodStats);
                zeroNulls(ordStats);
                double rate = Db.asBool(user.get("premium_member")) ? Db.PREMIUM_COMMISSION_RATE : Db.STANDARD_COMMISSION_RATE;
                sendJson(ex, 200, Json.mapOf("seller", user, "commission_rate", rate, "products", prodStats, "orders", ordStats));
                return;
            }

            if (path.equals("/api/seller/products")) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                var rows = Db.queryList(conn, "SELECT * FROM products WHERE seller_id=? ORDER BY created_at DESC", Db.asInt(user.get("id")));
                for (var r : rows) r.put("featured", Db.asBool(r.get("featured")));
                sendJson(ex, 200, Json.mapOf("products", rows));
                return;
            }

            if (path.equals("/api/seller/orders")) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                var items = Db.queryList(conn, """
                    SELECT oi.*, o.order_code, o.shipping_city, o.shipping_name, o.created_at AS order_date
                    FROM order_items oi JOIN orders o ON o.id = oi.order_id
                    WHERE oi.seller_id = ? ORDER BY oi.updated_at DESC
                """, Db.asInt(user.get("id")));
                attachEvents(conn, items);
                sendJson(ex, 200, Json.mapOf("items", items));
                return;
            }

            if (path.equals("/api/seller/earnings")) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                int sid = Db.asInt(user.get("id"));
                var items = Db.queryList(conn, """
                    SELECT oi.id, oi.product_title, oi.gross_amount, oi.commission_rate,
                           oi.commission_amount, oi.seller_payout, oi.status, oi.payout_status,
                           oi.payout_released_at, o.order_code, o.created_at
                    FROM order_items oi JOIN orders o ON o.id = oi.order_id
                    WHERE oi.seller_id = ? ORDER BY o.created_at DESC
                """, sid);
                var txns = Db.queryList(conn, "SELECT * FROM transactions WHERE seller_id=? ORDER BY created_at DESC", sid);
                sendJson(ex, 200, Json.mapOf("items", items, "transactions", txns));
                return;
            }

            // Admin GETs
            if (path.equals("/api/admin/dashboard")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                var revRows = Db.queryList(conn, "SELECT type, COALESCE(SUM(amount), 0) AS total FROM transactions GROUP BY type");
                Map<String, Integer> revMap = new HashMap<>();
                for (var r : revRows) revMap.put(Db.asStr(r.get("type")), Db.asInt(r.get("total")));
                int comm = revMap.getOrDefault("commission", 0);
                int handling = revMap.getOrDefault("handling_fee", 0);
                int featured = revMap.getOrDefault("featured_promotion", 0);
                int prem = revMap.getOrDefault("premium_membership", 0);
                sendJson(ex, 200, Json.mapOf(
                    "queues", Json.mapOf(
                        "pending_sellers", Db.queryInt(conn, "SELECT COUNT(*) FROM users WHERE role='seller' AND verified=0"),
                        "pending_products", Db.queryInt(conn, "SELECT COUNT(*) FROM products WHERE verification_status='pending'"),
                        "qc_queue", Db.queryInt(conn, "SELECT COUNT(*) FROM order_items WHERE status='sent_to_center'"),
                        "ready_dispatch", Db.queryInt(conn, "SELECT COUNT(*) FROM order_items WHERE status='qc_passed'"),
                        "in_delivery", Db.queryInt(conn, "SELECT COUNT(*) FROM order_items WHERE status='out_for_delivery'"),
                        "ready_payout", Db.queryInt(conn, "SELECT COUNT(*) FROM order_items WHERE status='delivered' AND payout_status='pending'"),
                        "open_tickets", Db.queryInt(conn, "SELECT COUNT(*) FROM support_tickets WHERE status='open'"),
                        "total_users", Db.queryInt(conn, "SELECT COUNT(*) FROM users")
                    ),
                    "revenue", Json.mapOf(
                        "total", comm + handling + featured + prem,
                        "commission", comm,
                        "projected_commission", Db.queryInt(conn, "SELECT COALESCE(SUM(commission_amount), 0) FROM order_items WHERE payout_status='pending' AND status != 'cancelled'"),
                        "handling_fee", handling,
                        "featured_promotion", featured,
                        "premium_membership", prem,
                        "seller_payouts", revMap.getOrDefault("seller_payout", 0),
                        "total_gmv", Db.queryInt(conn, "SELECT COALESCE(SUM(gross_amount), 0) FROM order_items WHERE status != 'cancelled'")
                    )
                ));
                return;
            }

            if (path.equals("/api/admin/sellers")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                var rows = Db.queryList(conn, """
                    SELECT u.id, u.name, u.email, u.phone, u.city, u.studio_name,
                           u.craft_specialty, u.bio, u.verified, u.premium_member,
                           u.premium_until, u.active, u.created_at,
                           COUNT(DISTINCT p.id) AS product_count,
                           COALESCE(SUM(CASE WHEN oi.payout_status='released' THEN oi.seller_payout ELSE 0 END), 0) AS total_paid
                    FROM users u LEFT JOIN products p ON p.seller_id=u.id LEFT JOIN order_items oi ON oi.seller_id=u.id
                    WHERE u.role='seller' GROUP BY u.id ORDER BY u.verified ASC, u.created_at DESC
                """);
                for (var r : rows) {
                    r.put("verified", Db.asBool(r.get("verified")));
                    r.put("premium_member", Db.asBool(r.get("premium_member")));
                    r.put("active", Db.asBool(r.get("active")));
                }
                sendJson(ex, 200, Json.mapOf("sellers", rows));
                return;
            }

            if (path.equals("/api/admin/users")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                String q = qs.getOrDefault("q", "").trim();
                var rows = q.isEmpty()
                    ? Db.queryList(conn, "SELECT id, name, email, role, phone, city, studio_name, verified, premium_member, active, created_at FROM users ORDER BY created_at DESC")
                    : Db.queryList(conn, "SELECT id, name, email, role, phone, city, studio_name, verified, premium_member, active, created_at FROM users WHERE name LIKE ? OR email LIKE ? OR city LIKE ? ORDER BY created_at DESC", "%" + q + "%", "%" + q + "%", "%" + q + "%");
                for (var r : rows) {
                    r.put("verified", Db.asBool(r.get("verified")));
                    r.put("premium_member", Db.asBool(r.get("premium_member")));
                    r.put("active", Db.asBool(r.get("active")));
                }
                sendJson(ex, 200, Json.mapOf("users", rows));
                return;
            }

            if (path.equals("/api/admin/products")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                var rows = Db.queryList(conn, """
                    SELECT p.*, u.name AS seller_name, u.studio_name, u.city AS seller_city,
                           u.verified AS seller_verified, u.premium_member AS seller_premium
                    FROM products p JOIN users u ON u.id = p.seller_id
                    ORDER BY CASE p.verification_status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, p.created_at DESC
                """);
                for (var r : rows) {
                    r.put("featured", Db.asBool(r.get("featured")));
                    r.put("seller_verified", Db.asBool(r.get("seller_verified")));
                    r.put("seller_premium", Db.asBool(r.get("seller_premium")));
                }
                sendJson(ex, 200, Json.mapOf("products", rows));
                return;
            }

            if (path.equals("/api/admin/orders")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                String stage = qs.getOrDefault("status", "").trim();
                String base = """
                    SELECT oi.*, o.order_code, o.shipping_name, o.shipping_phone,
                           o.shipping_address, o.shipping_city, o.payment_method,
                           o.payment_status, o.handling_fee, o.created_at AS order_date,
                           u.studio_name, u.name AS seller_name, u.city AS seller_city
                    FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN users u ON u.id = oi.seller_id
                """;
                String orderClause = """
                     ORDER BY CASE oi.status
                     WHEN 'return_requested' THEN 0 WHEN 'sent_to_center' THEN 1 WHEN 'qc_passed' THEN 2
                     WHEN 'delivered' THEN 3 WHEN 'ordered' THEN 4 WHEN 'out_for_delivery' THEN 5 ELSE 6 END, oi.updated_at DESC
                """;
                var items = (!stage.isEmpty() && !"all".equals(stage))
                    ? Db.queryList(conn, base + " WHERE oi.status = ?" + orderClause, stage)
                    : Db.queryList(conn, base + orderClause);
                attachEvents(conn, items);
                sendJson(ex, 200, Json.mapOf("items", items));
                return;
            }

            if (path.equals("/api/admin/coupons")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                var rows = Db.queryList(conn, "SELECT * FROM coupons ORDER BY created_at DESC");
                for (var r : rows) r.put("active", Db.asBool(r.get("active")));
                sendJson(ex, 200, Json.mapOf("coupons", rows));
                return;
            }

            if (path.equals("/api/admin/tickets")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                var rows = Db.queryList(conn, "SELECT * FROM support_tickets ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END, created_at DESC");
                sendJson(ex, 200, Json.mapOf("tickets", rows));
                return;
            }

            if (path.equals("/api/admin/revenue")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                var txns = Db.queryList(conn, """
                    SELECT t.*, u.studio_name, u.name AS seller_name
                    FROM transactions t LEFT JOIN users u ON u.id = t.seller_id
                    ORDER BY t.created_at DESC LIMIT 150
                """);
                sendJson(ex, 200, Json.mapOf("transactions", txns));
                return;
            }
        }
        sendError(ex, 404, "API endpoint not found.");
    }

    // ==================== POST ====================

    private void handlePost(HttpExchange ex, String path, Map<String, Object> body) throws Exception {
        try (Connection conn = Db.connect()) {
            if (path.equals("/api/newsletter")) {
                String email = Db.asStr(body.get("email")).trim().toLowerCase(Locale.ROOT);
                if (!EMAIL_RE.matcher(email).matches()) { sendError(ex, 400, "Please enter a valid email address."); return; }
                Db.execute(conn, "INSERT OR IGNORE INTO newsletter_subscribers (email, created_at) VALUES (?, ?)", email, Db.nowIso());
                sendJson(ex, 200, Json.mapOf("ok", true, "message", "Subscribed! Watch your inbox for festive artisan drops."));
                return;
            }

            if (path.equals("/api/support")) {
                var user = getCurrentUser(conn, ex);
                String name = Db.asStr(body.getOrDefault("name", user != null ? user.get("name") : "")).trim();
                String email = Db.asStr(body.getOrDefault("email", user != null ? user.get("email") : "")).trim();
                String subject = Db.asStr(body.get("subject")).trim();
                String message = Db.asStr(body.get("message")).trim();
                if (name.isEmpty() || email.isEmpty() || subject.isEmpty() || message.isEmpty()) {
                    sendError(ex, 400, "Please complete all required support fields."); return;
                }
                String now = Db.nowIso();
                int tid = Db.insertAndGetId(conn,
                    "INSERT INTO support_tickets (user_id, order_item_id, type, name, email, subject, message, status, created_at, updated_at) VALUES (?, NULL, 'contact', ?, ?, ?, ?, 'open', ?, ?)",
                    user != null ? Db.asInt(user.get("id")) : null, name, email, subject, message, now, now
                );
                for (var adm : Db.queryList(conn, "SELECT id FROM users WHERE role='admin'")) {
                    Db.addNotification(conn, Db.asInt(adm.get("id")), "New Support Inquiry: " + subject, name + " (" + email + ") submitted a message.", "admin/tickets");
                }
                sendJson(ex, 201, Json.mapOf("ok", true, "ticket_id", tid));
                return;
            }

            if (path.equals("/api/coupons/apply")) {
                var eval = Db.evaluateCoupon(conn, Db.asStr(body.get("code")), Db.asInt(body.get("subtotal")));
                if (!eval.error().isEmpty()) { sendError(ex, 400, eval.error()); return; }
                sendJson(ex, 200, Json.mapOf(
                    "ok", true,
                    "code", eval.coupon().get("code"),
                    "description", eval.coupon().get("description"),
                    "discount_amount", eval.discount()
                ));
                return;
            }

            if (path.equals("/api/auth/setup-admin")) {
                if (Db.queryInt(conn, "SELECT COUNT(*) FROM users WHERE role='admin'") > 0) {
                    sendError(ex, 403, "An Admin account already exists."); return;
                }
                String name = Db.asStr(body.get("name")).trim();
                String email = Db.asStr(body.get("email")).trim().toLowerCase(Locale.ROOT);
                String password = Db.asStr(body.get("password"));
                String phone = Db.asStr(body.get("phone")).trim();
                String city = Db.asStr(body.getOrDefault("city", "Bhopal, M.P.")).trim();
                if (name.isEmpty() || !EMAIL_RE.matcher(email).matches() || password.length() < 6) {
                    sendError(ex, 400, "Name, valid email, and password (6+ chars) are required."); return;
                }
                int uid = Db.insertAndGetId(conn, """
                    INSERT INTO users (name, email, password_hash, role, phone, city, address, studio_name, craft_specialty, bio, verified, premium_member, active, created_at)
                    VALUES (?, ?, ?, 'admin', ?, ?, 'KalaKriti Collection & QC Centre', 'KalaKriti Central Hub', 'Verification & Quality Control', 'Platform administrator.', 1, 0, 1, ?)
                """, name, email, Db.hashPassword(password), phone, city, Db.nowIso());
                String token = Db.createSession(conn, uid);
                var user = Db.sanitizeUser(Db.queryOne(conn, "SELECT * FROM users WHERE id=?", uid));
                sendJson(ex, 201, Json.mapOf("user", user, "token", token), token, false);
                return;
            }

            if (path.equals("/api/auth/register")) {
                String name = Db.asStr(body.get("name")).trim();
                String email = Db.asStr(body.get("email")).trim().toLowerCase(Locale.ROOT);
                String password = Db.asStr(body.get("password"));
                String role = Db.asStr(body.getOrDefault("role", "customer")).trim();
                if (name.isEmpty() || email.isEmpty() || password.length() < 6) {
                    sendError(ex, 400, "Name, valid email, and password (6+ chars) are required."); return;
                }
                if (!"customer".equals(role) && !"seller".equals(role)) { sendError(ex, 400, "Invalid role."); return; }
                if (Db.queryOne(conn, "SELECT id FROM users WHERE email=?", email) != null) {
                    sendError(ex, 409, "An account with this email already exists."); return;
                }
                String studio = Db.asStr(body.get("studio_name")).trim();
                if ("seller".equals(role) && studio.isEmpty()) studio = name + " Craft Studio";
                int uid = Db.insertAndGetId(conn, """
                    INSERT INTO users (name, email, password_hash, role, phone, city, address, studio_name, craft_specialty, bio, verified, premium_member, active, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
                """, name, email, Db.hashPassword(password), role, Db.asStr(body.get("phone")).trim(),
                    Db.asStr(body.get("city")).trim(), Db.asStr(body.get("address")).trim(), studio,
                    Db.asStr(body.get("craft_specialty")).trim(), Db.asStr(body.get("bio")).trim(),
                    "customer".equals(role) ? 1 : 0, Db.nowIso());
                if ("seller".equals(role)) {
                    for (var adm : Db.queryList(conn, "SELECT id FROM users WHERE role='admin'")) {
                        Db.addNotification(conn, Db.asInt(adm.get("id")), "New Artisan Registration", name + " (" + studio + ") awaits verification.", "admin/sellers");
                    }
                }
                String token = Db.createSession(conn, uid);
                var user = Db.sanitizeUser(Db.queryOne(conn, "SELECT * FROM users WHERE id=?", uid));
                sendJson(ex, 201, Json.mapOf("user", user, "token", token), token, false);
                return;
            }

            if (path.equals("/api/auth/login")) {
                String email = Db.asStr(body.get("email")).trim().toLowerCase(Locale.ROOT);
                String password = Db.asStr(body.get("password"));
                var row = Db.queryOne(conn, "SELECT * FROM users WHERE email=?", email);
                if (row == null || !Db.verifyPassword(password, Db.asStr(row.get("password_hash")))) {
                    sendError(ex, 401, "Invalid email or password."); return;
                }
                if (!Db.asBool(row.get("active"))) { sendError(ex, 403, "This account has been suspended by Admin."); return; }
                String token = Db.createSession(conn, Db.asInt(row.get("id")));
                sendJson(ex, 200, Json.mapOf("user", Db.sanitizeUser(row), "token", token), token, false);
                return;
            }

            if (path.equals("/api/auth/logout")) {
                String token = getSessionToken(ex);
                if (token != null) Db.execute(conn, "DELETE FROM sessions WHERE token=?", token);
                sendJson(ex, 200, Json.mapOf("ok", true), null, true);
                return;
            }

            if (path.equals("/api/profile/password")) {
                var user = requireUser(conn, ex); if (user == null) return;
                String cur = Db.asStr(body.get("current_password"));
                String next = Db.asStr(body.get("new_password"));
                if (next.length() < 6) { sendError(ex, 400, "New password must be at least 6 characters."); return; }
                var row = Db.queryOne(conn, "SELECT password_hash FROM users WHERE id=?", Db.asInt(user.get("id")));
                if (row == null || !Db.verifyPassword(cur, Db.asStr(row.get("password_hash")))) {
                    sendError(ex, 400, "Current password is incorrect."); return;
                }
                Db.execute(conn, "UPDATE users SET password_hash=? WHERE id=?", Db.hashPassword(next), Db.asInt(user.get("id")));
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }

            if (path.equals("/api/wishlist/toggle")) {
                var user = requireUser(conn, ex); if (user == null) return;
                int uid = Db.asInt(user.get("id"));
                int pid = Db.asInt(body.get("product_id"));
                var existing = Db.queryOne(conn, "SELECT id FROM wishlist WHERE user_id=? AND product_id=?", uid, pid);
                boolean saved;
                if (existing != null) {
                    Db.execute(conn, "DELETE FROM wishlist WHERE id=?", Db.asInt(existing.get("id")));
                    saved = false;
                } else {
                    Db.execute(conn, "INSERT OR IGNORE INTO wishlist (user_id, product_id, created_at) VALUES (?, ?, ?)", uid, pid, Db.nowIso());
                    saved = true;
                }
                int count = Db.queryInt(conn, "SELECT COUNT(*) FROM wishlist WHERE user_id=?", uid);
                sendJson(ex, 200, Json.mapOf("ok", true, "saved", saved, "count", count));
                return;
            }

            if (path.equals("/api/addresses")) {
                var user = requireUser(conn, ex); if (user == null) return;
                int uid = Db.asInt(user.get("id"));
                boolean isDef = Db.asBool(body.get("is_default"));
                if (isDef) Db.execute(conn, "UPDATE addresses SET is_default=0 WHERE user_id=?", uid);
                int aid = Db.insertAndGetId(conn,
                    "INSERT INTO addresses (user_id, label, recipient_name, phone, address_line, city, state, pincode, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    uid, Db.asStr(body.getOrDefault("label", "Home")), Db.asStr(body.get("recipient_name")).trim(),
                    Db.asStr(body.get("phone")).trim(), Db.asStr(body.get("address_line")).trim(),
                    Db.asStr(body.get("city")).trim(), Db.asStr(body.get("state")).trim(),
                    Db.asStr(body.get("pincode")).trim(), isDef ? 1 : 0, Db.nowIso());
                sendJson(ex, 201, Json.mapOf("ok", true, "id", aid));
                return;
            }

            if (path.equals("/api/notifications/read-all")) {
                var user = requireUser(conn, ex); if (user == null) return;
                Db.execute(conn, "UPDATE notifications SET is_read=1 WHERE user_id=?", Db.asInt(user.get("id")));
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }

            Matcher mrev = match("^/api/products/(\\d+)/reviews$", path);
            if (mrev != null) {
                var user = requireUser(conn, ex, "customer"); if (user == null) return;
                int pid = Integer.parseInt(mrev.group(1));
                int uid = Db.asInt(user.get("id"));
                int rating = Math.max(1, Math.min(5, Db.asInt(body.getOrDefault("rating", 5))));
                String comment = Db.asStr(body.get("comment")).trim();
                if (comment.isEmpty()) { sendError(ex, 400, "Please write a review comment."); return; }
                boolean bought = Db.queryOne(conn, "SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.customer_id=? AND oi.product_id=? AND oi.status != 'cancelled' LIMIT 1", uid, pid) != null;
                Db.execute(conn, "INSERT INTO reviews (product_id, customer_id, rating, title, comment, verified_purchase, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    pid, uid, rating, Db.asStr(body.get("title")).trim(), comment, bought ? 1 : 0, Db.nowIso());
                sendJson(ex, 201, Json.mapOf("ok", true));
                return;
            }

            if (path.equals("/api/cart")) {
                var user = requireUser(conn, ex); if (user == null) return;
                int uid = Db.asInt(user.get("id"));
                int pid = Db.asInt(body.get("product_id"));
                int qty = Math.max(1, Db.asInt(body.getOrDefault("quantity", 1)));
                var prod = Db.queryOne(conn, "SELECT id, stock, verification_status FROM products WHERE id=?", pid);
                if (prod == null || !"approved".equals(prod.get("verification_status"))) { sendError(ex, 404, "Product unavailable."); return; }
                int stock = Db.asInt(prod.get("stock"));
                if (stock <= 0) { sendError(ex, 400, "Out of stock."); return; }
                var existing = Db.queryOne(conn, "SELECT id, quantity FROM cart_items WHERE user_id=? AND product_id=?", uid, pid);
                if (existing != null) {
                    Db.execute(conn, "UPDATE cart_items SET quantity=? WHERE id=?", Math.min(stock, Db.asInt(existing.get("quantity")) + qty), Db.asInt(existing.get("id")));
                } else {
                    Db.execute(conn, "INSERT INTO cart_items (user_id, product_id, quantity, created_at) VALUES (?, ?, ?, ?)", uid, pid, Math.min(stock, qty), Db.nowIso());
                }
                sendJson(ex, 201, Json.mapOf("ok", true, "count", Db.queryInt(conn, "SELECT COALESCE(SUM(quantity), 0) FROM cart_items WHERE user_id=?", uid)));
                return;
            }

            if (path.equals("/api/orders")) {
                var user = requireUser(conn, ex, "customer"); if (user == null) return;
                int uid = Db.asInt(user.get("id"));
                String shipName = Db.asStr(body.getOrDefault("shipping_name", user.get("name"))).trim();
                String shipPhone = Db.asStr(body.getOrDefault("shipping_phone", user.get("phone"))).trim();
                String shipAddr = Db.asStr(body.getOrDefault("shipping_address", user.get("address"))).trim();
                String shipCity = Db.asStr(body.getOrDefault("shipping_city", user.get("city"))).trim();
                String shipPin = Db.asStr(body.get("shipping_pincode")).trim();
                String payMethod = Db.asStr(body.getOrDefault("payment_method", "UPI")).trim();
                if (!List.of("UPI", "Card", "COD").contains(payMethod)) payMethod = "UPI";
                if (shipName.isEmpty() || shipPhone.isEmpty() || shipAddr.isEmpty() || shipCity.isEmpty()) {
                    sendError(ex, 400, "Please complete all shipping fields."); return;
                }
                var cartRows = Db.queryList(conn, """
                    SELECT c.product_id, c.quantity, p.title, p.price, p.stock, p.image_url,
                           p.seller_id, u.premium_member, u.studio_name
                    FROM cart_items c JOIN products p ON p.id=c.product_id JOIN users u ON u.id=p.seller_id
                    WHERE c.user_id=?
                """, uid);
                if (cartRows.isEmpty()) { sendError(ex, 400, "Your cart is empty."); return; }

                int subtotal = 0;
                for (var r : cartRows) {
                    if (Db.asInt(r.get("stock")) < Db.asInt(r.get("quantity"))) {
                        sendError(ex, 400, "Insufficient stock for " + r.get("title")); return;
                    }
                    subtotal += Db.asInt(r.get("price")) * Db.asInt(r.get("quantity"));
                }

                String couponCode = Db.asStr(body.get("coupon_code")).trim().toUpperCase(Locale.ROOT);
                int discount = 0;
                String appliedCode = "";
                if (!couponCode.isEmpty()) {
                    var eval = Db.evaluateCoupon(conn, couponCode, subtotal);
                    if (!eval.error().isEmpty()) { sendError(ex, 400, eval.error()); return; }
                    appliedCode = Db.asStr(eval.coupon().get("code"));
                    discount = eval.discount();
                    Db.execute(conn, "UPDATE coupons SET usage_count = usage_count + 1 WHERE id=?", Db.asInt(eval.coupon().get("id")));
                }

                int total = Math.max(0, subtotal - discount) + Db.HANDLING_FEE_FLAT;
                int nextSeq = Db.queryInt(conn, "SELECT COALESCE(MAX(id), 0) + 1001 FROM orders");
                String orderCode = "KK-2026-" + nextSeq;
                String payStatus = "COD".equals(payMethod) ? "pending_cod" : "paid";
                String payRef = "COD".equals(payMethod) ? "COD" : payMethod.toUpperCase(Locale.ROOT) + "-" + (100000 + new Random().nextInt(900000));
                String now = Db.nowIso();

                conn.setAutoCommit(false);
                try {
                    int orderId = Db.insertAndGetId(conn, """
                        INSERT INTO orders (order_code, customer_id, shipping_name, shipping_phone, shipping_address, shipping_city,
                            shipping_pincode, payment_method, payment_status, payment_ref, subtotal, coupon_code, discount_amount, handling_fee, total_amount, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, orderCode, uid, shipName, shipPhone, shipAddr, shipCity, shipPin, payMethod, payStatus, payRef, subtotal, appliedCode, discount, Db.HANDLING_FEE_FLAT, total, now);

                    for (var r : cartRows) {
                        int qty = Db.asInt(r.get("quantity"));
                        int unit = Db.asInt(r.get("price"));
                        int gross = unit * qty;
                        double rate = Db.asBool(r.get("premium_member")) ? Db.PREMIUM_COMMISSION_RATE : Db.STANDARD_COMMISSION_RATE;
                        int comm = (int) Math.round(gross * rate);
                        int payout = gross - comm;
                        int oiId = Db.insertAndGetId(conn, """
                            INSERT INTO order_items (order_id, product_id, seller_id, product_title, product_image, unit_price, quantity,
                                gross_amount, commission_rate, commission_amount, seller_payout, status, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ordered', ?)
                        """, orderId, Db.asInt(r.get("product_id")), Db.asInt(r.get("seller_id")), r.get("title"), r.get("image_url"), unit, qty, gross, rate, comm, payout, now);
                        Db.execute(conn, "UPDATE products SET stock = stock - ? WHERE id=?", qty, Db.asInt(r.get("product_id")));
                        Db.addOrderEvent(conn, oiId, 4, "ordered", Db.asStr(user.get("name")), "customer", "Order placed via " + payMethod + " (Ref: " + payRef + ").");
                        Db.addOrderEvent(conn, oiId, 5, "seller_alerted", "KalaKriti System", "system", "Order alert sent to " + r.get("studio_name") + ".");
                        Db.addNotification(conn, Db.asInt(r.get("seller_id")), "New Order Alert — " + orderCode,
                            shipName + " ordered " + qty + "× " + r.get("title") + " (₹" + gross + "). Dispatch to Bhopal Hub.", "seller/orders");
                    }
                    Db.execute(conn, "INSERT INTO transactions (type, order_item_id, seller_id, amount, description, created_at) VALUES ('handling_fee', NULL, NULL, ?, ?, ?)",
                        Db.HANDLING_FEE_FLAT, "Order handling fee — " + orderCode, now);
                    Db.addNotification(conn, uid, "Order Confirmed — " + orderCode, "Your handmade order will pass our Bhopal Collection Centre QC check before delivery.", "orders");
                    Db.execute(conn, "DELETE FROM cart_items WHERE user_id=?", uid);
                    conn.commit();
                    sendJson(ex, 201, Json.mapOf("ok", true, "order_id", orderId, "order_code", orderCode, "total_amount", total, "payment_ref", payRef));
                } catch (Exception e) {
                    conn.rollback();
                    throw e;
                } finally {
                    conn.setAutoCommit(true);
                }
                return;
            }

            Matcher mcanc = match("^/api/order-items/(\\d+)/cancel$", path);
            if (mcanc != null) {
                var user = requireUser(conn, ex, "customer"); if (user == null) return;
                int id = Integer.parseInt(mcanc.group(1));
                String reason = Db.asStr(body.getOrDefault("reason", "Cancelled by customer before dispatch.")).trim();
                var item = Db.queryOne(conn, "SELECT oi.*, o.customer_id, o.order_code FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || Db.asInt(item.get("customer_id")) != Db.asInt(user.get("id"))) { sendError(ex, 404, "Order item not found."); return; }
                if (!"ordered".equals(item.get("status"))) { sendError(ex, 400, "Orders can only be cancelled before dispatch."); return; }
                Db.execute(conn, "UPDATE order_items SET status='cancelled', payout_status='cancelled', cancel_reason=?, updated_at=? WHERE id=?", reason, Db.nowIso(), id);
                if (item.get("product_id") != null) Db.execute(conn, "UPDATE products SET stock = stock + ? WHERE id=?", Db.asInt(item.get("quantity")), Db.asInt(item.get("product_id")));
                Db.addOrderEvent(conn, id, 4, "cancelled", Db.asStr(user.get("name")), "customer", "Cancelled: " + reason);
                Db.addNotification(conn, Db.asInt(item.get("seller_id")), "Order Cancelled — " + item.get("order_code"), "Customer cancelled '" + item.get("product_title") + "'. Stock restored.", "seller/orders");
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "cancelled"));
                return;
            }

            Matcher mconf = match("^/api/order-items/(\\d+)/confirm-received$", path);
            if (mconf != null) {
                var user = requireUser(conn, ex, "customer"); if (user == null) return;
                int id = Integer.parseInt(mconf.group(1));
                var item = Db.queryOne(conn, "SELECT oi.*, o.customer_id, o.order_code FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || Db.asInt(item.get("customer_id")) != Db.asInt(user.get("id"))) { sendError(ex, 404, "Order item not found."); return; }
                if (!"out_for_delivery".equals(item.get("status"))) { sendError(ex, 400, "Not out for delivery."); return; }
                Db.execute(conn, "UPDATE order_items SET status='delivered', updated_at=? WHERE id=?", Db.nowIso(), id);
                Db.addOrderEvent(conn, id, 9, "delivered", Db.asStr(user.get("name")), "customer", "Customer confirmed safe receipt.");
                for (var adm : Db.queryList(conn, "SELECT id FROM users WHERE role='admin'")) {
                    Db.addNotification(conn, Db.asInt(adm.get("id")), "Ready for Payout — " + item.get("order_code"), "Customer confirmed receipt of '" + item.get("product_title") + "'.", "admin/qc");
                }
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "delivered"));
                return;
            }

            Matcher mret = match("^/api/order-items/(\\d+)/return$", path);
            if (mret != null) {
                var user = requireUser(conn, ex, "customer"); if (user == null) return;
                int id = Integer.parseInt(mret.group(1));
                String reason = Db.asStr(body.get("reason")).trim();
                if (reason.isEmpty()) { sendError(ex, 400, "Please describe the return reason."); return; }
                var item = Db.queryOne(conn, "SELECT oi.*, o.customer_id, o.order_code FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || Db.asInt(item.get("customer_id")) != Db.asInt(user.get("id"))) { sendError(ex, 404, "Order item not found."); return; }
                if (!List.of("delivered", "payout_released").contains(Db.asStr(item.get("status")))) { sendError(ex, 400, "Returns allowed only after delivery."); return; }
                String now = Db.nowIso();
                Db.execute(conn, "UPDATE order_items SET status='return_requested', updated_at=? WHERE id=?", now, id);
                Db.addOrderEvent(conn, id, 9, "return_requested", Db.asStr(user.get("name")), "customer", "Return requested: " + reason);
                Db.execute(conn, "INSERT INTO support_tickets (user_id, order_item_id, type, name, email, subject, message, status, created_at, updated_at) VALUES (?, ?, 'return', ?, ?, ?, ?, 'open', ?, ?)",
                    Db.asInt(user.get("id")), id, user.get("name"), user.get("email"), "Return Request — " + item.get("order_code") + " (" + item.get("product_title") + ")", reason, now, now);
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "return_requested"));
                return;
            }

            // Seller POSTs
            if (path.equals("/api/seller/products")) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                String title = Db.asStr(body.get("title")).trim();
                String desc = Db.asStr(body.get("description")).trim();
                int price = Db.asInt(body.get("price"));
                if (title.isEmpty() || desc.isEmpty() || price < 50) { sendError(ex, 400, "Title, description, and price (min ₹50) required."); return; }
                int mrp = Db.asInt(body.get("mrp")) > 0 ? Db.asInt(body.get("mrp")) : (int) Math.round(price * 1.25);
                String imgUrl = Db.asStr(body.get("image_url")).trim();
                String saved = saveDataUrlImage(Db.asStr(body.get("image_data")), "product");
                if (saved != null) imgUrl = saved;
                if (imgUrl.isEmpty()) imgUrl = "/static/images/madhubani_tree.jpg";
                int pid = Db.insertAndGetId(conn, """
                    INSERT INTO products (seller_id, title, category, description, price, mrp, stock, image_url, dimensions, materials, origin, care_instructions, dispatch_days, verification_status, featured, featured_fee_paid, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?)
                """, Db.asInt(user.get("id")), title, Db.asStr(body.getOrDefault("category", "Painting")), desc, price, mrp,
                    Math.max(1, Db.asInt(body.getOrDefault("stock", 1))), imgUrl, Db.asStr(body.get("dimensions")),
                    Db.asStr(body.get("materials")), Db.asStr(body.getOrDefault("origin", user.get("city"))),
                    Db.asStr(body.getOrDefault("care_instructions", "Handle gently.")), Math.max(1, Math.min(14, Db.asInt(body.getOrDefault("dispatch_days", 3)))), Db.nowIso());
                for (var adm : Db.queryList(conn, "SELECT id FROM users WHERE role='admin'")) {
                    Db.addNotification(conn, Db.asInt(adm.get("id")), "Product Pending Verification", user.get("studio_name") + " uploaded '" + title + "' (₹" + price + ").", "admin/products");
                }
                sendJson(ex, 201, Json.mapOf("ok", true, "product_id", pid));
                return;
            }

            Matcher mprom = match("^/api/seller/products/(\\d+)/promote$", path);
            if (mprom != null) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                int pid = Integer.parseInt(mprom.group(1));
                var prod = Db.queryOne(conn, "SELECT * FROM products WHERE id=? AND seller_id=?", pid, Db.asInt(user.get("id")));
                if (prod == null) { sendError(ex, 404, "Product not found."); return; }
                if (!"approved".equals(prod.get("verification_status"))) { sendError(ex, 400, "Only approved products can be promoted."); return; }
                if (Db.asBool(prod.get("featured"))) { sendError(ex, 400, "Already featured."); return; }
                int fee = Db.asBool(user.get("premium_member")) ? 0 : Db.FEATURED_PROMO_FEE;
                Db.execute(conn, "UPDATE products SET featured=1, featured_fee_paid=? WHERE id=?", fee, pid);
                if (fee > 0) Db.execute(conn, "INSERT INTO transactions (type, seller_id, amount, description, created_at) VALUES ('featured_promotion', ?, ?, ?, ?)",
                    Db.asInt(user.get("id")), fee, "Featured promotion — " + prod.get("title"), Db.nowIso());
                sendJson(ex, 200, Json.mapOf("ok", true, "fee_charged", fee));
                return;
            }

            if (path.equals("/api/seller/membership/upgrade")) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                if (Db.asBool(user.get("premium_member"))) { sendError(ex, 400, "Already Premium Member."); return; }
                String until = Db.plusDaysDate(30);
                int sid = Db.asInt(user.get("id"));
                Db.execute(conn, "UPDATE users SET premium_member=1, premium_until=? WHERE id=?", until, sid);
                Db.execute(conn, "INSERT INTO transactions (type, seller_id, amount, description, created_at) VALUES ('premium_membership', ?, ?, ?, ?)",
                    sid, Db.PREMIUM_MEMBERSHIP_FEE, "Premium Membership — " + user.get("studio_name") + " (1 month)", Db.nowIso());
                Db.addNotification(conn, sid, "Welcome to KalaKriti Premium!", "Commission lowered to 7%, free Featured promos & priority QC active.", "seller/overview");
                sendJson(ex, 200, Json.mapOf("ok", true, "premium_until", until, "fee_charged", Db.PREMIUM_MEMBERSHIP_FEE));
                return;
            }

            Matcher mship = match("^/api/seller/order-items/(\\d+)/ship-to-center$", path);
            if (mship != null) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                int id = Integer.parseInt(mship.group(1));
                var item = Db.queryOne(conn, "SELECT oi.*, o.order_code FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=? AND oi.seller_id=?", id, Db.asInt(user.get("id")));
                if (item == null) { sendError(ex, 404, "Order item not found."); return; }
                if (!List.of("ordered", "qc_failed").contains(Db.asStr(item.get("status")))) { sendError(ex, 400, "Cannot dispatch right now."); return; }
                String slip = Db.asStr(body.getOrDefault("shipping_slip", String.format("BPL-HUB-%04d", id))).trim();
                String note = Db.asStr(body.getOrDefault("note", "Dispatched to Bhopal Collection Centre (Slip: " + slip + ").")).trim();
                Db.execute(conn, "UPDATE order_items SET status='sent_to_center', shipping_slip=?, updated_at=? WHERE id=?", slip, Db.nowIso(), id);
                Db.addOrderEvent(conn, id, 6, "sent_to_center", Db.asStr(user.get("name")), "seller", note);
                for (var adm : Db.queryList(conn, "SELECT id FROM users WHERE role='admin'")) {
                    Db.addNotification(conn, Db.asInt(adm.get("id")), "Arriving at QC Centre — " + item.get("order_code"), user.get("studio_name") + " dispatched '" + item.get("product_title") + "' (Slip: " + slip + ").", "admin/qc");
                }
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "sent_to_center"));
                return;
            }

            // Admin POSTs
            Matcher mvs = match("^/api/admin/sellers/(\\d+)/verify$", path);
            if (mvs != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int sid = Integer.parseInt(mvs.group(1));
                boolean ok = body.containsKey("verified") ? Db.asBool(body.get("verified")) : true;
                Db.execute(conn, "UPDATE users SET verified=? WHERE id=? AND role='seller'", ok ? 1 : 0, sid);
                Db.addNotification(conn, sid, ok ? "Artisan Account Verified!" : "Verification Paused",
                    ok ? "Your studio is now verified on KalaKriti!" : "Seller verification was paused by Admin.", "seller/overview");
                sendJson(ex, 200, Json.mapOf("ok", true, "verified", ok));
                return;
            }

            Matcher mtu = match("^/api/admin/users/(\\d+)/toggle-active$", path);
            if (mtu != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int uid = Integer.parseInt(mtu.group(1));
                if (uid == Db.asInt(user.get("id"))) { sendError(ex, 400, "Cannot suspend your own admin account."); return; }
                var t = Db.queryOne(conn, "SELECT active FROM users WHERE id=?", uid);
                if (t == null) { sendError(ex, 404, "User not found."); return; }
                int next = Db.asBool(t.get("active")) ? 0 : 1;
                Db.execute(conn, "UPDATE users SET active=? WHERE id=?", next, uid);
                if (next == 0) Db.execute(conn, "DELETE FROM sessions WHERE user_id=?", uid);
                sendJson(ex, 200, Json.mapOf("ok", true, "active", next == 1));
                return;
            }

            if (path.equals("/api/admin/coupons")) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                String code = Db.asStr(body.get("code")).trim().toUpperCase(Locale.ROOT);
                String dtype = Db.asStr(body.getOrDefault("discount_type", "percent"));
                int dval = Db.asInt(body.get("discount_value"));
                if (code.isEmpty() || dval <= 0) { sendError(ex, 400, "Valid code and positive discount required."); return; }
                String desc = Db.asStr(body.get("description")).trim();
                if (desc.isEmpty()) desc = "percent".equals(dtype) ? dval + "% off" : "Flat ₹" + dval + " off";
                Db.execute(conn, "INSERT INTO coupons (code, description, discount_type, discount_value, min_order, max_discount, usage_limit, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
                    code, desc, dtype, dval, Math.max(0, Db.asInt(body.get("min_order"))), Math.max(0, Db.asInt(body.get("max_discount"))), Math.max(0, Db.asInt(body.get("usage_limit"))), Db.nowIso());
                sendJson(ex, 201, Json.mapOf("ok", true, "code", code));
                return;
            }

            Matcher mtc = match("^/api/admin/coupons/(\\d+)/toggle$", path);
            if (mtc != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int cid = Integer.parseInt(mtc.group(1));
                var r = Db.queryOne(conn, "SELECT active FROM coupons WHERE id=?", cid);
                if (r == null) { sendError(ex, 404, "Coupon not found."); return; }
                int next = Db.asBool(r.get("active")) ? 0 : 1;
                Db.execute(conn, "UPDATE coupons SET active=? WHERE id=?", next, cid);
                sendJson(ex, 200, Json.mapOf("ok", true, "active", next == 1));
                return;
            }

            Matcher mres = match("^/api/admin/tickets/(\\d+)/resolve$", path);
            if (mres != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int tid = Integer.parseInt(mres.group(1));
                String note = Db.asStr(body.getOrDefault("admin_note", "Resolved by KalaKriti support team.")).trim();
                var t = Db.queryOne(conn, "SELECT * FROM support_tickets WHERE id=?", tid);
                if (t == null) { sendError(ex, 404, "Ticket not found."); return; }
                Db.execute(conn, "UPDATE support_tickets SET status='resolved', admin_note=?, updated_at=? WHERE id=?", note, Db.nowIso(), tid);
                if (t.get("order_item_id") != null) {
                    int oid = Db.asInt(t.get("order_item_id"));
                    Db.execute(conn, "UPDATE order_items SET status='return_resolved', updated_at=? WHERE id=?", Db.nowIso(), oid);
                    Db.addOrderEvent(conn, oid, 10, "return_resolved", Db.asStr(user.get("name")), "admin", "Return resolved: " + note);
                }
                if (t.get("user_id") != null) Db.addNotification(conn, Db.asInt(t.get("user_id")), "Ticket Resolved — " + t.get("subject"), note, "orders");
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }

            Matcher mvp = match("^/api/admin/products/(\\d+)/verify$", path);
            if (mvp != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int pid = Integer.parseInt(mvp.group(1));
                String action = Db.asStr(body.getOrDefault("action", "approve")).trim();
                String reason = Db.asStr(body.get("reason")).trim();
                var prod = Db.queryOne(conn, "SELECT * FROM products WHERE id=?", pid);
                if (prod == null || (!"approve".equals(action) && !"reject".equals(action))) { sendError(ex, 400, "Invalid product or action."); return; }
                String st = "approve".equals(action) ? "approved" : "rejected";
                Db.execute(conn, "UPDATE products SET verification_status=?, rejection_reason=? WHERE id=?", st, "rejected".equals(st) ? reason : "", pid);
                Db.addNotification(conn, Db.asInt(prod.get("seller_id")), "Product " + st + " — " + prod.get("title"),
                    "approved".equals(st) ? "Your craft listing is approved." : "Listing needs changes: " + reason, "seller/products");
                sendJson(ex, 200, Json.mapOf("ok", true, "verification_status", st));
                return;
            }

            Matcher mqc = match("^/api/admin/order-items/(\\d+)/qc$", path);
            if (mqc != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int id = Integer.parseInt(mqc.group(1));
                String result = Db.asStr(body.getOrDefault("result", "pass")).trim();
                String notes = Db.asStr(body.get("notes")).trim();
                String chkStr = "";
                if (body.get("checklist") instanceof Collection<?> col) {
                    List<String> parts = new ArrayList<>();
                    for (Object o : col) parts.add(String.valueOf(o));
                    chkStr = String.join(",", parts);
                }
                var item = Db.queryOne(conn, "SELECT oi.*, o.order_code, o.customer_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || !"sent_to_center".equals(item.get("status"))) { sendError(ex, 400, "Only items at collection centre can be QC checked."); return; }
                String sealId = "pass".equals(result) ? String.format("KK-QC-%04d", id) : "";
                String newStatus = "pass".equals(result) ? "qc_passed" : "qc_failed";
                String evNote = !notes.isEmpty() ? notes : ("pass".equals(result) ? "Quality, finish & packaging passed (Seal: " + sealId + ")." : "QC issue detected.");
                Db.execute(conn, "UPDATE order_items SET status=?, qc_notes=?, qc_checklist=?, qc_seal_id=?, qc_checked_at=?, qc_checked_by=?, updated_at=? WHERE id=?",
                    newStatus, evNote, chkStr, sealId, Db.nowIso(), user.get("name"), Db.nowIso(), id);
                Db.addOrderEvent(conn, id, 7, newStatus, Db.asStr(user.get("name")), "admin", evNote);
                if ("pass".equals(result)) {
                    Db.addNotification(conn, Db.asInt(item.get("customer_id")), "QC Passed — " + item.get("order_code"), "'" + item.get("product_title") + "' passed inspection (Seal: " + sealId + ").", "orders");
                    Db.addNotification(conn, Db.asInt(item.get("seller_id")), "QC Passed — " + item.get("order_code"), "'" + item.get("product_title") + "' passed inspection.", "seller/orders");
                } else {
                    Db.addNotification(conn, Db.asInt(item.get("seller_id")), "QC Issue — " + item.get("order_code"), evNote, "seller/orders");
                }
                sendJson(ex, 200, Json.mapOf("ok", true, "status", newStatus, "qc_seal_id", sealId));
                return;
            }

            Matcher mdsp = match("^/api/admin/order-items/(\\d+)/dispatch$", path);
            if (mdsp != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int id = Integer.parseInt(mdsp.group(1));
                var item = Db.queryOne(conn, "SELECT oi.*, o.order_code, o.customer_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || !"qc_passed".equals(item.get("status"))) { sendError(ex, 400, "Must pass QC first."); return; }
                String note = Db.asStr(body.getOrDefault("note", "Dispatched from Bhopal Hub via insured delivery partner."));
                Db.execute(conn, "UPDATE order_items SET status='out_for_delivery', updated_at=? WHERE id=?", Db.nowIso(), id);
                Db.addOrderEvent(conn, id, 8, "out_for_delivery", Db.asStr(user.get("name")), "admin", note);
                Db.addNotification(conn, Db.asInt(item.get("customer_id")), "Out for Delivery — " + item.get("order_code"), "Your QC-verified '" + item.get("product_title") + "' is on its way!", "orders");
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "out_for_delivery"));
                return;
            }

            Matcher mdel = match("^/api/admin/order-items/(\\d+)/deliver$", path);
            if (mdel != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int id = Integer.parseInt(mdel.group(1));
                var item = Db.queryOne(conn, "SELECT oi.*, o.order_code, o.customer_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || !"out_for_delivery".equals(item.get("status"))) { sendError(ex, 400, "Must be out for delivery first."); return; }
                String note = Db.asStr(body.getOrDefault("note", "Delivered safely to customer."));
                Db.execute(conn, "UPDATE order_items SET status='delivered', updated_at=? WHERE id=?", Db.nowIso(), id);
                Db.addOrderEvent(conn, id, 9, "delivered", Db.asStr(user.get("name")), "admin", note);
                Db.addNotification(conn, Db.asInt(item.get("customer_id")), "Delivered — " + item.get("order_code"), "Your handmade '" + item.get("product_title") + "' has been delivered!", "orders");
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "delivered"));
                return;
            }

            Matcher mpay = match("^/api/admin/order-items/(\\d+)/payout$", path);
            if (mpay != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                int id = Integer.parseInt(mpay.group(1));
                var item = Db.queryOne(conn, "SELECT oi.*, o.order_code FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?", id);
                if (item == null || !"delivered".equals(item.get("status")) || "released".equals(item.get("payout_status"))) {
                    sendError(ex, 400, "Customer delivery required before releasing payout."); return;
                }
                String now = Db.nowIso();
                int payout = Db.asInt(item.get("seller_payout"));
                int comm = Db.asInt(item.get("commission_amount"));
                int pct = (int) Math.round(Db.asDouble(item.get("commission_rate")) * 100);
                Db.execute(conn, "UPDATE order_items SET status='payout_released', payout_status='released', payout_released_at=?, updated_at=? WHERE id=?", now, now, id);
                Db.addOrderEvent(conn, id, 10, "payout_released", Db.asStr(user.get("name")), "admin", "Seller paid ₹" + payout + " after " + pct + "% commission (₹" + comm + ").");
                Db.execute(conn, "INSERT INTO transactions (type, order_item_id, seller_id, amount, description, created_at) VALUES ('commission', ?, ?, ?, ?, ?)",
                    id, Db.asInt(item.get("seller_id")), comm, pct + "% commission — " + item.get("product_title") + " (" + item.get("order_code") + ")", now);
                Db.execute(conn, "INSERT INTO transactions (type, order_item_id, seller_id, amount, description, created_at) VALUES ('seller_payout', ?, ?, ?, ?, ?)",
                    id, Db.asInt(item.get("seller_id")), payout, "Seller payout — " + item.get("product_title") + " (" + item.get("order_code") + ")", now);
                Db.addNotification(conn, Db.asInt(item.get("seller_id")), "Payout Released — ₹" + payout, "Net payout for " + item.get("order_code") + " released after " + pct + "% commission.", "seller/earnings");
                sendJson(ex, 200, Json.mapOf("ok", true, "status", "payout_released", "seller_payout", payout));
                return;
            }
        }
        sendError(ex, 404, "API endpoint not found.");
    }

    // ==================== PUT ====================

    private void handlePut(HttpExchange ex, String path, Map<String, Object> body) throws Exception {
        try (Connection conn = Db.connect()) {
            if (path.equals("/api/profile")) {
                var user = requireUser(conn, ex); if (user == null) return;
                int uid = Db.asInt(user.get("id"));
                Db.execute(conn, "UPDATE users SET name=?, phone=?, city=?, address=?, studio_name=?, craft_specialty=?, bio=? WHERE id=?",
                    Db.asStr(body.getOrDefault("name", user.get("name"))).trim(),
                    Db.asStr(body.get("phone")).trim(),
                    Db.asStr(body.get("city")).trim(),
                    Db.asStr(body.get("address")).trim(),
                    Db.asStr(body.getOrDefault("studio_name", user.get("studio_name"))).trim(),
                    Db.asStr(body.getOrDefault("craft_specialty", user.get("craft_specialty"))).trim(),
                    Db.asStr(body.getOrDefault("bio", user.get("bio"))).trim(),
                    uid
                );
                var updated = Db.sanitizeUser(Db.queryOne(conn, "SELECT * FROM users WHERE id=?", uid));
                sendJson(ex, 200, Json.mapOf("ok", true, "user", updated));
                return;
            }

            Matcher mc = match("^/api/cart/(\\d+)$", path);
            if (mc != null) {
                var user = requireUser(conn, ex); if (user == null) return;
                int cid = Integer.parseInt(mc.group(1));
                int uid = Db.asInt(user.get("id"));
                int qty = Db.asInt(body.get("quantity"));
                if (qty <= 0) Db.execute(conn, "DELETE FROM cart_items WHERE id=? AND user_id=?", cid, uid);
                else {
                    var row = Db.queryOne(conn, "SELECT c.id, p.stock FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.id=? AND c.user_id=?", cid, uid);
                    if (row == null) { sendError(ex, 404, "Cart item not found."); return; }
                    Db.execute(conn, "UPDATE cart_items SET quantity=? WHERE id=?", Math.min(Db.asInt(row.get("stock")), qty), cid);
                }
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }

            Matcher mp = match("^/api/seller/products/(\\d+)$", path);
            if (mp != null) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                int pid = Integer.parseInt(mp.group(1));
                var prod = Db.queryOne(conn, "SELECT * FROM products WHERE id=? AND seller_id=?", pid, Db.asInt(user.get("id")));
                if (prod == null) { sendError(ex, 404, "Product not found."); return; }
                String imgUrl = Db.asStr(body.getOrDefault("image_url", prod.get("image_url"))).trim();
                String saved = saveDataUrlImage(Db.asStr(body.get("image_data")), "product");
                if (saved != null) imgUrl = saved;
                int price = Math.max(50, body.containsKey("price") ? Db.asInt(body.get("price")) : Db.asInt(prod.get("price")));
                int mrp = Db.asInt(body.get("mrp")) > 0 ? Db.asInt(body.get("mrp")) : (Db.asInt(prod.get("mrp")) > 0 ? Db.asInt(prod.get("mrp")) : (int) Math.round(price * 1.25));
                Db.execute(conn, """
                    UPDATE products SET title=?, category=?, description=?, price=?, mrp=?, stock=?,
                        materials=?, dimensions=?, care_instructions=?, dispatch_days=?, origin=?, image_url=? WHERE id=?
                """, Db.asStr(body.getOrDefault("title", prod.get("title"))).trim(),
                    Db.asStr(body.getOrDefault("category", prod.get("category"))).trim(),
                    Db.asStr(body.getOrDefault("description", prod.get("description"))).trim(),
                    price, mrp, Math.max(0, body.containsKey("stock") ? Db.asInt(body.get("stock")) : Db.asInt(prod.get("stock"))),
                    Db.asStr(body.getOrDefault("materials", prod.get("materials"))).trim(),
                    Db.asStr(body.getOrDefault("dimensions", prod.get("dimensions"))).trim(),
                    Db.asStr(body.getOrDefault("care_instructions", prod.get("care_instructions"))).trim(),
                    Math.max(1, Math.min(14, body.containsKey("dispatch_days") ? Db.asInt(body.get("dispatch_days")) : Db.asInt(prod.get("dispatch_days")))),
                    Db.asStr(body.getOrDefault("origin", prod.get("origin"))).trim(),
                    imgUrl, pid);
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }
        }
        sendError(ex, 404, "API endpoint not found.");
    }

    // ==================== DELETE ====================

    private void handleDelete(HttpExchange ex, String path) throws Exception {
        try (Connection conn = Db.connect()) {
            Matcher ma = match("^/api/addresses/(\\d+)$", path);
            if (ma != null) {
                var user = requireUser(conn, ex); if (user == null) return;
                Db.execute(conn, "DELETE FROM addresses WHERE id=? AND user_id=?", Integer.parseInt(ma.group(1)), Db.asInt(user.get("id")));
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }
            Matcher mc = match("^/api/cart/(\\d+)$", path);
            if (mc != null) {
                var user = requireUser(conn, ex); if (user == null) return;
                Db.execute(conn, "DELETE FROM cart_items WHERE id=? AND user_id=?", Integer.parseInt(mc.group(1)), Db.asInt(user.get("id")));
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }
            Matcher mp = match("^/api/seller/products/(\\d+)$", path);
            if (mp != null) {
                var user = requireUser(conn, ex, "seller"); if (user == null) return;
                Db.execute(conn, "DELETE FROM products WHERE id=? AND seller_id=?", Integer.parseInt(mp.group(1)), Db.asInt(user.get("id")));
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }
            Matcher mco = match("^/api/admin/coupons/(\\d+)$", path);
            if (mco != null) {
                var user = requireUser(conn, ex, "admin"); if (user == null) return;
                Db.execute(conn, "DELETE FROM coupons WHERE id=?", Integer.parseInt(mco.group(1)));
                sendJson(ex, 200, Json.mapOf("ok", true));
                return;
            }
        }
        sendError(ex, 404, "API endpoint not found.");
    }

    // ==================== HELPERS ====================

    private void attachEvents(Connection conn, List<Map<String, Object>> items) throws SQLException {
        if (items.isEmpty()) return;
        StringBuilder ph = new StringBuilder();
        Object[] ids = new Object[items.size()];
        Map<Integer, List<Map<String, Object>>> byItem = new HashMap<>();
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) ph.append(',');
            ph.append('?');
            int id = Db.asInt(items.get(i).get("id"));
            ids[i] = id;
            byItem.put(id, new ArrayList<>());
        }
        var evs = Db.queryList(conn, "SELECT * FROM order_events WHERE order_item_id IN (" + ph + ") ORDER BY step_number ASC, id ASC", ids);
        for (var ev : evs) byItem.get(Db.asInt(ev.get("order_item_id"))).add(ev);
        for (var item : items) {
            item.put("events", byItem.getOrDefault(Db.asInt(item.get("id")), List.of()));
            item.put("step_number", Db.STATUS_TO_STEP.getOrDefault(Db.asStr(item.get("status")), 4));
            String chk = Db.asStr(item.get("qc_checklist"));
            item.put("qc_checklist_list", chk.isEmpty() ? List.of() : Arrays.asList(chk.split(",")));
        }
    }

    private Map<String, Object> estimateDelivery(String rawPin) {
        String pin = rawPin.replaceAll("\\D", "");
        if (pin.length() != 6) return Json.mapOf("valid", false, "error", "Enter a valid 6-digit Indian pincode.");
        int min, max;
        String zone;
        if (pin.startsWith("462")) { min = 3; max = 4; zone = "Local Bhopal Express (Hub Direct)"; }
        else if (pin.matches("^(45|46|47|48|49).*")) { min = 4; max = 6; zone = "Central India Priority"; }
        else if (pin.matches("^(11|40|56|60|70|50).*")) { min = 5; max = 7; zone = "Metro Air Dispatch"; }
        else { min = 6; max = 9; zone = "Standard Pan-India Insured"; }
        String estDate = LocalDate.now().plusDays(max).format(DateTimeFormatter.ofPattern("EEE, dd MMM", Locale.ENGLISH));
        return Json.mapOf("valid", true, "pincode", pin, "zone", zone, "days_min", min, "days_max", max, "estimated_by", estDate, "cod_available", true, "hub", "Bhopal Collection & QC Centre");
    }

    private String saveDataUrlImage(String dataUrl, String prefix) throws IOException {
        if (dataUrl == null || dataUrl.isEmpty()) return null;
        Matcher m = DATA_URL_RE.matcher(dataUrl);
        if (!m.matches()) return null;
        String ext = "jpeg".equals(m.group(1)) ? "jpg" : m.group(1);
        byte[] bytes = Base64.getMimeDecoder().decode(m.group(2));
        if (bytes.length > 6_000_000) throw new IllegalArgumentException("Image must be smaller than 6 MB.");
        String file = prefix + "_" + Db.randomHex(8) + "." + ext;
        Files.write(uploadDir.resolve(file), bytes);
        return "/static/uploads/" + file;
    }

    private Map<String, Object> getCurrentUser(Connection conn, HttpExchange ex) throws SQLException {
        String token = getSessionToken(ex);
        if (token == null || token.isEmpty()) return null;
        var row = Db.queryOne(conn, """
            SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires_at > ? AND u.active = 1
        """, token, Db.nowIso());
        return Db.sanitizeUser(row);
    }

    private Map<String, Object> requireUser(Connection conn, HttpExchange ex, String... roles) throws Exception {
        var user = getCurrentUser(conn, ex);
        if (user == null) { sendError(ex, 401, "Please sign in to continue."); return null; }
        if (roles.length > 0 && !Arrays.asList(roles).contains(Db.asStr(user.get("role")))) {
            sendError(ex, 403, "You do not have permission for this action."); return null;
        }
        return user;
    }

    private String getSessionToken(HttpExchange ex) {
        String auth = ex.getRequestHeaders().getFirst("Authorization");
        if (auth != null && auth.startsWith("Bearer ")) return auth.substring(7).trim();
        List<String> cookies = ex.getRequestHeaders().get("Cookie");
        if (cookies == null) return null;
        for (String hdr : cookies) {
            for (String part : hdr.split(";")) {
                String p = part.trim();
                if (p.startsWith(SESSION_COOKIE + "=")) return p.substring(SESSION_COOKIE.length() + 1).trim();
            }
        }
        return null;
    }

    private Map<String, Object> readJsonBody(HttpExchange ex) throws IOException {
        try (InputStream is = ex.getRequestBody()) {
            byte[] raw = is.readAllBytes();
            if (raw.length == 0) return new LinkedHashMap<>();
            if (raw.length > 10_000_000) throw new IllegalArgumentException("Payload too large.");
            return Json.parseObject(new String(raw, StandardCharsets.UTF_8));
        }
    }

    private Map<String, String> parseQuery(String raw) {
        Map<String, String> map = new HashMap<>();
        if (raw == null || raw.isEmpty()) return map;
        for (String pair : raw.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                String k = URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8);
                String v = URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
                map.put(k, v);
            }
        }
        return map;
    }

    private static Matcher match(String regex, String input) {
        Matcher m = Pattern.compile(regex).matcher(input);
        return m.matches() ? m : null;
    }

    private static void zeroNulls(Map<String, Object> map) {
        if (map == null) return;
        for (var k : new ArrayList<>(map.keySet())) {
            if (map.get(k) == null) map.put(k, 0);
        }
    }

    private void sendError(HttpExchange ex, int status, String msg) throws IOException {
        sendJson(ex, status, Json.mapOf("error", msg), null, false);
    }

    private void sendJson(HttpExchange ex, int status, Object payload) throws IOException {
        sendJson(ex, status, payload, null, false);
    }

    private void sendJson(HttpExchange ex, int status, Object payload, String setCookie, boolean clearCookie) throws IOException {
        byte[] bytes = Json.stringify(payload).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        if (setCookie != null) {
            ex.getResponseHeaders().add("Set-Cookie", SESSION_COOKIE + "=" + setCookie + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800");
        } else if (clearCookie) {
            ex.getResponseHeaders().add("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
        }
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }
}
