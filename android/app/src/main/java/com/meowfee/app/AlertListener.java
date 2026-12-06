package com.meowfee.app;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.PowerManager;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Reads bank, card and e-wallet notifications (and SMS alerts) and sends the ones that
 * mention an amount of money to the person's Meowfee capture link, where they become
 * transactions. Chats and browsers are never read.
 *
 * Each alert is sent the moment it is posted: a short partial wake lock keeps the phone
 * awake for the request, so Doze can't hold it back for 10–15 minutes. An alert that can't
 * be sent (offline) waits in a small queue on the phone and goes with the next one.
 */
public class AlertListener extends NotificationListenerService {
    private static final Pattern MONEY = Pattern.compile(
            "(?i)(RM|MYR|SGD|S\\$|Rp\\.?|IDR|USD|US\\$|THB|PHP|EUR|GBP|AUD)\\s?\\d|\\d\\s?(MYR|SGD|IDR)\\b");
    // Bank and e-wallet apps (Ryt Bank / YTL Digital Bank, TNG, Maybank, CIMB…): their alerts may
    // print an amount without a currency ("5.00 transferred"), which is still worth sending.
    private static final Pattern BANK_APP = Pattern.compile(
            "(?i)(^|\\.)(rytbank|ryt|ytldigital|ytlbank|tngdigital|touchngo|maybank2u|cimb|publicbank|pbengage|rhb|hongleong|"
            + "ambank|bankislam|gxbank|aeonbank|myboost|bigpay|setel|bsn|affin|alliance)");
    // Exact packages, by institution (finance/institutions.json ids): Ryt Bank ships as my.rytbank.app.
    private static final Map<String, String> BANK_PACKAGES = new HashMap<>();
    static {
        BANK_PACKAGES.put("my.rytbank.app", "ryt");
        BANK_PACKAGES.put("com.ryt.bank", "ryt");
        BANK_PACKAGES.put("com.ytldigitalbank.ryt", "ryt");
        BANK_PACKAGES.put("my.com.tngdigital.ewallet", "tng");
    }
    private static final Pattern LOOSE_MONEY = Pattern.compile("\\d+[.,]\\d{2}\\b");
    private static final int QUEUE_MAX = 50;
    private static final long QUEUE_TTL = 3L * 24 * 60 * 60 * 1000;
    // Never read: chats (people talk about money), browsers (Meowfee's own notifications).
    private static final Set<String> SKIP = new HashSet<>(Arrays.asList(
            "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "org.thunderdog.challegram",
            "com.facebook.orca", "com.facebook.katana", "com.instagram.android", "jp.naver.line.android",
            "com.tencent.mm", "org.thoughtcrime.securesms", "com.discord", "com.Slack", "com.viber.voip",
            "com.snapchat.android", "com.twitter.android", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill",
            "com.android.chrome", "com.chrome.beta", "com.chrome.dev", "org.mozilla.firefox",
            "com.sec.android.app.sbrowser", "com.microsoft.emmx", "com.brave.browser", "com.opera.browser",
            "com.google.android.apps.messaging.rcs"));
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    // Apps re-post a notification when it changes: send each text once.
    private final Map<String, Long> seen = new LinkedHashMap<String, Long>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> e) {
            return size() > 200;
        }
    };

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName()) || SKIP.contains(pkg)) return;
        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0 || (n.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;
        Bundle x = n.extras;
        if (x == null) return;
        String title = str(x.getCharSequence(Notification.EXTRA_TITLE));
        String text = str(x.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (text.isEmpty()) text = str(x.getCharSequence(Notification.EXTRA_TEXT));
        String all = title + " " + text;
        if (!MONEY.matcher(all).find() && !(isTrackedPackage(pkg) && LOOSE_MONEY.matcher(all).find())) return;
        String endpoint = Capture.endpoint(this);
        if (endpoint == null) return;
        String key = pkg + "|" + title + "|" + text;
        long now = System.currentTimeMillis();
        synchronized (seen) {
            Long last = seen.get(key);
            if (last != null && now - last < 15 * 60 * 1000) return;
            seen.put(key, now);
        }
        final String t = title, b = text;
        final long posted = sbn.getPostTime();
        final PowerManager.WakeLock lock = wakeLock(this);
        try {
            net.execute(() -> {
                try {
                    if (send(endpoint, pkg, t, b, posted)) flush(this, endpoint);
                    else enqueue(this, pkg, t, b, posted);
                } finally {
                    release(lock);
                }
            });
        } catch (RuntimeException e) {
            release(lock);
            enqueue(this, pkg, t, b, posted);
        }
    }

    /** Keeps the CPU up just long enough to send one alert (10 s at most). */
    private static PowerManager.WakeLock wakeLock(Context c) {
        try {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return null;
            PowerManager.WakeLock l = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "meowfee:alert");
            l.setReferenceCounted(false);
            l.acquire(TimeUnit.SECONDS.toMillis(10));
            return l;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static void release(PowerManager.WakeLock l) {
        try {
            if (l != null && l.isHeld()) l.release();
        } catch (RuntimeException ignored) {
            // already timed out
        }
    }

    // ── alerts that couldn't be sent yet ─────────────────────────────────
    private static SharedPreferences queue(Context c) {
        return c.getSharedPreferences("capture_queue", Context.MODE_PRIVATE);
    }

    private static synchronized void enqueue(Context c, String app, String title, String text, long when) {
        try {
            JSONArray q = new JSONArray(queue(c).getString("q", "[]"));
            JSONArray out = new JSONArray();
            int start = Math.max(0, q.length() - (QUEUE_MAX - 1));
            for (int i = start; i < q.length(); i++) out.put(q.get(i));
            out.put(new JSONObject().put("app", app).put("title", title).put("text", text).put("when", when));
            queue(c).edit().putString("q", out.toString()).apply();
        } catch (Exception ignored) {
            // the queue is best effort: a statement import later fills any gap
        }
    }

    /** Sends what's waiting, oldest first; stops at the first one that still can't go. */
    static synchronized void flush(Context c, String endpoint) {
        try {
            JSONArray q = new JSONArray(queue(c).getString("q", "[]"));
            if (q.length() == 0) return;
            long now = System.currentTimeMillis();
            JSONArray left = new JSONArray();
            boolean ok = true;
            for (int i = 0; i < q.length(); i++) {
                JSONObject o = q.getJSONObject(i);
                long when = o.optLong("when");
                if (now - when > QUEUE_TTL) continue;
                if (ok) ok = send(endpoint, o.optString("app"), o.optString("title"), o.optString("text"), when);
                if (!ok) left.put(o);
            }
            queue(c).edit().putString("q", left.toString()).apply();
        } catch (Exception ignored) {
            // malformed: start over
            queue(c).edit().remove("q").apply();
        }
    }

    /** The institution id a bank or wallet app maps to, or null for any other app. */
    static String institutionOf(String pkg) {
        if (pkg == null) return null;
        String exact = BANK_PACKAGES.get(pkg);
        if (exact != null) return exact;
        String p = pkg.toLowerCase();
        if (p.startsWith("my.rytbank.") || p.startsWith("com.ytldigital") || p.contains(".rytbank")) return "ryt";
        return BANK_APP.matcher(pkg).find() ? "bank" : null;
    }

    static boolean isTrackedPackage(String pkg) {
        return institutionOf(pkg) != null;
    }

    private static String str(CharSequence c) {
        return c == null ? "" : c.toString().trim();
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        Capture.prefs(this).edit().putLong("listener_at", System.currentTimeMillis()).apply();
        String endpoint = Capture.endpoint(this);
        if (endpoint != null) net.execute(() -> flush(this, endpoint));
    }

    @Override
    public void onDestroy() {
        net.shutdown();
        super.onDestroy();
    }

    /** True when the server took it (any answer but a network failure or a 5xx). */
    private static boolean send(String endpoint, String app, String title, String text, long when) {
        try {
            JSONObject body = new JSONObject();
            body.put("app", app);
            body.put("title", title);
            body.put("text", text);
            body.put("when", when / 1000);
            body.put("source", "notification");
            int code = post(endpoint, body.toString());
            return code != 0 && code < 500 && code != 429;
        } catch (Exception e) {
            return false;
        }
    }

    /** POSTs JSON to the capture link: the HTTP status, or 0 when it couldn't be sent. */
    static int post(String endpoint, String json) {
        HttpURLConnection c = null;
        try {
            byte[] data = json.getBytes(StandardCharsets.UTF_8);
            c = (HttpURLConnection) new URL(endpoint).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) {
                o.write(data);
            }
            return c.getResponseCode();
        } catch (Exception e) {
            return 0;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
