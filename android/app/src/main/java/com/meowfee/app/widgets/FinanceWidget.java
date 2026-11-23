package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Locale;

/** 2x2: today's spend, what's left of the month's budget with a bar, "+ Expense". */
public class FinanceWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_finance; }

    @Override String hash() { return "finance"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject f = o(s, "finance");
        String cur = s(f, "currency");
        double today = f.optDouble("today_spend", 0), month = f.optDouble("month_spend", 0), budget = f.optDouble("month_budget", 0);
        text(v, R.id.title, "Today");
        text(v, R.id.v1, String.format(Locale.US, "%s %,.2f", cur, today));
        text(v, R.id.k1, "spent today");
        if (budget > 0) {
            double left = budget - month;
            text(v, R.id.badge, Math.round(100 * month / budget) + "%");
            text(v, R.id.k2, left >= 0 ? String.format(Locale.US, "%s %,.0f left", cur, left) : String.format(Locale.US, "%s %,.0f over", cur, -left));
            bar(v, R.id.bar1, month, budget);
        } else {
            text(v, R.id.badge, "");
            text(v, R.id.k2, "No budget set");
            show(v, R.id.bar1, false);
        }
        link(c, v, R.id.btn1, "+ Expense", "finance");
    }
}
