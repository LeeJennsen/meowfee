package com.meowfee.app;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Reads bank, card and e-wallet notifications (and SMS alerts) and sends the ones that
 * mention an amount of money to the person's Meowfee capture link, where they become
 * transactions. Chats and browsers are never read; nothing is kept on the phone.
 */
public class AlertListener extends NotificationListenerService {
    private static final Pattern MONEY = Pattern.compile(
            "(?i)(RM|MYR|SGD|S\\$|Rp\\.?|IDR|USD|US\\$|THB|PHP|EUR|GBP|AUD)\\s?\\d|\\d\\s?(MYR|SGD|IDR)\\b");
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
        if (!MONEY.matcher(title + " " + text).find()) return;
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
        net.execute(() -> send(endpoint, pkg, t, b, sbn.getPostTime()));
    }

    private static String str(CharSequence c) {
        return c == null ? "" : c.toString().trim();
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        Capture.prefs(this).edit().putLong("listener_at", System.currentTimeMillis()).apply();
    }

    private static void send(String endpoint, String app, String title, String text, long when) {
        try {
            JSONObject body = new JSONObject();
            body.put("app", app);
            body.put("title", title);
            body.put("text", text);
            body.put("when", when / 1000);
            body.put("source", "notification");
            post(endpoint, body.toString());
        } catch (Exception ignored) {
            // offline: this alert is missed; a statement import later fills the gap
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
