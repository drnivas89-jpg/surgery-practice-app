package com.surgerypractice.app;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Hospital entry / exit: the hospitals to watch and the enter / exit times the
 * phone noted, kept on the phone until the app saves them. Only times are kept.
 */
final class GeofenceStore {
    private static final String PREFS = "hospital_geofence";
    private static final String KEY_HOSPITALS = "hospitals";
    private static final String KEY_REGISTERED = "registered";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_EVENTS = "events";
    private static final int MAX_EVENTS = 1000;

    interface Done { void done(int registered, String error); }

    private GeofenceStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean hasForeground(Context c) {
        return ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean hasBackground(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return hasForeground(c);
        return hasForeground(c)
            && ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean isEnabled(Context c) { return prefs(c).getBoolean(KEY_ENABLED, false); }

    static JSONArray hospitals(Context c) {
        try { return new JSONArray(prefs(c).getString(KEY_HOSPITALS, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    static int hospitalCount(Context c) { return hospitals(c).length(); }

    static String nameOf(Context c, String id) {
        JSONArray list = hospitals(c);
        for (int i = 0; i < list.length(); i++) {
            JSONObject h = list.optJSONObject(i);
            if (h != null && id.equals(h.optString("id"))) return h.optString("name", "Hospital");
        }
        return "Hospital";
    }

    static void saveHospitals(Context c, String json) {
        prefs(c).edit().putString(KEY_HOSPITALS, json).putBoolean(KEY_ENABLED, true).apply();
    }

    static synchronized void addEvent(Context c, String hospitalId, String type, long time) {
        JSONArray events;
        try { events = new JSONArray(prefs(c).getString(KEY_EVENTS, "[]")); } catch (JSONException e) { events = new JSONArray(); }
        try {
            JSONObject o = new JSONObject();
            o.put("hospitalId", hospitalId);
            o.put("type", type);
            o.put("time", time);
            events.put(o);
        } catch (JSONException ignored) { return; }
        JSONArray kept = events;
        if (events.length() > MAX_EVENTS) {
            kept = new JSONArray();
            for (int i = events.length() - MAX_EVENTS; i < events.length(); i++) kept.put(events.opt(i));
        }
        prefs(c).edit().putString(KEY_EVENTS, kept.toString()).apply();
    }

    static synchronized JSONArray takeEvents(Context c) {
        JSONArray events;
        try { events = new JSONArray(prefs(c).getString(KEY_EVENTS, "[]")); } catch (JSONException e) { events = new JSONArray(); }
        prefs(c).edit().putString(KEY_EVENTS, "[]").apply();
        return events;
    }

    private static PendingIntent pendingIntent(Context c) {
        Intent intent = new Intent(c.getApplicationContext(), GeofenceReceiver.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        // Geofencing fills in the event, so the intent must be mutable on Android 12+.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getBroadcast(c.getApplicationContext(), 0, intent, flags);
    }

    /**
     * Register the saved hospitals with Android. announceIfInside: report an
     * entry straight away if the phone is already inside (first time on, a
     * changed hospital list, after a restart); otherwise stay quiet so
     * re-registering while at a hospital does not start a new stay.
     */
    static void register(Context c, boolean announceIfInside, Done done) {
        GeofencingClient client = LocationServices.getGeofencingClient(c.getApplicationContext());
        PendingIntent pi = pendingIntent(c);
        JSONArray list = hospitals(c);
        List<Geofence> fences = new ArrayList<>();
        for (int i = 0; i < list.length() && fences.size() < 90; i++) {
            JSONObject h = list.optJSONObject(i);
            if (h == null || !h.has("lat") || !h.has("lng")) continue;
            fences.add(new Geofence.Builder()
                .setRequestId(h.optString("id"))
                .setCircularRegion(h.optDouble("lat"), h.optDouble("lng"), (float) Math.max(100, h.optDouble("radius", 200)))
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER | Geofence.GEOFENCE_TRANSITION_EXIT)
                .setNotificationResponsiveness(60000)
                .build());
        }
        final int count = fences.size();
        client.removeGeofences(pi).addOnCompleteListener(removed -> {
            if (count == 0 || !isEnabled(c)) {
                prefs(c).edit().putString(KEY_REGISTERED, "").apply();
                done.done(0, null);
                return;
            }
            if (!hasBackground(c)) { done.done(0, "Location \"Allow all the time\" is off."); return; }
            GeofencingRequest request = new GeofencingRequest.Builder()
                .setInitialTrigger(announceIfInside ? GeofencingRequest.INITIAL_TRIGGER_ENTER : 0)
                .addGeofences(fences)
                .build();
            try {
                client.addGeofences(request, pi)
                    .addOnSuccessListener(v -> {
                        prefs(c).edit().putString(KEY_REGISTERED, list.toString()).apply();
                        done.done(count, null);
                    })
                    .addOnFailureListener(e -> done.done(0, e.getMessage() == null ? "Could not watch hospitals (is Location on?)." : e.getMessage()));
            } catch (SecurityException e) {
                done.done(0, "Location permission is off.");
            }
        });
    }

    /** True when this list is already registered (so only a quiet refresh is needed). */
    static boolean alreadyRegistered(Context c, String json) {
        return json.equals(prefs(c).getString(KEY_REGISTERED, ""));
    }

    static void disable(Context c, Done done) {
        prefs(c).edit().putBoolean(KEY_ENABLED, false).putString(KEY_REGISTERED, "").apply();
        LocationServices.getGeofencingClient(c.getApplicationContext()).removeGeofences(pendingIntent(c))
            .addOnCompleteListener(t -> done.done(0, null));
    }
}
