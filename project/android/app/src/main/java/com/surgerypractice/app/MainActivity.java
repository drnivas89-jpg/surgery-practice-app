package com.surgerypractice.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClinicalPhotosPlugin.class);
        registerPlugin(HospitalGeofencePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
