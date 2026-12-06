package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 4×2: the next thing (alarm, medicine or countdown) with a countdown pill; the others as tiles; "Take", "Alarms". */
public class ScheduleWidget extends BaseWidget {
    private static final String ALARMS = "plans/calendar/alarms";

    @Override int layout() { return R.layout.widget_schedule; }

    @Override String hash() { return ALARMS; }

    @Override boolean wide() { return true; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject sc = o(s, "schedule"), al = o(sc, "next_alarm"), med = o(sc, "next_med"), cd = o(sc, "top_countdown");
        long alarmIn = al.length() == 0 ? -1 : minutesUntil(s(al, "at"));
        long medIn = med.length() == 0 ? -1 : med.optBoolean("due") ? 0 : minutesUntil(today() + "T" + s(med, "time"));
        String alarm = "⏰ " + (s(al, "label").isEmpty() ? "Alarm" : s(al, "label")), pill = "💊 " + s(med, "name");
        String countdown = (s(cd, "emoji") + " " + s(cd, "title")).trim();
        int days = cd.optInt("days");
        String cdLeft = days == 0 ? "Today" : days == 1 ? "Tomorrow" : "In " + days + " days";
        text(v, R.id.title, "Up next");
        String hero;
        if (medIn >= 0 && (alarmIn < 0 || medIn <= alarmIn)) {
            hero = "med";
            text(v, R.id.hero, pill);
            text(v, R.id.badge, med.optBoolean("due") ? "Due now" : in(medIn));
            text(v, R.id.sub, "Medicine · " + s(med, "time"));
        } else if (alarmIn >= 0) {
            hero = "alarm";
            text(v, R.id.hero, alarm);
            text(v, R.id.badge, in(alarmIn));
            text(v, R.id.sub, when(s(al, "at")));
        } else if (cd.length() > 0) {
            hero = "cd";
            text(v, R.id.hero, countdown);
            text(v, R.id.badge, cdLeft);
            text(v, R.id.sub, "Countdown");
        } else {
            hero = "";
            text(v, R.id.hero, "All clear");
            text(v, R.id.badge, "");
            text(v, R.id.sub, "No alarms, medicine or countdowns");
        }
        if (wide()) {
            if (al.length() > 0 && !"alarm".equals(hero)) tile(v, 1, alarm, when(s(al, "at")));
            if (med.length() > 0 && !"med".equals(hero)) tile(v, 2, pill, s(med, "time"));
            if (cd.length() > 0 && !"cd".equals(hero)) tile(v, 3, countdown, cdLeft);
        } else if (cd.length() > 0 && !"cd".equals(hero)) {
            tile(v, 1, countdown, cdLeft);
        }
        if (med.length() > 0) {
            button(c, v, R.id.btn1, "💊 Take", "/api/widget/med/" + med.optInt("id") + "/take?slot=" + s(med, "slot"));
            link(c, v, R.id.btn2, "⏰ Alarms", ALARMS);
        } else {
            link(c, v, R.id.btn1, "⏰ Alarms", ALARMS);
            link(c, v, R.id.btn2, "💊 Medicine", "wellbeing");
        }
    }

    /** "In 45m", "In 3h 20m", "In 2d". */
    private static String in(long mins) {
        if (mins < 1) return "Now";
        if (mins < 60) return "In " + mins + "m";
        if (mins < 1440) return "In " + mins / 60 + "h" + (mins % 60 == 0 || mins >= 600 ? "" : " " + mins % 60 + "m");
        return "In " + mins / 1440 + "d";
    }

    private static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static long minutesUntil(String at) {
        try {
            Date d = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US).parse(at);
            return d == null ? -1 : Math.max(-1, (d.getTime() - System.currentTimeMillis()) / 60_000);
        } catch (Exception e) {
            return -1;
        }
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
