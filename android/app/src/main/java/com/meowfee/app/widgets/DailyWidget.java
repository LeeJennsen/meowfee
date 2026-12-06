package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 4×2: habits done as a big fraction with a bar and the next one to do; water and the next countdown; "Check in", "+1 Water". */
public class DailyWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_daily; }

    @Override String hash() { return "today"; }

    @Override boolean wide() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject t = o(s, "today");
        String mood = s(t, "mood"), next = s(t, "next_habit");
        int total = t.optInt("habits_total"), done = t.optInt("habits_done");
        text(v, R.id.title, "Today's focus");
        text(v, R.id.badge, mood);
        text(v, R.id.hero, total == 0 ? "—" : done + "/" + total);
        text(v, R.id.sub, !next.isEmpty() ? "Next: " + next : total == 0 ? "No habits due today" : "All done today 🎉");
        bar(v, R.id.hbar, done, total);
        if (wide()) {
            double cups = t.optDouble("water_cups", 0);
            int goal = Math.max(1, t.optInt("water_goal", 8));
            tile(v, 1, "💧 Water", String.format(Locale.US, "%s / %d", cups % 1 == 0 ? String.valueOf((int) cups) : String.valueOf(cups), goal));
            tileBar(v, 1, cups, goal);
            JSONObject cd = o(o(s, "schedule"), "top_countdown");
            if (cd.length() > 0) {
                int days = cd.optInt("days");
                tile(v, 2, (s(cd, "emoji") + " " + s(cd, "title")).trim(), days == 0 ? "Today" : days == 1 ? "Tomorrow" : days + " days");
            }
        }
        link(c, v, R.id.btn1, "✓ Check in", "today");
        button(c, v, R.id.btn2, "💧 +1 Water", "/api/widget/water");
    }
}
