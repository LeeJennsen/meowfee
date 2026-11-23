package com.meowfee.app.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import com.meowfee.app.MainActivity;
import com.meowfee.app.R;

import org.json.JSONObject;

/** Muji card: icon, title, subtitle and badge; a row of stat pills; one or two buttons. */
abstract class BaseWidget extends AppWidgetProvider {
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    abstract int layout();

    /** Where tapping the card goes: the app's #/<hash>. */
    abstract String hash();

    abstract void bind(Context c, RemoteViews v, JSONObject s);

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
            text(v, R.id.sub, "Not signed in");
        } else {
            bind(c, v, s);
        }
        return v;
    }

    static void text(RemoteViews v, int id, String t) {
        v.setViewVisibility(id, t == null || t.isEmpty() ? View.GONE : View.VISIBLE);
        v.setTextViewText(id, t);
    }

    static void show(RemoteViews v, int id, boolean on) {
        v.setViewVisibility(id, on ? View.VISIBLE : View.GONE);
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
        m.updateAppWidget(ids, views(c));
        Widgets.schedule(c);
        Widgets.refresh(c);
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
