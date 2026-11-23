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

/** Muji card: a pink title, a few lines, maybe a progress bar and one button. */
abstract class BaseWidget extends AppWidgetProvider {
    private static final int[] SLOTS = {R.id.l1, R.id.l2, R.id.l3, R.id.bar, R.id.btn};
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    abstract int layout();

    /** Where tapping the card goes: the app's #/<hash>. */
    abstract String hash();

    abstract void bind(Context c, RemoteViews v, JSONObject s);

    final RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), layout());
        for (int id : SLOTS) v.setViewVisibility(id, View.GONE);
        v.setOnClickPendingIntent(R.id.root, open(c, hash()));
        JSONObject s = Widgets.cached(c);
        if (s == null) {
            text(v, R.id.title, "Meowfee");
            text(v, R.id.l1, "Open the app to sign in");
        } else {
            bind(c, v, s);
        }
        return v;
    }

    static void text(RemoteViews v, int id, String t) {
        v.setViewVisibility(id, t == null || t.isEmpty() ? View.GONE : View.VISIBLE);
        v.setTextViewText(id, t);
    }

    static JSONObject o(JSONObject j, String k) {
        JSONObject r = j == null ? null : j.optJSONObject(k);
        return r == null ? new JSONObject() : r;
    }

    /** The server's text for a value that may be missing or null. */
    static String s(JSONObject j, String k) {
        return j.isNull(k) ? "" : j.optString(k);
    }

    PendingIntent open(Context c, String hash) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(Widgets.base(c) + "/#/" + hash))
            .setClass(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, (getClass().getSimpleName() + hash).hashCode(), i, FLAGS);
    }

    /** A button that POSTs `path` in the background, then redraws every widget. */
    void button(Context c, RemoteViews v, String label, String path) {
        text(v, R.id.btn, label);
        Intent i = new Intent(c, getClass()).setAction(Widgets.ACT).putExtra("path", path);
        v.setOnClickPendingIntent(R.id.btn, PendingIntent.getBroadcast(c, (getClass().getSimpleName() + path).hashCode(), i, FLAGS));
    }

    /** A button that opens the app at #/<hash>. */
    void link(Context c, RemoteViews v, String label, String hash) {
        text(v, R.id.btn, label);
        v.setOnClickPendingIntent(R.id.btn, open(c, hash));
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
