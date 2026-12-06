package com.meowfee.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.CookieManager;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.meowfee.app.widgets.Widgets;

/** app/native.js and the settings toggle talk to MeowfeeLiveService through this. */
@CapacitorPlugin(name = "MeowfeeLive")
public class MeowfeeLivePlugin extends Plugin {
    private static final String APP = "https://app.meowfee.com";

    /**
     * Saves the server and the signed-in session (read from the WebView's httpOnly cookie when JS
     * has none), checks it against /api/widget/summary (which also fills the widgets and the
     * notification), then (re)starts the live service if it's on. No cookie: what was saved stays.
     */
    @PluginMethod
    public void configure(PluginCall call) {
        String url = call.getString("url", MeowfeeFirebaseService.backend(getContext())).replaceAll("/+$", "");
        String token = call.getString("token");
        if (token == null) token = sessionCookie(url);
        if (token == null) {
            status(call);
            return;
        }
        Capture.saveLive(getContext(), url, token, call.getString("partner"));
        android.content.Context ctx = getContext().getApplicationContext();
        new Thread(() -> {
            int code = Widgets.sync(ctx);
            if (code == 401) {
                Capture.setLive(ctx, false);
                MeowfeeLiveService.stop(ctx);
            } else if (Capture.liveOn(ctx)) {
                MeowfeeLiveService.start(ctx);
            }
        }).start();
        status(call);
    }

    /** The session cookie, as the WebView keeps it (with or without a trailing slash, old name too). */
    static String sessionCookie(String url) {
        CookieManager cm = CookieManager.getInstance();
        cm.flush();
        for (String name : new String[] {"meowfee_session=", "voi_session="}) {
            for (String u : new String[] {url, url + "/", APP, APP + "/"}) {
                String cookies = cm.getCookie(u);
                if (cookies == null) continue;
                for (String c : cookies.split(";\\s*")) {
                    if (c.startsWith(name) && c.length() > name.length()) return c.substring(name.length()).replace("\"", "");
                }
            }
        }
        return null;
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            call.reject("location");
            return;
        }
        Capture.setLive(getContext(), true);
        MeowfeeLiveService.start(getContext());
        status(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Capture.setLive(getContext(), false);
        MeowfeeLiveService.stop(getContext());
        status(call);
    }

    /** Foreground location + notifications first; "all the time" is a second, separate ask (Android 10+). */
    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION) || (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS))) {
            String[] p = Build.VERSION.SDK_INT >= 33
                ? new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.POST_NOTIFICATIONS}
                : new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
            ActivityCompat.requestPermissions(getActivity(), p, 7001);
        } else if (Build.VERSION.SDK_INT >= 29 && !granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            if (Build.VERSION.SDK_INT >= 30) {   // Android 11+: "Allow all the time" is chosen in the app's settings
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(i);
            } else {
                ActivityCompat.requestPermissions(getActivity(), new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 7002);
            }
        }
        status(call);
    }

    @PluginMethod
    public void canDrawOverlays(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", ShimejiOverlay.allowed(getContext()));
        call.resolve(r);
    }

    /** Android's "Display over other apps" page for Meowfee. */
    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        if (!ShimejiOverlay.allowed(getContext()))
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName())));
        canDrawOverlays(call);
    }

    /** The screen pet on or off; it shows while Meowfee is in the background. */
    @PluginMethod
    public void setShimeji(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        android.content.Context ctx = getContext().getApplicationContext();
        Capture.setShimeji(ctx, on);
        Capture.setShimejiNotice(ctx, on);
        if (!on) MeowfeeLiveService.pet(ctx, false);
        LiveNotice.post(ctx);
        if (on) new Thread(() -> Widgets.sync(ctx)).start();   // the partner and pictures for the notification
        status(call);
    }

    /** The screen pets' looks, words, theme, effects and sound, as the app has them (fx/shimeji screenPets). */
    @PluginMethod
    public void setPets(PluginCall call) {
        JSObject c = call.getObject("config");
        if (c != null) Capture.prefs(getContext()).edit().putString("shimeji_cfg", c.toString()).apply();
        call.resolve();
    }

    /** The app's theme changed (or the app started): the widgets and the live notification follow it. */
    @PluginMethod
    public void setTheme(PluginCall call) {
        android.content.Context ctx = getContext().getApplicationContext();
        MeowfeeTheme.save(ctx, call.getString("mode", "system"), call.getString("accent", ""), call.getString("holiday", ""));
        com.meowfee.app.widgets.Widgets.redraw(ctx);
        LiveNotice.post(ctx);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("on", Capture.liveOn(getContext()));
        r.put("shimeji", Capture.shimejiOn(getContext()));
        r.put("overlay", ShimejiOverlay.allowed(getContext()));
        r.put("location", granted(Manifest.permission.ACCESS_FINE_LOCATION));
        r.put("background", Build.VERSION.SDK_INT < 29 || granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION));
        r.put("notifications", Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS));
        call.resolve(r);
    }

    private boolean granted(String p) {
        return ContextCompat.checkSelfPermission(getContext(), p) == PackageManager.PERMISSION_GRANTED;
    }
}
