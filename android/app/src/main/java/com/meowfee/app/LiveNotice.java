package com.meowfee.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;

import com.meowfee.app.widgets.PetWidget;
import com.meowfee.app.widgets.Widgets;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;

/**
 * The always-on notification: a calm Kinari / Evening Kissaten status card. Safe to spend today
 * as its hero figure (or the pet and today's habits when there's no money to show), two tiles
 * (the pet, which toggles the screen pets; your partner, which sends a heart, or today's habits)
 * and two pills: "+ Log Expense" and "Feed Pet". Shown while live status is on (the service's
 * foreground notification, with a "Stop sharing" action) and while the screen pets are on.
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
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null) return;
            if (!Capture.liveOn(c) && !Capture.shimejiNotice(c)) {
                nm.cancel(ID);
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            channel(c);
            nm.notify(ID, build(c));
        } catch (Throwable t) {   // a notification is never worth the app
            Log.e("LiveNotice", "notification not posted", t);
        }
    }

    static Notification build(Context c) {
        boolean live = Capture.liveOn(c), dk = MeowfeeTheme.dark(c);
        JSONObject snap = Widgets.cached(c);
        JSONObject p = snap == null ? null : snap.optJSONObject("partner");
        JSONObject f = snap == null ? null : snap.optJSONObject("finance");
        JSONObject pet = snap == null ? new JSONObject() : Widgets.o(snap, "pet");
        JSONObject today = snap == null ? new JSONObject() : Widgets.o(snap, "today");

        PendingIntent open = PendingIntent.getActivity(c, 20, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS);
        PendingIntent off = PendingIntent.getService(c, 21, new Intent(c, MeowfeeLiveService.class).setAction(MeowfeeLiveService.STOP), FLAGS);
        boolean petOn = Capture.shimejiOn(c) && ShimejiOverlay.allowed(c);
        PendingIntent petToggle = ShimejiOverlay.allowed(c)
            ? PendingIntent.getService(c, 22, new Intent(c, MeowfeeLiveService.class).setAction(MeowfeeLiveService.PET_TOGGLE), FLAGS)
            : PendingIntent.getActivity(c, 23, new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + c.getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS);
        PendingIntent log = PendingIntent.getActivity(c, 24, new Intent(Intent.ACTION_VIEW, Uri.parse(LOG))
            .setClass(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS);
        PendingIntent feed = snap == null ? open : Widgets.action(c, PetWidget.class, "/api/widget/pet/feed");

        // the pet, and today's habits
        String petName = Widgets.s(pet, "name").isEmpty() ? "Your pet" : Widgets.s(pet, "name");
        String mood = cap(Widgets.s(pet, "mood"));
        int joy = pet.optInt("happiness", pet.optInt("hunger", 0));
        String petLine = petName + (mood.isEmpty() ? "" : " · " + mood + (pet.has("happiness") || pet.has("hunger") ? " " + joy + "%" : ""));
        int done = today.optInt("habits_done"), total = today.optInt("habits_total");
        String habits = total == 0 ? "No habits today" : done + "/" + total + " habits";

        // the hero: safe to spend, else what was spent, else the pet and habits
        String hero, sub, folded;
        if (snap == null) {
            hero = "Meowfee";
            sub = Capture.prefs(c).getString("live_token", null) == null ? "Open Meowfee to sign in" : "Connecting…";
            folded = hero + " · " + sub;
        } else if (f != null && f.length() > 0) {
            String cur = Widgets.s(f, "currency");
            double budget = f.optDouble("month_budget", 0), month = f.optDouble("month_spend", 0), spent = f.optDouble("today_spend", 0);
            if (budget > 0 && !f.isNull("safe_today")) {
                double safe = f.optDouble("safe_today", 0);
                hero = money(cur, safe) + " left today";
                sub = "Spent " + money(cur, spent) + " today · " + pace(month, budget);
                folded = money(cur, safe) + " safe today";
            } else {
                hero = money(cur, spent) + " spent today";
                sub = "Set a budget in Plan to see what's safe";
                folded = hero;
            }
            folded += mood.isEmpty() ? "" : " · " + petName + " " + mood;
        } else {
            hero = mood.isEmpty() ? petName : petName + " is " + mood.toLowerCase(Locale.ROOT);
            sub = total == 0 ? "No habits due today" : done + " of " + total + " habits done today";
            folded = hero + " · " + habits;
        }

        RemoteViews small = new RemoteViews(c.getPackageName(), R.layout.notif_live);
        small.setTextViewText(R.id.title, folded);
        small.setOnClickPendingIntent(R.id.log, log);

        RemoteViews big = new RemoteViews(c.getPackageName(), R.layout.notif_live_big);
        big.setTextViewText(R.id.when, (live ? "Live · " : "Today · ") + (dk ? "Kissaten" : "Kinari"));
        big.setTextViewText(R.id.hero, hero);
        big.setTextViewText(R.id.sub, sub);
        big.setTextViewText(R.id.t1k, petOn ? "Pet · on screen" : "Pet");
        big.setTextViewText(R.id.t1v, snap == null ? "—" : petLine);
        big.setOnClickPendingIntent(R.id.t1, petToggle);
        if (p != null) {
            String name = Widgets.s(p, "name").isEmpty() ? "Partner" : Widgets.s(p, "name");
            String dist = distance(p);
            big.setTextViewText(R.id.t2k, Widgets.pingedRecently(c) ? "Partner · 💗 sent" : "Partner · tap for 💗");
            big.setTextViewText(R.id.t2v, name + (dist.isEmpty() ? (p.optBoolean("online") ? " · Online" : "") : " · " + dist));
            big.setOnClickPendingIntent(R.id.t2, Widgets.ping(c));
        } else {
            big.setTextViewText(R.id.t2k, "Today");
            big.setTextViewText(R.id.t2v, snap == null ? "—" : habits);
            big.setOnClickPendingIntent(R.id.t2, open);
        }
        big.setOnClickPendingIntent(R.id.b1, log);
        big.setOnClickPendingIntent(R.id.b2, feed);
        theme(c, small, big);

        NotificationCompat.Builder n = new NotificationCompat.Builder(c, CH)
            .setSmallIcon(R.drawable.ic_stat_meowfee)
            .setColor(MeowfeeTheme.accent(c))
            .setContentTitle(hero)
            .setContentText(sub)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(small)
            .setCustomBigContentView(big)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open);
        if (live) n.addAction(0, "Stop sharing live status", off);
        return n.build();
    }

    /** "+ Log Expense": the app with the add sheet open (as the Finance widget's "+ Log"). */
    private static final String LOG = "meowfee://finance/add";

    /** Kinari or Evening Kissaten (the app's theme, not the phone's), with a holiday's accent. */
    private static void theme(Context c, RemoteViews small, RemoteViews big) {
        boolean dk = MeowfeeTheme.dark(c);
        int ink = MeowfeeTheme.ink(c), muted = MeowfeeTheme.muted(c), accent = MeowfeeTheme.accent(c), on = MeowfeeTheme.onAccent(c);
        int btn = dk ? R.drawable.notif_btn_dark : R.drawable.notif_btn_light;
        small.setInt(R.id.log, "setBackgroundResource", btn);
        small.setTextColor(R.id.log, on);
        big.setInt(R.id.nroot, "setBackgroundResource", dk ? R.drawable.notif_bg_dark : R.drawable.notif_bg_light);
        big.setInt(R.id.brand, "setBackgroundResource", dk ? R.drawable.notif_badge_dark : R.drawable.notif_badge_light);
        big.setTextColor(R.id.brand, accent);
        for (int id : new int[] {R.id.hero, R.id.t1v, R.id.t2v}) big.setTextColor(id, ink);
        for (int id : new int[] {R.id.when, R.id.sub, R.id.t1k, R.id.t2k}) big.setTextColor(id, muted);
        for (int id : new int[] {R.id.t1, R.id.t2}) big.setInt(id, "setBackgroundResource", dk ? R.drawable.notif_pill_dark : R.drawable.notif_pill_light);
        big.setInt(R.id.b1, "setBackgroundResource", btn);
        big.setTextColor(R.id.b1, on);
        big.setInt(R.id.b2, "setBackgroundResource", dk ? R.drawable.notif_btn_soft_dark : R.drawable.notif_btn_soft_light);
        big.setTextColor(R.id.b2, ink);
        if (MeowfeeTheme.holiday(c)) {
            MeowfeeTheme.tint(big, R.id.b1, accent, false);
            MeowfeeTheme.tint(small, R.id.log, accent, false);
        }
    }

    /** Whether this month's spending keeps pace with the budget (by the day of the month). */
    private static String pace(double month, double budget) {
        Calendar k = Calendar.getInstance();
        double share = (double) k.get(Calendar.DAY_OF_MONTH) / k.getActualMaximum(Calendar.DAY_OF_MONTH);
        if (month > budget) return "Over budget";
        return month <= budget * share + 0.005 ? "Budget on track" : "Spending ahead of pace";
    }

    private static String money(String cur, double v) {
        return String.format(Locale.US, "%s %,.2f", cur, v).trim();
    }

    private static String cap(String s) {
        return s.isEmpty() ? s : s.substring(0, 1).toUpperCase(Locale.ROOT) + s.substring(1);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static String distance(JSONObject p) {
        if (p.isNull("distance_m")) return "";
        double m = p.optDouble("distance_m", -1);
        if (m < 0) return "";
        if (m < 100) return "💞 Right together";
        return m < 1000 ? String.format(Locale.US, "%d m", Math.round(m / 10) * 10) : String.format(Locale.US, m < 10_000 ? "%.1f km" : "%.0f km", m / 1000);
    }
}
