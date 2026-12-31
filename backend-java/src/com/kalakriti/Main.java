package com.kalakriti;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * KalaKriti Java 25 Backend Entry Point.
 * Uses com.sun.net.httpserver.HttpServer with Virtual Threads + SQLite JDBC.
 */
public final class Main {
    private static final int PORT = 8080;
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm:ss");

    private static final Map<String, String> MIME_TYPES = Map.ofEntries(
        Map.entry("html", "text/html; charset=utf-8"),
        Map.entry("css", "text/css; charset=utf-8"),
        Map.entry("js", "application/javascript; charset=utf-8"),
        Map.entry("json", "application/json; charset=utf-8"),
        Map.entry("jpg", "image/jpeg"),
        Map.entry("jpeg", "image/jpeg"),
        Map.entry("png", "image/png"),
        Map.entry("webp", "image/webp"),
        Map.entry("svg", "image/svg+xml"),
        Map.entry("ico", "image/x-icon"),
        Map.entry("woff2", "font/woff2")
    );

    public static void main(String[] args) throws IOException {
        Path projectRoot = args.length > 0
            ? Path.of(args[0]).toAbsolutePath().normalize()
            : Path.of("").toAbsolutePath().normalize();

        // Allow running from either project root or backend-java/
        if (!Files.exists(projectRoot.resolve("static"))) {
            Path parent = projectRoot.getParent();
            if (parent != null && Files.exists(parent.resolve("static"))) {
                projectRoot = parent;
            }
        }

        Path staticDir = projectRoot.resolve("static").normalize();
        Path uploadDir = staticDir.resolve("uploads").normalize();
        Path dbPath = projectRoot.resolve("kalakriti.db").normalize();
        Files.createDirectories(uploadDir);

        Db.configure(dbPath);
        ApiHandler api = new ApiHandler(uploadDir);

        int port = PORT;
        if (System.getenv("PORT") != null && !System.getenv("PORT").isBlank()) {
            port = Integer.parseInt(System.getenv("PORT").trim());
        }

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());

        server.createContext("/api/", exchange -> {
            log(exchange);
            api.handle(exchange);
        });

        server.createContext("/", exchange -> {
            log(exchange);
            serveStatic(exchange, staticDir);
        });

        server.start();
        System.out.println("===================================================");
        System.out.println("KalaKriti Java 25 Backend (Virtual Threads + JDBC)");
        System.out.println("Running at : http://127.0.0.1:" + port);
        System.out.println("Database   : " + dbPath);
        System.out.println("Static Dir : " + staticDir);
        System.out.println("===================================================");
    }

    private static void log(HttpExchange ex) {
        System.out.printf("[%s] %s %s%n",
            LocalTime.now().format(TIME_FMT),
            ex.getRequestMethod(),
            ex.getRequestURI().toString()
        );
    }

    private static void serveStatic(HttpExchange ex, Path staticDir) throws IOException {
        String reqPath = ex.getRequestURI().getPath();
        Path target;
        if (reqPath == null || reqPath.equals("/") || !reqPath.startsWith("/static/")) {
            target = staticDir.resolve("index.html").normalize();
        } else {
            String rel = reqPath.substring("/static/".length());
            target = staticDir.resolve(rel).normalize();
            if (!target.startsWith(staticDir)) {
                sendText(ex, 403, "Forbidden");
                return;
            }
        }

        if (!Files.exists(target) || Files.isDirectory(target)) {
            if (reqPath != null && reqPath.startsWith("/static/")) {
                sendText(ex, 404, "Not Found");
                return;
            }
            target = staticDir.resolve("index.html").normalize();
        }

        byte[] data = Files.readAllBytes(target);
        String name = target.getFileName().toString();
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase() : "";
        String mime = MIME_TYPES.getOrDefault(ext, "application/octet-stream");
        boolean isCode = ext.equals("html") || ext.equals("js") || ext.equals("css");

        ex.getResponseHeaders().set("Content-Type", mime);
        ex.getResponseHeaders().set("Cache-Control", isCode ? "no-cache" : "public, max-age=3600");
        ex.sendResponseHeaders(200, data.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(data);
        }
    }

    private static void sendText(HttpExchange ex, int status, String msg) throws IOException {
        byte[] data = msg.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
        ex.sendResponseHeaders(status, data.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(data);
        }
    }
}
