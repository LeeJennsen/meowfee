package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 4×2: name with a distance pill, status and place; battery, weather and movement; "Send heart" and "Chat". */
public class PartnerWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_partner; }

    @Override String hash() { return "chat"; }

    @Override boolean wide() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "partner");
        text(v, R.id.title, "Partner");
        link(c, v, R.id.btn2, "💬 Chat", "chat");
        if (p.length() == 0) {
            text(v, R.id.hero, "No partner yet");
            text(v, R.id.sub, "Link up in Together");
            text(v, R.id.badge, "");
            link(c, v, R.id.btn1, "💞 Link up", "together");
            return;
        }
        String place = s(p, "place"), apart = apart(p);
        text(v, R.id.hero, s(p, "name"));
        text(v, R.id.badge, apart.isEmpty() ? Widgets.status(p) : apart.equals("Together") ? "💞 Together" : apart + " away");
        String status = p.optBoolean("online") ? "● Online" : Widgets.status(p);
        text(v, R.id.sub, status + (place.isEmpty() ? "" : " · 📍 " + place));
        String bat = Widgets.battery(p), wx = Widgets.weather(p), speed = Widgets.speed(p);
        if (wide()) {
            tile(v, 1, "🔋 Battery", bat.isEmpty() ? "Hidden" : bat);
            tile(v, 2, "Weather there", wx.isEmpty() ? "—" : wx);
            if (!speed.isEmpty()) tile(v, 3, speed.equals("Still") ? "🧍 Moving" : "🚗 Moving", speed);
        } else if (!bat.isEmpty() || !wx.isEmpty()) {
            tile(v, 1, bat.isEmpty() ? "🔋 Hidden" : "🔋 " + bat, wx.isEmpty() ? "—" : wx);
        }
        button(c, v, R.id.btn1, Widgets.pingedRecently(c) ? "💗 Sent!" : "💗 Send heart", Widgets.PING);
    }

    /** "350 m", "3.2 km", or "Together" when under 100 m. */
    static String apart(JSONObject p) {
        if (p.isNull("distance_m")) return "";
        double m = p.optDouble("distance_m", -1);
        if (m < 0) return "";
        if (m < 100) return "Together";
        return m < 1000 ? Math.round(m / 10) * 10 + " m" : String.format(java.util.Locale.US, m < 10000 ? "%.1f km" : "%.0f km", m / 1000);
    }
}
