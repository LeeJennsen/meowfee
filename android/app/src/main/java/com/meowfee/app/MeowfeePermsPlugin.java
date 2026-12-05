package com.meowfee.app;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;

/**
 * app/native.js asks for notifications, location, camera and microphone through this: all four
 * once after sign-in, then again whenever a feature needs one that was refused. "blocked" means
 * Android won't show its prompt any more (refused twice): only the app's settings can turn it on.
 */
@CapacitorPlugin(
    name = "MeowfeePerms",
    permissions = {
        @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
        @Permission(alias = "location", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}),
        @Permission(alias = "camera", strings = {Manifest.permission.CAMERA}),
        @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO}),
    }
)
public class MeowfeePermsPlugin extends Plugin {
    private static final String[] ALL = {"notifications", "location", "camera", "microphone"};

    private static String main(String alias) {
        switch (alias) {
            case "notifications": return Manifest.permission.POST_NOTIFICATIONS;
            case "location": return Manifest.permission.ACCESS_FINE_LOCATION;
            case "camera": return Manifest.permission.CAMERA;
            case "microphone": return Manifest.permission.RECORD_AUDIO;
            default: return null;
        }
    }

    private boolean granted(String alias) {
        if ("notifications".equals(alias) && Build.VERSION.SDK_INT < 33) return true;   // no prompt before Android 13
        if ("location".equals(alias))   // "approximate" is enough to count
            return has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION);
        String p = main(alias);
        return p != null && has(p);
    }

    private boolean has(String p) {
        return ContextCompat.checkSelfPermission(getContext(), p) == PackageManager.PERMISSION_GRANTED;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("perms", android.content.Context.MODE_PRIVATE);
    }

    private String state(String alias) {
        if (granted(alias)) return "granted";
        boolean asked = prefs().getBoolean(alias, false);
        boolean rationale = getActivity() != null && ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), main(alias));
        return asked && !rationale ? "blocked" : "prompt";
    }

    private void resolveStates(PluginCall call) {
        JSObject r = new JSObject();
        for (String a : ALL) r.put(a, state(a));
        // Bank / e-wallet alert capture (AlertListener): notification access is a special
        // access the person grants in system settings (CaptureSetupActivity walks them there).
        String flat = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        String me = new android.content.ComponentName(getContext(), AlertListener.class).flattenToString();
        r.put("capture", flat != null && flat.contains(me) ? "granted" : "prompt");
        r.put("capture_link", Capture.endpoint(getContext()) != null);   // this phone holds the link
        call.resolve(r);
    }

    @PluginMethod
    public void state(PluginCall call) {
        resolveStates(call);
    }

    /** {permissions: ["camera", …]} (all four when left out): asks for those not granted yet. */
    @PluginMethod
    public void ask(PluginCall call) {
        List<String> want = new ArrayList<>();
        JSArray list = call.getArray("permissions");
        try {
            for (String a : list == null ? java.util.Arrays.asList(ALL) : list.<String>toList())
                if (main(a) != null && !granted(a)) want.add(a);
        } catch (Exception e) {
            call.reject("bad permissions");
            return;
        }
        if (want.isEmpty()) {
            resolveStates(call);
            return;
        }
        SharedPreferences.Editor e = prefs().edit();
        for (String a : want) e.putBoolean(a, true);
        e.apply();
        requestPermissionForAliases(want.toArray(new String[0]), call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        resolveStates(call);
    }

    /**
     * {url, token}: saves the capture link on this phone (what meowfee://capture used to do through a
     * custom-scheme hop that the in-app browser can't open), then opens Android's notification-access
     * screen for Meowfee when it's still off. Resolves with the same states as state().
     */
    @PluginMethod
    public void captureSetup(PluginCall call) {
        String url = call.getString("url"), token = call.getString("token");
        if (url == null || !url.startsWith("https://") || token == null || !token.matches("[a-z0-9]{16,40}")) {
            call.reject("bad link");
            return;
        }
        Capture.save(getContext(), url, token);
        if (!Capture.listening(getContext())) Capture.openAccess(getActivity() != null ? getActivity() : getContext());
        else Capture.rebind(getContext());
        resolveStates(call);
    }

    @PluginMethod
    public void captureClear(PluginCall call) {
        Capture.clear(getContext());
        resolveStates(call);
    }

    /** Sends a test alert from this phone to the saved link: {ok, status}. Nothing is added. */
    @PluginMethod
    public void captureTest(PluginCall call) {
        String endpoint = Capture.endpoint(getContext());
        if (endpoint == null) {
            call.reject("not set up on this phone");
            return;
        }
        String pkg = getContext().getPackageName();
        new Thread(() -> {
            int status = AlertListener.post(endpoint, "{\"test\":true,\"source\":\"phone\",\"app\":\"" + pkg + "\"}");
            JSObject r = new JSObject();
            r.put("ok", status >= 200 && status < 300);
            r.put("status", status);
            call.resolve(r);
        }).start();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
        call.resolve();
    }
}
