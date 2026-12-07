import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Dumbbell, LogIn, LogOut, Radio } from "lucide-react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { dateLabel, istDay, istTime } from "@shared/gym";
import {
  attendanceDuration,
  nfcActionLabel,
  parseNfcPath,
  type NfcAction,
} from "@shared/nfc-link";
import { useGymAccount } from "./Auth";
import { ErrorBox, Loading, Modal } from "./common";
import "./nfc.css";

export function NfcAttendance() {
  const [path] = useLocation();
  const { account } = useGymAccount();
  return <NfcAttendanceFlow key={`${account.id}:${path}`} path={path} />;
}

function NfcAttendanceFlow({ path }: { path: string }) {
  const intent = parseNfcPath(path);
  const { account, logout } = useGymAccount();
  const utils = trpc.useUtils();
  const preparedFor = useRef("");
  const wantsPopup = useRef(true);
  const [popupOpen, setPopupOpen] = useState(false);
  const prepare = trpc.gym.nfc.prepare.useMutation({
    onSuccess: () => {
      if (wantsPopup.current) setPopupOpen(true);
    },
  });
  const confirm = trpc.gym.nfc.confirm.useMutation({
    onSuccess: async () => {
      setPopupOpen(false);
      await utils.gym.invalidate();
    },
  });
  const prepareMutation = prepare.mutate;
  useEffect(() => {
    const identity = `${account.id}:${path}`;
    if (
      intent &&
      account.role === "member" &&
      preparedFor.current !== identity
    ) {
      preparedFor.current = identity;
      prepareMutation(intent);
    }
  }, [account.id, account.role, path, intent?.key, prepareMutation]);

  const closePopup = useCallback(() => {
    if (!confirm.isPending) {
      wantsPopup.current = false;
      setPopupOpen(false);
    }
  }, [confirm.isPending]);
  const result = confirm.data;
  const details = prepare.data;
  const reviewAgain = () => {
    if (!intent || prepare.isPending || confirm.isPending) return;
    // Refresh only on explicit review; a failed confirmation never switches
    // the action or submits the new action automatically.
    confirm.reset();
    prepare.reset();
    wantsPopup.current = true;
    prepare.mutate(intent);
  };
  const choose = (action: NfcAction) => {
    if (
      !details?.token ||
      confirm.isPending ||
      confirm.isError ||
      prepare.isPending ||
      action !== details.validAction
    )
      return;
    confirm.mutate({ token: details.token, action });
  };
  const retired = /^\/attendance\/tap\/(check-in|check-out)\//.test(path);

  return (
    <main className="gx-login gx-nfc-page">
      <div className="gx-nfc-shell">
        <a className="gx-logo" href="/">
          <Dumbbell />
          <span>
            Evolix <span>GymFlow</span>
          </span>
        </a>
        <section
          className="gx-panel gx-nfc-card"
          aria-labelledby="gx-nfc-title"
        >
          <div className="gx-nfc-heading-icon" aria-hidden="true">
            <Radio size={27} />
          </div>
          <p className="gx-eyebrow">MEMBER ATTENDANCE · IST</p>
          <h1 id="gx-nfc-title">
            {result
              ? result.action === "check-in"
                ? "Checked in"
                : "Checked out"
              : "Attendance"}
          </h1>
          {!intent ? (
            <ErrorBox
              message={
                retired
                  ? "The separate Check In and Check Out links have been replaced. Use the single front-desk attendance tag or ask the front desk."
                  : "This attendance link is invalid. Use the front-desk attendance tag or ask the front desk."
              }
            />
          ) : account.role !== "member" ? (
            <ErrorBox message="Use your member account to confirm attendance. Administrator and front-desk accounts can use the existing check-in desk." />
          ) : (
            <>
              <p className="gx-nfc-identity">
                Signed in as <strong>{details?.name || account.name}</strong>
              </p>
              {result ? (
                <div
                  className="gx-nfc-success"
                  role="status"
                  aria-live="polite"
                >
                  <CheckCircle2 size={34} aria-hidden="true" />
                  <h2>
                    {result.action === "check-in"
                      ? "Your check-in is saved."
                      : "Your checkout is saved."}
                  </h2>
                  <dl className="gx-nfc-times">
                    <div>
                      <dt>Check-in · IST</dt>
                      <dd>
                        {dateLabel(istDay(result.start))} ·{" "}
                        {istTime(result.start)}
                      </dd>
                    </div>
                    {result.end && (
                      <div>
                        <dt>Checkout · IST</dt>
                        <dd>
                          {dateLabel(istDay(result.end))} ·{" "}
                          {istTime(result.end)}
                        </dd>
                      </div>
                    )}
                    {result.minutes !== null && (
                      <div>
                        <dt>Time at gym</dt>
                        <dd className="gx-nfc-duration">
                          {attendanceDuration(result.minutes)}
                        </dd>
                      </div>
                    )}
                  </dl>
                  <p>
                    {result.action === "check-in"
                      ? "Open the same front-desk attendance tag when you leave."
                      : "This completed visit is now in My Attendance."}
                  </p>
                  {result.repeated && (
                    <p>
                      This confirmation was already saved. No duplicate
                      attendance was created.
                    </p>
                  )}
                  <button
                    type="button"
                    className="gx-btn gx-btn-light gx-nfc-review"
                    onClick={reviewAgain}
                  >
                    Review attendance
                  </button>
                </div>
              ) : (
                <>
                  {prepare.isPending && !popupOpen && <Loading />}
                  {prepare.error && !popupOpen && (
                    <ErrorBox message={prepare.error.message} />
                  )}
                  <p>
                    Use this same attendance tag when you arrive and when you
                    leave. Review your current visit, then tap the available
                    action in the confirmation popup.
                  </p>
                  {!prepare.isPending && (
                    <button
                      type="button"
                      className="gx-btn gx-nfc-review"
                      onClick={reviewAgain}
                    >
                      Review attendance
                    </button>
                  )}
                  <p className="gx-nfc-hint">
                    Opening, scanning or refreshing this link does not record
                    attendance.
                  </p>
                </>
              )}
            </>
          )}
          <div className="gx-nfc-footer-actions">
            <a className="gx-btn gx-btn-light" href="/">
              Back to app
            </a>
            <button
              type="button"
              className="gx-link"
              onClick={logout}
              disabled={confirm.isPending}
            >
              Sign out
            </button>
          </div>
          <p className="gx-nfc-fallback">
            Having trouble? The front desk can still check you in or out
            manually.
          </p>
        </section>
        <p className="gx-nfc-presence">
          An NFC link can be copied or shared. It does not prove that someone is
          physically at the gym.
        </p>
        <footer className="gx-nfc-credit">
          <EvolixCredit />
        </footer>
      </div>
      {popupOpen && !result && account.role === "member" && (
        <Modal title="Confirm attendance" onClose={closePopup}>
          <div className="gx-nfc-popup">
            <p className="gx-nfc-identity">
              Signed in as <strong>{details?.name || account.name}</strong>
            </p>
            {prepare.isPending ? (
              <Loading />
            ) : prepare.error ? (
              <ErrorBox message={prepare.error.message} />
            ) : (
              details && (
                <>
                  {details.openVisit ? (
                    <p className="gx-nfc-open">
                      Checked in on{" "}
                      {dateLabel(istDay(details.openVisit.checkIn))} at{" "}
                      {istTime(details.openVisit.checkIn)} IST.
                    </p>
                  ) : (
                    <p className="gx-nfc-open">
                      You do not have an open visit. Check in when you enter the
                      gym.
                    </p>
                  )}
                  <p className="gx-nfc-hint">
                    Tap the highlighted action to confirm. The server records
                    the time in IST when you confirm.
                  </p>
                  <div
                    className="gx-nfc-action-grid"
                    role="group"
                    aria-label="Attendance actions"
                  >
                    {(["check-in", "check-out"] as const).map(action => {
                      const availability =
                        action === "check-in"
                          ? details.checkIn
                          : details.checkOut;
                      const available =
                        availability.enabled && details.validAction === action;
                      const reasonId = `gx-nfc-${action}-reason`;
                      return (
                        <div
                          className={`gx-nfc-action-option ${available ? "is-available" : ""}`}
                          key={action}
                        >
                          <button
                            type="button"
                            className={`gx-btn ${available ? "gx-nfc-action-active" : "gx-btn-light"}`}
                            disabled={
                              !available ||
                              confirm.isPending ||
                              confirm.isError ||
                              prepare.isPending
                            }
                            aria-describedby={reasonId}
                            onClick={() => choose(action)}
                          >
                            {action === "check-in" ? (
                              <LogIn size={21} aria-hidden="true" />
                            ) : (
                              <LogOut size={21} aria-hidden="true" />
                            )}
                            {nfcActionLabel(action)}
                          </button>
                          <p id={reasonId}>
                            {availability.reason ||
                              (action === "check-in"
                                ? "Available: start a new visit."
                                : "Available: close your current visit.")}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  {confirm.isPending && (
                    <p role="status" className="gx-nfc-hint">
                      Saving attendance…
                    </p>
                  )}
                  {confirm.error && (
                    <>
                      <ErrorBox message={confirm.error.message} />
                      <p className="gx-nfc-hint">
                        No different action will be taken automatically. Review
                        your attendance again before choosing an action.
                      </p>
                    </>
                  )}
                </>
              )
            )}
            {(prepare.error || confirm.error) && (
              <button
                type="button"
                className="gx-btn gx-btn-light gx-nfc-review"
                disabled={prepare.isPending || confirm.isPending}
                onClick={reviewAgain}
              >
                Review attendance again
              </button>
            )}
            <p className="gx-nfc-hint">
              Scanning or signing in alone never saves a visit. Cancel to leave
              attendance unchanged.
            </p>
            <div className="gx-form-actions">
              <button
                type="button"
                className="gx-btn gx-btn-light"
                disabled={confirm.isPending}
                onClick={closePopup}
              >
                Cancel
              </button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
import { EvolixCredit } from "@shared/EvolixCredit";
