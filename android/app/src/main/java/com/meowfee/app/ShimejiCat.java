package com.meowfee.app;

import android.annotation.SuppressLint;
import android.os.Build;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.view.animation.PathInterpolator;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Random;

/**
 * One screen pet: fx/shimeji.js's Cat, over other apps. It walks on the bottom of the screen,
 * sits, grooms, naps, gets the zoomies, climbs the screen's sides and jumps off; drag to carry,
 * flick to throw (thrown at a side, it hangs on), tap to pet, double-tap for a treat, hold for
 * commands. Positions are in dp (the app's CSS px), so speeds and sizes match the app's.
 */
final class ShimejiCat {
    private static final float W = ShimejiOverlay.W, H = ShimejiOverlay.H, G = 1500;
    // One fixed window per pet (resizing it made the pet jump): room for its name, a bubble and
    // a burst of hearts. It stays inside the screen; near an edge the pet moves inside it instead.
    private static final int WIN_W = 160, WIN_H = 140;
    private static final Random R = new Random();

    private final ShimejiOverlay o;
    final WebView web;
    private final FrameLayout box;
    private final WindowManager.LayoutParams lp;
    final String name, species;
    private final String[] lines;
    final boolean partner;
    boolean away;
    float x, y, vx, vy, chaseX = Float.NaN;
    int dir = 1;
    String state = "sit";
    private String cls = "", pushed = "";
    private float target, speed = 46, climbTo;
    private long until, hiding, lastPet;
    private int pets;
    private boolean ready;
    private boolean rising;   // gliding up above a keyboard that just opened
    private float atX = Float.NaN, atY = Float.NaN;   // the pet in its window (dp), as the page has it
    private Runnable onStop;
    // yarn
    private TextView yarn;
    private float yx, yvx, yrot;
    private long y0, yLast;

    ShimejiCat(ShimejiOverlay o, JSONObject c, boolean partner, boolean away) {
        this.o = o;
        this.partner = partner;
        this.away = away;
        species = c.optString("species", "cat");
        name = c.optString("name", "Kitty");
        JSONArray l = c.optJSONArray("lines");
        lines = new String[l == null ? 0 : l.length()];
        for (int i = 0; i < lines.length; i++) lines[i] = l.optString(i);
        JSONObject looks = new JSONObject();
        try {
            for (String k : new String[] {"species", "coat", "acc", "outfit", "name"}) looks.put(k, c.opt(k));
        } catch (Exception ignored) {}
        web = o.page(o.pageConfig("pet", looks), null, () -> {
            ready = true;
            pushed = "";
            atX = atY = Float.NaN;
            css();
            place();
            if (partner && !away) say(c.optString("owner", "your partner") + "'s " + name, 2500);
        });
        box = new FrameLayout(o.ctx) {
            @Override
            public boolean onInterceptTouchEvent(MotionEvent e) {
                return true;
            }

            @SuppressLint("ClickableViewAccessibility")
            @Override
            public boolean onTouchEvent(MotionEvent e) {
                touch(e);
                return true;
            }
        };
        box.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        lp = o.params(Math.round(WIN_W * o.dp), Math.round(WIN_H * o.dp), 0);
        ShimejiOverlay.Floor f = o.f;
        boolean entering = partner && !away;
        x = entering ? (R.nextBoolean() ? -W : f.sw) : f.left + R.nextFloat() * (f.right - f.left);
        y = f.y;
        place();
        o.add(box, lp);
        if (away) {
            x = f.right;
            idle("sleep", 30);
        } else if (entering) walkTo(f.left + R.nextFloat() * (f.right - f.left), 70);
        else set("sit");
    }

    void remove() {
        ready = false;
        o.remove(box);
        web.destroy();
        if (yarn != null) o.remove(yarn);
        yarn = null;
    }

    // ── state (logic) and class (drawing): usually the same, not always (hang draws as drag) ──
    private void setState(String v) {
        state = v;
        if (!"walk".equals(v) && onStop != null) {
            Runnable f = onStop;
            onStop = null;
            f.run();
        }
    }

    void set(String v) {
        setState(v);
        cls = v;
        css();
        o.wake();
    }

    private void css() {
        String c = cls + (away ? " away" : "") + "|" + dir;
        if (!ready || c.equals(pushed)) return;
        pushed = c;
        js("pet.state(" + JSONObject.quote(cls + (away ? " away" : "")) + "," + dir + ")");
    }

    private void js(String code) {
        if (ready) web.evaluateJavascript("window.pet&&" + code, null);
    }

    private void walkTo(float tx, float sp) {
        target = tx;
        speed = sp;
        dir = tx >= x ? 1 : -1;
        set("walk");
    }

    void idle(String s, float secs) {
        set(s);
        until = now() + (long) (secs * 1000);
    }

    private static long now() {
        return SystemClock.uptimeMillis();
    }

    private boolean busy() {
        switch (state) {
            case "drag": case "fall": case "cling": case "climb": case "hang": case "landed": return true;
            default: return false;
        }
    }

    boolean flying() {
        switch (state) {
            case "drag": case "fall": case "climb": case "hang": return true;
            default: return false;
        }
    }

    boolean moving() {
        if (rising) return true;
        switch (state) {
            case "walk": case "fall": case "climb": case "cling": case "chase": case "hang": return true;
            default: return yarn != null;
        }
    }

    private void later(long ms, Runnable fn) {
        o.h.postDelayed(() -> {
            if (!busy()) fn.run();
        }, ms);
    }

    void setAway(boolean a) {
        away = a;
        ShimejiOverlay.Floor f = o.floor();
        if (a) {
            say("z z z", 1500);
            walkTo(f.right, 60);
        } else {
            say(name + " is awake!", 2000);
            walkTo(f.left + R.nextFloat() * (f.right - f.left), 90);
        }
    }

    void say(String text, int ms) {
        js("pet.say(" + JSONObject.quote(text) + "," + ms + ")");
    }

    /** A burst of particles at (ax, ay) on the screen, in dp. */
    void burst(String kind, int n, float power, float size, float ax, float ay) {
        js("pet.burst(" + JSONObject.quote(kind) + "," + n + "," + power + "," + size + "," + (ax - lp.x / o.dp) + "," + (ay - lp.y / o.dp) + ")");
    }

    private void voice(String kind) {
        js("pet.voice(" + JSONObject.quote(kind) + ")");
    }

    /** A keyboard opened (or closed): touches pass through to the keys while typing, and a pet
     * below the new floor (the keyboard's top edge) hops straight up onto it. */
    void setTyping(boolean typing) {
        int flags = typing ? lp.flags | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE : lp.flags & ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        ShimejiOverlay.Floor f = o.f;
        if (typing && "drag".equals(state)) set("fall");   // let go of a pet held when the keyboard came up
        if (y > f.y + 0.5f) rising = true;                    // glides up above the keys (step)
        else if (!typing && !flying()) set("fall");          // keyboard gone: back down to the real floor
        boolean changed = flags != lp.flags;
        lp.flags = flags;
        place();
        if (changed && box.isAttachedToWindow()) try {
            o.wm.updateViewLayout(box, lp);
        } catch (RuntimeException ignored) {}
    }

    /** The window follows the pet (centred above it), kept inside the screen; the pet is drawn at its spot in it. */
    private void place() {
        ShimejiOverlay.Floor f = o.f;
        int pw = lp.width, ph = lp.height;
        int px = Math.round((x - (WIN_W - W) / 2f) * o.dp), py = Math.round((y + H) * o.dp) - ph;
        if (f.pxW > 0) {
            px = Math.max(0, Math.min(f.pxW - pw, px));
            py = Math.max(0, Math.min(f.pxH - ph, py));
        }
        float ax = x - px / o.dp, ay = y - py / o.dp;
        if (ready && (Float.isNaN(atX) || Math.abs(ax - atX) > 0.3f || Math.abs(ay - atY) > 0.3f)) {
            atX = ax;
            atY = ay;
            js("pet.at(" + ax + "," + ay + ")");
        }
        if (lp.x == px && lp.y == py) return;
        lp.x = px;
        lp.y = py;
        if (box.isAttachedToWindow()) try {
            o.wm.updateViewLayout(box, lp);
        } catch (RuntimeException ignored) {}
    }

    // ── what to do next ──────────────────────────────────────────────────────
    private void decide(long now) {
        if (away) {
            idle("sleep", 30);
            return;
        }
        ShimejiOverlay.Floor f = o.f;
        if (hiding > 0) {
            if (now < hiding) {
                idle("hidden", 3);
                return;
            }
            hiding = 0;
            x = x < 0 ? -W : f.sw;
            walkTo(f.left + R.nextFloat() * (f.right - f.left), 120);
            say("I'm back!", 1500);
            voice("meow");
            return;
        }
        float r = R.nextFloat();
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if ((hour >= 23 || hour < 6) && r < 0.55f) {   // night owls get sleepy
            idle("sleep", 15 + R.nextFloat() * 20);
            return;
        }
        ShimejiCat other = o.other(this);
        if (this == o.mine && other != null && !other.away && "sit groom walk stretch".contains(other.state) && r < 0.08f) {
            say("tag!", 1200);   // play tag: chase…
            walkTo(other.x, 170);
            other.walkTo(other.x < f.sw / 2 ? f.right : f.left, 165);   // …and run away
            other.say("!", 900);
            return;
        }
        if (r > 0.94f) {
            idle("stretch", 2.2f);
            return;
        }
        if (r > 0.91f && this == o.mine) {
            say(pick(new String[] {"mrrp?", "meow!", "nya~"}), 1200);
            voice(pick(new String[] {"meow", "mew", "trill"}));
        }
        boolean atEdge = x <= f.left + 2 || x >= f.right - 2;
        if (atEdge && r < 0.35f) {   // climb the wall
            boolean left = x <= f.left + 2;
            dir = left ? -1 : 1;
            x = left ? f.lw : f.rw;
            climbTo = f.top + (f.sh - f.top) * (0.25f + R.nextFloat() * 0.4f);
            set("climb");
        } else if (r < 0.45f) walkTo(f.left + R.nextFloat() * (f.right - f.left), 46);
        else if (r < 0.55f) walkTo(R.nextBoolean() ? f.left : f.right, 140);   // zoomies
        else if (r < 0.72f) idle("sit", 2 + R.nextFloat() * 4);
        else if (r < 0.84f) idle("groom", 2.5f + R.nextFloat() * 2);
        else idle("sleep", 8 + R.nextFloat() * 10);
        if ("sleep".equals(state)) say("z z z", 1500);
    }

    void step(float dt, long now) {
        ShimejiOverlay.Floor f = o.f;
        if (rising) {   // a keyboard came up under the pet: glide up onto its new floor, quickly
            y = Math.max(f.y, y - Math.max(900, (y - f.y) * 9) * dt);
            rising = y > f.y + 0.5f;
            if (!rising) y = f.y;
            place();
            return;
        }
        switch (state) {
            case "walk": {
                float d = target - x;
                if (Math.abs(d) < 2) {
                    decide(now);
                    break;
                }
                x += Math.signum(d) * Math.min(Math.abs(d), speed * dt);
                y = f.y;
                break;
            }
            case "climb":
                y -= 42 * dt;
                if (y <= climbTo) {   // hang on, then leap back toward the middle
                    set("drag");
                    until = now + 900;
                    setState("hang");
                }
                break;
            case "hang":
                if (now > until) {
                    vx = -dir * (120 + R.nextFloat() * 120);
                    vy = -260;
                    dir = -dir;
                    set("fall");
                }
                break;
            case "fall": {
                vy += G * dt;
                x += vx * dt;
                y += vy * dt;
                boolean hitL = x < f.lw, hitR = x > f.rw;
                if ((hitL || hitR) && Math.abs(vx) > 150 && y < f.y - 30) {   // thrown at a side: grab on!
                    x = hitL ? f.lw : f.rw;
                    dir = hitL ? -1 : 1;
                    vx = vy = 0;
                    set("cling");
                    until = now + 2200 + (long) (R.nextFloat() * 2600);
                    say(pick(new String[] {"!!", "hold on~", "mya!", "safe!"}), 1100);
                    voice("mrrow");
                    burst("star", 7, 0.4f, 8, hitL ? f.lw + 8 : f.sw - 8, y + H / 2);
                    break;
                }
                if (hitL) {
                    x = f.lw;
                    vx = Math.abs(vx) * 0.6f;
                }
                if (hitR) {
                    x = f.rw;
                    vx = -Math.abs(vx) * 0.6f;
                }
                if (y < f.top) {
                    y = f.top;
                    vy = Math.abs(vy) * 0.3f;
                }
                if (y >= f.y) {
                    y = f.y;
                    x = Math.max(f.left, Math.min(f.right, x));
                    if (vy > 900) {
                        burst("star", 8, 0.5f, 9, x + W / 2, y + H);
                        voice("mrrow");
                    }
                    vx = vy = 0;
                    set("land");
                    until = now + 600;
                    setState("landed");
                }
                break;
            }
            case "cling":   // hanging on to the side: slide down a little, then climb up or jump off
                y = Math.min(f.y, y + 10 * dt);
                if (now > until) {
                    if (R.nextFloat() < 0.45f && y > f.sh * 0.3f) {
                        climbTo = Math.max(f.top + 60, y - 120 - R.nextFloat() * 160);
                        set("climb");
                    } else {
                        vx = -dir * (140 + R.nextFloat() * 120);
                        vy = -240;
                        dir = -dir;
                        set("fall");
                        voice("mew");
                    }
                }
                break;
            case "chase": {   // follow your finger / the yarn
                float tx = (Float.isNaN(chaseX) ? x : chaseX) - W / 2, d = tx - x;
                dir = d >= 0 ? 1 : -1;
                if (Math.abs(d) > 4) x += Math.signum(d) * Math.min(Math.abs(d), 200 * dt);
                x = Math.max(f.left, Math.min(f.right, x));
                y = f.y;
                cls = Math.abs(d) > 4 ? "chase walk" : "chase";
                css();
                if (now > until) {
                    chaseX = Float.NaN;
                    idle("sit", 2);
                }
                break;
            }
            case "landed":
                if (now > until) idle("sit", 1.5f);
                break;
            case "drag":
                break;
            default:
                y = f.y;
                if (!"hidden".equals(state)) x = Math.max(f.left, Math.min(f.right, x));
                if (now > until) decide(now);
        }
        if (yarn != null) rollYarn(now);
        if (!Float.isFinite(x) || !Float.isFinite(y)) reset();
        css();
        place();
        if ("walk".equals(state) && speed > 130 && R.nextFloat() < 0.35f) burst("star", 1, 0.15f, 6, x + W / 2 - dir * 20, y + H - 6);
    }

    /** Never lost off-screen or at an impossible spot: back on the floor, sitting. */
    void reset() {
        ShimejiOverlay.Floor f = o.f;
        x = f.left + R.nextFloat() * Math.max(1, f.right - f.left);
        y = f.y;
        vx = vy = 0;
        idle("sit", 1.5f);
    }

    // ── touch: drag to carry, flick to throw, tap to pet, hold for commands ──
    private boolean down, moved;
    private float sx, sy, ox, oy;
    private final Runnable hold = () -> {
        if (down && !moved) {
            down = false;
            menu();
        }
    };

    private android.view.VelocityTracker vt;

    private void touch(MotionEvent e) {
        float rx = e.getRawX() / o.dp, ry = e.getRawY() / o.dp;
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                // only on the pet as it's drawn in the window (with a finger's margin)
                float lx = e.getX() / o.dp, ly = e.getY() / o.dp, ax = Float.isNaN(atX) ? x - lp.x / o.dp : atX, ay = Float.isNaN(atY) ? y - lp.y / o.dp : atY;
                if (lx < ax - 16 || lx > ax + W + 16 || ly < ay - 20 || ly > ay + H + 12) return;
                down = true;
                moved = false;
                sx = rx;
                sy = ry;
                ox = rx - x;
                oy = ry - y;
                if (vt != null) vt.recycle();
                vt = android.view.VelocityTracker.obtain();
                track(e);
                o.h.removeCallbacks(hold);
                o.h.postDelayed(hold, 550);
                break;
            }
            case MotionEvent.ACTION_MOVE:
                if (!down) return;
                track(e);
                if (!moved && Math.hypot(rx - sx, ry - sy) > 6) {
                    moved = true;
                    o.h.removeCallbacks(hold);
                    set("drag");
                    say("nya?!", 900);
                    voice("mew");
                }
                if (moved) {
                    if (Math.abs(rx - ox - x) > 0.5f) dir = rx - ox >= x ? 1 : -1;
                    x = rx - ox;
                    y = ry - oy;
                    css();
                    place();
                }
                break;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                o.h.removeCallbacks(hold);
                if (!down) return;
                down = false;
                if (moved) {   // throw, as fast as the finger was going
                    track(e);
                    vt.computeCurrentVelocity(1000);
                    vx = Math.max(-1600, Math.min(1600, vt.getXVelocity() / o.dp));
                    vy = Math.max(-1600, Math.min(1600, vt.getYVelocity() / o.dp));
                    set("fall");
                    if (Math.hypot(vx, vy) > 900) {
                        say("wheee!", 1200);
                        voice("meow");
                    }
                } else if (e.getActionMasked() == MotionEvent.ACTION_UP) pet(rx, ry);
                if (vt != null) {
                    vt.recycle();
                    vt = null;
                }
        }
    }

    /** Into the velocity tracker in screen coordinates (the window moves with the finger). */
    private void track(MotionEvent e) {
        if (vt == null) return;
        MotionEvent s = MotionEvent.obtain(e);
        s.setLocation(e.getRawX(), e.getRawY());
        vt.addMovement(s);
        s.recycle();
    }

    private void pet(float px, float py) {
        long now = now();
        boolean dbl = now - lastPet < 320;
        lastPet = now;
        if (dbl && !away) {   // double-tap: a treat
            burst("star", 6, 0.3f, 6, x + W / 2 + dir * 14, y + 30);
            say("nom nom 🐟", 1600);
            idle("eat", 1.8f);
            voice("munch");
            later(1800, () -> {
                if ("eat".equals(state)) idle("happy", 1.2f);
            });
            return;
        }
        pets++;
        voice(R.nextBoolean() ? "purr" : "mew");
        burst("heart", 10, 0.55f, 12, px, py - 10);
        vibrate();
        if (pets % 5 == 0) {
            say("ZOOMIES!!", 1200);
            voice("trill");
            walkTo(x < o.f.sw / 2 ? o.f.right : o.f.left, 220);
            return;
        }
        say(away ? "zzz… (sleeping)" : lines.length == 0 ? "♥" : pick(lines), 1800);
        if (!away && pets % 3 == 0) voice("meow");
        idle("happy", 1.2f);
        later(1200, () -> {
            if ("happy".equals(state)) idle("sit", 2);
        });
    }

    private void vibrate() {
        Vibrator v = o.ctx.getSystemService(Vibrator.class);
        if (v == null || !v.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(new long[] {0, 10, 30, 10}, -1));
            else v.vibrate(new long[] {0, 10, 30, 10}, -1);
        } catch (RuntimeException ignored) {}
    }

    // ── commands (hold the pet) ──────────────────────────────────────────────
    private void menu() {
        if (away) {
            say("zzz… (they're offline)", 1600);
            return;
        }
        voice("trill");
        o.menu(this);
    }

    void command(String c) {
        ShimejiOverlay.Floor f = o.floor();
        if (c.startsWith("feed:")) {
            feed(c.substring(5));
            return;
        }
        switch (c) {
            case "room": o.open(partner ? "pet/visit" : "pet"); break;
            case "sit": idle("sit", 6); say("sitting~", 1800); voice("mew"); break;
            case "nap": idle("sleep", 25); say("z z z", 1500); voice("purr"); break;
            case "dance": idle("dance", 4); say("♪ ♫ ♪", 3000); burst("star", 14, 0.6f, 10, x + W / 2, y); break;
            case "roll": idle("roll", 1.4f); say("wheee", 1200); voice("mrrow"); break;
            case "zoomies": voice("trill"); say("ZOOMIES!!", 1200); walkTo(x < f.sw / 2 ? f.right : f.left, 240); break;
            case "chase": chase(10_000); break;
            case "yarn": yarn(); break;
            case "come": walkTo(f.sw / 2 - W / 2, 150); say("coming!", 1200); voice("meow"); break;
            case "climb":
                walkTo(x < f.sw / 2 ? f.left : f.right, 160);
                later(1500, () -> {
                    if (!"sit".equals(state)) decide(now());
                });
                break;
            case "visit": {
                ShimejiCat other = o.other(this);
                if (other != null) {
                    walkTo(other.x, 140);
                    say("hi friend!", 1500);
                }
                break;
            }
            case "hide":
                say("bye bye~", 1200);
                walkTo(x < f.sw / 2 ? -W - 10 : f.sw + 10, 180);
                hiding = now() + 20000;
                break;
        }
    }

    /** The treat falls from the sky; the pet runs over and eats it. */
    private void feed(String emoji) {
        ShimejiOverlay.Floor f = o.floor();
        float fx = Math.max(f.left + 20, Math.min(f.right + W - 20, f.sw * (0.25f + R.nextFloat() * 0.5f)));
        TextView food = new TextView(o.ctx);
        food.setText(emoji);
        food.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 26);
        WindowManager.LayoutParams fl = o.params(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
        fl.x = Math.round(fx * o.dp);
        fl.y = Math.round(-40 * o.dp);
        if (!o.add(food, fl)) return;
        float to = (f.y + H - 26) * o.dp;
        android.animation.ValueAnimator drop = android.animation.ValueAnimator.ofFloat(fl.y, to).setDuration(700);
        drop.setInterpolator(new PathInterpolator(.4f, 0f, .9f, .6f));
        drop.addUpdateListener(a -> {
            fl.y = Math.round((float) a.getAnimatedValue());
            if (food.isAttachedToWindow()) try {
                o.wm.updateViewLayout(food, fl);
            } catch (RuntimeException ignored) {}
        });
        drop.start();
        o.h.postDelayed(() -> burst("star", 8, 0.35f, 7, fx + 12, f.y + H - 12), 650);
        say("!!!", 800);
        voice("meow");
        walkTo(fx - W / 2, 190);
        // Eat on arriving (when the walk stops), unless it was picked up on the way.
        Runnable[] eat = new Runnable[1];
        eat[0] = () -> {
            if (busy()) return;
            idle("eat", 2.4f);
            say("nom nom " + emoji, 2200);
            voice("munch");
            o.h.postDelayed(() -> o.remove(food), 2400);
            later(2400, () -> {
                idle("happy", 1.5f);
                burst("heart", 14, 0.6f, 12, x + W / 2, y + 10);
                voice("purr");
            });
        };
        onStop = eat[0];
        o.h.postDelayed(() -> {   // never got there
            if (onStop == eat[0]) onStop = null;
            o.remove(food);
        }, 12000);
    }

    private void chase(long ms) {
        if (busy()) return;
        say("gonna get it!", 1200);
        voice("trill");
        setState("chase");
        cls = "chase walk";
        css();
        until = now() + ms;
        o.laser(this, ms);
        o.wake();
    }

    private void yarn() {
        if (yarn != null) o.remove(yarn);
        yarn = new TextView(o.ctx);
        yarn.setText("🧶");
        yarn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 24);
        WindowManager.LayoutParams yl = o.params(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
        yarn.setTag(yl);
        if (!o.add(yarn, yl)) {
            yarn = null;
            return;
        }
        yx = o.f.sw / 2;
        yvx = (R.nextBoolean() ? -1 : 1) * 320;
        yrot = 0;
        y0 = yLast = now();
        setState("chase");
        cls = "chase walk";
        css();
        until = y0 + 9000;
        voice("trill");
        o.wake();
    }

    private void rollYarn(long t) {
        ShimejiOverlay.Floor f = o.f;
        float dt = Math.min(0.05f, (t - yLast) / 1000f);
        yLast = t;
        yx += yvx * dt;
        yvx *= 0.995f;
        yrot += yvx * dt * 2;
        if (yx < f.left + 10 || yx > f.right + W - 30) {
            yvx = -yvx * 0.9f;
            yx = Math.max(f.left + 10, Math.min(f.right + W - 30, yx));
        }
        if (Math.abs(x + W / 2 - yx) < 26) {
            yvx = (yx > x + W / 2 ? 1 : -1) * (240 + R.nextFloat() * 200);
            burst("heart", 3, 0.3f, 7, yx, f.y + H - 10);
            if (R.nextFloat() < 0.3f) voice("mew");
        }
        chaseX = yx;
        WindowManager.LayoutParams yl = (WindowManager.LayoutParams) yarn.getTag();
        yl.x = Math.round(yx * o.dp);
        yl.y = Math.round((f.y + H - 30) * o.dp);
        yarn.setRotation(yrot);
        try {
            o.wm.updateViewLayout(yarn, yl);
        } catch (RuntimeException ignored) {}
        if (t - y0 >= 9000) {
            o.remove(yarn);
            yarn = null;
            say("that was fun!", 1500);
        }
    }

    private static String pick(String[] a) {
        return a[R.nextInt(a.length)];
    }
}
