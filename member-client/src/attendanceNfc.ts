import { Capacitor, registerPlugin } from "@capacitor/core";
import { attendanceAppLink } from "../../shared/attendance-app-link";

const native = registerPlugin<{
  status(): Promise<{ supported: boolean; enabled: boolean }>;
  scan(): Promise<{ url: string }>;
  cancel(): Promise<void>;
  openSettings(): Promise<void>;
}>("AttendanceNfc");
type NdefRecord = { recordType: string; data: DataView };
type NdefReader = EventTarget & {
  scan(options: { signal: AbortSignal }): Promise<void>;
};
type NfcWindow = Window & { NDEFReader?: new () => NdefReader };

export function scannedAttendanceKey(url: string) {
  const allowed = [
    location.origin,
    import.meta.env.VITE_APP_ORIGIN,
    import.meta.env.VITE_API_ORIGIN,
  ].filter(Boolean);
  const result = attendanceAppLink(url, allowed);
  if (!result)
    throw new Error(
      "This is not the club attendance tag. Scan the gym tag or use manual attendance."
    );
  return result.key;
}
export async function nfcStatus() {
  if (Capacitor.isNativePlatform()) return native.status();
  return { supported: "NDEFReader" in window, enabled: "NDEFReader" in window };
}
export async function openNfcSettings() {
  if (Capacitor.isNativePlatform()) await native.openSettings();
}

export async function scanAttendanceTag(signal: AbortSignal): Promise<string> {
  if (signal.aborted) throw new DOMException("Scan cancelled.", "AbortError");
  if (Capacitor.isNativePlatform()) {
    const cancel = () => {
      void native.cancel().catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const result = await native.scan();
      if (signal.aborted)
        throw new DOMException("Scan cancelled.", "AbortError");
      return scannedAttendanceKey(result.url);
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }
  const Reader = (window as NfcWindow).NDEFReader;
  if (!Reader)
    throw new Error(
      "NFC scanning is unavailable in this browser. Use Chrome on an NFC-enabled Android phone, tap the gym tag directly, or use manual attendance."
    );
  const reader = new Reader();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      reader.removeEventListener("reading", reading);
      reader.removeEventListener("readingerror", readError);
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Scan cancelled.", "AbortError"));
    };
    const readError = () => {
      cleanup();
      reject(
        new Error(
          "Could not read that tag. Hold your phone closer and try again."
        )
      );
    };
    const reading = (event: Event) => {
      try {
        const records = (
          event as Event & { message: { records: NdefRecord[] } }
        ).message.records;
        const record = records.find(r => r.recordType === "url");
        if (!record)
          throw new Error(
            "This tag has no club attendance link. Try the gym tag again."
          );
        const key = scannedAttendanceKey(new TextDecoder().decode(record.data));
        cleanup();
        resolve(key);
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    signal.addEventListener("abort", abort, { once: true });
    reader.addEventListener("reading", reading);
    reader.addEventListener("readingerror", readError);
    void reader.scan({ signal }).catch(error => {
      cleanup();
      reject(error);
    });
  });
}
