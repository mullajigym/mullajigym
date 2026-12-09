import { sourceEvents, type MemberStore } from "./store";
const iso = (value: any) =>
  value instanceof Date ? value.toISOString() : String(value);
export function legacyWorkout(row: any) {
  const date = row.performedOn;
  return {
    id: "club_workout_" + row.id,
    type: "workout",
    version: 1,
    createdAt: date,
    updatedAt: date,
    data: {
      title: "Club record · " + row.exercise,
      date,
      status: "COMPLETED",
      kind: "WORKOUT",
      sourceReadOnly: true,
      sourceDayOnly: true,
      notes: row.note || "",
      sets: Array.from({ length: row.sets }, () => ({
        exerciseId: row.exercise.toLowerCase().replace(/\s+/g, "_"),
        name: row.exercise,
        reps: row.reps,
        weight: Number(row.weightKg),
        completed: true,
      })),
    },
  };
}
export function clubFromLegacy(profile: any) {
  const m = profile.person;
  return {
    role: "member",
    scope: "LIVE_GYMFLOW",
    membership: {
      id: m.id,
      name: m.name,
      joinedOn: m.joinedOn,
      firstDueOn: m.firstDueOn,
      active: m.active,
      validUntil: null,
    },
    visits: profile.visits.map((v: any) => ({
      id: v.id,
      checkIn: iso(v.checkIn),
      checkOut: v.checkOut ? iso(v.checkOut) : null,
      source: "CLUB",
    })),
    finance: {
      ...profile.fees,
      charges: profile.fees.charges.map((c: any) => ({
        ...c,
        kind: c.kind.toUpperCase(),
        title: c.kind === "joining" ? "Joining fee" : "Monthly membership",
      })),
      payments: profile.fees.payments.map((p: any) => ({
        ...p,
        method: p.method.toUpperCase(),
        reference: p.note,
        paidAt: iso(p.paidAt),
      })),
    },
  };
}
export async function memberState(
  store: MemberStore,
  account: any,
  gym: any,
  full = false
) {
  const local = await store.transaction(account, async tx => {
    const { profile, member } = await store.profile(tx, account);
    let own = await store.all(tx, account, full);
    const sources = (
      await tx.query(
        "SELECT l.*,w.performed_on::text,w.exercise,w.reps,w.weight_kg,w.sets FROM gym_member_app_workout_links l JOIN gym_workouts w ON w.id=l.workout_id WHERE l.account_id=$1",
        [account.id]
      )
    ).rows;
    for (let n = 0; n < own.length; n++)
      if (own[n].type === "workout" && own[n].data.status === "COMPLETED")
        own[n] = await store.reconcile(
          tx,
          account,
          own[n].id,
          own[n],
          sources.filter(s => s.item_id === own[n].id)
        );
    own = await store.measures(tx, account, own);
    const linked = (
      await tx.query(
        "SELECT workout_id FROM gym_member_app_workout_links WHERE account_id=$1",
        [account.id]
      )
    ).rows;
    return { profile, member, own, linked };
  });
  const { profile, member, own, linked } = local;
  const legacy = await gym.profile({});
  const captured = (
    await store.pool.query(
      "SELECT result FROM gym_nfc_confirmations WHERE account_id=$1 AND consumed_at IS NOT NULL AND result LIKE '%\"captureVersion\":1%' ORDER BY consumed_at DESC",
      [account.id]
    )
  ).rows.map(row => JSON.parse(row.result));
  const club = clubFromLegacy(legacy);
  const automatic = (
    await store.pool.query(
      "SELECT visit_id,due_at,applied FROM gym_visit_auto_checkouts WHERE member_id=$1",
      [account.memberId]
    )
  ).rows;
  club.visits = club.visits.map((visit: any) => ({
    ...visit,
    ...(automatic.find(v => v.visit_id === visit.id)
      ? {
          autoCheckoutAt: iso(
            automatic.find(v => v.visit_id === visit.id).due_at
          ),
          automaticCheckout: automatic.find(v => v.visit_id === visit.id)
            .applied,
        }
      : {}),
    source:
      captured.find(row => row.visit.id === visit.id)?.source || visit.source,
  }));
  const linkedIds = new Set(linked.map(l => l.workout_id));
  const history = legacy.workouts
    .filter((w: any) => !linkedIds.has(w.id))
    .map(legacyWorkout);
  const weeks = new Set(
    own
      .filter(i => i.type === "weight")
      .map(i => {
        const d = new Date(i.data.date + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        return d.toISOString().slice(0, 10);
      })
  );
  const weights = legacy.weights
    .filter((w: any) => !weeks.has(w.weekStart))
    .map((w: any) => ({
      id: "club_weight_" + w.id,
      type: "weight",
      version: 1,
      createdAt: w.measuredOn,
      updatedAt: w.measuredOn,
      data: {
        date: w.measuredOn,
        kg: Number(w.kg),
        sourceReadOnly: true,
        notes: "Existing club weigh-in",
      },
    }));
  const items = [
    ...own.filter(i => full || !i.data.sourceInactive),
    ...history,
    ...weights,
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    profile,
    member,
    club,
    items,
    events: sourceEvents(own.filter(i => !i.data.sourceInactive)),
  };
}
