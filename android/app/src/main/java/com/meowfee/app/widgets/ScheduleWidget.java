package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 4x2: next alarm, next medicine with "Take", top countdown. */
public class ScheduleWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_schedule; }

    @Override String hash() { return "today"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject sc = o(s, "schedule"), al = o(sc, "next_alarm"), med = o(sc, "next_med"), cd = o(sc, "top_countdown");
        text(v, R.id.title, "🗓 Schedule");
        text(v, R.id.l1, al.length() == 0 ? "⏰ No alarm set" : "⏰ " + when(s(al, "at")) + " " + s(al, "label"));
        text(v, R.id.l2, med.length() == 0 ? "💊 No medicine due" : "💊 " + s(med, "name") + " · " + s(med, "time"));
        int days = cd.optInt("days");
        text(v, R.id.l3, cd.length() == 0 ? "⏳ No countdown" : s(cd, "emoji") + " " + s(cd, "title") + " · " + (days == 0 ? "today" : days == 1 ? "tomorrow" : days + " days"));
        if (med.length() > 0) button(c, v, "Take", "/api/widget/med/" + med.optInt("id") + "/take?slot=" + s(med, "slot"));
    }

    private static String when(String at) {
        try {
            Date d = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US).parse(at);
            boolean today = new SimpleDateFormat("yyyyMMdd", Locale.US).format(d).equals(new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date()));
            return new SimpleDateFormat(today ? "HH:mm" : "EEE HH:mm", Locale.getDefault()).format(d);
        } catch (Exception e) {
            return at;
        }
    }
}
