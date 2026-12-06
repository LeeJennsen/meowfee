package com.meowfee.app.widgets;

import com.meowfee.app.R;

/** 2×2: next alarm and medicine; "Take". The same data as ScheduleWidget, the other size. */
public class ScheduleSmallWidget extends ScheduleWidget {
    @Override int layout() { return R.layout.widget_schedule_small; }

    @Override boolean wide() { return false; }
}
