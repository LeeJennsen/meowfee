package com.meowfee.app;

import android.Manifest;
import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import android.webkit.CookieManager;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;

import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.getcapacitor.CapConfig;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/**
 * Meowfee's notifications in the Android app, sent by the server over Firebase Cloud Messaging
 * (services/push.py). Every message is data-only, with the same fields as a Web Push payload
 * (title, body, tag, url, and call / ended / alarm / medicine), so this service draws them all,
 * whether the app is open, in the background or closed:
 *
 *   · messages and reminders: high-importance, shown on the lock screen (the server already
 *     hides the text when "Show message text" is off)
 *   · an incoming call: CATEGORY_CALL with a full-screen intent, so it rings over the lock screen
 *     like a phone call, with Answer / Decline; "ended" turns it into a missed call
 *   · alarms and medicines: normally the app has already scheduled them on the phone itself
 *     (local notifications, life/alarms.js and life/health.js); the server's copy is only shown
 *     when that one isn't already on screen
 *
 * Replaces the push-notifications plugin's own service (removed in AndroidManifest.xml) and hands
 * every token and message on to it, so the web code still hears about them.
 */
public class MeowfeeFirebaseService extends FirebaseMessagingService {
    private static final String TAG = "MeowfeePush";

    static final String CH_MESSAGES = "messages";
    static final String CH_CALLS = "calls";
    static final String CH_ALARMS = "alarms";
    static final String CH_REMINDERS = "reminders";
    static final String EXTRA_CALL = "meowfee_call";

    // Local notification ids, as life/alarms.js and life/health.js (app/reminders.js) make them
    static final int ALARM_BASE = 100_000_000, ALARM_SPAN = 16;
    static final int MED_BASE = 200_000_000, MED_SPAN = 64;
    private static final int CALL_ID = 1;

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        PushNotificationsPlugin.onNewToken(token);   // the web code sends it to POST /api/push/fcm
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        super.onMessageReceived(message);
        PushNotificationsPlugin.sendRemoteMessage(message);   // pushNotificationReceived, for the web code
        Map<String, String> d = message.getData();
        if (d.isEmpty()) return;
        try {
            show(this, d);
        } catch (RuntimeException e) {
            Log.w(TAG, "couldn't show a notification", e);
        }
    }

    static void show(Context ctx, Map<String, String> d) {
        channels(ctx);
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (!nm.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ActivityCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        String title = or(d.get("title"), "Meowfee");
        String body = or(d.get("body"), "");
        String url = or(d.get("url"), "/#/chat");
        String tag = or(d.get("tag"), "meowfee");

        if (truthy(d.get("ended"))) {   // the caller gave up: the ringing becomes a missed call
            nm.cancel("call", CALL_ID);
            post(nm, "call-missed", CALL_ID, base(ctx, CH_MESSAGES, title, body, open(ctx, url, 1, false))
                .setCategory(NotificationCompat.CATEGORY_MISSED_CALL).build());
            return;
        }
        boolean medicine = d.containsKey("medicine");
        // Open on screen: the app shows messages, calls and alarms itself (medicines stay, like on the web)
        if (!medicine && inForeground()) return;

        if (truthy(d.get("call"))) {
            call(ctx, nm, title, body, url, d);
            return;
        }
        if (d.containsKey("alarm") || tag.startsWith("alarm-pre-")) {
            int id = idFrom(tag.startsWith("alarm-pre-") ? tag.substring(10) : d.get("alarm"));
            if (id < 0 || showing(ctx, ALARM_BASE + id * ALARM_SPAN, ALARM_SPAN)) return;
            boolean pre = tag.startsWith("alarm-pre-");
            post(nm, null, ALARM_BASE + id * ALARM_SPAN + (pre ? 1 : 0),
                base(ctx, pre ? CH_REMINDERS : CH_ALARMS, title, body, open(ctx, url, 2, false))
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setOngoing(!pre)
                    .build());
            return;
        }
        if (medicine) {
            int id = idFrom(d.get("medicine"));
            if (id < 0 || showing(ctx, MED_BASE + id * MED_SPAN, MED_SPAN)) return;
            post(nm, tag, 0, base(ctx, CH_REMINDERS, title, body, open(ctx, url, 3, false))
                .setCategory(NotificationCompat.CATEGORY_REMINDER).build());
            return;
        }
        // A message (or any other notice)
        post(nm, tag, 0, base(ctx, CH_MESSAGES, title, body, open(ctx, url, 4, false))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE).build());
    }

    /** Ring over the lock screen: full-screen intent, ringtone channel, Answer / Decline. */
    private static void call(Context ctx, NotificationManagerCompat nm, String title, String body, String url, Map<String, String> d) {
        PendingIntent answer = open(ctx, url, 10, true);
        Intent no = new Intent(ctx, Decline.class);
        PendingIntent decline = PendingIntent.getBroadcast(ctx, 11, no, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String who = or(d.get("caller"), title.replaceFirst("^\\S+\\s+", "").replaceFirst("\\s+is calling$", ""));
        NotificationCompat.Builder b = base(ctx, CH_CALLS, title, body, answer)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setFullScreenIntent(answer, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(45_000);   // the server's CALL_PUSH_TTL: nobody is calling any more
        try {
            b.setStyle(NotificationCompat.CallStyle.forIncomingCall(new Person.Builder().setName(who).build(), decline, answer));
            post(nm, "call", CALL_ID, b.build());
        } catch (IllegalArgumentException e) {   // CallStyle refused on this phone: plain buttons
            b.setStyle(null).addAction(0, "Decline", decline).addAction(0, "Answer", answer);
            post(nm, "call", CALL_ID, b.build());
        }
    }

    private static NotificationCompat.Builder base(Context ctx, String channel, String title, String body, PendingIntent tap) {
        return new NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_meowfee)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)   // on the lock screen
            .setContentIntent(tap)
            .setAutoCancel(true);
    }

    /** Opens the app on a Meowfee page (#/chat/partner…): appUrlOpen in app/native.js. */
    private static PendingIntent open(Context ctx, String url, int code, boolean call) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(backend(ctx) + (url.startsWith("/") ? url : "/" + url)), ctx, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (call) i.putExtra(EXTRA_CALL, true);   // MainActivity shows itself over the lock screen
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void post(NotificationManagerCompat nm, String tag, int id, android.app.Notification n) {
        try {
            nm.notify(tag, id, n);
        } catch (SecurityException e) {   // POST_NOTIFICATIONS not granted (Android 13+)
            Log.w(TAG, "notifications not allowed", e);
        }
    }

    /** The phone handles this alarm / medicine itself: one of its local notifications (ids
     * from..from+span) is on screen, or still scheduled (the local-notifications plugin keeps each
     * one in its "NOTIFICATION_STORE" until it is cancelled or answered). */
    private static boolean showing(Context ctx, int from, int span) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) {
            for (StatusBarNotification s : nm.getActiveNotifications()) {
                if (s.getTag() == null && s.getId() >= from && s.getId() < from + span) return true;
            }
        }
        for (String key : ctx.getSharedPreferences("NOTIFICATION_STORE", Context.MODE_PRIVATE).getAll().keySet()) {
            int id = idFrom(key);
            if (id >= from && id < from + span) return true;
        }
        return false;
    }

    private static boolean inForeground() {
        ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(info);
        return info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }

    /** The app's notification channels (the local alarm / medicine notifications use them too). */
    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CH_ALARMS) != null) return;

        NotificationChannel messages = new NotificationChannel(CH_MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH);
        messages.setDescription("New messages and other news from Meowfee");
        messages.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        messages.enableVibration(true);

        NotificationChannel calls = new NotificationChannel(CH_CALLS, "Calls", NotificationManager.IMPORTANCE_HIGH);
        calls.setDescription("Incoming voice and video calls");
        calls.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        calls.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        calls.enableVibration(true);
        calls.setVibrationPattern(new long[] {0, 600, 300, 600, 300, 600, 300, 600});

        NotificationChannel alarms = new NotificationChannel(CH_ALARMS, "Alarms", NotificationManager.IMPORTANCE_HIGH);
        alarms.setDescription("Your alarms, when Meowfee isn't open");
        alarms.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        alarms.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        alarms.enableVibration(true);
        alarms.setVibrationPattern(new long[] {0, 800, 400, 800, 400, 800, 400, 800});
        alarms.setBypassDnd(true);

        NotificationChannel reminders = new NotificationChannel(CH_REMINDERS, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        reminders.setDescription("Medicines and alarm heads-ups");
        reminders.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        reminders.enableVibration(true);
        reminders.setVibrationPattern(new long[] {0, 300, 150, 300, 150, 300});

        nm.createNotificationChannel(messages);
        nm.createNotificationChannel(calls);
        nm.createNotificationChannel(alarms);
        nm.createNotificationChannel(reminders);
    }

    /** meowfee's server: plugins.Meowfee.backend in capacitor.config.json. */
    static String backend(Context ctx) {
        try {
            return CapConfig.loadDefault(ctx).getPluginConfiguration("Meowfee")
                .getString("backend", "https://app.meowfee.com").replaceAll("/+$", "");
        } catch (RuntimeException e) {
            return "https://app.meowfee.com";
        }
    }

    private static String or(String s, String fallback) {
        return s == null || s.isEmpty() ? fallback : s;
    }

    private static boolean truthy(String s) {
        return s != null && !s.isEmpty() && !"false".equals(s) && !"0".equals(s) && !"null".equals(s);
    }

    private static int idFrom(String s) {
        try {
            return s == null ? -1 : Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    /** Decline from the ringing notification: tells the caller (POST /api/calls/decline), app stays closed. */
    public static class Decline extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            NotificationManagerCompat.from(ctx).cancel("call", CALL_ID);
            PendingResult done = goAsync();
            new Thread(() -> {
                HttpURLConnection c = null;
                try {
                    String url = backend(ctx) + "/api/calls/decline";
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestMethod("POST");
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    c.setDoOutput(true);
                    c.setRequestProperty("x-meowfee", "1");
                    c.setRequestProperty("Content-Type", "application/json");
                    String cookie = CookieManager.getInstance().getCookie(url);   // the app's sign-in
                    if (cookie != null) c.setRequestProperty("Cookie", cookie);
                    try (OutputStream out = c.getOutputStream()) {
                        out.write("{}".getBytes());
                    }
                    c.getResponseCode();
                } catch (Exception e) {
                    Log.w(TAG, "decline failed", e);
                } finally {
                    if (c != null) c.disconnect();
                    done.finish();
                }
            }).start();
        }
    }
}
