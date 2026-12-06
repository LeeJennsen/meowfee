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
    private static final String ALARMS = "plans/calendar/alarms";

    @Override int layout() { return R.layout.widget_schedule; }

    @Override String hash() { return ALARMS; }

    @Override boolean wide() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject sc = o(s, "schedule"), al = o(sc, "next_alarm"), med = o(sc, "next_med"), cd = o(sc, "top_countdown");
        text(v, R.id.title, "Schedule");
        text(v, R.id.sub, med.optBoolean("due") ? "💊 Medicine due now" : "Next up");
        int days = cd.optInt("days");
        String left = days == 0 ? "today" : days == 1 ? "tomorrow" : days + " days";
        text(v, R.id.badge, cd.length() == 0 ? "" : "⏳ " + (days == 0 ? "today" : days + " d"));
        text(v, R.id.v1, al.length() == 0 ? "—" : when(s(al, "at")));
        text(v, R.id.k1, al.length() == 0 ? "⏰ No alarm" : "⏰ " + (s(al, "label").isEmpty() ? "Alarm" : s(al, "label")));
        text(v, R.id.v2, med.length() == 0 ? "—" : s(med, "time"));
        text(v, R.id.k2, med.length() == 0 ? "💊 Nothing due" : "💊 " + s(med, "name"));
        text(v, R.id.v3, cd.length() == 0 ? "—" : left);
        text(v, R.id.k3, cd.length() == 0 ? "⏳ No countdown" : s(cd, "emoji") + " " + s(cd, "title"));
        for (int id : new int[] {R.id.bar1, R.id.bar2, R.id.bar3}) show(v, id, false);
        if (med.length() > 0) button(c, v, R.id.btn1, "💊 Take", "/api/widget/med/" + med.optInt("id") + "/take?slot=" + s(med, "slot"));
        else link(c, v, R.id.btn1, "💊 Medicine", "wellbeing");
        link(c, v, R.id.btn2, "⏰ Alarms", ALARMS);
    }

    private static String when(String at) {
        try {
            Date d = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US).parse(at);
            SimpleDateFormat day = new SimpleDateFormat("yyyyMMdd", Locale.US);
            return new SimpleDateFormat(day.format(d).equals(day.format(new Date())) ? "HH:mm" : "EEE HH:mm", Locale.getDefault()).format(d);
        } catch (Exception e) {
            return at;
        }
    }
}
