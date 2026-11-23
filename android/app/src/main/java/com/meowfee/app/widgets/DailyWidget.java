package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 4x2: mood badge, water and habits with progress; "+1 Water" and "Log mood". */
public class DailyWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_daily; }

    @Override String hash() { return "today"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject t = o(s, "today");
        String mood = s(t, "mood");
        text(v, R.id.title, "Today");
        text(v, R.id.sub, mood.isEmpty() ? "How are you feeling?" : "Mood logged");
        text(v, R.id.badge, mood.isEmpty() ? "No mood" : mood);
        double cups = t.optDouble("water_cups", 0);
        int goal = Math.max(1, t.optInt("water_goal", 8)), total = t.optInt("habits_total"), done = t.optInt("habits_done");
        text(v, R.id.v1, String.format(Locale.US, "%s / %d", cups % 1 == 0 ? String.valueOf((int) cups) : String.valueOf(cups), goal));
        text(v, R.id.k1, "💧 Water cups");
        bar(v, R.id.bar1, cups, goal);
        text(v, R.id.v2, total == 0 ? "—" : done + " / " + total);
        text(v, R.id.k2, total == 0 ? "✅ No habits today" : "✅ Habits");
        bar(v, R.id.bar2, done, total);
        button(c, v, R.id.btn1, "💧 +1 Water", "/api/widget/water");
        link(c, v, R.id.btn2, mood.isEmpty() ? "😊 Log mood" : mood + " Mood", "today");
    }
}
