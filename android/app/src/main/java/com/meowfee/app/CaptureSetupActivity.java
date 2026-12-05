package com.meowfee.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.Layout;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Opened from Meowfee (Money → Auto-Sync → Android): meowfee://capture?url=…&token=…
 * Saves the link, then asks for notification access. meowfee://capture?off=1 turns it off.
 * (Newer web builds save the link through MeowfeePerms.captureSetup instead; this screen stays
 * for older ones, for the browser's intent:// link, and as the place to check or turn it off.)
 *
 * The screen scrolls, every line is full width and wraps, and it keeps clear of the status and
 * navigation bars (Android 15+ draws every app edge to edge), so nothing is ever cut off.
 */
public class CaptureSetupActivity extends Activity {
    private String note = "";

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
        Capture.rebind(this);
        draw();
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }

    private TextView text(String s, int sp) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setLineSpacing(0, 1.15f);
        if (Build.VERSION.SDK_INT >= 23) t.setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY);
        t.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return t;
    }

    private Button button(String label, View.OnClickListener on) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setMinHeight(dp(48));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(8);
        b.setLayoutParams(lp);
        b.setOnClickListener(on);
        return b;
    }

    private void draw() {
        int pad = dp(24);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad, pad, pad);

        TextView head = text("Automatic transactions", 22);
        TextView info = text("", 16);
        info.setPadding(0, pad / 2, 0, pad / 2);
        boolean on = Capture.endpoint(this) != null, allowed = Capture.listening(this);
        if (!on) {
            info.setText("Off on this phone. Turn it on from Meowfee: Finance → Auto-Sync → Enable notification access.");
        } else if (allowed) {
            info.setText("On. When your bank, card or e-wallet app shows a payment notification, or an SMS alert arrives, "
                    + "Meowfee adds it to your transactions. Chats and browsers are never read.");
        } else {
            info.setText("One more step: allow Meowfee to read notifications, so it can see your bank and e-wallet alerts. "
                    + "Chats and browsers are never read, and only alerts that mention an amount are sent to your Meowfee.\n\n"
                    + "If Android says the setting is restricted: open App info → ⋮ → Allow restricted settings, then try again.");
        }
        box.addView(head);
        box.addView(info);
        if (!note.isEmpty()) {
            TextView n = text(note, 15);
            n.setPadding(0, 0, 0, pad / 2);
            box.addView(n);
        }
        if (on && !allowed) {
            box.addView(button("Allow notification access", v -> Capture.openAccess(this)));
            box.addView(button("App info", v -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())))));
        }
        if (on && allowed) {
            box.addView(button("Send a test alert", v -> {
                note = "Sending…";
                draw();
                String endpoint = Capture.endpoint(this);
                new Thread(() -> {
                    int status = endpoint == null ? 0 : AlertListener.post(endpoint, "{\"test\":true,\"source\":\"phone\",\"app\":\"" + getPackageName() + "\"}");
                    runOnUiThread(() -> {
                        note = status >= 200 && status < 300 ? "Test alert received by your Meowfee. You're all set."
                                : status == 404 ? "This link was replaced or turned off. Set it up again from Meowfee."
                                : "Couldn't reach your Meowfee (" + (status == 0 ? "offline?" : "error " + status) + "). Try again.";
                        draw();
                    });
                }).start();
            }));
        }
        if (on) box.addView(button("Turn off on this phone", v -> { Capture.clear(this); note = ""; draw(); }));
        box.addView(button("Back to Meowfee", v -> finish()));

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(box, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        // Edge to edge (Android 15+): pad by the system bars and display cutout so nothing hides under them.
        scroll.setOnApplyWindowInsetsListener((v, ins) -> {
            int l = ins.getSystemWindowInsetLeft(), t = ins.getSystemWindowInsetTop(), r = ins.getSystemWindowInsetRight(), b = ins.getSystemWindowInsetBottom();
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = ins.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            }
            v.setPadding(l, t, r, b);
            return ins;
        });
        scroll.setClipToPadding(false);
        setContentView(scroll);
        scroll.requestApplyInsets();
    }
}
