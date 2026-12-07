import { randomUUID, createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { validateItem, profileSchema } from "./schemas";
import { localDay } from "../../member-client/shared/domain";
type Account = {
  id: number;
  name: string;
  login: string;
  role: string;
  memberId: number | null;
};
export function fail(message: string, status = 422): never {
  throw Object.assign(new Error(message), { status });
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const iso = (value: any) =>
  value instanceof Date ? value.toISOString() : String(value);
const item = (row: any) => ({
  id: row.id,
  type: row.type,
  data: row.data,
  version: row.version,
  createdAt: iso(row.created_at),
  updatedAt: iso(row.updated_at),
});
const sourceHash = (row: any) =>
  digest(
    JSON.stringify([
      row.performed_on,
      row.exercise,
      row.reps,
      String(row.weight_kg),
      row.sets,
    ])
  );

export class MemberStore {
  constructor(readonly pool: Pool) {}
  async transaction<T>(
    account: Account,
    run: (tx: PoolClient) => Promise<T>
  ): Promise<T> {
    const tx = await this.pool.connect();
    try {
      await tx.query("BEGIN");
      const permitted = await tx.query(
        "SELECT a.id FROM gym_accounts a JOIN gym_members m ON m.id=a.member_id LEFT JOIN gym_member_archives x ON x.member_id=m.id WHERE a.id=$1 AND a.role='member' AND x.member_id IS NULL FOR UPDATE OF m",
        [account.id]
      );
      if (!permitted.rowCount) fail("This member account is unavailable.", 403);
      const value = await run(tx);
      await tx.query("COMMIT");
      return value;
    } catch (e) {
      await tx.query("ROLLBACK");
      throw e;
    } finally {
      tx.release();
    }
  }
  async profile(tx: PoolClient, a: Account) {
    await tx.query(
      "INSERT INTO gym_member_app_profiles(account_id,member_id) VALUES($1,$2) ON CONFLICT(account_id) DO NOTHING",
      [a.id, a.memberId]
    );
    const row = (
      await tx.query(
        "SELECT * FROM gym_member_app_profiles WHERE account_id=$1",
        [a.id]
      )
    ).rows[0];
    return {
      profile: profileSchema.parse({
        displayName: a.name,
        timezone: "Asia/Kolkata",
        ...row.preferences,
      }),
      member: row.plan,
    };
  }
  async all(tx: PoolClient, a: Account, full = false) {
    return (
      await tx.query(
        "SELECT * FROM gym_member_app_items WHERE account_id=$1 ORDER BY created_at DESC" +
          (full ? "" : " LIMIT 5000"),
        [a.id]
      )
    ).rows.map(item);
  }
  async get(tx: PoolClient, a: Account, id: string) {
    const row = (
      await tx.query(
        "SELECT * FROM gym_member_app_items WHERE account_id=$1 AND id=$2",
        [a.id, id]
      )
    ).rows[0];
    return row ? item(row) : undefined;
  }
  async reconcile(
    tx: PoolClient,
    a: Account,
    id: string,
    known?: any,
    knownLinks?: any[]
  ) {
    const record = known || (await this.get(tx, a, id));
    if (
      !record ||
      record.type !== "workout" ||
      record.data.status !== "COMPLETED"
    )
      return record;
    const links =
      knownLinks ||
      (
        await tx.query(
          "SELECT l.*,w.performed_on::text,w.exercise,w.reps,w.weight_kg,w.sets FROM gym_member_app_workout_links l JOIN gym_workouts w ON w.id=l.workout_id WHERE l.account_id=$1 AND l.item_id=$2",
          [a.id, id]
        )
      ).rows;
    if (
      links.some(l => l.performed_on !== record.data.date || l.sets !== 1) ||
      record.data.sets.some(
        (s: any, n: number) =>
          s.completed && !links.some(l => l.set_index === n)
      )
    ) {
      await tx.query(
        "DELETE FROM gym_member_app_workout_links WHERE account_id=$1 AND item_id=$2",
        [a.id, id]
      );
      const data = {
        ...record.data,
        status: "PENDING",
        sets: record.data.sets.map((s: any) => ({ ...s, completed: false })),
        sourceNotice:
          "The club changed the original set records. They remain in your history. Confirm new work separately.",
      };
      delete data.completedAt;
      return this.write(tx, a, id, "workout", data, record.version);
    }
    let changed = false;
    const sets = record.data.sets.map((s: any, n: number) => {
      const link = links.find(l => l.set_index === n);
      if (!link) {
        if (s.completed) {
          changed = true;
          return { ...s, completed: false };
        }
        return s;
      }
      if (sourceHash(link) !== link.source_hash) {
        changed = true;
        return {
          ...s,
          name: link.exercise,
          reps: link.reps,
          weight: Number(link.weight_kg),
          completed: true,
        };
      }
      return s;
    });
    if (changed) {
      const dates = [...new Set(links.map(l => l.performed_on))];
      for (const l of links)
        await tx.query(
          "UPDATE gym_member_app_workout_links SET source_hash=$1 WHERE account_id=$2 AND item_id=$3 AND set_index=$4",
          [sourceHash(l), a.id, id, l.set_index]
        );
      return this.write(
        tx,
        a,
        id,
        "workout",
        {
          ...record.data,
          sets,
          ...(dates.length === 1 ? { date: dates[0] } : {}),
          sourceReadOnly:
            dates.length > 1 ||
            sets.some((s: any) => s.reps > 500 || s.weight > 500) ||
            sets.some(
              (s: any, n: number) =>
                record.data.sets[n].completed && !s.completed
            ),
        },
        record.version
      );
    }
    return record;
  }
  async write(
    tx: PoolClient,
    a: Account,
    id: string,
    type: string,
    data: any,
    version?: number
  ) {
    const old = await this.get(tx, a, id);
    if (version !== undefined && old?.version !== version)
      fail("This record changed. Reload before editing.", 409);
    return item(
      (
        await tx.query(
          "INSERT INTO gym_member_app_items(account_id,id,type,data) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(account_id,id) DO UPDATE SET data=EXCLUDED.data,version=gym_member_app_items.version+1,updated_at=now() RETURNING *",
          [a.id, id, type, JSON.stringify(data)]
        )
      ).rows[0]
    );
  }
  async create(
    tx: PoolClient,
    a: Account,
    type: string,
    input: any,
    id: string = randomUUID()
  ) {
    const data = validateItem(type, input);
    if (await this.get(tx, a, id)) fail("This record already exists.", 409);
    if ("status" in data) data.status = "PENDING";
    return this.write(tx, a, id, type, data);
  }
  async syncWorkout(tx: PoolClient, a: Account, record: any) {
    const links = (
      await tx.query(
        "SELECT * FROM gym_member_app_workout_links WHERE account_id=$1 AND item_id=$2",
        [a.id, record.id]
      )
    ).rows;
    const sets = record.data.status === "COMPLETED" ? record.data.sets : [];
    for (const link of links) {
      const s = sets[link.set_index];
      if (!s?.completed || s.reps <= 0)
        await tx.query(
          "DELETE FROM gym_workouts WHERE id=$1 AND member_id=$2",
          [link.workout_id, a.memberId]
        );
    }
    for (let n = 0; n < sets.length; n++) {
      const s = sets[n];
      if (!s.completed || s.reps <= 0) continue;
      const link = links.find(l => l.set_index === n);
      const values = [
        record.data.date,
        s.name.replace(/\s+/g, " "),
        s.reps,
        s.weight.toFixed(2),
        a.memberId,
      ];
      const row = link
        ? (
            await tx.query(
              "UPDATE gym_workouts SET performed_on=$1,exercise=$2,reps=$3,weight_kg=$4,sets=1 WHERE member_id=$5 AND id=$6 RETURNING id,performed_on::text,exercise,reps,weight_kg,sets",
              [...values, link.workout_id]
            )
          ).rows[0]
        : (
            await tx.query(
              "INSERT INTO gym_workouts(performed_on,exercise,reps,weight_kg,member_id,sets,note) VALUES($1,$2,$3,$4,$5,1,'') RETURNING id,performed_on::text,exercise,reps,weight_kg,sets",
              values
            )
          ).rows[0];
      if (!row)
        fail(
          "The club changed this source record. Reload before editing.",
          409
        );
      await tx.query(
        "INSERT INTO gym_member_app_workout_links(account_id,item_id,set_index,workout_id,source_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(account_id,item_id,set_index) DO UPDATE SET workout_id=EXCLUDED.workout_id,source_hash=EXCLUDED.source_hash",
        [a.id, record.id, n, row.id, sourceHash(row)]
      );
    }
  }
  async syncWeight(tx: PoolClient, a: Account, data: any, itemId: string) {
    const date = data.date;
    const d = new Date(date + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const week = d.toISOString().slice(0, 10);
    const row = (
      await tx.query(
        "INSERT INTO gym_weights(member_id,week_start,measured_on,kg) VALUES($1,$2,$3,$4) ON CONFLICT(member_id,week_start) DO UPDATE SET measured_on=EXCLUDED.measured_on,kg=EXCLUDED.kg RETURNING id",
        [a.memberId, week, date, data.kg.toFixed(2)]
      )
    ).rows[0];
    await tx.query(
      "UPDATE gym_member_app_items SET data=jsonb_set(data,'{sourceWeightId}',$1::jsonb) WHERE account_id=$2 AND id=$3",
      [String(row.id), a.id, itemId]
    );
  }
  async measures(tx: PoolClient, a: Account, records: any[]) {
    const weights = (
      await tx.query(
        "SELECT id,kg,measured_on::text FROM gym_weights WHERE member_id=$1",
        [a.memberId]
      )
    ).rows;
    for (let n = 0; n < records.length; n++) {
      const record = records[n];
      if (record.type !== "weight" || !record.data.sourceWeightId) continue;
      const source = weights.find(w => w.id === record.data.sourceWeightId);
      const data = { ...record.data };
      if (!source) {
        if (!data.sourceInactive) {
          data.sourceInactive = true;
          records[n] = await this.write(
            tx,
            a,
            record.id,
            "weight",
            data,
            record.version
          );
        }
        continue;
      }
      if (
        data.kg !== Number(source.kg) ||
        data.date !== source.measured_on ||
        data.sourceInactive
      ) {
        data.heightMeasuredOn ||= data.date;
        data.kg = Number(source.kg);
        data.date = source.measured_on;
        delete data.sourceInactive;
        records[n] = await this.write(
          tx,
          a,
          record.id,
          "weight",
          data,
          record.version
        );
      }
    }
    return records;
  }
  async update(
    tx: PoolClient,
    a: Account,
    id: string,
    input: any,
    version: number
  ) {
    let old = await this.reconcile(tx, a, id);
    if (!old) fail("Record unavailable.", 404);
    if (old.type === "weight") old = (await this.measures(tx, a, [old]))[0];
    if (old.data.sourceReadOnly)
      fail("Review this source record in the existing club workspace.", 409);
    if (old.version !== version)
      fail("This record changed. Reload before editing.", 409);
    const data = validateItem(old.type, input);
    for (const key of ["completedAt", "startedAt"])
      if (old.data[key]) data[key] = old.data[key];
    if (old.type === "workout") {
      if (data.date !== old.data.date)
        fail("Use the existing club workspace to change a saved session date.");
      if (data.status !== old.data.status)
        fail("Use Start or Finish to change workout status.");
      if (
        old.data.status === "COMPLETED" &&
        !data.sets.some((s: any) => s.completed && s.reps > 0)
      )
        fail(
          "A completed workout needs at least one confirmed set. Undo it first."
        );
      if (
        old.data.status === "COMPLETED" &&
        data.date > localDay(new Date(), "Asia/Kolkata")
      )
        fail("Choose a current or past date.");
    }
    const saved = await this.write(tx, a, id, old.type, data, version);
    if (old.type === "workout") await this.syncWorkout(tx, a, saved);
    if (old.type === "weight") await this.syncWeight(tx, a, data, saved.id);
    return saved;
  }
  async action(tx: PoolClient, a: Account, id: string, action: string) {
    const old = await this.reconcile(tx, a, id);
    if (!old) fail("Record unavailable.", 404);
    if (old.type !== "workout") fail("Use this record’s own editor.");
    if (old.data.sourceReadOnly)
      fail("Review this source record in the existing club workspace.", 409);
    const data = { ...old.data };
    if (
      data.date > localDay(new Date(), "Asia/Kolkata") &&
      ["start", "complete"].includes(action)
    )
      fail("This is a future plan. Start logging on its scheduled day.");
    if (action === "complete") {
      if (data.status === "COMPLETED") return old;
      if (["SKIPPED", "CANCELLED"].includes(data.status))
        fail("Restore the plan before confirming.");
      if (!data.sets.some((s: any) => s.completed && s.reps > 0))
        fail(
          "Save at least one completed set with actual reps before finishing."
        );
      data.status = "COMPLETED";
      data.completedAt = new Date().toISOString();
    } else if (action === "start") {
      if (["COMPLETED", "SKIPPED", "CANCELLED"].includes(data.status))
        fail("This record is closed.");
      data.status = "IN_PROGRESS";
      data.startedAt ||= new Date().toISOString();
    } else if (action === "skip") {
      if (data.status === "COMPLETED") fail("Undo its confirmation first.");
      data.status = "SKIPPED";
    } else if (["undo", "restore"].includes(action)) {
      data.status = "PENDING";
      delete data.completedAt;
    } else fail("Unknown action.", 400);
    const saved = await this.write(tx, a, id, "workout", data, old.version);
    await this.syncWorkout(tx, a, saved);
    return saved;
  }
}

export function sourceEvents(items: any[]) {
  return items.flatMap(i => {
    const kind = (
      {
        water: "HYDRATION",
        food: "MEAL",
        weight: "WEIGHT",
        workout: "WORKOUT",
      } as Record<string, string>
    )[i.type];
    if (
      !kind ||
      (i.type === "workout" &&
        (i.data.status !== "COMPLETED" ||
          !i.data.sets.some((s: any) => s.completed && s.reps > 0)))
    )
      return [];
    return [
      {
        id: kind + ":" + i.id,
        sourceId: i.id,
        kind,
        day: i.data.date,
        at: i.data.completedAt || i.createdAt,
        amount: i.data.amountMl || i.data.kg || 1,
        valid: true,
        ...(i.type === "water" ? { ml: i.data.amountMl } : {}),
      },
    ];
  });
}
