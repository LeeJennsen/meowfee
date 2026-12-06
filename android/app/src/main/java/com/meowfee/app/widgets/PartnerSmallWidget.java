package com.meowfee.app.widgets;

import com.meowfee.app.R;

/** 2×2: your partner's status, battery and how far apart; "Send heart". The same data as PartnerWidget, the other size. */
public class PartnerSmallWidget extends PartnerWidget {
    @Override int layout() { return R.layout.widget_partner_small; }

    @Override boolean wide() { return false; }
}
