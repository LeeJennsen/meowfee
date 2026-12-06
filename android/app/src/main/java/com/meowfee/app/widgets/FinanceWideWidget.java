package com.meowfee.app.widgets;

import com.meowfee.app.R;

/** 4×2: safe to spend today, spent this month with a bar, budget left; "+ Log" and "Activity". The same data as FinanceWidget, the other size. */
public class FinanceWideWidget extends FinanceWidget {
    @Override int layout() { return R.layout.widget_finance_wide; }

    @Override boolean wide() { return true; }
}
