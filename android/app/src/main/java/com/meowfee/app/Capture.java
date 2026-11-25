package com.meowfee.app;

import android.content.Context;
import android.content.SharedPreferences;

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

    static void clear(Context c) {
        prefs(c).edit().remove("url").remove("token").apply();
    }
}
