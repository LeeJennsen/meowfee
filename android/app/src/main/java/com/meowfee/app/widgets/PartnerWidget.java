package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 4×2: name, online badge, place; battery, how far apart, weather; "Send heart" and "Chat". */
public class PartnerWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_partner; }

    @Override String hash() { return "chat"; }

    @Override boolean wide() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "partner");
        link(c, v, R.id.btn2, "💬 Chat", "chat");
        if (p.length() == 0) {
            text(v, R.id.title, "Partner");
            text(v, R.id.sub, "No partner linked yet");
            text(v, R.id.badge, "");
            show(v, R.id.rows, false);
            link(c, v, R.id.btn1, "💞 Link up", "together");
            return;
        }
        text(v, R.id.title, s(p, "name"));
        String place = s(p, "place");
        text(v, R.id.sub, place.isEmpty() ? (p.isNull("speed_kmh") ? "📍 Location off" : "📍 Somewhere") : "📍 " + place);
        text(v, R.id.badge, Widgets.status(p));
        String bat = Widgets.battery(p), wx = Widgets.weather(p), apart = apart(p);
        text(v, R.id.v1, bat.isEmpty() ? "—" : bat);
        text(v, R.id.v2, apart.isEmpty() ? "—" : apart);
        text(v, R.id.v3, wx.isEmpty() ? "—" : wx);
        text(v, R.id.k1, "🔋 Battery");
        text(v, R.id.k2, "📍 Apart");
        text(v, R.id.k3, "Weather");
        for (int id : new int[] {R.id.bar1, R.id.bar2, R.id.bar3}) show(v, id, false);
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
