import { useEffect, useState } from "react";
import { api, setCsrf } from "../../../member-client/src/api";
import { useGymAccount } from "./Auth";
import { trpc } from "@/lib/trpc";

export function AccountLinks() {
  const { account } = useGymAccount();
  const utils = trpc.useUtils();
  const [data, setData] = useState<any>(null),
    [review, setReview] = useState<any>(null);
  const [staff, setStaff] = useState(""),
    [member, setMember] = useState("");
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const reload = async () => {
    setCsrf((await api("/auth/me")).csrf);
    setData(await api("/admin/account-links"));
    await utils.gym.session.invalidate();
  };
  useEffect(() => {
    void reload().catch(e => setMessage(e.message));
  }, []);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const pair = {
    staffAccountId: Number(staff),
    memberAccountId: Number(member),
  };
  const name = (id: number) =>
    data.accounts.find((a: any) => a.id === id)?.login || String(id);
  return (
    <section className="gx-panel gx-settings-card">
      <h2>One login, two workspaces</h2>
      <p className="gx-note">
        Link a staff login to that same person's existing membership. Their
        staff password stays the same. Fitness, attendance and fees keep their
        original records. The separate member login is disabled while linked.
      </p>
      {message && (
        <p role="status" className="gx-error">
          {message}
        </p>
      )}
      {!data ? (
        <p>Loading account links…</p>
      ) : (
        <>
          {data.links.map((link: any) => (
            <div className="gx-account-link" key={link.id}>
              <p>
                <strong>{name(link.staff_account_id)}</strong> →{" "}
                {name(link.member_account_id)}
              </p>
              <button
                type="button"
                className="gx-btn gx-btn-light"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api(
                      "/admin/account-links/" + link.staff_account_id,
                      "DELETE"
                    );
                    await reload();
                    setMessage(
                      "Link undone. The original member login is available again."
                    );
                  })
                }
              >
                Undo link for {name(link.staff_account_id)}
              </button>
            </div>
          ))}
          <form
            onSubmit={e => {
              e.preventDefault();
              void run(async () => {
                setReview(
                  await api("/admin/account-links/preview", "POST", pair)
                );
                setConfirmed(false);
              });
            }}
          >
            <div className="gx-form-grid">
              <label className="gx-field">
                Staff login
                <select
                  aria-label="Staff login"
                  value={staff}
                  required
                  onChange={e => {
                    setStaff(e.target.value);
                    setReview(null);
                  }}
                >
                  <option value="">Choose staff account</option>
                  {data.accounts
                    .filter(
                      (a: any) =>
                        a.role !== "member" &&
                        !data.links.some(
                          (l: any) => l.staff_account_id === a.id
                        )
                    )
                    .map((a: any) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {a.login} · {a.role}
                      </option>
                    ))}
                </select>
              </label>
              <label className="gx-field">
                Their own member login
                <select
                  aria-label="Their own member login"
                  value={member}
                  required
                  onChange={e => {
                    setMember(e.target.value);
                    setReview(null);
                  }}
                >
                  <option value="">Choose their membership</option>
                  {data.accounts
                    .filter(
                      (a: any) =>
                        a.role === "member" &&
                        !a.archived &&
                        !data.links.some(
                          (l: any) => l.member_account_id === a.id
                        )
                    )
                    .map((a: any) => (
                      <option key={a.id} value={a.id}>
                        {a.member_name || a.name} · {a.login}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <button
              className="gx-btn gx-btn-light"
              disabled={busy || !staff || !member}
            >
              Preview account pair
            </button>
          </form>
          {review && (
            <div className="gx-account-link">
              <h3>Review this person</h3>
              <p>
                Keep <strong>{review.staff.login}</strong> ({review.staff.role}
                ). Open the membership belonging to{" "}
                <strong>{review.member.name}</strong> ({review.member.login})
                from that login.
              </p>
              <p className="gx-note">
                Retain {review.retained.fitness_records} fitness records,{" "}
                {review.retained.visits} visits and {review.retained.payments}{" "}
                payments. No password or member record will be deleted.
              </p>
              <label className="gx-remember-phone">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={e => setConfirmed(e.target.checked)}
                />
                I verified these accounts belong to the same person.
              </label>
              <button
                className="gx-btn"
                disabled={busy || !confirmed}
                onClick={() =>
                  void run(async () => {
                    await api("/admin/account-links", "POST", {
                      ...pair,
                      confirmation: review.confirmation,
                    });
                    setReview(null);
                    setStaff("");
                    setMember("");
                    await reload();
                    setMessage(
                      account.id === pair.staffAccountId
                        ? "Linked. Reopen Home to use your member dashboard, or keep using this staff workspace."
                        : "Linked. Their staff login now opens both workspaces."
                    );
                  })
                }
              >
                Confirm one login for this person
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
