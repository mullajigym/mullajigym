import { and, eq } from "drizzle-orm";
import { gymTestRecords } from "../../drizzle/schema";

export type TestEntity =
  | "member"
  | "charge"
  | "payment"
  | "visit"
  | "weight"
  | "workout"
  | "expense";

// A preview flag, arbitrary environment variable or a LAN address never grants
// destructive permissions. Only the dedicated, local database is isolated.
export function isTestEnvironment() {
  if (process.env.GYMFLOW_ISOLATED_TEST_ENV === "0") return false;
  try {
    const url = new URL(process.env.DATABASE_URL || "");
    return (
      ["mysql:", "mysql2:"].includes(url.protocol) &&
      ["127.0.0.1", "localhost"].includes(url.hostname) &&
      url.pathname === "/gymflow_test"
    );
  } catch {
    return false;
  }
}

export async function isTestRecord(
  db: any,
  kind: TestEntity,
  id: number,
  memberId?: number
): Promise<boolean> {
  const [own] = await db
    .select({ id: gymTestRecords.id })
    .from(gymTestRecords)
    .where(
      and(eq(gymTestRecords.entityType, kind), eq(gymTestRecords.entityId, id))
    )
    .limit(1);
  if (own) return true;
  if (memberId !== undefined && kind !== "member") {
    const [parent] = await db
      .select({ id: gymTestRecords.id })
      .from(gymTestRecords)
      .where(
        and(
          eq(gymTestRecords.entityType, "member"),
          eq(gymTestRecords.entityId, memberId)
        )
      )
      .limit(1);
    return !!parent;
  }
  return false;
}

export async function markTestRecord(
  tx: any,
  kind: TestEntity,
  id: number,
  actorId: number,
  reason: string
): Promise<void> {
  await tx
    .insert(gymTestRecords)
    .values({
      entityType: kind,
      entityId: id,
      reason,
      declaredBy: actorId,
      declaredAt: new Date(),
    })
    .onDuplicateKeyUpdate({
      set: {
        reason,
        declaredBy: actorId,
        declaredAt: new Date(),
      },
    });
}
