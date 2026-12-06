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

/** 2×2: safe to spend today, this month's spending against the budget, "+ Log". */
public class FinanceWidget extends BaseWidget {
    /** "+ Log": the app at #/finance/add (the add sheet open). */
    static final String ADD = "meowfee://finance/add";

    @Override int layout() { return R.layout.widget_finance; }

    @Override String hash() { return "finance"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject f = o(s, "finance");
        String cur = s(f, "currency");
        double month = f.optDouble("month_spend", 0), budget = f.optDouble("month_budget", 0);
        boolean planned = budget > 0 && !f.isNull("safe_today");
        text(v, R.id.title, planned ? "Safe to spend" : "Spent today");
        text(v, R.id.sub, "");
        text(v, R.id.v1, money(cur, planned ? f.optDouble("safe_today", 0) : f.optDouble("today_spend", 0), 2));
        text(v, R.id.k1, planned ? "safe to spend today" : "No budget set yet");
        text(v, R.id.v2, money(cur, month, 0));
        text(v, R.id.k2, "spent this month");
        if (planned) {
            double left = budget - month;
            text(v, R.id.badge, Math.round(100 * month / budget) + "%");
            bar(v, R.id.bar2, month, budget);
            text(v, R.id.v3, left >= 0 ? money(cur, left, 0) : "−" + money(cur, -left, 0));
            text(v, R.id.k3, left >= 0 ? "budget left" : "over budget");
        } else {
            text(v, R.id.badge, "");
            show(v, R.id.bar2, false);
            text(v, R.id.v3, "—");
            text(v, R.id.k3, "Set a budget in Plan");
        }
        show(v, R.id.bar1, false);
        show(v, R.id.bar3, false);
        text(v, R.id.btn1, "+ Log");
        v.setOnClickPendingIntent(R.id.btn1, deepLink(c, ADD));
        link(c, v, R.id.btn2, "Activity", "finance/tx");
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
