package com.meowfee.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.widget.RemoteViews;

/**
 * The app's look outside the app: the home-screen widgets and the always-on notification wear
 * the theme picked in Meowfee (Settings › Look), not the phone's. The web app hands it over
 * (MeowfeeLivePlugin.setTheme) whenever it changes:
 *   Kinari (light): paper #F6F3EC, wells #EFECE3, ink #1F1B18, coffee-terracotta #7C3A2D
 *   Evening Kissaten (dark): #181512, wells #221E1A, warm cream #F3EFE6, accent #C08C7E
 *   System: whichever of the two the phone is in; a holiday theme lends its accent colour.
 */
public final class MeowfeeTheme {
    private MeowfeeTheme() {}

    public static final int KINARI_BG = 0xFFF6F3EC, KINARI_SURFACE = 0xFFEFECE3, KINARI_INK = 0xFF1F1B18,
        KINARI_MUTED = 0xFF6E665F, KINARI_ACCENT = 0xFF7C3A2D, KINARI_ON_ACCENT = 0xFFFCFBF7;
    public static final int KISSATEN_BG = 0xFF181512, KISSATEN_SURFACE = 0xFF221E1A, KISSATEN_INK = 0xFFF3EFE6,
        KISSATEN_MUTED = 0xFFA89F94, KISSATEN_ACCENT = 0xFFD4846A, KISSATEN_ON_ACCENT = 0xFF181512;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("meowfee_theme", Context.MODE_PRIVATE);
    }

    /** Saved from the web app. mode: light | dark | system; accent: "#RRGGBB" or empty; holiday: its id or empty. */
    static void save(Context c, String mode, String accent, String holiday) {
        prefs(c).edit().putString("mode", mode == null ? "system" : mode).putString("accent", accent == null ? "" : accent)
            .putString("holiday", holiday == null ? "" : holiday).apply();
    }

    public static boolean dark(Context c) {
        String mode = prefs(c).getString("mode", "system");
        if ("dark".equals(mode)) return true;
        if ("light".equals(mode)) return false;
        return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /** The holiday's accent when one is on, else the theme's own. */
    public static int accent(Context c) {
        String a = prefs(c).getString("accent", "");
        if (a != null && a.matches("#[0-9A-Fa-f]{6}")) {
            try {
                return Color.parseColor(a);
            } catch (IllegalArgumentException ignored) {
                // fall through
            }
        }
        return dark(c) ? KISSATEN_ACCENT : KINARI_ACCENT;
    }

    public static boolean holiday(Context c) {
        String h = prefs(c).getString("holiday", "");
        return h != null && !h.isEmpty();
    }

    public static int ink(Context c) { return dark(c) ? KISSATEN_INK : KINARI_INK; }

    public static int muted(Context c) { return dark(c) ? KISSATEN_MUTED : KINARI_MUTED; }

    /** Text on a filled accent: the holiday's (Android 12+ tints with it) or the theme's own. */
    public static int onAccent(Context c) {
        if (!holiday(c) || Build.VERSION.SDK_INT < 31) return dark(c) ? KISSATEN_ON_ACCENT : KINARI_ON_ACCENT;
        int a = accent(c);
        // dark text on a light accent, light text on a dark one
        double lum = (0.299 * Color.red(a) + 0.587 * Color.green(a) + 0.114 * Color.blue(a)) / 255;
        return lum > 0.6 ? KISSATEN_ON_ACCENT : KINARI_ON_ACCENT;
    }

    /** light or dark version of a drawable pair (widget_bg_light / widget_bg_dark…). */
    public static int res(Context c, int light, int dark) {
        return dark(c) ? dark : light;
    }

    /** Tints a filled view (a button) or a bar with the accent; Android 12+ only (RemoteViews). */
    public static void tint(RemoteViews v, int id, int color, boolean progress) {
        if (Build.VERSION.SDK_INT < 31) return;
        v.setColorStateList(id, progress ? "setProgressTintList" : "setBackgroundTintList", ColorStateList.valueOf(color));
    }
}
