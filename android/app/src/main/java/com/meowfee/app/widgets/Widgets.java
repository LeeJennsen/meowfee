package com.meowfee.app.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.meowfee.app.Capture;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/**
 * GET /api/widget/summary, cached: the one snapshot behind every home-screen widget and the
 * always-on partner notification (MeowfeeLiveService).
 */
public final class Widgets {
    private Widgets() {}

    static final String ACT = "com.meowfee.app.widget.ACT", EVERY = "meowfee-widgets", NOW = "meowfee-widgets-now";
    public static final String PING = "/api/widget/ping";
    private static final Class<?>[] ALL = {PartnerWidget.class, DailyWidget.class, ScheduleWidget.class, FinanceWidget.class, PetWidget.class,
        PartnerSmallWidget.class, DailySmallWidget.class, ScheduleSmallWidget.class, FinanceWideWidget.class, PetWideWidget.class};

    public static class Sync extends Worker {
        public Sync(@NonNull Context c, @NonNull WorkerParameters p) {
            super(c, p);
        }

        @NonNull
        @Override
        public Result doWork() {
            sync(getApplicationContext());
            return Result.success();
        }
    }

    /** Every 15 minutes (WorkManager's minimum), while any widget is on the home screen. */
    static void schedule(Context c) {
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(EVERY, ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(Sync.class, 15, TimeUnit.MINUTES)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build());
    }

    static void cancel(Context c) {
        WorkManager.getInstance(c).cancelUniqueWork(EVERY);
    }

    public static void refresh(Context c) {
        WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, OneTimeWorkRequest.from(Sync.class));
    }

    static boolean any(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : ALL) if (m.getAppWidgetIds(new ComponentName(c, k)).length > 0) return true;
        return false;
    }

    /** Fetches and caches the snapshot, redraws the widgets; the HTTP status (-1: no answer). */
    public static int sync(Context c) {
        String[] body = new String[1];
        int code = http(c, "GET", "/api/widget/summary", body);
        SharedPreferences.Editor e = c.getSharedPreferences("widgets", Context.MODE_PRIVATE).edit();
        if (code == 200 && body[0] != null) e.putString("summary", body[0]).apply();
        else if (code == 401) e.remove("summary").apply();   // signed out
        draw(c);
        com.meowfee.app.LiveNotice.post(c);
        return code;
    }

    public static JSONObject cached(Context c) {
        try {
            String s = c.getSharedPreferences("widgets", Context.MODE_PRIVATE).getString("summary", null);
            return s == null ? null : new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    public static String base(Context c) {
        return Capture.prefs(c).getString("live_url", "https://app.meowfee.com");
    }

    /** Redraws every widget from the cached snapshot (after a theme change, say). */
    public static void redraw(Context c) {
        draw(c);
    }

    private static void draw(Context c) {
        AppWidgetManager m;
        try {
            m = AppWidgetManager.getInstance(c);
        } catch (Throwable t) {
            return;
        }
        if (m == null) return;
        for (Class<?> k : ALL) {
            int[] ids;
            try {
                ids = m.getAppWidgetIds(new ComponentName(c, k));
            } catch (Throwable t) {
                continue;
            }
            if (ids.length == 0) continue;
            try {
                m.updateAppWidget(ids, ((BaseWidget) k.getDeclaredConstructor().newInstance()).views(c));
            } catch (Throwable t) {   // a widget that can't draw must not take the app with it
                Log.e("MeowfeeWidget", k.getSimpleName() + " not drawn", t);
            }
        }
    }

    /** A 1-tap POST (a widget button, or the notification's "Send heart"), handled by `receiver`. */
    public static PendingIntent action(Context c, Class<?> receiver, String path) {
        Intent i = new Intent(c, receiver).setAction(ACT).putExtra("path", path);
        return PendingIntent.getBroadcast(c, (receiver.getSimpleName() + path).hashCode(), i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    public static PendingIntent ping(Context c) {
        return action(c, PartnerWidget.class, PING);
    }

    static void act(Context c, String path) {
        if (http(c, "POST", path, null) < 400 && PING.equals(path))
            c.getSharedPreferences("widgets", Context.MODE_PRIVATE).edit().putLong("pinged", System.currentTimeMillis()).apply();
        sync(c);
    }

    public static boolean pingedRecently(Context c) {
        return System.currentTimeMillis() - c.getSharedPreferences("widgets", Context.MODE_PRIVATE).getLong("pinged", 0) < 60_000;
    }

    // ── shared by the widgets and the notification ─────────────────────────────
    public static JSONObject o(JSONObject j, String k) {
        JSONObject r = j == null ? null : j.optJSONObject(k);
        return r == null ? new JSONObject() : r;
    }

    /** The server's text for a value that may be missing or null. */
    public static String s(JSONObject j, String k) {
        return j == null || j.isNull(k) ? "" : j.optString(k);
    }

    /** "● Online", "Seen 5 min ago", "Offline" or "Status hidden". */
    public static String status(JSONObject p) {
        if (p.isNull("online")) return "Status hidden";
        if (p.optBoolean("online")) return "● Online";
        String ago = ago(p.optDouble("last_seen", 0));
        return ago.isEmpty() ? "Offline" : "Seen " + ago;
    }

    public static String battery(JSONObject p) {
        return p.isNull("battery") ? "" : p.optInt("battery") + "%" + (p.optBoolean("charging") ? " ⚡" : "");
    }

    public static String speed(JSONObject p) {
        if (p.isNull("speed_kmh")) return "";
        int v = p.optInt("speed_kmh");
        return v >= 5 ? v + " km/h" : "Still";
    }

    public static String weather(JSONObject p) {
        return p.isNull("weather_temp") ? "" : (s(p, "weather_icon") + " " + p.optInt("weather_temp") + "°").trim();
    }

    static String ago(double seen) {
        if (seen <= 0) return "";
        long m = (long) ((System.currentTimeMillis() / 1000.0 - seen) / 60);
        return m < 1 ? "just now" : m < 60 ? String.format(Locale.US, "%d min ago", m)
            : m < 1440 ? String.format(Locale.US, "%d h ago", m / 60) : String.format(Locale.US, "%d d ago", m / 1440);
    }

    private static int http(Context c, String method, String path, String[] out) {
        SharedPreferences p = Capture.prefs(c);
        String base = p.getString("live_url", null), token = p.getString("live_token", null);
        if (base == null || token == null) return -1;
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setRequestMethod(method);
            h.setConnectTimeout(6000);
            h.setReadTimeout(8000);
            h.setRequestProperty("Cookie", "meowfee_session=" + token);
            h.setRequestProperty("x-meowfee", "1");
            if ("POST".equals(method)) {
                h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = h.getOutputStream()) {
                    o.write("{}".getBytes());
                }
            }
            int code = h.getResponseCode();
            if (code < 400 && out != null) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[4096];
                try (InputStream in = h.getInputStream()) {
                    for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
                }
                out[0] = buf.toString("UTF-8");
            }
            return code;
        } catch (Exception e) {
            return -1;
        } finally {
            if (h != null) h.disconnect();
        }
    }
}
