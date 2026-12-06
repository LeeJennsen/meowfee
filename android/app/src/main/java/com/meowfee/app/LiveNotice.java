package com.meowfee.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;

import com.meowfee.app.widgets.Widgets;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/**
 * The always-on partner notification: the two of you with your profile pictures, how far apart,
 * days together, their status, place, battery, movement and weather, a heart to send, and the
 * screen pets' on/off. Shown while live status is on (the service's foreground notification) and
 * while the screen pets are turned on in Settings.
 */
public final class LiveNotice {
    private LiveNotice() {}

    static final String CH = "live";
    static final int ID = 2;

    static void channel(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel ch = new NotificationChannel(CH, "Partner live status", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Always-on: your partner's status, sharing yours, and your screen pets");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.setShowBadge(false);
        c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
    }

    /** Shows (or updates, or removes) the notification as things stand. */
    public static void post(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (!Capture.liveOn(c) && !Capture.shimejiNotice(c)) {
            nm.cancel(ID);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        channel(c);
        nm.notify(ID, build(c));
    }

    static Notification build(Context c) {
        boolean live = Capture.liveOn(c);
        JSONObject snap = Widgets.cached(c), p = snap == null ? null : snap.optJSONObject("partner");
        String saved = Capture.prefs(c).getString("live_partner", "");
        String name = p != null && !Widgets.s(p, "name").isEmpty() ? Widgets.s(p, "name") : saved.isEmpty() ? "Partner" : saved;
        boolean online = p != null && p.optBoolean("online");

        PendingIntent open = PendingIntent.getActivity(c, 20, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS);
        PendingIntent off = PendingIntent.getService(c, 21, new Intent(c, MeowfeeLiveService.class).setAction(MeowfeeLiveService.STOP), FLAGS);
        boolean petOn = Capture.shimejiOn(c) && ShimejiOverlay.allowed(c);
        PendingIntent pet = ShimejiOverlay.allowed(c)
            ? PendingIntent.getService(c, 22, new Intent(c, MeowfeeLiveService.class).setAction(MeowfeeLiveService.PET_TOGGLE), FLAGS)
            : PendingIntent.getActivity(c, 23, new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + c.getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS);
        PendingIntent heart = p == null ? open : Widgets.ping(c);

        String title, line, status;
        String[] pills = {"", "", ""};
        if (snap == null) {
            title = "💗 " + name;
            line = status = "Connecting…";
        } else if (p == null) {
            title = "💗 Meowfee";
            line = status = "No partner linked yet";
        } else {
            String st = Widgets.status(p), bat = Widgets.battery(p), speed = Widgets.speed(p), wx = Widgets.weather(p), place = Widgets.s(p, "place");
            String dist = distance(p);
            title = name + (online ? "  🟢" : "");
            StringBuilder s = new StringBuilder(online ? "Online" : st);
            if (!place.isEmpty()) s.append(" · 📍 ").append(place);
            else if (!dist.isEmpty()) s.append(" · ").append(dist);
            if (!bat.isEmpty()) s.append(" · 🔋 ").append(bat);
            line = s.toString();
            status = (online ? "🟢 Online now" : "⚪ " + st) + (place.isEmpty() ? "" : "  ·  📍 " + place);
            pills[0] = bat.isEmpty() ? "🔋 Hidden\nBattery" : "🔋 " + bat + "\nBattery";
            pills[1] = speed.isEmpty() ? "📍 Off\nLocation" : (speed.equals("Still") ? "🧍 Still" : "🚗 " + speed) + "\n" + (speed.equals("Still") ? "Not moving" : "Moving");
            pills[2] = wx.isEmpty() ? "🌤️ —\nWeather" : wx + "\nThere now";
        }

        RemoteViews small = new RemoteViews(c.getPackageName(), R.layout.notif_live);
        RemoteViews big = new RemoteViews(c.getPackageName(), R.layout.notif_live_big);
        Bitmap them = avatar(c, "partner", p == null ? "💗" : initial(name), online);
        small.setImageViewBitmap(R.id.them, them);
        small.setTextViewText(R.id.title, title);
        small.setTextViewText(R.id.line, line);
        small.setOnClickPendingIntent(R.id.heart, heart);

        big.setImageViewBitmap(R.id.them, them);
        big.setImageViewBitmap(R.id.me, avatar(c, "me", "🙂", false));
        big.setTextViewText(R.id.them_name, p == null ? "" : name);
        String dist = p == null ? "" : distance(p);
        big.setTextViewText(R.id.dist, p == null ? status : dist.isEmpty() ? "Far but close 💞" : dist.endsWith("together") ? dist : dist + " apart");
        int days = p == null ? 0 : p.optInt("days", 0);
        big.setTextViewText(R.id.days, days > 0 ? String.format(Locale.US, "💞 %,d days together", days) : "");
        big.setViewVisibility(R.id.days, days > 0 ? android.view.View.VISIBLE : android.view.View.GONE);
        big.setTextViewText(R.id.status, status);
        big.setViewVisibility(R.id.pills, p == null ? android.view.View.GONE : android.view.View.VISIBLE);
        big.setTextViewText(R.id.p1, pills[0]);
        big.setTextViewText(R.id.p2, pills[1]);
        big.setTextViewText(R.id.p3, pills[2]);
        big.setOnClickPendingIntent(R.id.b_heart, heart);
        big.setTextViewText(R.id.b_heart, p == null ? "💗 Open" : Widgets.pingedRecently(c) ? "💗 Sent!" : "💗 Send heart");
        big.setTextViewText(R.id.b_pet, petOn ? "🐾 Pet: On" : "🐾 Pet: Off");
        big.setOnClickPendingIntent(R.id.b_pet, pet);
        big.setViewVisibility(R.id.b_off, live ? android.view.View.VISIBLE : android.view.View.GONE);
        big.setOnClickPendingIntent(R.id.b_off, off);
        theme(c, small, big);

        return new NotificationCompat.Builder(c, CH)
            .setSmallIcon(R.drawable.ic_stat_meowfee)
            .setColor(MeowfeeTheme.accent(c))
            .setContentTitle(title)
            .setContentText(line)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(small)
            .setCustomBigContentView(big)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open)
            .build();
    }

    /** Kinari or Evening Kissaten (the app's theme, not the phone's), with a holiday's accent. */
    private static void theme(Context c, RemoteViews small, RemoteViews big) {
        boolean dk = MeowfeeTheme.dark(c);
        int ink = MeowfeeTheme.ink(c), muted = MeowfeeTheme.muted(c), accent = MeowfeeTheme.accent(c);
        small.setInt(R.id.heart, "setBackgroundResource", dk ? R.drawable.notif_heart_dark : R.drawable.notif_heart_light);
        big.setInt(R.id.nroot, "setBackgroundResource", dk ? R.drawable.notif_bg_dark : R.drawable.notif_bg_light);
        for (int id : new int[] {R.id.dist, R.id.status}) big.setTextColor(id, ink);
        for (int id : new int[] {R.id.me_name, R.id.them_name, R.id.days}) big.setTextColor(id, muted);
        big.setTextColor(R.id.link, accent);
        for (int id : new int[] {R.id.p1, R.id.p2, R.id.p3}) {
            big.setInt(id, "setBackgroundResource", dk ? R.drawable.notif_pill_dark : R.drawable.notif_pill_light);
            big.setTextColor(id, ink);
        }
        big.setInt(R.id.b_heart, "setBackgroundResource", dk ? R.drawable.notif_btn_dark : R.drawable.notif_btn_light);
        if (MeowfeeTheme.holiday(c)) MeowfeeTheme.tint(big, R.id.b_heart, accent, false);
        big.setTextColor(R.id.b_heart, MeowfeeTheme.onAccent(c));
        for (int id : new int[] {R.id.b_pet, R.id.b_off}) {
            big.setInt(id, "setBackgroundResource", dk ? R.drawable.notif_btn_soft_dark : R.drawable.notif_btn_soft_light);
            big.setTextColor(id, ink);
        }
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static String distance(JSONObject p) {
        if (p.isNull("distance_m")) return "";
        double m = p.optDouble("distance_m", -1);
        if (m < 0) return "";
        if (m < 100) return "💞 Right together";
        return m < 1000 ? String.format(Locale.US, "%d m", Math.round(m / 10) * 10) : String.format(Locale.US, m < 10_000 ? "%.1f km" : "%.0f km", m / 1000);
    }

    private static String initial(String name) {
        return name.isEmpty() ? "💗" : name.substring(0, name.offsetByCodePoints(0, 1)).toUpperCase(Locale.ROOT);
    }

    // ── profile pictures: downloaded with the snapshot, kept round in the app's files ──
    /** Fetches the two profile pictures when they change (called with each new snapshot). */
    public static void fetchAvatars(Context c, JSONObject partner) {
        save(c, "partner", partner == null ? null : Widgets.s(partner, "avatar"));
        save(c, "me", partner == null ? null : Widgets.s(partner, "my_avatar"));
    }

    private static void save(Context c, String who, String path) {
        SharedPreferences p = Capture.prefs(c);
        File f = new File(c.getFilesDir(), "avatar_" + who + ".png");
        if (path == null || path.isEmpty()) {
            f.delete();
            p.edit().remove("avatar_" + who).apply();
            return;
        }
        if (path.equals(p.getString("avatar_" + who, null)) && f.isFile()) return;
        String base = p.getString("live_url", null), token = p.getString("live_token", null);
        if (base == null || token == null) return;
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setConnectTimeout(6000);
            h.setReadTimeout(10000);
            h.setRequestProperty("Cookie", "meowfee_session=" + token);
            if (h.getResponseCode() != 200) return;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            try (InputStream in = h.getInputStream()) {
                for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
            }
            byte[] b = buf.toByteArray();
            Bitmap src = BitmapFactory.decodeByteArray(b, 0, b.length);
            if (src == null) return;
            try (FileOutputStream out = new FileOutputStream(f)) {
                round(src).compress(Bitmap.CompressFormat.PNG, 100, out);
            }
            p.edit().putString("avatar_" + who, path).apply();
        } catch (Exception ignored) {
        } finally {
            if (h != null) h.disconnect();
        }
    }

    private static final int S = 144;

    private static Bitmap round(Bitmap src) {
        Bitmap out = Bitmap.createBitmap(S, S, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        float k = (float) S / Math.min(src.getWidth(), src.getHeight());
        Matrix m = new Matrix();
        m.setScale(k, k);
        m.postTranslate((S - src.getWidth() * k) / 2, (S - src.getHeight() * k) / 2);
        BitmapShader sh = new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        sh.setLocalMatrix(m);
        Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG);
        pt.setShader(sh);
        cv.drawCircle(S / 2f, S / 2f, S / 2f, pt);
        return out;
    }

    /** The round picture with a white ring (and a green dot when online), or a letter on pink. */
    private static Bitmap avatar(Context c, String who, String fallback, boolean dot) {
        Bitmap pic = BitmapFactory.decodeFile(new File(c.getFilesDir(), "avatar_" + who + ".png").getPath());
        Bitmap out = Bitmap.createBitmap(S, S, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG);
        float r = S / 2f;
        pt.setColor(0xFFFFFFFF);
        cv.drawCircle(r, r, r, pt);
        if (pic != null) {
            cv.save();
            float in = 6;
            cv.scale((S - 2 * in) / S, (S - 2 * in) / S, r, r);
            cv.drawBitmap(pic, 0, 0, null);
            cv.restore();
        } else {
            pt.setColor(0xFFFFC2D6);
            cv.drawCircle(r, r, r - 6, pt);
            pt.setColor(0xFF7A2E4A);
            pt.setTextAlign(Paint.Align.CENTER);
            pt.setTextSize(S * 0.42f);
            pt.setFakeBoldText(true);
            cv.drawText(fallback, r, r - (pt.descent() + pt.ascent()) / 2, pt);
        }
        if (dot) {
            pt.setColor(0xFFFFFFFF);
            cv.drawCircle(S * 0.84f, S * 0.84f, S * 0.15f, pt);
            pt.setColor(0xFF34C759);
            cv.drawCircle(S * 0.84f, S * 0.84f, S * 0.11f, pt);
        }
        return out;
    }
}
