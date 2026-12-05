package com.meowfee.app;

import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Two things the web app expects from "its" server, answered on the phone:
 *
 * 1. Its files are addressed as /static/… (where the server serves them). Capacitor
 *    serves the packaged copy (or an over-the-air update) from the root, so /static/css/app.css
 *    is answered with css/app.css. The web code stays exactly as it is on the web.
 *
 * 2. Photos, voice notes, avatars and other files the page shows by address (img src="/media/…",
 *    a CSS background, new Audio("/media/…"), /api/… images) are fetched from meowfee's server
 *    with the session cookie. Calls the page makes itself (fetch, the socket) already go to the
 *    server directly (core/native.js), so only plain GETs land here.
 */
public class AppWebViewClient extends BridgeWebViewClient {
    private final Bridge bridge;
    /** meowfee's server: plugins.Meowfee.backend in capacitor.config.json (same as CONFIG.backend in core/native.js). */
    final String backend;

    public AppWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        String b = bridge.getConfig().getPluginConfiguration("Meowfee").getString("backend", "https://app.meowfee.com");
        this.backend = b.replaceAll("/+$", "");
    }

    private boolean isApp(Uri u) {
        Uri app = Uri.parse(bridge.getLocalUrl());
        return u.getHost() != null && u.getHost().equalsIgnoreCase(app.getHost()) && u.getScheme() != null
            && u.getScheme().equalsIgnoreCase(app.getScheme());
    }

    /** https://localhost/api/x → https://app.meowfee.com/api/x; anything else unchanged. */
    String toBackend(String url) {
        Uri u = Uri.parse(url);
        if (!isApp(u)) return url;
        String q = u.getEncodedQuery();
        return backend + u.getEncodedPath() + (q != null ? "?" + q : "");
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        String path = u.getEncodedPath();
        if (path != null && isApp(u)) {
            if (path.startsWith("/static/")) {
                Uri local = u.buildUpon().encodedPath(path.substring("/static".length())).build();
                return super.shouldInterceptRequest(view, new Rewritten(request, local));
            }
            if ((path.startsWith("/media/") || path.startsWith("/api/") || path.startsWith("/social/media/")) && "GET".equalsIgnoreCase(request.getMethod())) {
                return fromServer(request, toBackend(u.toString()));
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    private static final String[] PASS = {"range", "accept", "accept-language", "user-agent"};

    private WebResourceResponse fromServer(WebResourceRequest request, String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            CookieManager cookies = CookieManager.getInstance();
            String cookie = cookies.getCookie(url);
            if (cookie != null) c.setRequestProperty("Cookie", cookie);
            for (Map.Entry<String, String> h : request.getRequestHeaders().entrySet()) {
                String k = h.getKey().toLowerCase(Locale.ROOT);
                for (String p : PASS) if (p.equals(k)) c.setRequestProperty(h.getKey(), h.getValue());
            }
            int code = c.getResponseCode();
            // WebResourceResponse can't carry a redirect: one that wasn't followed is a failure here
            if (code >= 300 && code < 400) return failed(502);
            Map<String, String> headers = new HashMap<>();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) {
                if (h.getKey() == null) continue;
                if (h.getKey().equalsIgnoreCase("set-cookie")) {
                    for (String v : h.getValue()) cookies.setCookie(url, v);
                    continue;
                }
                headers.put(h.getKey(), String.join(", ", h.getValue()));
            }
            String type = c.getContentType(), mime = "application/octet-stream", charset = null;
            if (type != null) {
                String[] parts = type.split(";");
                mime = parts[0].trim();
                for (String p : parts) {
                    p = p.trim();
                    if (p.toLowerCase(Locale.ROOT).startsWith("charset=")) charset = p.substring(8);
                }
            }
            InputStream body = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (body == null) body = new ByteArrayInputStream(new byte[0]);
            String reason = c.getResponseMessage();
            if (reason == null || reason.isEmpty()) reason = code < 400 ? "OK" : "Error";
            return new WebResourceResponse(mime, charset, code, reason, headers, body);
        } catch (IOException | IllegalArgumentException e) {
            if (c != null) c.disconnect();
            return failed(502);
        }
    }

    private static WebResourceResponse failed(int code) {
        return new WebResourceResponse("text/plain", "utf-8", code, "Bad Gateway", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** The same request, for another address. */
    private static final class Rewritten implements WebResourceRequest {
        private final WebResourceRequest r;
        private final Uri url;

        Rewritten(WebResourceRequest r, Uri url) {
            this.r = r;
            this.url = url;
        }

        @Override public Uri getUrl() { return url; }
        @Override public boolean isForMainFrame() { return r.isForMainFrame(); }
        @Override public boolean isRedirect() { return r.isRedirect(); }
        @Override public boolean hasGesture() { return r.hasGesture(); }
        @Override public String getMethod() { return r.getMethod(); }
        @Override public Map<String, String> getRequestHeaders() { return r.getRequestHeaders(); }
    }
}
