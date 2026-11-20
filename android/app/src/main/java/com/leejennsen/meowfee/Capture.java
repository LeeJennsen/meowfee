package com.leejennsen.meowfee;

import android.content.Context;
import android.content.SharedPreferences;

/** Where alerts go: the person's capture link, set from the web app (Automatic transactions). */
final class Capture {
    private Capture() {}

    static SharedPreferences prefs(Context c) {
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

    static void clear(Context c) {
        prefs(c).edit().clear().apply();
    }
}
