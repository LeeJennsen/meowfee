package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 2×2: the pet's name and mood; hunger, happiness and energy bars; "Feed". */
public class PetWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_pet; }

    @Override String hash() { return "pet"; }

    @Override int smallPills() { return 3; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "pet");
        String mood = s(p, "mood");
        int fed = p.optInt("hunger"), happy = p.optInt("happiness", p.optInt("hunger")), energy = p.optInt("energy");
        text(v, R.id.title, s(p, "name").isEmpty() ? "Pet" : s(p, "name"));
        text(v, R.id.sub, "");
        text(v, R.id.badge, ("happy".equals(mood) ? "😸 " : "okay".equals(mood) ? "😺 " : "😿 ") + mood);
        need(v, R.id.v1, R.id.k1, R.id.bar1, "🍗 Hunger", fed);
        need(v, R.id.v2, R.id.k2, R.id.bar2, "💗 Happiness", happy);
        need(v, R.id.v3, R.id.k3, R.id.bar3, "⚡ Energy", energy);
        button(c, v, R.id.btn1, "🍗 Feed", "/api/widget/pet/feed");
        button(c, v, R.id.btn2, "🤍 Pet", "/api/widget/pet/pet");
    }

    private static void need(RemoteViews v, int value, int label, int bar, String name, int pct) {
        text(v, value, pct + "%");
        text(v, label, name);
        bar(v, bar, pct, 100);
    }
}
