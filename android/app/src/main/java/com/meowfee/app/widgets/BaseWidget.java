package com.meowfee.app.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

import com.meowfee.app.MainActivity;
import com.meowfee.app.MeowfeeTheme;
import com.meowfee.app.R;

import org.json.JSONObject;

/**
 * Muji card: a tracked eyebrow and a badge; one bold hero figure with its line and bar; up to
 * three surface tiles (stacked beside the hero on 4×2, under it on 2×2); one or two action pills.
 * Every widget layout has the same ids (they are generated together), and each is themed here:
 * Kinari light or Evening Kissaten dark, as picked in the app, with a holiday's accent.
 */
abstract class BaseWidget extends AppWidgetProvider {
    private static final int[] INK = {R.id.hero, R.id.v1, R.id.v2, R.id.v3};
    private static final int[] MUTED = {R.id.title, R.id.sub, R.id.k1, R.id.k2, R.id.k3, R.id.empty};
    private static final int[] TILES = {R.id.p1, R.id.p2, R.id.p3};
    private static final int[] KEYS = {R.id.k1, R.id.k2, R.id.k3};
    private static final int[] VALUES = {R.id.v1, R.id.v2, R.id.v3};
    private static final int[] BARS = {R.id.hbar, R.id.bar1, R.id.bar2, R.id.bar3};
    private static final int[] TILE_BARS = {R.id.bar1, R.id.bar2, R.id.bar3};
    private int tiles;   // how many tiles this draw shows

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    abstract int layout();

    /** Where tapping the card goes: the app's #/<hash>. */
    abstract String hash();

    abstract void bind(Context c, RemoteViews v, JSONObject s);

    /** 4×2 (tiles beside the hero, two buttons) or 2×2 (tiles under it, one button). */
    boolean wide() {
        return false;
    }

    /** Stat lines straight on the card (the pet's bars) instead of surface tiles. */
    boolean flat() {
        return false;
    }

    final RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), layout());
        v.setOnClickPendingIntent(R.id.root, open(c, hash()));
        JSONObject s = Widgets.cached(c);
        boolean empty = s == null;
        v.setViewVisibility(R.id.empty, empty ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.rows, empty ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.actions, empty ? View.GONE : View.VISIBLE);
        if (empty) {
            text(v, R.id.title, "Meowfee");
            text(v, R.id.badge, "");
        } else {
            tiles = 0;
            for (int id : TILES) show(v, id, false);
            show(v, R.id.hbar, false);
            text(v, R.id.sub, "");
            bind(c, v, s);
            show(v, R.id.tiles, tiles > 0);
            if (!wide()) show(v, R.id.btn2, false);
        }
        theme(c, v, flat());
        return v;
    }

    /** The app's theme on every part of the card. */
    static void theme(Context c, RemoteViews v, boolean flat) {
        boolean dk = MeowfeeTheme.dark(c);
        int ink = MeowfeeTheme.ink(c), muted = MeowfeeTheme.muted(c), accent = MeowfeeTheme.accent(c);
        v.setInt(R.id.root, "setBackgroundResource", dk ? R.drawable.widget_bg_dark : R.drawable.widget_bg_light);
        v.setInt(R.id.badge, "setBackgroundResource", dk ? R.drawable.widget_badge_dark : R.drawable.widget_badge_light);
        v.setTextColor(R.id.badge, accent);
        for (int id : INK) v.setTextColor(id, ink);
        for (int id : MUTED) v.setTextColor(id, muted);
        if (!flat) for (int id : TILES) v.setInt(id, "setBackgroundResource", dk ? R.drawable.widget_pill_dark : R.drawable.widget_pill_light);
        // Bars: the accent on Android 12+ (older phones keep widget_bar's day/night colours).
        for (int id : BARS) MeowfeeTheme.tint(v, id, accent, true);
        v.setInt(R.id.btn1, "setBackgroundResource", dk ? R.drawable.widget_btn_dark : R.drawable.widget_btn_light);
        if (MeowfeeTheme.holiday(c)) MeowfeeTheme.tint(v, R.id.btn1, accent, false);
        v.setTextColor(R.id.btn1, MeowfeeTheme.onAccent(c));
        v.setInt(R.id.btn2, "setBackgroundResource", dk ? R.drawable.widget_btn_soft_dark : R.drawable.widget_btn_soft_light);
        v.setTextColor(R.id.btn2, accent);
    }

    static void text(RemoteViews v, int id, String t) {
        v.setViewVisibility(id, t == null || t.isEmpty() ? View.GONE : View.VISIBLE);
        v.setTextViewText(id, t);
    }

    static void show(RemoteViews v, int id, boolean on) {
        v.setViewVisibility(id, on ? View.VISIBLE : View.GONE);
    }

    /** Tile `i` (1–3): a muted label and a bold value (no bar until tileBar). */
    void tile(RemoteViews v, int i, String label, String value) {
        show(v, TILES[i - 1], true);
        text(v, KEYS[i - 1], label);
        text(v, VALUES[i - 1], value);
        show(v, TILE_BARS[i - 1], false);
        tiles++;
    }

    void tileBar(RemoteViews v, int i, double value, double max) {
        bar(v, TILE_BARS[i - 1], value, max);
    }

    static void bar(RemoteViews v, int id, double value, double max) {
        show(v, id, max > 0);
        if (max > 0) v.setProgressBar(id, 1000, (int) Math.max(0, Math.min(1000, Math.round(1000 * value / max))), false);
    }

    static JSONObject o(JSONObject j, String k) {
        return Widgets.o(j, k);
    }

    static String s(JSONObject j, String k) {
        return Widgets.s(j, k);
    }

    PendingIntent open(Context c, String hash) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(Widgets.base(c) + "/#/" + hash))
            .setClass(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, (getClass().getSimpleName() + hash).hashCode(), i, FLAGS);
    }

    /** A button that POSTs `path` in the background, then redraws every widget. */
    void button(Context c, RemoteViews v, int id, String label, String path) {
        text(v, id, label);
        v.setOnClickPendingIntent(id, Widgets.action(c, getClass(), path));
    }

    /** A button that opens the app at #/<hash>. */
    void link(Context c, RemoteViews v, int id, String label, String hash) {
        text(v, id, label);
        v.setOnClickPendingIntent(id, open(c, hash));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        try {
            m.updateAppWidget(ids, views(c));
        } catch (Throwable t) {   // a widget that can't draw must not take the app with it
            Log.e("MeowfeeWidget", getClass().getSimpleName() + " not drawn", t);
        }
        try {
            Widgets.schedule(c);
            Widgets.refresh(c);
        } catch (Throwable t) {
            Log.e("MeowfeeWidget", "refresh not scheduled", t);
        }
    }

    @Override
    public void onEnabled(Context c) {
        Widgets.schedule(c);
    }

    @Override
    public void onDisabled(Context c) {
        if (!Widgets.any(c)) Widgets.cancel(c);
    }

    @Override
    public void onReceive(Context c, Intent i) {
        String path = Widgets.ACT.equals(i.getAction()) ? i.getStringExtra("path") : null;
        if (path == null) {
            super.onReceive(c, i);
            return;
        }
        BroadcastReceiver.PendingResult r = goAsync();
        new Thread(() -> {
            try {
                Widgets.act(c.getApplicationContext(), path);
            } finally {
                r.finish();
            }
        }).start();
    }
}
