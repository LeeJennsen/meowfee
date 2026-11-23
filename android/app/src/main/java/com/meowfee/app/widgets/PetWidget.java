package com.meowfee.app.widgets;

import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 2x2: the pet's mood, hunger and energy, with "Feed" (when hungry) or "Pet". */
public class PetWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_pet; }

    @Override String hash() { return "today"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "pet");
        String mood = s(p, "mood");
        int hunger = p.optInt("hunger"), energy = p.optInt("energy");
        text(v, R.id.title, "🐱 " + s(p, "name"));
        text(v, R.id.l1, ("happy".equals(mood) ? "😸 " : "okay".equals(mood) ? "😺 " : "😿 ") + mood);
        text(v, R.id.l2, "🍗 Fed " + hunger + "%");
        v.setViewVisibility(R.id.bar, View.VISIBLE);
        v.setProgressBar(R.id.bar, 100, hunger, false);
        text(v, R.id.l3, "⚡ Energy " + energy + "%");
        button(c, v, hunger < 70 ? "Feed" : "Pet", "/api/widget/pet/care");
    }
}
