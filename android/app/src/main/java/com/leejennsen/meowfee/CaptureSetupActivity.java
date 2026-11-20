package com.leejennsen.meowfee;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Opened from Meowfee (Money → Automatic transactions → Android): meowfee://capture?url=…&token=…
 * Saves the link, then asks for notification access. meowfee://capture?off=1 turns it off.
 */
public class CaptureSetupActivity extends Activity {
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Uri u = getIntent().getData();
        if (u != null) {
            String url = u.getQueryParameter("url"), token = u.getQueryParameter("token");
            if ("1".equals(u.getQueryParameter("off"))) Capture.clear(this);
            else if (url != null && url.startsWith("https://") && token != null && token.matches("[a-z0-9]{16,40}")) Capture.save(this, url, token);
        }
        draw();
    }

    @Override
    protected void onResume() {
        super.onResume();
        draw();
    }

    private boolean allowed() {
        String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return flat != null && flat.contains(new ComponentName(this, AlertListener.class).flattenToString());
    }

    private void draw() {
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad * 2, pad, pad);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView head = new TextView(this);
        head.setTextSize(22);
        head.setText("Automatic transactions");
        TextView info = new TextView(this);
        info.setTextSize(16);
        info.setPadding(0, pad / 2, 0, pad);
        boolean on = Capture.endpoint(this) != null;
        if (!on) {
            info.setText("Off. Turn it on from Meowfee: Money → Accounts → Automatic transactions.");
        } else if (allowed()) {
            info.setText("On. When your bank, card or e-wallet app shows a payment notification, or an SMS alert arrives, "
                    + "Meowfee adds it to your transactions. Chats and browsers are never read.");
        } else {
            info.setText("One more step: allow Meowfee to read notifications, so it can see your bank and e-wallet alerts. "
                    + "Chats and browsers are never read, and only alerts that mention an amount are sent to your Meowfee.\n\n"
                    + "If Android says the setting is restricted: open App info → ⋮ → Allow restricted settings, then try again.");
        }
        box.addView(head);
        box.addView(info);
        if (on && !allowed()) {
            Button allow = new Button(this);
            allow.setText("Allow notification access");
            allow.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
            box.addView(allow);
            Button appInfo = new Button(this);
            appInfo.setText("App info");
            appInfo.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
            box.addView(appInfo);
        }
        if (on) {
            Button off = new Button(this);
            off.setText("Turn off on this phone");
            off.setOnClickListener(v -> { Capture.clear(this); draw(); });
            box.addView(off);
        }
        Button back = new Button(this);
        back.setText("Back to Meowfee");
        back.setOnClickListener(v -> finish());
        box.addView(back);
        setContentView(box);
    }
}
