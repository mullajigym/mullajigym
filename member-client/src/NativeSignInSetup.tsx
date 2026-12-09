import { useEffect, useState } from "react";
import { Fingerprint } from "lucide-react";
import { Button } from "./components";
import { enableQuickSignIn, localQuickSignInAvailable } from "./quickAuth";
import { EvolixCredit } from "../../shared/EvolixCredit";
import "./NativeSignInSetup.css";

export default function NativeSignInSetup({ onDone }: { onDone: () => void }) {
  const [checking, setChecking] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void localQuickSignInAvailable()
      .then(enabled => {
        if (!current) return;
        if (enabled) onDone();
        else setChecking(false);
      })
      .catch(() => {
        if (current) setChecking(false);
      });
    return () => {
      current = false;
    };
  }, [onDone]);
  return (
    <div className="native-signin-setup">
      <main>
        <Fingerprint size={32} aria-hidden="true" />
        <p className="eyebrow">MULLAJI GYM · YOUR PHONE</p>
        <h1>Use fingerprint next time</h1>
        <p>
          Enable secure quick sign-in for your account on this phone. Your
          fingerprint stays on your device; the app does not save your password.
        </p>
        {checking ? (
          <p role="status">Checking this phone…</p>
        ) : (
          <>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <Button
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError("");
                  void enableQuickSignIn()
                    .then(onDone)
                    .catch(e => setError(e.message))
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Enabling fingerprint…" : "Enable fingerprint"}
              </Button>
              <Button secondary disabled={busy} onClick={onDone}>
                Not now
              </Button>
            </div>
            <p className="note">
              Password sign-in remains available. On a shared phone, sign out
              when you finish.
            </p>
          </>
        )}
        <footer className="page-footer">
          <EvolixCredit />
        </footer>
      </main>
    </div>
  );
}
