package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

/** 4x2: name, online badge, battery, speed, place, weather; "Send heart" and "Chat". */
public class PartnerWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_partner; }

    @Override String hash() { return "chat"; }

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
        String bat = Widgets.battery(p), speed = Widgets.speed(p), wx = Widgets.weather(p);
        text(v, R.id.v1, bat.isEmpty() ? "—" : bat);
        text(v, R.id.v2, speed.isEmpty() ? "—" : speed);
        text(v, R.id.v3, wx.isEmpty() ? "—" : wx);
        text(v, R.id.k1, "Battery");
        text(v, R.id.k2, "Speed");
        text(v, R.id.k3, "Weather");
        button(c, v, R.id.btn1, Widgets.pingedRecently(c) ? "💗 Sent!" : "💗 Send heart", Widgets.PING);
    }
}
