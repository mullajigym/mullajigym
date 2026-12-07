package com.mullajigym.member;

import android.content.Intent;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private Intent attendanceIntent(Intent intent) {
        if (intent == null || !NfcAdapter.ACTION_NDEF_DISCOVERED.equals(intent.getAction())) return intent;
        Uri uri = intent.getData();
        if (uri != null && AttendanceLinks.isAttendanceUrl(uri.toString())) {
            // App plugin accepts VIEW; older Android NFC URI dispatch uses NDEF_DISCOVERED.
            return new Intent(intent).setAction(Intent.ACTION_VIEW);
        }
        return intent;
    }
    @Override public void onCreate(Bundle savedInstanceState) {
        setIntent(attendanceIntent(getIntent()));
        registerPlugin(AttendanceNfcPlugin.class);
        super.onCreate(savedInstanceState);
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(attendanceIntent(intent));
    }
}
