package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 2×2: the pet's name and mood badge; hunger, joy and energy bars; "Feed". */
public class PetWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_pet; }

    @Override String hash() { return "pet"; }

    @Override boolean flat() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "pet");
        String mood = s(p, "mood");
        int fed = p.optInt("hunger"), happy = p.optInt("happiness", p.optInt("hunger")), energy = p.optInt("energy");
        text(v, R.id.title, "Pet companion");
        text(v, R.id.hero, s(p, "name").isEmpty() ? "Your pet" : s(p, "name"));
        text(v, R.id.badge, mood.isEmpty() ? "" : ("happy".equals(mood) ? "😸 " : "okay".equals(mood) ? "😺 " : "😿 ")
            + mood.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + mood.substring(1));
        need(v, 1, "🍗 Hunger", fed);
        need(v, 2, "💗 Joy", happy);
        need(v, 3, "⚡ Energy", energy);
        button(c, v, R.id.btn1, "🍗 Feed", "/api/widget/pet/feed");
        button(c, v, R.id.btn2, "🤍 Pet", "/api/widget/pet/pet");
    }

    private void need(RemoteViews v, int i, String name, int pct) {
        tile(v, i, name, pct + "%");
        tileBar(v, i, pct, 100);
    }

}
