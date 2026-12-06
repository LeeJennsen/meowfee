package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 4×2: habits done, water cups and the next countdown; "+1 Water" and "Log mood". */
public class DailyWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_daily; }

    @Override String hash() { return "today"; }

    @Override boolean wide() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject t = o(s, "today");
        String mood = s(t, "mood");
        text(v, R.id.title, "Today");
        text(v, R.id.sub, mood.isEmpty() ? "How are you feeling?" : "Mood logged");
        text(v, R.id.badge, mood.isEmpty() ? "No mood" : mood);
        double cups = t.optDouble("water_cups", 0);
        int goal = Math.max(1, t.optInt("water_goal", 8)), total = t.optInt("habits_total"), done = t.optInt("habits_done");
        text(v, R.id.v1, total == 0 ? "—" : done + " / " + total);
        text(v, R.id.k1, total == 0 ? "✅ No habits today" : "✅ Habits done");
        bar(v, R.id.bar1, done, total);
        text(v, R.id.v2, String.format(Locale.US, "%s / %d", cups % 1 == 0 ? String.valueOf((int) cups) : String.valueOf(cups), goal));
        text(v, R.id.k2, "💧 Water cups");
        bar(v, R.id.bar2, cups, goal);
        JSONObject cd = o(o(s, "schedule"), "top_countdown");
        int days = cd.optInt("days");
        text(v, R.id.v3, cd.length() == 0 ? "—" : days == 0 ? "Today" : days == 1 ? "Tomorrow" : days + " days");
        text(v, R.id.k3, cd.length() == 0 ? "📅 Nothing planned" : (s(cd, "emoji") + " " + s(cd, "title")).trim());
        show(v, R.id.bar3, false);
        button(c, v, R.id.btn1, "💧 +1 Water", "/api/widget/water");
        link(c, v, R.id.btn2, mood.isEmpty() ? "😊 Log mood" : mood + " Mood", "today");
    }
}
