package com.meowfee.app.widgets;

import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 4x2: today's mood, water progress with "+1 Water", habits. */
public class DailyWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_daily; }

    @Override String hash() { return "today"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject t = o(s, "today");
        text(v, R.id.title, "🌸 Today");
        String mood = s(t, "mood");
        text(v, R.id.l1, "Mood  " + (mood.isEmpty() ? "not logged yet" : mood));
        double cups = t.optDouble("water_cups", 0);
        int goal = Math.max(1, t.optInt("water_goal", 8));
        text(v, R.id.l2, String.format(Locale.US, "💧 %.0f / %d cups", cups, goal));
        v.setViewVisibility(R.id.bar, View.VISIBLE);
        v.setProgressBar(R.id.bar, goal * 10, (int) Math.min(goal * 10, Math.round(cups * 10)), false);
        int total = t.optInt("habits_total");
        text(v, R.id.l3, total == 0 ? "✅ No habits today" : "✅ Habits " + t.optInt("habits_done") + " / " + total);
        button(c, v, "+1 Water", "/api/widget/water");
    }
}
