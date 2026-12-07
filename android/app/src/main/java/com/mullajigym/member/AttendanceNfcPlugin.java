package com.mullajigym.member;

import android.content.Intent;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AttendanceNfc")
public class AttendanceNfcPlugin extends Plugin implements NfcAdapter.ReaderCallback {
    private volatile PluginCall scanning;
    private NfcAdapter adapter() { return NfcAdapter.getDefaultAdapter(getContext()); }

    @PluginMethod public void status(PluginCall call) {
        NfcAdapter nfc = adapter();
        JSObject result = new JSObject();
        result.put("supported", nfc != null);
        result.put("enabled", nfc != null && nfc.isEnabled());
        call.resolve(result);
    }
    @PluginMethod public void openSettings(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_NFC_SETTINGS));
        call.resolve();
    }
    @PluginMethod public void scan(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            NfcAdapter nfc = adapter();
            if (nfc == null) { call.reject("This phone has no NFC reader. Use manual attendance."); return; }
            if (!nfc.isEnabled()) { call.reject("Turn on NFC in your phone settings, then scan again."); return; }
            if (scanning != null) { call.reject("An NFC scan is already running."); return; }
            scanning = call;
            try {
                nfc.enableReaderMode(getActivity(), this, NfcAdapter.FLAG_READER_NFC_A |
                    NfcAdapter.FLAG_READER_NFC_B | NfcAdapter.FLAG_READER_NFC_F |
                    NfcAdapter.FLAG_READER_NFC_V, null);
            } catch (RuntimeException e) { finish(null, "NFC could not start. Reopen the app and try again."); }
        });
    }
    @PluginMethod public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> { finish(null, "NFC scan cancelled."); call.resolve(); });
    }
    private void finish(String url, String error) {
        NfcAdapter nfc = adapter();
        if (nfc != null) try { nfc.disableReaderMode(getActivity()); } catch (RuntimeException ignored) { }
        PluginCall call = scanning;
        scanning = null;
        if (call == null) return;
        if (url == null) call.reject(error);
        else { JSObject result = new JSObject(); result.put("url", url); call.resolve(result); }
    }
    @Override public void onTagDiscovered(Tag tag) {
        final PluginCall active = scanning;
        String found = null;
        try {
            Ndef ndef = Ndef.get(tag);
            if (ndef != null) {
                try {
                    ndef.connect();
                    NdefMessage message = ndef.getNdefMessage();
                    if (message != null) for (NdefRecord record : message.getRecords()) {
                        Uri uri = record.toUri();
                        if (uri != null && AttendanceLinks.isAttendanceUrl(uri.toString())) { found = uri.toString(); break; }
                    }
                } finally { ndef.close(); }
            }
        } catch (Exception e) { /* A moved or incompatible tag is a recoverable scan failure. */ }
        final String url = found;
        getActivity().runOnUiThread(() -> { if(scanning == active) finish(url, "This is not the club attendance tag. Scan the gym tag again or use manual attendance."); });
    }
    @Override protected void handleOnPause() { finish(null, "NFC scan paused. Tap Scan NFC tag to try again."); }
    @Override protected void handleOnDestroy() { finish(null, "NFC scan stopped."); }
}
