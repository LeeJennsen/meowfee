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
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import com.meowfee.app.widgets.Widgets;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Meowfee, 24/7: while it's on, this foreground service keeps sending the phone's battery, GPS
 * position + speed and screen on/off to the server (POST /api/live/state → services/live.update),
 * even when the app is closed, and keeps one ongoing notification on the shade and lock screen
 * with the partner's status from the widgets' snapshot (GET /api/widget/summary). Sharing switches stay the
 * server's call: what a person doesn't share is dropped there.
 * It also hosts the screen pet (ShimejiOverlay) while Meowfee is in the background, on its own
 * when live status is off (a visible overlay keeps the app in the foreground for Android).
 */
public class MeowfeeLiveService extends Service {
    private static final String TAG = "MeowfeeLive", CH = "live", STOP = "meowfee.live.stop",
        PET_SHOW = "meowfee.pet.show", PET_HIDE = "meowfee.pet.hide";
    private static final int ID = 2;
    private static final long TICK = 60_000;

    private HandlerThread thread;
    private Handler bg;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile ShimejiOverlay pet;
    private volatile boolean running;
    private static volatile boolean petUp;
    private LocationManager lm;
    private boolean moving = true, listening;
    private int still;
    private long lastLoc;
    private int lastLevel = -1;
    private boolean lastCharging;

    static void start(Context c) {
        ContextCompat.startForegroundService(c, new Intent(c, MeowfeeLiveService.class));
    }

    static void stop(Context c) {
        if (petUp) c.startService(new Intent(c, MeowfeeLiveService.class).setAction(STOP));
        else c.stopService(new Intent(c, MeowfeeLiveService.class));
    }

    /** Shows or hides the screen pet (the app went to the background, or came back). */
    static void pet(Context c, boolean show) {
        if (!show && !petUp) return;
        try {
            c.startService(new Intent(c, MeowfeeLiveService.class).setAction(show ? PET_SHOW : PET_HIDE));
        } catch (RuntimeException e) {
            Log.w(TAG, "pet not shown", e);
        }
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
        String act = intent == null ? null : intent.getAction();
        if (PET_SHOW.equals(act) || PET_HIDE.equals(act)) {
            if (PET_SHOW.equals(act)) showPet();
            else hidePet();
            return running ? START_STICKY : START_NOT_STICKY;
        }
        if (STOP.equals(act)) Capture.setLive(this, false);
        if (STOP.equals(act) || !Capture.liveOn(this)) {
            stopLive();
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
            stopLive();
            return START_NOT_STICKY;
        }
        running = true;
        bg.post(() -> {
            listen();
            tick();   // one loop: a restart (the app saved a new session) just runs it now
        });
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        hidePet();
        bg.removeCallbacksAndMessages(null);
        try {
            unregisterReceiver(screenRx);
            unregisterReceiver(batteryRx);
        } catch (IllegalArgumentException ignored) {}
        if (lm != null) lm.removeUpdates(gps);
        thread.quitSafely();
        super.onDestroy();
    }

    private void stopLive() {
        running = false;
        bg.removeCallbacks(tickR);
        if (lm != null) lm.removeUpdates(gps);
        listening = false;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        if (pet == null) stopSelf();
    }

    // ── the screen pet ───────────────────────────────────────────────────────
    private void showPet() {
        if (pet == null && Capture.shimejiOn(this) && ShimejiOverlay.allowed(this)) {
            pet = new ShimejiOverlay(this);
            pet.show();
            if (isScreenOn()) pet.resume();
            else pet.pause();
            bg.post(petSyncR);
        }
        petUp = pet != null;
        if (!petUp && !running) stopSelf();
    }

    // Without the live service's minute tick, the partner's pet still wakes when they come online.
    private final Runnable petSyncR = new Runnable() {
        @Override
        public void run() {
            if (pet == null) return;
            if (!running) Widgets.sync(MeowfeeLiveService.this);
            main.post(MeowfeeLiveService.this::syncPet);
            bg.postDelayed(this, 120_000);
        }
    };

    private void hidePet() {
        bg.removeCallbacks(petSyncR);
        if (pet != null) pet.hide();
        pet = null;
        petUp = false;
        if (!running) stopSelf();
    }

    private void syncPet() {
        ShimejiOverlay p = pet;
        if (p != null) p.sync();
    }

    private boolean isScreenOn() {
        android.os.PowerManager pm = getSystemService(android.os.PowerManager.class);
        return pm == null || pm.isInteractive();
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
            ShimejiOverlay p = pet;
            if (p != null) {
                if (on) p.resume();
                else p.pause();
            }
            if (!running) return;
            JSONObject d = obj("on", on, "at", System.currentTimeMillis() / 1000.0);
            bg.post(() -> post(obj("display", d)));
        }
    };

    private final BroadcastReceiver batteryRx = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            int level = level(i);
            boolean charging = charging(i);
            if (!running || (level == lastLevel && charging == lastCharging)) return;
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
        } catch (RuntimeException e) {   // no permission, or a provider that went away
            Log.w(TAG, "no location", e);
        }
    }

    // ── partner, for the notification: the widgets' snapshot (GET /api/widget/summary) ──
    private final Runnable tickR = this::tick;

    private void tick() {
        bg.removeCallbacks(tickR);
        try {
            if (!listening) listen();
            post(new JSONObject());
            if (Widgets.sync(this) == 401) {   // signed out or the session was revoked: stop quietly
                Capture.setLive(this, false);
                stopLive();
                return;
            }
            main.post(this::syncPet);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(ID, notification());
        } catch (Exception e) {
            Log.w(TAG, "tick failed", e);
        }
        bg.postDelayed(tickR, TICK);
    }

    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 20, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent off = PendingIntent.getService(this, 21, new Intent(this, MeowfeeLiveService.class).setAction(STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        JSONObject snap = Widgets.cached(this), p = snap == null ? null : snap.optJSONObject("partner");
        String saved = Capture.prefs(this).getString("live_partner", "");
        String name = p != null && !Widgets.s(p, "name").isEmpty() ? Widgets.s(p, "name") : saved.isEmpty() ? "Partner" : saved;
        String title, line;
        StringBuilder big = new StringBuilder();
        if (snap == null) {
            title = "💗 " + name;
            line = "Connecting…";
            big.append(line);
        } else if (p == null) {
            title = "💗 Meowfee";
            line = "No partner linked yet";
            big.append(line);
        } else {
            String status = Widgets.status(p), bat = Widgets.battery(p), speed = Widgets.speed(p), wx = Widgets.weather(p), place = Widgets.s(p, "place");
            title = "💗 " + name + " · " + (status.startsWith("●") ? "🟢 Online" : status);
            StringBuilder s = new StringBuilder();
            for (String part : new String[] {bat.isEmpty() ? "" : "🔋 " + bat, speed.isEmpty() ? "" : (speed.equals("Still") ? "🧍 " : "🚗 ") + speed, wx})
                if (!part.isEmpty()) s.append(s.length() > 0 ? "  ·  " : "").append(part);
            line = s.length() > 0 ? s.toString() : place.isEmpty() ? status : "📍 " + place;
            big.append(bat.isEmpty() ? "🔋 Battery hidden" : "🔋 Battery " + bat + (p.optBoolean("charging") ? " charging" : ""));
            big.append("\n").append(speed.isEmpty() ? "📍 Location off" : (speed.equals("Still") ? "🧍 Not moving" : "🚗 " + speed));
            if (!place.isEmpty()) big.append("\n📍 ").append(place);
            if (!wx.isEmpty()) big.append("\n").append(wx).append(" there now");
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CH)
            .setSmallIcon(R.drawable.ic_stat_meowfee)
            .setColor(0xFFF0679A)
            .setContentTitle(title)
            .setContentText(line)
            .setStyle(new NotificationCompat.BigTextStyle().setBigContentTitle(title).bigText(big.toString()))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open);
        if (p != null) b.addAction(0, "💗 Send heart", Widgets.ping(this));
        return b.addAction(0, "Turn off", off).build();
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
                stopLive();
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
