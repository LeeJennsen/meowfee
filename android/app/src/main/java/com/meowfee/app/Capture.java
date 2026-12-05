package com.meowfee.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;

/** Where alerts go: the person's capture link, set from the web app (Automatic transactions). */
public final class Capture {
    private Capture() {}

    public static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("capture", Context.MODE_PRIVATE);
    }

    /** https://<server>/hooks/capture/<token>, or null when it's off. */
    static String endpoint(Context c) {
        SharedPreferences p = prefs(c);
        String url = p.getString("url", null), token = p.getString("token", null);
        if (url == null || token == null) return null;
        return url.replaceAll("/+$", "") + "/hooks/capture/" + token;
    }

    static void save(Context c, String url, String token) {
        prefs(c).edit().putString("url", url).putString("token", token).apply();
    }

    /** The 24/7 live service: server, the app's session token, whether it's on, partner's first name. */
    static void saveLive(Context c, String url, String token, String partner) {
        prefs(c).edit().putString("live_url", url.replaceAll("/+$", "")).putString("live_token", token)
            .putString("live_partner", partner == null ? "" : partner).apply();
    }

    static void setLive(Context c, boolean on) {
        prefs(c).edit().putBoolean("live_on", on).apply();
    }

    static boolean liveOn(Context c) {
        SharedPreferences p = prefs(c);
        return p.getBoolean("live_on", false) && p.getString("live_token", null) != null;
    }

    /** The screen pet (ShimejiOverlay), shown while Meowfee is in the background. */
    static void setShimeji(Context c, boolean on) {
        prefs(c).edit().putBoolean("shimeji_on", on).apply();
    }

    static boolean shimejiOn(Context c) {
        return prefs(c).getBoolean("shimeji_on", false);
    }

    /** Turned on in Settings: the notification (with its 🐾 on/off) stays even while the pets are off. */
    static void setShimejiNotice(Context c, boolean on) {
        prefs(c).edit().putBoolean("shimeji_notice", on).apply();
    }

    static boolean shimejiNotice(Context c) {
        return prefs(c).getBoolean("shimeji_notice", false);
    }

    /** Whether Android lets AlertListener read notifications (the person allowed it in settings). */
    static boolean listening(Context c) {
        String flat = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return flat != null && flat.contains(new ComponentName(c, AlertListener.class).flattenToString());
    }

    /** Android's notification-access screen: straight to Meowfee's switch where Android allows it. */
    static void openAccess(Context c) {
        Intent i;
        if (Build.VERSION.SDK_INT >= 30) {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            i.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(c, AlertListener.class).flattenToString());
        } else {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        }
        if (!(c instanceof android.app.Activity)) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
        } catch (Exception e) {   // some phones lack the detail screen: the list always exists
            Intent list = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            if (!(c instanceof android.app.Activity)) list.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(list);
        }
    }

    /** Some phones don't (re)connect a listener after it's allowed, or after an update: ask again. */
    static void rebind(Context c) {
        if (Build.VERSION.SDK_INT >= 24 && listening(c)) {
            try {
                NotificationListenerService.requestRebind(new ComponentName(c, AlertListener.class));
            } catch (Exception ignored) {
                // not allowed right now: Android binds it on its own
            }
        }
    }

    static void clear(Context c) {
        prefs(c).edit().remove("url").remove("token").apply();
    }
}
