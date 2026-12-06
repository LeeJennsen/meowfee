package com.meowfee.app;

import android.app.DownloadManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.core.splashscreen.SplashScreen;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.ProcessLifecycleOwner;

import com.getcapacitor.BridgeActivity;

/**
 * Meowfee: the web app (src/meowfee/static), packaged inside and run from the phone at
 * https://localhost. Meowfee's server is {@link AppWebViewClient#backend}.
 */
public class MainActivity extends BridgeActivity {
    private static final String TAG = "Meowfee";
    private static boolean watching;
    /** The longest the launch screen waits for the page (a slow phone still gets in). */
    private static final long SPLASH_MAX_MS = 2500;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // One launch screen: the system splash (cat mug on the page colour) stays until the web
        // page has drawn, then the app appears on the same colour. No second, white splash.
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        long started = SystemClock.uptimeMillis();
        splash.setKeepOnScreenCondition(() -> SystemClock.uptimeMillis() - started < SPLASH_MAX_MS
                && bridge != null && bridge.getWebView() != null && bridge.getWebView().getProgress() < 100);
        registerPlugin(MeowfeeLivePlugin.class);
        registerPlugin(MeowfeePermsPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            MeowfeeFirebaseService.channels(this);   // alarms, calls, messages, reminders
        } catch (RuntimeException e) {
            Log.e(TAG, "notification channels", e);
        }
        try {
            watchForeground();   // the screen pets: a nicety, never a reason not to open
        } catch (RuntimeException e) {
            Log.e(TAG, "foreground watch", e);
        }
        overLockScreen(getIntent());
        if (bridge == null || bridge.getWebView() == null) return;   // this phone has no WebView
        WebView web = bridge.getWebView();
        AppWebViewClient client = new AppWebViewClient(bridge);
        bridge.setWebViewClient(client);

        // The page (https://localhost) calls app.meowfee.com: to the WebView its session cookie is a
        // third-party cookie, which Android refuses unless allowed.
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);

        // "Download" links (exports, chat files, media jobs) go to Downloads, signed in.
        web.setDownloadListener((url, userAgent, disposition, mime, length) -> {
            String real = client.toBackend(url);
            if (!real.startsWith("https://") && !real.startsWith("http://")) {
                Toast.makeText(this, "This file can't be saved from here", Toast.LENGTH_SHORT).show();
                return;
            }
            String name = URLUtil.guessFileName(real, disposition, mime);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(real));
            String cookie = cookies.getCookie(real);
            if (cookie != null) req.addRequestHeader("Cookie", cookie);
            req.addRequestHeader("User-Agent", userAgent);
            req.setMimeType(mime);
            req.setTitle(name);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager dm = getSystemService(DownloadManager.class);
            if (dm != null) {
                dm.enqueue(req);
                Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
            }
        });
    }

    /** The screen pet comes out when Meowfee goes to the background, and hides when it's back. */
    private void watchForeground() {
        if (watching) return;
        watching = true;
        android.content.Context app = getApplicationContext();
        ProcessLifecycleOwner.get().getLifecycle().addObserver(new DefaultLifecycleObserver() {
            @Override
            public void onStart(@NonNull LifecycleOwner o) {
                MeowfeeLiveService.appVisible = true;
                try {
                    MeowfeeLiveService.pet(app, false);
                } catch (Throwable t) {
                    Log.e(TAG, "screen pet", t);
                }
            }

            @Override
            public void onStop(@NonNull LifecycleOwner o) {
                MeowfeeLiveService.appVisible = false;
                try {
                    if (Capture.shimejiOn(app) && ShimejiOverlay.allowed(app)) MeowfeeLiveService.pet(app, true);
                } catch (Throwable t) {
                    Log.e(TAG, "screen pet", t);
                }
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        overLockScreen(intent);
    }

    /** Opened by a ringing call (MeowfeeFirebaseService): show over the lock screen and wake it,
     * only for that; any other time the lock screen stays in front as usual. */
    private void overLockScreen(Intent intent) {
        boolean call = intent != null && intent.getBooleanExtra(MeowfeeFirebaseService.EXTRA_CALL, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(call);
            setTurnScreenOn(call);
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        overLockScreen(null);   // the call screen was left: back to normal
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();   // keep the sign-in if Android ends the app in the background
    }
}
