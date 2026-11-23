package com.meowfee.app.widgets;

import android.content.Context;
import android.widget.RemoteViews;

import com.meowfee.app.R;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;

/** 2x2: today's spend against the monthly budget, "+ Expense" opens #/finance. */
public class FinanceWidget extends BaseWidget {
    @Override int layout() { return R.layout.widget_finance; }

    @Override String hash() { return "finance"; }

    @Override
    void bind(Context c, RemoteViews v, JSONObject s) {
        JSONObject f = o(s, "finance");
        String cur = s(f, "currency");
        double spend = f.optDouble("today_spend", 0), budget = f.optDouble("month_budget", 0);
        text(v, R.id.title, "💰 Spent today");
        text(v, R.id.l1, String.format(Locale.US, "%s %,.2f", cur, spend));
        if (budget > 0) {
            double day = budget / Calendar.getInstance().getActualMaximum(Calendar.DAY_OF_MONTH);
            text(v, R.id.l2, String.format(Locale.US, "of ≈ %,.0f a day", day));
            text(v, R.id.l3, String.format(Locale.US, "%,.0f budget / month", budget));
        } else {
            text(v, R.id.l2, "No budget set");
        }
        link(c, v, "+ Expense", "finance");
    }
}
