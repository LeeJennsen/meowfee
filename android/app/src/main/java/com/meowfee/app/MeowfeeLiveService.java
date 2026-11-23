package com.meowfee.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/**
 * Meowfee, 24/7: while it's on, this foreground service keeps sending the phone's battery, GPS
 * position + speed and screen on/off to the server (POST /api/live/state → services/live.update),
 * even when the app is closed, and keeps one ongoing notification on the shade and lock screen
 * with the partner's status (GET /api/live, GET /api/weather/partner). Sharing switches stay the
 * server's call: what a person doesn't share is dropped there.
 */
public class MeowfeeLiveService extends Service {
    private static final String TAG = "MeowfeeLive", CH = "live", STOP = "meowfee.live.stop";
    private static final int ID = 2;
    private static final long TICK = 60_000, WEATHER_EVERY = 10 * 60_000;

    private HandlerThread thread;
    private Handler bg;
    private LocationManager lm;
    private boolean moving = true, listening;
    private int still;
    private Location mine;
    private long lastLoc, lastWeather;
    private int lastLevel = -1;
    private boolean lastCharging;
    private String partnerLine = "Connecting…", weather = "";

    static void start(Context c) {
        ContextCompat.startForegroundService(c, new Intent(c, MeowfeeLiveService.class));
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, MeowfeeLiveService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        thread = new HandlerThread("meowfee-live");
        thread.start();
        bg = new Handler(thread.getLooper());
        lm = getSystemService(LocationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel c = new NotificationChannel(CH, "Partner live status", NotificationManager.IMPORTANCE_LOW);
            c.setDescription("Always-on: your partner's status, and sharing yours");
            c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            c.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(c);
        }
        IntentFilter screen = new IntentFilter(Intent.ACTION_SCREEN_ON);
        screen.addAction(Intent.ACTION_SCREEN_OFF);
        screen.addAction(Intent.ACTION_USER_PRESENT);
        ContextCompat.registerReceiver(this, screenRx, screen, ContextCompat.RECEIVER_NOT_EXPORTED);
        ContextCompat.registerReceiver(this, batteryRx, new IntentFilter(Intent.ACTION_BATTERY_CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && STOP.equals(intent.getAction())) {
            Capture.setLive(this, false);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!Capture.liveOn(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        int types = 0;
        if (Build.VERSION.SDK_INT >= 29) {
            types = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
            if (hasLocation()) types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
        }
        try {
            ServiceCompat.startForeground(this, ID, notification(), types);
        } catch (RuntimeException e) {   // not allowed to start from here (Android 14/15 background rules)
            Log.w(TAG, "can't run in the foreground", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        bg.post(() -> {
            listen();
            tick();
        });
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        bg.removeCallbacksAndMessages(null);
        try {
            unregisterReceiver(screenRx);
            unregisterReceiver(batteryRx);
        } catch (IllegalArgumentException ignored) {}
        if (lm != null) lm.removeUpdates(gps);
        thread.quitSafely();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    // ── what the phone tells the server ─────────────────────────────────────
    private final BroadcastReceiver screenRx = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            boolean on = !Intent.ACTION_SCREEN_OFF.equals(i.getAction());
            JSONObject d = obj("on", on, "at", System.currentTimeMillis() / 1000.0);
            bg.post(() -> post(obj("display", d)));
        }
    };

    private final BroadcastReceiver batteryRx = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            int level = level(i);
            boolean charging = charging(i);
            if (level == lastLevel && charging == lastCharging) return;
            bg.post(() -> post(new JSONObject()));   // battery goes along with every post
        }
    };

    private JSONObject battery() {
        Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (i == null) return null;
        lastLevel = level(i);
        lastCharging = charging(i);
        return obj("level", lastLevel, "charging", lastCharging);
    }

    private static int level(Intent i) {
        int l = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), s = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        return l < 0 ? -1 : Math.round(100f * l / Math.max(1, s));
    }

    private static boolean charging(Intent i) {
        int s = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        return s == BatteryManager.BATTERY_STATUS_CHARGING || s == BatteryManager.BATTERY_STATUS_FULL;
    }

    private void post(JSONObject extra) {
        try {
            JSONObject b = battery();
            if (b != null) extra.put("battery", b);
            http("POST", "/api/live/state", extra.toString());
        } catch (Exception e) {
            Log.w(TAG, "state not sent", e);
        }
    }

    // ── GPS, adaptive: often while moving, rarely while still ────────────────
    private final LocationListener gps = new LocationListener() {
        @Override
        public void onLocationChanged(@NonNull Location l) {
            bg.post(() -> {
                mine = l;
                float speed = l.hasSpeed() ? l.getSpeed() : 0;
                still = speed < 1 ? still + 1 : 0;
                boolean nowMoving = still < 3;
                long now = System.currentTimeMillis();
                if (now - lastLoc >= (moving ? 8_000 : 45_000)) {
                    lastLoc = now;
                    post(obj("location", obj("lat", l.getLatitude(), "lng", l.getLongitude(), "accuracy", l.getAccuracy(),
                        "acc", l.getAccuracy(), "speed", speed)));
                }
                if (nowMoving != moving) {
                    moving = nowMoving;
                    listen();
                }
            });
        }

        @Override public void onProviderEnabled(@NonNull String p) {}
        @Override public void onProviderDisabled(@NonNull String p) {}
        @Override public void onStatusChanged(String p, int s, android.os.Bundle b) {}
    };

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void listen() {
        if (lm == null || !hasLocation()) return;
        try {
            lm.removeUpdates(gps);
            long every = moving ? 10_000 : 60_000;
            float metres = moving ? 10 : 50;
            for (String p : new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (lm.isProviderEnabled(p)) lm.requestLocationUpdates(p, every, metres, gps, thread.getLooper());
            }
            listening = true;
        } catch (SecurityException e) {
            Log.w(TAG, "no location permission", e);
        }
    }

    // ── partner, for the notification ────────────────────────────────────────
    private void tick() {
        try {
            if (!listening) listen();
            post(new JSONObject());
            refreshPartner();
            com.meowfee.app.widgets.Widgets.refresh(this);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(ID, notification());
        } catch (Exception e) {
            Log.w(TAG, "tick failed", e);
        }
        bg.postDelayed(this::tick, TICK);
    }

    private void refreshPartner() throws Exception {
        String r = http("GET", "/api/live", null);
        if (r == null) return;   // offline: keep what was shown
        JSONObject p = new JSONObject(r).optJSONObject("partner");
        if (p == null) {
            partnerLine = "No partner linked yet";
            weather = "";
            return;
        }
        StringBuilder s = new StringBuilder();
        s.append(p.has("online") ? (p.optBoolean("online") ? "🟢 Online" : "⚪ Offline") : "🔒 Status hidden");
        JSONObject b = p.optJSONObject("battery");
        if (b != null) s.append("  🔋 ").append(b.optInt("level")).append("%").append(b.optBoolean("charging") ? "⚡" : "");
        JSONObject l = p.optJSONObject("location");
        if (l != null) {
            double v = l.optDouble("speed", 0) * 3.6;
            s.append(v >= 5 ? String.format(Locale.US, "  🚗 %.0f km/h", v) : "  🧍 Still");
            String place = p.optString("place", "");
            if (!place.isEmpty() && !"null".equals(place)) s.append("  📍 ").append(place);
            if (mine != null) {
                float[] d = new float[1];
                Location.distanceBetween(mine.getLatitude(), mine.getLongitude(), l.optDouble("lat"), l.optDouble("lng"), d);
                s.append(d[0] < 1000 ? String.format(Locale.US, "  · %.0f m away", d[0]) : String.format(Locale.US, "  · %.1f km away", d[0] / 1000));
            }
            if (System.currentTimeMillis() - lastWeather > WEATHER_EVERY) {
                lastWeather = System.currentTimeMillis();
                String w = http("GET", "/api/weather/partner", null);
                JSONObject now = w == null ? null : new JSONObject(w).optJSONObject("now");
                weather = now == null ? "" : now.optString("emoji") + " " + Math.round(now.optDouble("temp")) + "° " + now.optString("words");
            }
        } else {
            weather = "";
        }
        partnerLine = s.toString();
    }

    private String name() {
        String n = Capture.prefs(this).getString("live_partner", "");
        return n.isEmpty() ? "Partner" : n;
    }

    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 20, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent off = PendingIntent.getService(this, 21, new Intent(this, MeowfeeLiveService.class).setAction(STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = partnerLine + (weather.isEmpty() ? "" : "\n" + weather);
        return new NotificationCompat.Builder(this, CH)
            .setSmallIcon(R.drawable.ic_stat_meowfee)
            .setContentTitle("💗 " + name())
            .setContentText(partnerLine)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open)
            .addAction(0, "Turn off", off)
            .build();
    }

    // ── the server ───────────────────────────────────────────────────────────
    private String http(String method, String path, String body) {
        android.content.SharedPreferences p = Capture.prefs(this);
        String base = p.getString("live_url", null), token = p.getString("live_token", null);
        if (base == null || token == null) return null;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + path).openConnection();
            c.setRequestMethod(method);
            c.setConnectTimeout(8000);
            c.setReadTimeout(10000);
            c.setRequestProperty("Cookie", "meowfee_session=" + token);
            c.setRequestProperty("x-meowfee", "1");
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = c.getOutputStream()) {
                    out.write(body.getBytes());
                }
            }
            int code = c.getResponseCode();
            if (code == 401) {   // signed out or the session was revoked: stop quietly
                Capture.setLive(this, false);
                stopSelf();
                return null;
            }
            if (code >= 400) return null;
            java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            try (java.io.InputStream in = c.getInputStream()) {
                for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
            }
            return buf.toString("UTF-8");
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static JSONObject obj(Object... kv) {
        JSONObject o = new JSONObject();
        try {
            for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]);
        } catch (Exception ignored) {}
        return o;
    }
}
