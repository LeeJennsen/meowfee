package com.meowfee.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Starts the live service again after a restart or an app update, if it was on. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (Capture.liveOn(ctx)) MeowfeeLiveService.start(ctx);
        else LiveNotice.post(ctx);   // the screen pets' notification
    }
}
