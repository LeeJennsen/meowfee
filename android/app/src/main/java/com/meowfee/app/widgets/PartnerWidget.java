package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 4x2: is your partner online, battery, speed, place, weather. Opens the chat. */
public class PartnerWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_partner; }

    @Override String hash() { return "chat"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject p = o(s, "partner");
        if (p.length() == 0) {
            text(v, R.id.title, "💗 Partner");
            text(v, R.id.l1, "No partner linked yet");
            return;
        }
        text(v, R.id.title, "💗 " + s(p, "name"));
        String state = p.isNull("online") ? "🔒 Status hidden" : p.optBoolean("online") ? "🟢 Online" : "⚪ Offline" + ago(p.optDouble("last_seen", 0));
        text(v, R.id.l1, state);
        String bat = p.isNull("battery") ? "" : "🔋 " + p.optInt("battery") + "%" + (p.optBoolean("charging") ? "⚡" : "");
        String speed = p.isNull("speed_kmh") ? "" : p.optInt("speed_kmh") >= 5 ? "🚗 " + p.optInt("speed_kmh") + " km/h" : "🧍 Still";
        text(v, R.id.l2, (bat + "   " + speed).trim());
        String place = s(p, "place"), wx = p.isNull("weather_temp") ? "" : s(p, "weather_icon") + " " + p.optInt("weather_temp") + "°";
        text(v, R.id.l3, ((place.isEmpty() ? "" : "📍 " + place + "   ") + wx).trim());
    }

    private static String ago(double seen) {
        if (seen <= 0) return "";
        long m = (long) ((System.currentTimeMillis() / 1000.0 - seen) / 60);
        return m < 1 ? "" : m < 60 ? String.format(Locale.US, " · %d min ago", m) : m < 1440 ? String.format(Locale.US, " · %d h ago", m / 60) : String.format(Locale.US, " · %d d ago", m / 1440);
    }
}
