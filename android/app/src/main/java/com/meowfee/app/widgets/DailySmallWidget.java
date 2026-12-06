package com.meowfee.app.widgets;

import com.meowfee.app.R;

/** 2×2: habits done and water cups; "+1 Water". The same data as DailyWidget, the other size. */
public class DailySmallWidget extends DailyWidget {
    @Override int layout() { return R.layout.widget_daily_small; }

    @Override boolean wide() { return false; }
}
