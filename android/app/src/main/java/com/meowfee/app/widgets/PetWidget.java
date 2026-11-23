package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 2x2: the pet's name and mood, hunger and energy bars; "Feed" and "Pet". */
public class PetWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_pet; }

    @Override String hash() { return "pet"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "pet");
        String mood = s(p, "mood");
        int fed = p.optInt("hunger"), energy = p.optInt("energy");
        text(v, R.id.title, s(p, "name").isEmpty() ? "Pet" : s(p, "name"));
        text(v, R.id.badge, ("happy".equals(mood) ? "😸 " : "okay".equals(mood) ? "😺 " : "😿 ") + mood);
        text(v, R.id.k1, "🍗 Fed " + fed + "%");
        bar(v, R.id.bar1, fed, 100);
        text(v, R.id.k2, "⚡ Energy " + energy + "%");
        bar(v, R.id.bar2, energy, 100);
        button(c, v, R.id.btn1, "🍗 Feed", "/api/widget/pet/feed");
        button(c, v, R.id.btn2, "🤍 Pet", "/api/widget/pet/pet");
    }
}
