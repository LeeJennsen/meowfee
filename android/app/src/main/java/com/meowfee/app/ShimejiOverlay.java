package com.meowfee.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Choreographer;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.NonNull;
import androidx.webkit.WebViewAssetLoader;

import com.meowfee.app.widgets.Widgets;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.function.Consumer;

/**
 * The screen pets (Shimeji) over other apps while Meowfee is in the background: your pet and
 * your partner's, the same as the in-app ones (fx/shimeji.js). Each pet is a small window drawn by
 * the app's own pet code (static/pet-overlay.html: the same sprite, 3D model, bubbles, particles
 * and voice); ShimejiCat is fx/shimeji.js's behaviour, moving the windows. Settings come from the
 * web app (MeowfeeLivePlugin.setPets): the pets' looks, theme, effects and sound.
 */
final class ShimejiOverlay {
    static final float W = 64, H = 56;
    private static final String PAGE = "https://appassets.androidplatform.net/static/pet-overlay.html";

    final Context ctx;
    final WindowManager wm;
    final Handler h = new Handler(Looper.getMainLooper());
    final float dp;
    final Floor f = new Floor();
    ShimejiCat mine, theirs;
    private final WebViewAssetLoader assets;
    private boolean shown, running, ticking;
    private long last, lastMeet;
    private float lastW, lastH;
    private View menu, laser;
    // The soft keyboard (any app's): its height in pixels, 0 when closed. While it is open the
    // floor is its top edge and the pets let touches through, so they never cover the keys.
    int imePx;
    // Typing with no keyboard height known (the system didn't tell this window): the pets
    // keep to the top half of the screen instead.
    boolean imeGuess;
    private long lastImePoll;
    private InputMethodManager imm;
    private View imeProbe;
    private ViewTreeObserver.OnGlobalLayoutListener imeLayout;

    static final class Floor {
        float y, left, right, lw, rw, top, sw, sh;
        int pxW, pxH;   // the whole screen, in pixels (windows stay inside it)
    }

    static boolean allowed(Context c) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
    }

    ShimejiOverlay(Context c) {
        ctx = c;
        wm = c.getSystemService(WindowManager.class);
        dp = c.getResources().getDisplayMetrics().density;
        try {
            imm = c.getSystemService(InputMethodManager.class);
        } catch (Throwable t) {
            imm = null;
        }
        assets = new WebViewAssetLoader.Builder().addPathHandler("/static/", this::file).build();
    }

    void show() {
        if (shown || !allowed(ctx)) return;
        shown = true;
        JSONObject pets = cfg().optJSONObject("pets");
        JSONObject m = pets == null ? null : pets.optJSONObject("mine"), t = pets == null ? null : pets.optJSONObject("theirs");
        floor();
        lastW = f.sw;
        lastH = f.sh;
        mine = new ShimejiCat(this, m != null ? m : fallback(), false, false);
        if (t != null) theirs = new ShimejiCat(this, t, true, !partnerOnline());
        watchKeyboard();
        resume();
    }

    // ── the keyboard ─────────────────────────────────────────────────────────
    /** A 1-pixel-wide, see-through, untouchable window the height of the screen: the system
     * resizes it (and hands it the IME insets on Android 11+) when a keyboard opens. */
    private void watchKeyboard() {
        if (imeProbe != null) return;
        View v = new View(ctx);
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(1, WindowManager.LayoutParams.MATCH_PARENT, type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSPARENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        if (Build.VERSION.SDK_INT >= 30) {
            v.setOnApplyWindowInsetsListener((view, in) -> {
                boolean open = in.isVisible(WindowInsets.Type.ime());
                setIme(open ? in.getInsets(WindowInsets.Type.ime()).bottom : 0);
                return in;
            });
        }
        // Older phones (and a second opinion): how much of the screen the probe can still see.
        imeLayout = () -> {
            Rect vis = new Rect();
            v.getWindowVisibleDisplayFrame(vis);
            if (vis.bottom <= 0 || f.pxH <= 0) return;
            int hidden = f.pxH - vis.bottom - navBar();
            if (Build.VERSION.SDK_INT >= 30 && hidden <= 0) return;   // the insets listener decides
            setIme(hidden > f.pxH * 0.15f ? hidden : 0);
        };
        v.getViewTreeObserver().addOnGlobalLayoutListener(imeLayout);
        if (add(v, lp)) imeProbe = v;
    }

    private void unwatchKeyboard() {
        if (imeProbe == null) return;
        try {
            imeProbe.getViewTreeObserver().removeOnGlobalLayoutListener(imeLayout);
        } catch (RuntimeException ignored) {}
        remove(imeProbe);
        imeProbe = null;
        imeLayout = null;
        imePx = 0;
    }

    private int navBar() {
        int id = ctx.getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        return id > 0 && f.pxH > f.pxW ? ctx.getResources().getDimensionPixelSize(id) : 0;
    }

    /** The keyboard opened, closed or changed height: the pets move up onto it (or back down). */
    void setIme(int px) {
        setIme(px, false);
    }

    private void setIme(int px, boolean guess) {
        px = Math.max(0, px);
        guess = guess && px == 0;
        boolean was = imePx > 0 || imeGuess;
        if (Math.abs(px - imePx) < 2 * dp && guess == imeGuess) return;
        imePx = px;
        imeGuess = guess;
        floor();
        boolean typing = px > 0 || guess;
        for (ShimejiCat c : cats()) c.setTyping(typing);
        if (typing != was) wake();
    }

    /** A TYPE_APPLICATION_OVERLAY window isn't always told about another app's keyboard (MagicOS,
     * One UI), so every tick (10 a second at most) also asks the window manager for the IME insets
     * and the input method manager whether anything is taking text. Either one counts. */
    private void pollIme(long now) {
        if (now - lastImePoll < 100) return;
        lastImePoll = now;
        int bottom = -1;
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                bottom = wm.getCurrentWindowMetrics().getWindowInsets().getInsets(WindowInsets.Type.ime()).bottom;
            } catch (Throwable ignored) {}   // a Service context / OEM ROM may refuse: the probe still sees it
        }
        boolean accepting = false;
        try {
            accepting = imm != null && imm.isActive() && imm.isAcceptingText();
        } catch (Throwable ignored) {}
        if (bottom > 0) setIme(bottom, false);
        else if (accepting) setIme(imePx, imePx == 0);   // keep a known height; else guess
        else if (bottom == 0 && (imePx > 0 || imeGuess) && !probeSeesIme()) setIme(0, false);
    }

    /** Whether the probe window still has a keyboard over it (its own inset or visible frame). */
    private boolean probeSeesIme() {
        if (imeProbe == null) return false;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsets in = imeProbe.getRootWindowInsets();
            if (in != null && in.isVisible(WindowInsets.Type.ime())) return true;
        }
        Rect vis = new Rect();
        imeProbe.getWindowVisibleDisplayFrame(vis);
        return vis.bottom > 0 && f.pxH > 0 && f.pxH - vis.bottom - navBar() > f.pxH * 0.15f;
    }

    void hide() {
        pause();
        closeMenu();
        if (mine != null) mine.remove();
        if (theirs != null) theirs.remove();
        mine = theirs = null;
        unwatchKeyboard();
        shown = false;
    }

    void pause() {
        running = false;
        h.removeCallbacks(slow);
        Choreographer.getInstance().removeFrameCallback(frame);
        for (ShimejiCat c : cats()) c.web.onPause();
    }

    void resume() {
        if (!shown || running) return;
        running = true;
        for (ShimejiCat c : cats()) c.web.onResume();
        last = SystemClock.uptimeMillis();
        tick();
    }

    /** Your partner came online or went offline (the widgets' snapshot). */
    void sync() {
        if (theirs == null) return;
        boolean online = partnerOnline();
        if (theirs.away == online) theirs.setAway(!online);
    }

    ShimejiCat[] cats() {
        return mine == null ? new ShimejiCat[0] : theirs == null ? new ShimejiCat[] {mine} : new ShimejiCat[] {mine, theirs};
    }

    ShimejiCat other(ShimejiCat c) {
        return c == mine ? theirs : mine;
    }

    // ── the frame loop: every vsync while something moves, 5 a second while they sit ──
    private final Choreographer.FrameCallback frame = n -> tick();
    private final Runnable slow = this::tick;

    void wake() {
        if (!running || ticking) return;   // a tick schedules the next one itself
        h.removeCallbacks(slow);
        Choreographer.getInstance().removeFrameCallback(frame);
        Choreographer.getInstance().postFrameCallback(frame);
    }

    private void tick() {
        h.removeCallbacks(slow);
        Choreographer.getInstance().removeFrameCallback(frame);
        if (!running) return;
        ticking = true;
        try {
            step();
        } finally {
            ticking = false;
        }
        boolean moving = false;
        for (ShimejiCat c : cats()) moving |= c.moving();
        if (moving) Choreographer.getInstance().postFrameCallback(frame);
        else h.postDelayed(slow, 200);
    }

    private void step() {
        long now = SystemClock.uptimeMillis();
        float dt = Math.min(0.05f, (now - last) / 1000f);
        last = now;
        pollIme(now);
        floor();
        if (f.sw != lastW || f.sh != lastH) {   // turned: everyone falls to the new floor
            lastW = f.sw;
            lastH = f.sh;
            for (ShimejiCat c : cats()) if (!"drag".equals(c.state)) c.set("fall");
        }
        for (ShimejiCat c : cats()) {
            try {
                c.step(dt, now);
            } catch (RuntimeException e) {
                c.reset();
            }
        }
        meet(now);
    }

    /** When the two pets meet on the floor, they nuzzle. */
    private void meet(long t) {
        ShimejiCat a = mine, b = theirs;
        if (a == null || b == null || b.away || t - lastMeet < 25000 || a.flying() || b.flying() || Math.abs(a.x - b.x) >= 60) return;
        lastMeet = t;
        a.dir = b.x > a.x ? 1 : -1;
        b.dir = -a.dir;
        a.idle("happy", 2.5f);
        b.idle("happy", 2.5f);
        a.burst("heart", 24, 0.7f, 14, (a.x + b.x) / 2 + W / 2, a.y);
        a.say("♥", 2200);
        b.say("♥", 2200);
    }

    /** The screen in dp, less the system bars: the floor is its bottom edge, the walls its sides. */
    Floor floor() {
        Rect r = null;
        if (Build.VERSION.SDK_INT >= 30) {
            // A plain Service context (no createWindowContext) or an OEM ROM can refuse window
            // metrics: fall back to the display's real size below.
            try {
                android.view.WindowMetrics m = wm.getCurrentWindowMetrics();
                android.graphics.Insets in = m.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Rect b = m.getBounds();
                if (b.width() > 0 && b.height() > 0) {
                    r = new Rect(in.left, in.top, b.width() - in.right, b.height() - in.bottom);
                    f.pxW = b.width();
                    f.pxH = b.height();
                }
            } catch (Throwable ignored) {}
        }
        if (r == null) {
            DisplayMetrics d = new DisplayMetrics();
            wm.getDefaultDisplay().getRealMetrics(d);
            int nav = 0, id = ctx.getResources().getIdentifier("navigation_bar_height", "dimen", "android");
            if (id > 0 && d.heightPixels > d.widthPixels) nav = ctx.getResources().getDimensionPixelSize(id);
            r = new Rect(0, 0, d.widthPixels, d.heightPixels - nav);
            f.pxW = d.widthPixels;
            f.pxH = d.heightPixels;
        }
        f.lw = r.left / dp;
        f.top = r.top / dp;
        f.sw = r.right / dp;
        f.sh = r.bottom / dp;
        f.rw = f.sw - W;
        f.y = f.sh - H - 4;
        // A keyboard is open: the floor sits 8dp above its top edge (never above the status bar).
        // Typing with no height known: the top half of the screen, clear of any keyboard.
        if (f.pxH > 0 && (imePx > 0 || imeGuess)) {
            float ceil = imePx > 0 ? (f.pxH - imePx) / dp - H - 8 : f.pxH * 0.48f / dp - H;
            f.y = Math.max(f.top + 4, Math.min(f.y, ceil));
        }
        f.left = f.lw + 4;
        f.right = f.sw - W - 4;
        return f;
    }

    // ── what the web app handed over (MeowfeeLivePlugin.setPets) ─────────────
    JSONObject cfg() {
        try {
            return new JSONObject(Capture.prefs(ctx).getString("shimeji_cfg", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private JSONObject fallback() {
        JSONObject snap = Widgets.cached(ctx), p = snap == null ? null : snap.optJSONObject("pet");
        String name = p == null || Widgets.s(p, "name").isEmpty() ? "Snow" : Widgets.s(p, "name");
        try {
            return new JSONObject().put("species", "cat").put("coat", "white").put("name", name)
                .put("lines", new org.json.JSONArray(new String[] {"nya~", "mrrp?", "purrr…", "meow!", "♥", "feed me?", "hi!", "pet me more"}));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private boolean partnerOnline() {
        JSONObject snap = Widgets.cached(ctx), p = snap == null ? null : snap.optJSONObject("partner");
        return p != null && p.optBoolean("online");
    }

    /** The page's settings: the app's theme (html data-*), effects and sound, plus `extra`. */
    String pageConfig(String key, JSONObject extra) {
        JSONObject c = cfg(), out = new JSONObject();
        try {
            out.put("root", c.optJSONObject("root") == null ? new JSONObject() : c.optJSONObject("root"));
            out.put("fx", c.optString("fx", ""));
            out.put("sound", c.optString("sound", ""));
            out.put(key, extra);
        } catch (Exception ignored) {}
        return out.toString();
    }

    // ── windows ──────────────────────────────────────────────────────────────
    WindowManager.LayoutParams params(int w, int hh, int extraFlags) {
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(w, hh, type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | extraFlags, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        // Screen coordinates as they are: not pushed below the status bar or above the navigation
        // bar (that put the pets half off the bottom, away from where they're touched).
        if (Build.VERSION.SDK_INT >= 30) {
            lp.setFitInsetsTypes(0);
            lp.setFitInsetsSides(0);
        }
        if (Build.VERSION.SDK_INT >= 28) lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        return lp;
    }

    /** Moves or re-flags an overlay window: on the main thread only, only while it is attached,
     * and never fatal (the window can go between the check and the call). */
    void relayout(View v, WindowManager.LayoutParams lp) {
        if (v == null) return;
        if (Looper.myLooper() != Looper.getMainLooper()) {
            h.post(() -> relayout(v, lp));
            return;
        }
        if (!v.isAttachedToWindow()) return;
        try {
            wm.updateViewLayout(v, lp);
        } catch (Throwable ignored) {}
    }

    boolean add(View v, WindowManager.LayoutParams lp) {
        try {
            wm.addView(v, lp);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    void remove(View v) {
        if (v == null) return;
        try {
            wm.removeView(v);
        } catch (Throwable ignored) {}
        if (v instanceof WebView) ((WebView) v).destroy();
    }

    /** A WebView showing static/pet-overlay.html with `config`; cmd(…) from the page goes to onCmd. */
    @SuppressLint("SetJavaScriptEnabled")
    WebView page(String config, Consumer<String> onCmd, Runnable onReady) {
        WebView w = new WebView(ctx);
        w.setBackgroundColor(Color.TRANSPARENT);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        w.addJavascriptInterface(new Bridge(config, onCmd, onReady), "Native");
        w.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
        });
        w.loadUrl(PAGE);
        return w;
    }

    final class Bridge {
        private final String config;
        private final Consumer<String> onCmd;
        private final Runnable onReady;

        Bridge(String config, Consumer<String> onCmd, Runnable onReady) {
            this.config = config;
            this.onCmd = onCmd;
            this.onReady = onReady;
        }

        @JavascriptInterface
        public String config() {
            return config;
        }

        @JavascriptInterface
        public void cmd(String c) {
            if (onCmd != null) h.post(() -> onCmd.accept(c));
        }

        @JavascriptInterface
        public void ready() {
            if (onReady != null) h.post(onReady);
        }
    }

    /** The app's web files: the over-the-air bundle in use, else the one inside the app. */
    private WebResourceResponse file(@NonNull String path) {
        String base = ctx.getSharedPreferences("CapWebViewSettings", Context.MODE_PRIVATE).getString("serverBasePath", null);
        InputStream in;
        try {
            File f = base == null || base.isEmpty() ? null : new File(base, path);
            in = f != null && f.isFile() ? new FileInputStream(f) : ctx.getAssets().open("public/" + path);
        } catch (IOException e) {
            return null;
        }
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
        String mime;
        switch (ext) {
            case "html": mime = "text/html"; break;
            case "js": case "mjs": mime = "text/javascript"; break;
            case "css": mime = "text/css"; break;
            case "json": mime = "application/json"; break;
            case "svg": mime = "image/svg+xml"; break;
            case "png": mime = "image/png"; break;
            case "woff2": mime = "font/woff2"; break;
            default:
                String g = java.net.URLConnection.guessContentTypeFromName(path);
                mime = g == null ? "application/octet-stream" : g;
        }
        return new WebResourceResponse(mime, mime.startsWith("text/") || mime.endsWith("json") ? "UTF-8" : null, in);
    }

    // ── hold a pet: its commands, as a sheet over the screen (the same as in the app) ──
    void menu(ShimejiCat c) {
        closeMenu();
        ShimejiCat o = other(c);
        JSONObject m = new JSONObject();
        try {
            m.put("name", c.name).put("other", o != null && !o.away).put("partner", c.partner);
        } catch (Exception ignored) {}
        WebView w = page(pageConfig("menu", m), cmd -> {
            closeMenu();
            if (!"close".equals(cmd)) c.command(cmd);
        }, null);
        if (add(w, params(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, 0))) menu = w;
        else w.destroy();
    }

    void closeMenu() {
        View m = menu;
        menu = null;
        if (m != null) h.post(() -> remove(m));   // not from inside its own callback
        endLaser();
    }

    // ── "Chase my finger": a red dot follows your finger for a while ─────────
    void laser(ShimejiCat c, long ms) {
        endLaser();
        Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        glow.setColor(0x99FF3B5C);
        dot.setColor(0xFFFF3B5C);
        float[] at = {(c.x + W / 2 + 60) * dp, (f.y + H - 20) * dp};
        c.chaseX = at[0] / dp;
        View v = new View(ctx) {
            @Override
            protected void onDraw(Canvas cv) {
                int[] loc = new int[2];
                getLocationOnScreen(loc);
                cv.drawCircle(at[0] - loc[0], at[1] - loc[1], 14 * dp, glow);
                cv.drawCircle(at[0] - loc[0], at[1] - loc[1], 8 * dp, dot);
            }

            @SuppressLint("ClickableViewAccessibility")
            @Override
            public boolean onTouchEvent(MotionEvent e) {
                at[0] = e.getRawX();
                at[1] = e.getRawY();
                c.chaseX = at[0] / dp;
                invalidate();
                return true;
            }
        };
        if (add(v, params(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, 0))) laser = v;
        h.postDelayed(this::endLaser, ms);
    }

    private void endLaser() {
        View v = laser;
        laser = null;
        remove(v);
    }

    void open(String hash) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(Widgets.base(ctx) + "/#/" + hash))
            .setClass(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try {
            ctx.startActivity(i);
        } catch (RuntimeException ignored) {}
    }
}
