package com.surgerypractice.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Android forgets hospital areas after a restart or app update; set them again. */
public class GeofenceBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        if (!GeofenceStore.isEnabled(context)) return;
        final PendingResult result = goAsync();
        GeofenceStore.register(context, true, (n, err) -> result.finish());
    }
}
