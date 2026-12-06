package com.meowfee.app.widgets;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import com.meowfee.app.MainActivity;
import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 2×2: safe to spend today, the month's budget used as a bar, spent and left; "+ Log". */
public class FinanceWidget extends BaseWidget {
    /** "+ Log": the app at #/finance/add (the add sheet open). */
    static final String ADD = "meowfee://finance/add";

    @Override int layout() { return R.layout.widget_finance; }

    @Override String hash() { return "finance"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject f = o(s, "finance");
        String cur = s(f, "currency");
        double month = f.optDouble("month_spend", 0), budget = f.optDouble("month_budget", 0), today = f.optDouble("today_spend", 0);
        boolean planned = budget > 0 && !f.isNull("safe_today");
        double left = budget - month;
        text(v, R.id.title, planned ? "Safe to spend" : "Spent today");
        text(v, R.id.hero, money(cur, planned ? f.optDouble("safe_today", 0) : today, 2));
        text(v, R.id.sub, planned ? "left today · " + pace(month, budget) : "No budget set yet");
        text(v, R.id.badge, planned ? Math.round(100 * month / budget) + "% used" : "");
        if (planned) bar(v, R.id.hbar, month, budget);
        String leftText = left >= 0 ? money(cur, left, 0) : "−" + money(cur, -left, 0);
        if (wide()) {
            tile(v, 1, "Spent this month", money(cur, month, 0));
            if (planned) {
                tile(v, 2, left >= 0 ? "Budget left" : "Over budget", leftText);
                tile(v, 3, "Spent today", money(cur, today, 2));
            } else tile(v, 2, "Budget", "Set one in Plan");
        } else {
            tile(v, 1, "Spent " + money(cur, month, 0), planned ? (left >= 0 ? "Left " : "Over ") + leftText : "No budget");
        }
        text(v, R.id.btn1, "+ Log");
        v.setOnClickPendingIntent(R.id.btn1, deepLink(c, ADD));
        link(c, v, R.id.btn2, "Activity", "finance/tx");
    }

    /** Whether this month's spending keeps pace with the budget, by the day of the month. */
    static String pace(double month, double budget) {
        java.util.Calendar k = java.util.Calendar.getInstance();
        double share = (double) k.get(java.util.Calendar.DAY_OF_MONTH) / k.getActualMaximum(java.util.Calendar.DAY_OF_MONTH);
        if (month > budget) return "over budget";
        return month <= budget * share + 0.005 ? "on track" : "ahead of pace";
    }

    static String money(String cur, double v, int dp) {
        return String.format(Locale.US, dp == 0 ? "%s %,.0f" : "%s %,.2f", cur, v).trim();
    }

    PendingIntent deepLink(Context c, String url) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).setClass(c, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, (getClass().getSimpleName() + url).hashCode(), i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
