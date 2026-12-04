import { useState } from "react";
import { Copy, Radio, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { ErrorBox, fail, Loading, Modal } from "./common";
import "./nfc.css";

export function NfcTagsSettings() {
  const query = trpc.gym.nfc.configuration.useQuery();
  const utils = trpc.useUtils();
  const [origin, setOrigin] = useState<string>();
  const [rotating, setRotating] = useState(false);
  const save = trpc.gym.nfc.configure.useMutation({
    onError: fail,
    onSuccess: async () => {
      setOrigin(undefined);
      toast.success("Attendance tag link saved");
      await utils.gym.nfc.configuration.invalidate();
    },
  });
  const rotate = trpc.gym.nfc.rotate.useMutation({
    onError: fail,
    onSuccess: async () => {
      setRotating(false);
      toast.success("Attendance link rotated. Rewrite the front-desk NFC tag.");
      await utils.gym.nfc.configuration.invalidate();
    },
  });
  const config = query.data;
  const busy = save.isPending || rotate.isPending;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Attendance HTTPS link copied");
    } catch {
      toast.error("Copy is unavailable here. Select and copy the link below.");
    }
  };
  return (
    <section
      className="gx-panel gx-settings-card gx-nfc-settings"
      aria-labelledby="gx-nfc-settings-title"
    >
      <h2 id="gx-nfc-settings-title">
        <Radio size={22} /> NFC attendance tag
      </h2>
      <p>
        Use one writable front-desk NFC tag labeled <strong>Attendance</strong>.
        The same HTTPS link lets a signed-in active member confirm{" "}
        <strong>Check In</strong> or <strong>Check Out</strong>, according to
        their current visit.
      </p>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorBox message={query.error.message} />
      ) : (
        config && (
          <>
            <form
              onSubmit={event => {
                event.preventDefault();
                if (!busy)
                  save.mutate({ origin: (origin ?? config.origin).trim() });
              }}
            >
              <label className="gx-field">
                App HTTPS origin
                <input
                  type="url"
                  aria-label="App HTTPS origin"
                  required
                  placeholder="https://gym.example.com"
                  value={origin ?? config.origin}
                  onChange={event => setOrigin(event.target.value)}
                  disabled={busy}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
                <small>
                  Use the eventual app domain only, without a path, query, or
                  sign-in details.
                </small>
              </label>
              <p className="gx-nfc-hint">
                Saving the domain keeps the attendance key. A domain change
                means rewriting the one physical tag. This does not publish the
                app.
              </p>
              <button type="submit" className="gx-btn" disabled={busy}>
                {save.isPending
                  ? "Saving…"
                  : config.configured
                    ? "Save tag domain"
                    : "Create attendance link"}
              </button>
            </form>
            {!config.configured ? (
              <p className="gx-nfc-message">
                The attendance link is not configured yet. Set the HTTPS domain
                when it is ready.
              </p>
            ) : (
              <article
                className="gx-nfc-tag"
                aria-label="Front-desk attendance NFC tag"
              >
                <h3>Front-desk attendance</h3>
                <label className="gx-field">
                  Attendance HTTPS link
                  <textarea
                    readOnly
                    rows={3}
                    value={config.attendanceUrl || ""}
                    aria-label="Attendance HTTPS link"
                    onFocus={event => event.target.select()}
                    spellCheck={false}
                  />
                </label>
                <div className="gx-nfc-tag-actions">
                  <button
                    type="button"
                    className="gx-btn gx-btn-light"
                    disabled={!config.attendanceUrl || busy}
                    onClick={() =>
                      config.attendanceUrl && copy(config.attendanceUrl)
                    }
                  >
                    <Copy size={17} /> Copy attendance link
                  </button>
                  <button
                    type="button"
                    className="gx-link"
                    disabled={busy}
                    onClick={() => setRotating(true)}
                  >
                    <RotateCw size={17} /> Rotate attendance link
                  </button>
                </div>
              </article>
            )}
            <div className="gx-nfc-instructions">
              <h3>Write the one front-desk tag</h3>
              <ol>
                <li>
                  Once the HTTPS domain is ready, copy the Attendance HTTPS link
                  above.
                </li>
                <li>
                  In an NFC writing app, write this one URL/URI record to a
                  writable tag. Keep it writable so its link can be replaced
                  later.
                </li>
                <li>
                  Label the tag Attendance and place it at the front desk.
                  Members open the same tag on arrival and departure, sign in,
                  and explicitly select the enabled action.
                </li>
                <li>
                  If its link is shared or the tag is lost, rotate the
                  attendance link and rewrite the tag. The old link and
                  unfinished confirmations stop working.
                </li>
              </ol>
            </div>
          </>
        )
      )}
      <p className="gx-nfc-presence">
        A copied static URL is not proof of gym presence. Opening the tag never
        records attendance automatically. The front desk remains the manual
        fallback.
      </p>
      {rotating && (
        <Modal
          title="Rotate attendance link"
          onClose={() => !rotate.isPending && setRotating(false)}
        >
          <p>
            The current attendance link and any unfinished confirmations using
            it will stop working. Rewrite the one front-desk NFC tag with the
            new HTTPS link.
          </p>
          <div className="gx-form-actions">
            <button
              type="button"
              className="gx-btn gx-btn-light"
              disabled={rotate.isPending}
              onClick={() => setRotating(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="gx-btn"
              disabled={rotate.isPending}
              onClick={() => rotate.mutate({})}
            >
              {rotate.isPending
                ? "Rotating…"
                : "Confirm rotate attendance link"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
