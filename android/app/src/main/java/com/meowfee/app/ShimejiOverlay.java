package com.meowfee.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowInsets;
import android.view.WindowManager;

import com.meowfee.app.widgets.Widgets;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

/** The screen pet (Shimeji): a chibi cat that walks the bottom of the screen while Meowfee is in the background. */
final class ShimejiOverlay extends View {
    private enum S { WALK, IDLE, SLEEP, DRAG, FALL }

    private final WindowManager wm;
    private final WindowManager.LayoutParams lp;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final Random rnd = new Random();
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), text = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final List<float[]> hearts = new ArrayList<>();   // x, y, age
    private final GestureDetector taps;
    private final float dp, slop;
    private final int size;

    private S s = S.IDLE;
    private int dir = 1;
    private float x, y, vy, t, phase, blink, bubble;
    private float downX, downY, startX, startY;
    private long last;
    private boolean attached, running, dragging;
    private String name = "Mochi", mood = "okay";
    private int energy = 100;

    static boolean allowed(Context c) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
    }

    ShimejiOverlay(Context c) {
        super(c);
        wm = c.getSystemService(WindowManager.class);
        dp = c.getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(c).getScaledTouchSlop();
        size = Math.round(96 * dp);
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        lp = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        line.setStrokeWidth(2.2f * dp);
        line.setColor(0xFF5B4A42);
        text.setTextAlign(Paint.Align.CENTER);
        text.setTextSize(11 * dp);
        text.setFakeBoldText(true);
        taps = new GestureDetector(c, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent e) { return true; }
            @Override public boolean onSingleTapConfirmed(MotionEvent e) { love(); return true; }
            @Override public boolean onDoubleTap(MotionEvent e) { open(); return true; }
        });
        sync();
    }

    void show() {
        if (attached || !allowed(getContext())) return;
        Rect r = area();
        x = r.left + rnd.nextInt(Math.max(1, r.width() - size));
        y = r.bottom - size;
        place();
        try {
            wm.addView(this, lp);
            attached = true;
            resume();
        } catch (RuntimeException ignored) {}
    }

    void hide() {
        pause();
        if (attached) try { wm.removeView(this); } catch (RuntimeException ignored) {}
        attached = false;
    }

    void pause() {
        running = false;
        h.removeCallbacks(tick);
    }

    void resume() {
        if (!attached || running) return;
        running = true;
        last = SystemClock.uptimeMillis();
        h.post(tick);
    }

    /** Name and mood from the widgets' snapshot (GET /api/widget/summary). */
    void sync() {
        JSONObject snap = Widgets.cached(getContext()), p = snap == null ? null : snap.optJSONObject("pet");
        if (p == null) return;
        if (!Widgets.s(p, "name").isEmpty()) name = Widgets.s(p, "name");
        if (!Widgets.s(p, "mood").isEmpty()) mood = Widgets.s(p, "mood");
        energy = p.optInt("energy", energy);
    }

    @Override
    protected void onMeasure(int w, int hh) {
        setMeasuredDimension(size, size);
    }

    // ── behaviour ──────────────────────────────────────────────────────────
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            long now = SystemClock.uptimeMillis();
            step(Math.min(0.1f, (now - last) / 1000f));
            last = now;
            invalidate();
            h.postDelayed(this, s == S.SLEEP && hearts.isEmpty() && bubble <= 0 ? 120 : 33);
        }
    };

    private void step(float dt) {
        Rect r = area();
        float floor = r.bottom - size;
        phase += dt;
        t -= dt;
        bubble -= dt;
        blink = blink > 0 ? blink - dt : rnd.nextFloat() < dt / 3 ? 0.15f : 0;
        for (int i = hearts.size() - 1; i >= 0; i--) {
            float[] o = hearts.get(i);
            o[2] += dt;
            o[1] -= 28 * dp * dt;
            if (o[2] > 1.4f) hearts.remove(i);
        }
        switch (s) {
            case DRAG:
                return;
            case FALL:
                vy += 2600 * dp * dt;
                y += vy * dt;
                if (y >= floor) {
                    y = floor;
                    if (vy > 900 * dp) vy = -vy * 0.25f;   // one small bounce
                    else next(S.IDLE, 1.5f);
                }
                break;
            case WALK:
                float speed = ("happy".equals(mood) ? 34 : energy < 30 ? 14 : 24) * dp;
                x += dir * speed * dt;
                if (x <= r.left || x >= r.right - size) dir = -dir;
                y = floor;
                if (t <= 0) pick();
                break;
            default:
                y = floor;
                if (t <= 0) pick();
        }
        x = Math.max(r.left, Math.min(r.right - size, x));
        place();
    }

    private void pick() {
        boolean sleepy = energy < 30 || "sad".equals(mood);
        float roll = rnd.nextFloat();
        if (s != S.SLEEP && roll < (sleepy ? 0.35f : 0.12f)) next(S.SLEEP, 10 + rnd.nextInt(20));
        else if (roll < 0.6f) {
            if (rnd.nextBoolean()) dir = -dir;
            next(S.WALK, 3 + rnd.nextInt(6));
        } else next(S.IDLE, 2 + rnd.nextInt(4));
    }

    private void next(S n, float secs) {
        s = n;
        t = secs;
        vy = 0;
    }

    private void love() {
        if (s == S.SLEEP) next(S.IDLE, 2);
        float cx = size / 2f;
        for (int i = 0; i < 5; i++) hearts.add(new float[] {cx + (rnd.nextFloat() - 0.5f) * 44 * dp, size * 0.45f + rnd.nextFloat() * 10 * dp, -i * 0.12f});
        bubble = 1.8f;
        resume();
    }

    private void open() {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(Widgets.base(getContext()) + "/#/today"))
            .setClass(getContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try { getContext().startActivity(i); } catch (RuntimeException ignored) {}
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        taps.onTouchEvent(e);
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = e.getRawX();
                downY = e.getRawY();
                startX = x;
                startY = y;
                dragging = false;
                return true;
            case MotionEvent.ACTION_MOVE:
                float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                if (!dragging && Math.hypot(dx, dy) > slop) {
                    dragging = true;
                    next(S.DRAG, 0);
                }
                if (dragging) {
                    x = startX + dx;
                    y = startY + dy;
                    place();
                }
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if (dragging) next(S.FALL, 0);
                dragging = false;
                return true;
        }
        return false;
    }

    private void place() {
        lp.x = Math.round(x);
        lp.y = Math.round(y);
        if (attached) try { wm.updateViewLayout(this, lp); } catch (RuntimeException ignored) {}
    }

    /** The screen, less the status and navigation bars. */
    private Rect area() {
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowMetrics m = wm.getCurrentWindowMetrics();
            android.graphics.Insets in = m.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Rect b = m.getBounds();
            return new Rect(in.left, in.top, b.width() - in.right, b.height() - in.bottom);
        }
        android.util.DisplayMetrics d = getResources().getDisplayMetrics();
        return new Rect(0, 0, d.widthPixels, d.heightPixels);
    }

    // ── drawing: a round cream cat, outlined, with blush ──────────────────────
    @Override
    protected void onDraw(Canvas c) {
        float u = dp, cx = size / 2f, base = size - 4 * u;
        boolean walk = s == S.WALK, sleep = s == S.SLEEP, held = s == S.DRAG || s == S.FALL;
        float bob = walk ? (float) Math.abs(Math.sin(phase * 10)) * 2.5f * u : sleep ? (float) Math.sin(phase * 2) * 1.2f * u : 0;

        c.save();
        if (dir < 0) c.scale(-1, 1, cx, 0);
        // tail
        float wag = (float) Math.sin(phase * (sleep ? 1.5 : 5)) * 6 * u;
        path.reset();
        path.moveTo(cx - 16 * u, base - 12 * u);
        path.quadTo(cx - 32 * u, base - 18 * u, cx - 28 * u + wag * 0.3f, base - 32 * u + wag);
        line.setStrokeWidth(5.5f * u);
        c.drawPath(path, line);
        line.setStrokeWidth(3f * u);
        line.setColor(0xFFFFF7EE);
        c.drawPath(path, line);
        line.setColor(0xFF5B4A42);
        line.setStrokeWidth(2.2f * u);
        // feet
        float leg = walk ? (float) Math.sin(phase * 10) * 4 * u : held ? 4 * u : 0;
        foot(c, cx - 9 * u + leg, base + (held ? 3 * u : 0));
        foot(c, cx + 9 * u - leg, base + (held ? 3 * u : 0));
        // body
        RectF body = new RectF(cx - 20 * u, base - 26 * u - bob * 0.5f, cx + 20 * u, base);
        blob(c, body, 0xFFFFF7EE);
        // head
        float hy = base - 34 * u - bob;
        path.reset();
        path.moveTo(cx - 21 * u, hy - 8 * u);
        path.lineTo(cx - 17 * u, hy - 27 * u);
        path.lineTo(cx - 5 * u, hy - 17 * u);
        path.lineTo(cx + 5 * u, hy - 17 * u);
        path.lineTo(cx + 17 * u, hy - 27 * u);
        path.lineTo(cx + 21 * u, hy - 8 * u);
        path.close();
        fill.setColor(0xFFFFF7EE);
        c.drawPath(path, fill);
        c.drawPath(path, line);
        blob(c, new RectF(cx - 25 * u, hy - 20 * u, cx + 25 * u, hy + 16 * u), 0xFFFFF7EE);
        fill.setColor(0xFFF7B7C6);
        c.drawCircle(cx - 13 * u, hy + 4 * u, 4 * u, fill);
        c.drawCircle(cx + 13 * u, hy + 4 * u, 4 * u, fill);
        // face
        if (sleep || blink > 0) {
            c.drawLine(cx - 12 * u, hy - 2 * u, cx - 6 * u, hy - 2 * u, line);
            c.drawLine(cx + 6 * u, hy - 2 * u, cx + 12 * u, hy - 2 * u, line);
        } else {
            fill.setColor(0xFF3D302A);
            float er = held ? 3.2f * u : 2.6f * u;
            c.drawCircle(cx - 9 * u, hy - 2 * u, er, fill);
            c.drawCircle(cx + 9 * u, hy - 2 * u, er, fill);
        }
        RectF m = new RectF();
        m.set(cx - 4 * u, hy + 1 * u, cx, hy + 5 * u);
        c.drawArc(m, 0, 180, false, line);
        m.set(cx, hy + 1 * u, cx + 4 * u, hy + 5 * u);
        c.drawArc(m, 0, 180, false, line);
        c.restore();

        if (sleep) {
            text.setColor(0xFF8A7A90);
            float z = (phase % 2f) / 2f;
            text.setAlpha((int) (255 * (1 - z)));
            c.drawText("z", cx + 22 * u + z * 6 * u, hy - 20 * u - z * 14 * u, text);
            text.setAlpha(255);
        }
        for (float[] o : hearts) {
            if (o[2] < 0) continue;
            fill.setColor(0xFFF0679A);
            fill.setAlpha((int) (255 * Math.max(0, 1 - o[2] / 1.4f)));
            heart(c, o[0], o[1], 6 * u);
            fill.setAlpha(255);
        }
        if (bubble > 0) {
            String msg = name + ("happy".equals(mood) ? " ♥" : "sad".equals(mood) ? " …" : " ♪");
            float w = text.measureText(msg) / 2 + 6 * u, by = 12 * u;
            fill.setColor(0xF2FFFFFF);
            c.drawRoundRect(new RectF(cx - w, by - 11 * u, cx + w, by + 5 * u), 8 * u, 8 * u, fill);
            text.setColor(0xFF5B4A42);
            c.drawText(msg, cx, by, text);
        }
    }

    private void blob(Canvas c, RectF r, int color) {
        fill.setColor(color);
        c.drawOval(r, fill);
        c.drawOval(r, line);
    }

    private void foot(Canvas c, float fx, float fy) {
        blob(c, new RectF(fx - 5 * dp, fy - 6 * dp, fx + 5 * dp, fy), 0xFFFFF7EE);
    }

    private void heart(Canvas c, float hx, float hy, float r) {
        path.reset();
        path.moveTo(hx, hy + r);
        path.cubicTo(hx - 2 * r, hy - 0.2f * r, hx - 0.8f * r, hy - 1.6f * r, hx, hy - 0.5f * r);
        path.cubicTo(hx + 0.8f * r, hy - 1.6f * r, hx + 2 * r, hy - 0.2f * r, hx, hy + r);
        c.drawPath(path, fill);
    }
}
