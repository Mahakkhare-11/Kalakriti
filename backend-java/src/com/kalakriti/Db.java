package com.kalakriti;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.*;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * JDBC SQLite Database Layer for KalaKriti Java Backend.
 * Connects directly to the shared kalakriti.db SQLite database.
 */
public final class Db {
    public static final double STANDARD_COMMISSION_RATE = 0.10;
    public static final double PREMIUM_COMMISSION_RATE = 0.07;
    public static final int HANDLING_FEE_FLAT = 49;
    public static final int FEATURED_PROMO_FEE = 199;
    public static final int PREMIUM_MEMBERSHIP_FEE = 499;

    public static final List<String> CATEGORIES = List.of(
        "Painting", "Pottery", "Metalwork", "Textiles", "Woodcraft", "Jute & Fiber"
    );

    public static final List<Map<String, Object>> WORKFLOW_STEPS = List.of(
        Json.mapOf("step", 1, "key", "seller_registered", "label", "Seller registers"),
        Json.mapOf("step", 2, "key", "product_uploaded", "label", "Uploads products"),
        Json.mapOf("step", 3, "key", "admin_verified", "label", "Admin verifies"),
        Json.mapOf("step", 4, "key", "ordered", "label", "Customer orders"),
        Json.mapOf("step", 5, "key", "seller_alerted", "label", "Seller gets order alert"),
        Json.mapOf("step", 6, "key", "sent_to_center", "label", "Sends to collection centre"),
        Json.mapOf("step", 7, "key", "qc_passed", "label", "Quality & packaging check"),
        Json.mapOf("step", 8, "key", "out_for_delivery", "label", "KalaKriti delivers"),
        Json.mapOf("step", 9, "key", "delivered", "label", "Customer receives"),
        Json.mapOf("step", 10, "key", "payout_released", "label", "Seller paid (after commission)")
    );

    public static final Map<String, Integer> STATUS_TO_STEP = Map.ofEntries(
        Map.entry("ordered", 5),
        Map.entry("sent_to_center", 6),
        Map.entry("qc_failed", 7),
        Map.entry("qc_passed", 7),
        Map.entry("out_for_delivery", 8),
        Map.entry("delivered", 9),
        Map.entry("payout_released", 10),
        Map.entry("cancelled", 4),
        Map.entry("return_requested", 9),
        Map.entry("return_resolved", 10)
    );

    private static final DateTimeFormatter TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final SecureRandom RNG = new SecureRandom();
    private static String jdbcUrl;

    private Db() {}

    public static void configure(Path dbPath) {
        jdbcUrl = "jdbc:sqlite:" + dbPath.toAbsolutePath();
        try {
            Class.forName("org.sqlite.JDBC");
        } catch (ClassNotFoundException e) {
            throw new RuntimeException("SQLite JDBC driver not found on classpath.", e);
        }
        initSchema();
    }

    /**
     * Initializes an empty production SQLite schema (zero pre-seeded/dummy data).
     */
    public static void initSchema() {
        String[] ddl = new String[] {
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin', 'seller', 'customer')),
                phone TEXT DEFAULT '',
                city TEXT DEFAULT '',
                address TEXT DEFAULT '',
                studio_name TEXT DEFAULT '',
                craft_specialty TEXT DEFAULT '',
                bio TEXT DEFAULT '',
                verified INTEGER NOT NULL DEFAULT 0,
                premium_member INTEGER NOT NULL DEFAULT 0,
                premium_until TEXT,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )""",
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS addresses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                label TEXT NOT NULL DEFAULT 'Home',
                recipient_name TEXT NOT NULL,
                phone TEXT NOT NULL,
                address_line TEXT NOT NULL,
                city TEXT NOT NULL,
                state TEXT NOT NULL DEFAULT '',
                pincode TEXT NOT NULL DEFAULT '',
                is_default INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                seller_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                category TEXT NOT NULL,
                description TEXT NOT NULL,
                price INTEGER NOT NULL,
                mrp INTEGER,
                stock INTEGER NOT NULL DEFAULT 1,
                image_url TEXT NOT NULL,
                dimensions TEXT DEFAULT '',
                weight_grams INTEGER DEFAULT 500,
                materials TEXT DEFAULT '',
                origin TEXT DEFAULT '',
                care_instructions TEXT DEFAULT 'Handle gently and wipe with a dry soft cloth.',
                dispatch_days INTEGER DEFAULT 3,
                verification_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK(verification_status IN ('pending', 'approved', 'rejected')),
                rejection_reason TEXT DEFAULT '',
                featured INTEGER NOT NULL DEFAULT 0,
                featured_fee_paid INTEGER NOT NULL DEFAULT 0,
                views_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY(seller_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS wishlist (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                product_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(user_id, product_id),
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS coupons (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT UNIQUE NOT NULL,
                description TEXT NOT NULL,
                discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'flat')),
                discount_value INTEGER NOT NULL,
                min_order INTEGER NOT NULL DEFAULT 0,
                max_discount INTEGER DEFAULT 0,
                usage_count INTEGER NOT NULL DEFAULT 0,
                usage_limit INTEGER DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )""",
            """
            CREATE TABLE IF NOT EXISTS cart_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                product_id INTEGER NOT NULL,
                quantity INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                UNIQUE(user_id, product_id),
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_code TEXT UNIQUE NOT NULL,
                customer_id INTEGER NOT NULL,
                shipping_name TEXT NOT NULL,
                shipping_phone TEXT NOT NULL,
                shipping_address TEXT NOT NULL,
                shipping_city TEXT NOT NULL,
                shipping_pincode TEXT DEFAULT '',
                payment_method TEXT NOT NULL,
                payment_status TEXT NOT NULL,
                payment_ref TEXT DEFAULT '',
                subtotal INTEGER NOT NULL,
                coupon_code TEXT DEFAULT '',
                discount_amount INTEGER NOT NULL DEFAULT 0,
                handling_fee INTEGER NOT NULL,
                total_amount INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(customer_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS order_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id INTEGER NOT NULL,
                product_id INTEGER,
                seller_id INTEGER NOT NULL,
                product_title TEXT NOT NULL,
                product_image TEXT NOT NULL,
                unit_price INTEGER NOT NULL,
                quantity INTEGER NOT NULL,
                gross_amount INTEGER NOT NULL,
                commission_rate REAL NOT NULL,
                commission_amount INTEGER NOT NULL,
                seller_payout INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'ordered'
                    CHECK(status IN (
                        'ordered', 'sent_to_center', 'qc_passed',
                        'qc_failed', 'out_for_delivery', 'delivered',
                        'payout_released', 'cancelled',
                        'return_requested', 'return_resolved'
                    )),
                qc_notes TEXT DEFAULT '',
                qc_checklist TEXT DEFAULT '',
                qc_seal_id TEXT DEFAULT '',
                qc_checked_at TEXT,
                qc_checked_by TEXT,
                shipping_slip TEXT DEFAULT '',
                cancel_reason TEXT DEFAULT '',
                payout_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK(payout_status IN ('pending', 'released', 'cancelled')),
                payout_released_at TEXT,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
                FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL,
                FOREIGN KEY(seller_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS order_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_item_id INTEGER NOT NULL,
                step_number INTEGER NOT NULL,
                status TEXT NOT NULL,
                actor_name TEXT NOT NULL,
                actor_role TEXT NOT NULL,
                note TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY(order_item_id) REFERENCES order_items(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                link_tab TEXT DEFAULT '',
                is_read INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS reviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL,
                customer_id INTEGER NOT NULL,
                rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
                title TEXT DEFAULT '',
                comment TEXT NOT NULL,
                verified_purchase INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
                FOREIGN KEY(customer_id) REFERENCES users(id) ON DELETE CASCADE
            )""",
            """
            CREATE TABLE IF NOT EXISTS support_tickets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                order_item_id INTEGER,
                type TEXT NOT NULL CHECK(type IN ('return', 'contact', 'issue')),
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                subject TEXT NOT NULL,
                message TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_review', 'resolved')),
                admin_note TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )""",
            """
            CREATE TABLE IF NOT EXISTS newsletter_subscribers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT UNIQUE NOT NULL,
                created_at TEXT NOT NULL
            )""",
            """
            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                type TEXT NOT NULL CHECK(type IN (
                    'commission', 'handling_fee', 'featured_promotion',
                    'premium_membership', 'seller_payout', 'refund'
                )),
                order_item_id INTEGER,
                seller_id INTEGER,
                amount INTEGER NOT NULL,
                description TEXT NOT NULL,
                created_at TEXT NOT NULL
            )"""
        };

        try (Connection conn = connect(); Statement st = conn.createStatement()) {
            for (String sql : ddl) {
                st.execute(sql);
            }
            st.execute("PRAGMA user_version = 2");
        } catch (SQLException e) {
            throw new RuntimeException("Failed to initialize KalaKriti SQLite schema.", e);
        }
    }

    public static Connection connect() throws SQLException {
        Connection conn = DriverManager.getConnection(jdbcUrl);
        try (Statement st = conn.createStatement()) {
            st.execute("PRAGMA foreign_keys = ON");
            st.execute("PRAGMA busy_timeout = 5000");
        }
        return conn;
    }

    public static String nowIso() {
        return LocalDateTime.now().format(TS_FMT);
    }

    public static String plusDaysIso(int days) {
        return LocalDateTime.now().plusDays(days).format(TS_FMT);
    }

    public static String plusDaysDate(int days) {
        return LocalDateTime.now().plusDays(days).format(DateTimeFormatter.ofPattern("yyyy-MM-dd"));
    }

    public static String hashPassword(String password) {
        byte[] saltBytes = new byte[16];
        RNG.nextBytes(saltBytes);
        String salt = toHex(saltBytes);
        return salt + "$" + pbkdf2Hex(password, salt);
    }

    public static boolean verifyPassword(String password, String storedHash) {
        if (storedHash == null || !storedHash.contains("$")) return false;
        String[] parts = storedHash.split("\\$", 2);
        String computed = pbkdf2Hex(password, parts[0]);
        return MessageDigest.isEqual(
            computed.getBytes(StandardCharsets.UTF_8),
            parts[1].getBytes(StandardCharsets.UTF_8)
        );
    }

    private static String pbkdf2Hex(String password, String salt) {
        try {
            PBEKeySpec spec = new PBEKeySpec(
                password.toCharArray(),
                salt.getBytes(StandardCharsets.UTF_8),
                120_000,
                256
            );
            SecretKeyFactory skf = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            return toHex(skf.generateSecret(spec).getEncoded());
        } catch (Exception e) {
            throw new RuntimeException("Password hashing failed", e);
        }
    }

    public static String randomToken(int byteLen) {
        byte[] buf = new byte[byteLen];
        RNG.nextBytes(buf);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
    }

    public static String randomHex(int byteLen) {
        byte[] buf = new byte[byteLen];
        RNG.nextBytes(buf);
        return toHex(buf);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    public static List<Map<String, Object>> queryList(Connection conn, String sql, Object... params) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            bind(ps, params);
            try (ResultSet rs = ps.executeQuery()) {
                return readRows(rs);
            }
        }
    }

    public static Map<String, Object> queryOne(Connection conn, String sql, Object... params) throws SQLException {
        List<Map<String, Object>> rows = queryList(conn, sql, params);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public static int queryInt(Connection conn, String sql, Object... params) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            bind(ps, params);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getInt(1) : 0;
            }
        }
    }

    public static int execute(Connection conn, String sql, Object... params) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            bind(ps, params);
            return ps.executeUpdate();
        }
    }

    public static int insertAndGetId(Connection conn, String sql, Object... params) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            bind(ps, params);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                return keys.next() ? keys.getInt(1) : 0;
            }
        }
    }

    private static void bind(PreparedStatement ps, Object... params) throws SQLException {
        for (int i = 0; i < params.length; i++) {
            Object p = params[i];
            if (p == null) ps.setNull(i + 1, Types.NULL);
            else if (p instanceof Integer n) ps.setInt(i + 1, n);
            else if (p instanceof Long l) ps.setLong(i + 1, l);
            else if (p instanceof Double d) ps.setDouble(i + 1, d);
            else if (p instanceof Boolean b) ps.setInt(i + 1, b ? 1 : 0);
            else ps.setString(i + 1, String.valueOf(p));
        }
    }

    private static List<Map<String, Object>> readRows(ResultSet rs) throws SQLException {
        ResultSetMetaData meta = rs.getMetaData();
        int cols = meta.getColumnCount();
        List<Map<String, Object>> list = new ArrayList<>();
        while (rs.next()) {
            Map<String, Object> row = new LinkedHashMap<>();
            for (int c = 1; c <= cols; c++) {
                row.put(meta.getColumnLabel(c), rs.getObject(c));
            }
            list.add(row);
        }
        return list;
    }

    public static int asInt(Object o) {
        if (o == null) return 0;
        if (o instanceof Number n) return n.intValue();
        try { return Integer.parseInt(String.valueOf(o).trim()); } catch (Exception e) { return 0; }
    }

    public static double asDouble(Object o) {
        if (o == null) return 0.0;
        if (o instanceof Number n) return n.doubleValue();
        try { return Double.parseDouble(String.valueOf(o).trim()); } catch (Exception e) { return 0.0; }
    }

    public static boolean asBool(Object o) {
        if (o == null) return false;
        if (o instanceof Boolean b) return b;
        if (o instanceof Number n) return n.intValue() != 0;
        return "true".equalsIgnoreCase(String.valueOf(o)) || "1".equals(String.valueOf(o));
    }

    public static String asStr(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    public static Map<String, Object> sanitizeUser(Map<String, Object> user) {
        if (user == null) return null;
        Map<String, Object> clean = new LinkedHashMap<>(user);
        clean.remove("password_hash");
        clean.put("verified", asBool(clean.get("verified")));
        clean.put("premium_member", asBool(clean.get("premium_member")));
        clean.put("active", asBool(clean.getOrDefault("active", 1)));
        return clean;
    }

    public static String createSession(Connection conn, int userId) throws SQLException {
        String token = randomToken(32);
        execute(conn,
            "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            token, userId, nowIso(), plusDaysIso(7)
        );
        return token;
    }

    public static void addNotification(Connection conn, int userId, String title, String message, String linkTab) throws SQLException {
        execute(conn,
            "INSERT INTO notifications (user_id, title, message, link_tab, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)",
            userId, title, message, linkTab, nowIso()
        );
    }

    public static void addOrderEvent(Connection conn, int orderItemId, int step, String status, String actorName, String actorRole, String note) throws SQLException {
        execute(conn,
            "INSERT INTO order_events (order_item_id, step_number, status, actor_name, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            orderItemId, step, status, actorName, actorRole, note, nowIso()
        );
    }

    public static record CouponEval(Map<String, Object> coupon, int discount, String error) {}

    public static CouponEval evaluateCoupon(Connection conn, String code, int subtotal) throws SQLException {
        String clean = (code == null ? "" : code.trim().toUpperCase(Locale.ROOT));
        if (clean.isEmpty()) return new CouponEval(null, 0, "");
        Map<String, Object> row = queryOne(conn, "SELECT * FROM coupons WHERE code=? AND active=1", clean);
        if (row == null) return new CouponEval(null, 0, "Invalid or expired promo code.");
        int limit = asInt(row.get("usage_limit"));
        int used = asInt(row.get("usage_count"));
        if (limit > 0 && used >= limit) return new CouponEval(null, 0, "This promo code has reached its usage limit.");
        int minOrder = asInt(row.get("min_order"));
        if (subtotal < minOrder) return new CouponEval(null, 0, "Minimum order value of ₹" + minOrder + " required for " + clean + ".");
        String dtype = asStr(row.get("discount_type"));
        int dval = asInt(row.get("discount_value"));
        int maxDisc = asInt(row.get("max_discount"));
        int disc = "percent".equals(dtype) ? (int) Math.round(subtotal * (dval / 100.0)) : dval;
        if ("percent".equals(dtype) && maxDisc > 0 && disc > maxDisc) disc = maxDisc;
        disc = Math.min(disc, subtotal);
        return new CouponEval(row, disc, "");
    }
}
