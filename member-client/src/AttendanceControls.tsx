import { useEffect, useRef, useState } from "react";
import { CalendarCheck, ScanLine, WifiOff, RefreshCw } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { api, setCsrf } from "./api.ts";
import { Card, Button, PageLink } from "./components.tsx";
import {
  attendanceView,
  loadAttendance,
  recordAttendance,
  syncAttendance,
  retainAttendanceForReview,
  type AttendanceCache,
} from "./attendanceOffline.ts";
import {
  nfcStatus,
  openNfcSettings,
  scanAttendanceTag,
} from "./attendanceNfc.ts";
import { istTime, dateLabel } from "../shared/gymflow/club-helpers.ts";
import {
  attendedOnDay,
  automaticCheckoutAt,
} from "../../shared/automatic-checkout";

export default function AttendanceControls({
  tagKey,
  refresh,
  notify,
  offline = false,
}: {
  tagKey?: string;
  refresh: () => Promise<void>;
  notify: (text: string) => void;
  offline?: boolean;
}) {
  const [cache, setCache] = useState<AttendanceCache | null>(null),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState({ supported: false, enabled: false });
  const scan = useRef<AbortController | null>(null);
  const sync = async () => {
    await syncAttendance(api, setCsrf);
    await refresh();
  };
  useEffect(() => {
    const update = () => {
      void loadAttendance()
        .then(setCache)
        .catch(e => setError(e.message));
    };
    update();
    const timer = setInterval(update, 10000);
    addEventListener("mullaji-attendance-changed", update);
    void nfcStatus()
      .then(setStatus)
      .catch(() => {});
    return () => {
      removeEventListener("mullaji-attendance-changed", update);
      clearInterval(timer);
      scan.current?.abort();
    };
  }, []);
  const visits = cache ? attendanceView(cache) : [];
  const open = visits.find(v => !v.checkOut),
    action = open ? "Check Out" : "Check In";
  const completedToday = !open && attendedOnDay(visits);
  async function confirm() {
    if (busy) return;
    if (open && Date.now() < Date.parse(automaticCheckoutAt(open.checkIn))) {
      const elapsed = Math.max(
        0,
        Math.floor((Date.now() - Date.parse(open.checkIn)) / 60000)
      );
      if (
        !window.confirm(
          `You checked in ${elapsed} minute${elapsed === 1 ? "" : "s"} ago. You have just started your session. Check out now? You cannot check in again today. Otherwise, checkout is automatic after 90 minutes.`
        )
      )
        return;
    }
    setBusy(true);
    setError("");
    try {
      await recordAttendance(
        tagKey ? "NFC" : "MANUAL",
        tagKey,
        open ? "check-out" : "check-in"
      );
      notify("Attendance saved on this phone. Uploading when connected.");
      try {
        if (navigator.onLine) await sync();
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status && status !== 401) setError((e as Error).message);
      }
      if (tagKey) location.hash = "#/attendance";
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function startScan() {
    setError("");
    setScanning(true);
    const controller = new AbortController();
    scan.current = controller;
    try {
      const key = await scanAttendanceTag(controller.signal);
      location.hash = "#/attendance-tap/" + key;
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      controller.abort();
      scan.current = null;
      setScanning(false);
    }
  }
  return (
    <>
      <Card className="attendance-actions">
        <div className="row">
          <CalendarCheck size={24} />
          <h2>{tagKey ? "Check In or Check Out" : "Check in your way"}</h2>
        </div>
        <p className="muted">
          {cache?.user.displayName || "Your account"} ·{" "}
          {open ? "Checked in at " + istTime(open.checkIn) : "No open visit"}
        </p>
        <p className="note">
          {open?.autoCheckoutAt
            ? `Automatic Check Out at ${istTime(open.autoCheckoutAt)} · 90 minutes after Check In. You can check out earlier.`
            : "New visits check out automatically after 90 minutes. Manual attendance works offline after signing in online once."}
        </p>
        {offline && (
          <p className="note" role="status">
            <WifiOff size={16} /> Offline attendance mode. Your entries stay on
            this device until uploaded.
          </p>
        )}
        <p className="muted">
          {tagKey
            ? "Scanning does not mark attendance. Confirm only when you arrive or leave."
            : "Use manual attendance or scan the gym’s NFC tag. Confirm when you arrive and again when you leave."}
        </p>
        <div className="actions">
          <Button
            disabled={
              busy ||
              !cache ||
              !cache.active ||
              scanning ||
              !!cache.queue.some(q => q.error) ||
              completedToday
            }
            onClick={() => void confirm()}
          >
            {busy
              ? "Saving…"
              : completedToday
                ? "Attendance completed today"
                : `Confirm ${tagKey ? "NFC" : "manual"} ${action}`}
          </Button>
          {tagKey && (
            <Button secondary disabled onClick={() => undefined}>
              {open
                ? "Check In · already checked in"
                : "Check Out · check in first"}
            </Button>
          )}
          {!tagKey && (
            <Button
              secondary
              disabled={busy || scanning}
              onClick={() => void startScan()}
            >
              <ScanLine size={18} />
              {scanning ? "Listening for tag…" : "Scan NFC tag"}
            </Button>
          )}
          {scanning && (
            <Button secondary onClick={() => scan.current?.abort()}>
              Cancel scan
            </Button>
          )}
        </div>
        {completedToday && (
          <p role="status" className="note">
            Your check-in and checkout are saved. Next check-in is available
            tomorrow (India time).
          </p>
        )}
        {!tagKey && !status.supported && (
          <p className="note">
            NFC scanning needs an NFC-enabled phone and a supported app/browser.
            Use the Android APK or Chrome on Android, tap the gym tag directly,
            or choose manual attendance.
          </p>
        )}
        {!tagKey &&
          status.supported &&
          !status.enabled &&
          Capacitor.isNativePlatform() && (
            <Button
              secondary
              onClick={() =>
                void openNfcSettings().catch(e => setError(e.message))
              }
            >
              Open NFC settings
            </Button>
          )}
        {scanning && (
          <p role="status">
            Hold the back of your phone against the gym tag. Keep this screen
            open.
          </p>
        )}
        {tagKey && (
          <PageLink to="attendance">Back without recording attendance</PageLink>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </Card>
      {cache && cache.queue.length > 0 && (
        <Card className="attendance-sync">
          <h2>
            {cache.queue.some(q => q.error)
              ? "Attendance needs attention"
              : "Waiting to upload"}
          </h2>
          <p className="muted">
            {cache.queue.length} saved{" "}
            {cache.queue.length === 1 ? "entry" : "entries"}. Upload happens
            automatically when connected with this account. Keep the app
            installed until everything uploads.
          </p>
          {cache.queue.map(q => (
            <div className="attendance-pending" key={q.event.id}>
              <strong>
                {q.event.action === "check-in" ? "Check In" : "Check Out"} ·{" "}
                {q.event.source === "NFC"
                  ? "NFC tag"
                  : q.event.source === "AUTO"
                    ? "Automatic · 90 minutes"
                    : "Manual"}
              </strong>
              <small>{new Date(q.event.recordedAt).toLocaleString()}</small>
              <span className="badge">
                {q.error ? "Needs review" : "Saved on this phone"}
              </span>
              {q.error && (
                <p className="error">
                  {q.error} Reference: {q.event.id}. Ask the front desk to
                  review this entry.
                </p>
              )}
            </div>
          ))}
          <Button
            secondary
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError("");
              void sync()
                .catch(e => setError(e.message))
                .finally(() => setBusy(false));
            }}
          >
            <RefreshCw size={16} />
            Upload saved attendance
          </Button>
          {cache.queue.some(q => q.error) && (
            <Button
              secondary
              disabled={busy}
              onClick={() => {
                if (
                  !window.confirm(
                    "Keep these entries in a local review archive and refresh confirmed club attendance? These conflicting entries will not be uploaded or counted. The front desk can review their reference numbers."
                  )
                )
                  return;
                setError("");
                setBusy(true);
                void retainAttendanceForReview(api)
                  .then(refresh)
                  .catch(e => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              Keep for desk review & refresh
            </Button>
          )}
        </Card>
      )}
      {!!cache?.reviewArchive?.length && (
        <Card>
          <details>
            <summary>
              Entries kept for desk review ({cache.reviewArchive.length})
            </summary>
            {cache.reviewArchive.map(q => (
              <div className="attendance-pending" key={q.event.id}>
                <strong>
                  {q.event.action} ·{" "}
                  {new Date(q.event.recordedAt).toLocaleString()}
                </strong>
                <p>{q.error}</p>
                <small>Not uploaded. Reference: {q.event.id}</small>
              </div>
            ))}
          </details>
        </Card>
      )}
      {!tagKey && (
        <Card>
          <h2>Your visits</h2>
          {visits.length ? (
            visits.map((v, n) => (
              <div className="measurement-row" key={`${v.id}-${n}`}>
                <span>
                  <strong>{dateLabel(v.checkIn.slice(0, 10))}</strong>
                  <small>
                    {v.source === "PENDING"
                      ? "Pending upload"
                      : v.source === "MANUAL"
                        ? "Manual"
                        : v.source === "NFC"
                          ? "NFC tag"
                          : "Club record"}
                  </small>
                </span>
                <span>In {istTime(v.checkIn)}</span>
                <span>
                  {v.checkOut ? "Out " + istTime(v.checkOut) : "Checked in"}
                  {v.automaticCheckout && <small>Automatic · 90 minutes</small>}
                </span>
              </div>
            ))
          ) : (
            <p className="muted">No visits recorded yet.</p>
          )}
        </Card>
      )}
    </>
  );
}
