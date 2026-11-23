package com.meowfee.app.widgets;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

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
import java.util.concurrent.TimeUnit;

/** Home-screen widgets: fetches GET /api/widget/summary, caches it, redraws every widget. */
public final class Widgets {
    private Widgets() {}

    static final String ACT = "com.meowfee.app.widget.ACT", EVERY = "meowfee-widgets", NOW = "meowfee-widgets-now";
    private static final Class<?>[] ALL = {PartnerWidget.class, DailyWidget.class, ScheduleWidget.class, FinanceWidget.class, PetWidget.class};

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

    /** Now (MeowfeeLiveService just synced): does nothing when no widget is placed. */
    public static void refresh(Context c) {
        if (!any(c)) return;
        WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.KEEP, OneTimeWorkRequest.from(Sync.class));
    }

    static boolean any(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : ALL) if (m.getAppWidgetIds(new ComponentName(c, k)).length > 0) return true;
        return false;
    }

    static void sync(Context c) {
        String r = http(c, "GET", "/api/widget/summary");
        if (r != null) c.getSharedPreferences("widgets", Context.MODE_PRIVATE).edit().putString("summary", r).apply();
        draw(c);
    }

    static JSONObject cached(Context c) {
        try {
            String s = c.getSharedPreferences("widgets", Context.MODE_PRIVATE).getString("summary", null);
            return s == null ? null : new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    static String base(Context c) {
        return Capture.prefs(c).getString("live_url", "https://app.meowfee.com");
    }

    private static void draw(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : ALL) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
            if (ids.length == 0) continue;
            try {
                m.updateAppWidget(ids, ((BaseWidget) k.getDeclaredConstructor().newInstance()).views(c));
            } catch (ReflectiveOperationException ignored) {}
        }
    }

    /** A widget button: the 1-tap POST, then fresh data. */
    static void act(Context c, String path) {
        http(c, "POST", path);
        sync(c);
    }

    private static String http(Context c, String method, String path) {
        SharedPreferences p = Capture.prefs(c);
        String base = p.getString("live_url", null), token = p.getString("live_token", null);
        if (base == null || token == null) return null;
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setRequestMethod(method);
            h.setConnectTimeout(4000);
            h.setReadTimeout(5000);
            h.setRequestProperty("Cookie", "meowfee_session=" + token);
            h.setRequestProperty("x-meowfee", "1");
            if ("POST".equals(method)) {
                h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = h.getOutputStream()) {
                    o.write("{}".getBytes());
                }
            }
            if (h.getResponseCode() >= 400) return null;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            try (InputStream in = h.getInputStream()) {
                for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
            }
            return buf.toString("UTF-8");
        } catch (Exception e) {
            return null;
        } finally {
            if (h != null) h.disconnect();
        }
    }
}
