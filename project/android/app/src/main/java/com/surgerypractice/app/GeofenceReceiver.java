package com.surgerypractice.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;

import java.text.DateFormat;
import java.util.Date;
import java.util.List;

/** Android calls this when the phone enters or leaves a hospital area, even with the app closed. */
public class GeofenceReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "entry_log";
    private static final int NOTIFICATION_ID = 7401;

    @Override
    public void onReceive(Context context, Intent intent) {
        GeofencingEvent event = GeofencingEvent.fromIntent(intent);
        if (event == null || event.hasError()) return;
        int transition = event.getGeofenceTransition();
        String type;
        if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) type = "enter";
        else if (transition == Geofence.GEOFENCE_TRANSITION_EXIT) type = "exit";
        else return;
        List<Geofence> fences = event.getTriggeringGeofences();
        if (fences == null) return;
        long now = System.currentTimeMillis();
        for (Geofence g : fences) {
            GeofenceStore.addEvent(context, g.getRequestId(), type, now);
            notifyQuietly(context, GeofenceStore.nameOf(context, g.getRequestId()), type, now);
        }
    }

    private static void notifyQuietly(Context c, String hospital, String type, long time) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Hospital entry / exit", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("A quiet note when arrival or leaving time is recorded");
                nm.createNotificationChannel(ch);
            }
        }
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent tap = open == null ? null
            : PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String at = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(time));
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(("enter".equals(type) ? "Arrived at " : "Left ") + hospital + " · " + at)
            .setContentText("Time noted. It is saved when you next open the app.")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setAutoCancel(true);
        if (tap != null) b.setContentIntent(tap);
        try {
            NotificationManagerCompat.from(c).notify(NOTIFICATION_ID, b.build());
        } catch (SecurityException ignored) {
            // Notifications not allowed — the time is still recorded.
        }
    }
}
