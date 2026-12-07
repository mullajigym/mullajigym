import { sql } from "drizzle-orm";
const tables = {
  fitnessProfiles: "gym_member_app_profiles",
  fitnessEntries: "gym_member_app_items",
  fitnessReceipts: "gym_member_app_receipts",
  projectedSetLinks: "gym_member_app_workout_links",
  passkeys: "gym_member_app_passkeys",
  deviceSignins: "gym_member_app_devices",
  signinChallenges: "gym_member_app_challenges",
};
// The existing preview already locks the member. Use its connection and hash only, never expose fitness values.
export async function memberAppGraph(tx: any, memberId: number) {
  if (process.env.MEMBER_APP_ENABLED !== "1")
    return {
      counts: {} as Record<string, number>,
      fingerprints: {} as Record<string, string>,
    };
  const counts: Record<string, number> = {},
    fingerprints: Record<string, string> = {};
  for (const [label, table] of Object.entries(tables)) {
    const result = await tx.execute(
      sql`SELECT COUNT(*)::integer n,md5(COALESCE(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text),'')) fingerprint FROM ${sql.identifier(table)} t WHERE t.account_id IN(SELECT id FROM gym_accounts WHERE member_id=${memberId})`
    );
    counts[label] = result.rows[0].n;
    fingerprints[label] = result.rows[0].fingerprint;
  }
  return { counts, fingerprints };
}
