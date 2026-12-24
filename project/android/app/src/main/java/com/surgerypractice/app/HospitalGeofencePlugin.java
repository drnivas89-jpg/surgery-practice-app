package com.surgerypractice.app;

import android.Manifest;
import android.content.Context;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;

import org.json.JSONArray;
import org.json.JSONException;

/**
 * Automatic hospital entry / exit times (Android geofencing).
 * The web app hands over each hospital's location; Android tells us when the
 * phone enters or leaves, even with the app closed (GeofenceReceiver). Only
 * the times are kept, on the phone, until the app saves them (takeEvents).
 */
@CapacitorPlugin(
    name = "HospitalGeofence",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }),
    }
)
public class HospitalGeofencePlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("enabled", GeofenceStore.isEnabled(c));
        r.put("foreground", GeofenceStore.hasForeground(c));
        r.put("background", GeofenceStore.hasBackground(c));
        r.put("count", GeofenceStore.hospitalCount(c));
        r.put("playServices", GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(c) == ConnectionResult.SUCCESS);
        call.resolve(r);
    }

    private void resolveGranted(PluginCall call, boolean granted) {
        JSObject r = new JSObject();
        r.put("granted", granted);
        call.resolve(r);
    }

    @PluginMethod
    public void requestForeground(PluginCall call) {
        if (GeofenceStore.hasForeground(getContext())) { resolveGranted(call, true); return; }
        requestPermissionForAlias("location", call, "foregroundResult");
    }

    @PermissionCallback
    private void foregroundResult(PluginCall call) {
        resolveGranted(call, GeofenceStore.hasForeground(getContext()));
    }

    /** Android 10: a dialog. Android 11+: opens the app's Location page, where the doctor picks "Allow all the time". */
    @PluginMethod
    public void requestBackground(PluginCall call) {
        Context c = getContext();
        if (GeofenceStore.hasBackground(c)) { resolveGranted(call, true); return; }
        if (!GeofenceStore.hasForeground(c) || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) { resolveGranted(call, false); return; }
        requestPermissionForAlias("background", call, "backgroundResult");
    }

    @PermissionCallback
    private void backgroundResult(PluginCall call) {
        resolveGranted(call, GeofenceStore.hasBackground(getContext()));
    }

    @PluginMethod
    public void setHospitals(PluginCall call) {
        JSArray list = call.getArray("hospitals", new JSArray());
        String json;
        try { json = new JSONArray(list.toString()).toString(); } catch (JSONException e) { call.reject("Bad hospital list"); return; }
        Context c = getContext();
        boolean wasEnabled = GeofenceStore.isEnabled(c);
        boolean same = wasEnabled && GeofenceStore.alreadyRegistered(c, json);
        GeofenceStore.saveHospitals(c, json);
        GeofenceStore.register(c, !same, (n, err) -> {
            if (err != null) { call.reject(err); return; }
            JSObject r = new JSObject();
            r.put("registered", n);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void disable(PluginCall call) {
        GeofenceStore.disable(getContext(), (n, err) -> call.resolve());
    }

    @PluginMethod
    public void takeEvents(PluginCall call) {
        JSONArray events = GeofenceStore.takeEvents(getContext());
        JSObject r = new JSObject();
        try {
            r.put("events", new JSArray(events.toString()));
        } catch (JSONException e) {
            r.put("events", new JSArray());
        }
        call.resolve(r);
    }
}
