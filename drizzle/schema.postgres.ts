import {
  boolean,
  check,
  date,
  numeric,
  integer,
  index,
  pgTable,
  pgEnum,
  text,
  timestamp as pgTimestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const userRole = pgEnum("user_role", ["user", "admin"]);
export const gymRole = pgEnum("gym_role", ["admin", "frontdesk", "member"]);
export const chargeKind = pgEnum("charge_kind", ["joining", "monthly"]);
const timestamp = (name: string) =>
  pgTimestamp(name, { withTimezone: true, mode: "date" });
const datetime = (
  name: string,
  config: { mode: "date"; fsp?: 0 | 1 | 2 | 3 | 4 | 5 | 6 }
) =>
  pgTimestamp(name, {
    withTimezone: true,
    mode: "date",
    precision: config.fsp ?? 0,
  });

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = pgTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: userRole("role").default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// Neon/PostgreSQL schema for the hosting build. Amounts remain integer paise.
export const gymMembers = pgTable("gym_members", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  phone: varchar("phone", { length: 20 }).notNull().unique(),
  joinedOn: date("joined_on", { mode: "string" }).notNull(),
  firstDueOn: date("first_due_on", { mode: "string" }).notNull(),
  active: boolean("active").notNull().default(true),
});
export const gymAccounts = pgTable(
  "gym_accounts",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    login: varchar("login", { length: 190 }).notNull().unique(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    role: gymRole("role").notNull(),
    memberId: integer("member_id")
      .references(() => gymMembers.id)
      .unique(),
  },
  table => [
    check(
      "account_member_role",
      sql`(${table.role} = 'member' AND ${table.memberId} IS NOT NULL) OR (${table.role} <> 'member' AND ${table.memberId} IS NULL)`
    ),
  ]
);
export const gymSessions = pgTable("gym_sessions", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  accountId: integer("account_id")
    .notNull()
    .references(() => gymAccounts.id),
  expiresAt: datetime("expires_at", { mode: "date" }).notNull(),
});
export const gymSettings = pgTable("gym_settings", {
  id: integer("id").primaryKey(),
  gymName: varchar("gym_name", { length: 160 }).notNull(),
  joiningFee: integer("joining_fee"),
  monthlyFee: integer("monthly_fee"),
  openDays: varchar("open_days", { length: 30 })
    .notNull()
    .default("0,1,2,3,4,5,6"),
});
export const gymCharges = pgTable(
  "gym_charges",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => gymMembers.id),
    chargeKey: varchar("charge_key", { length: 30 }).notNull(),
    kind: chargeKind("kind").notNull(),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    amount: integer("amount").notNull(),
  },
  table => [
    uniqueIndex("member_charge_unique").on(table.memberId, table.chargeKey),
  ]
);
export const gymPayments = pgTable("gym_payments", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  memberId: integer("member_id")
    .notNull()
    .references(() => gymMembers.id),
  receipt: varchar("receipt", { length: 50 }).notNull().unique(),
  amount: integer("amount").notNull(),
  method: varchar("method", { length: 30 }).notNull(),
  note: varchar("note", { length: 500 }).notNull().default(""),
  paidAt: datetime("paid_at", { mode: "date", fsp: 3 }).notNull(),
  recordedBy: integer("recorded_by")
    .notNull()
    .references(() => gymAccounts.id),
});
export const gymAllocations = pgTable("gym_allocations", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  paymentId: integer("payment_id")
    .notNull()
    .references(() => gymPayments.id),
  chargeId: integer("charge_id")
    .notNull()
    .references(() => gymCharges.id),
  amount: integer("amount").notNull(),
});
export const gymVisits = pgTable(
  "gym_visits",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => gymMembers.id),
    checkIn: datetime("check_in", { mode: "date", fsp: 3 }).notNull(),
    checkOut: datetime("check_out", { mode: "date", fsp: 3 }),
    openMemberId: integer("open_member_id")
      .references(() => gymMembers.id)
      .unique(),
  },
  table => [
    check(
      "visit_time_order",
      sql`${table.checkOut} IS NULL OR ${table.checkOut} >= ${table.checkIn}`
    ),
    check(
      "visit_open_consistency",
      sql`(${table.checkOut} IS NULL AND ${table.openMemberId} IS NOT NULL AND ${table.openMemberId} = ${table.memberId}) OR (${table.checkOut} IS NOT NULL AND ${table.openMemberId} IS NULL)`
    ),
  ]
);
export const gymVisitCorrections = pgTable("gym_visit_corrections", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  visitId: integer("visit_id")
    .notNull()
    .references(() => gymVisits.id),
  previousCheckOut: datetime("previous_check_out", { mode: "date", fsp: 3 }),
  correctedCheckOut: datetime("corrected_check_out", {
    mode: "date",
    fsp: 3,
  }).notNull(),
  reason: varchar("reason", { length: 500 }).notNull(),
  correctedBy: integer("corrected_by")
    .notNull()
    .references(() => gymAccounts.id),
  correctedAt: datetime("corrected_at", { mode: "date", fsp: 3 }).notNull(),
});
export const gymWeights = pgTable(
  "gym_weights",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => gymMembers.id),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    measuredOn: date("measured_on", { mode: "string" }).notNull(),
    kg: numeric("kg", { precision: 5, scale: 2 }).notNull(),
  },
  table => [
    uniqueIndex("member_weight_week_unique").on(
      table.memberId,
      table.weekStart
    ),
  ]
);
export const gymWorkouts = pgTable("gym_workouts", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  memberId: integer("member_id")
    .notNull()
    .references(() => gymMembers.id),
  performedOn: date("performed_on", { mode: "string" }).notNull(),
  exercise: varchar("exercise", { length: 100 }).notNull(),
  sets: integer("sets").notNull(),
  reps: integer("reps").notNull(),
  weightKg: numeric("weight_kg", { precision: 6, scale: 2 }).notNull(),
  note: varchar("note", { length: 500 }).notNull().default(""),
});

export const gymExpenses = pgTable(
  "gym_expenses",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    amount: integer("amount").notNull(),
    spentOn: date("spent_on", { mode: "string" }).notNull(),
    category: varchar("category", { length: 100 }).notNull(),
    description: varchar("description", { length: 1000 }).notNull(),
    method: varchar("method", { length: 30 }).notNull(),
    requestId: varchar("request_id", { length: 64 }).notNull().unique(),
    recordedBy: integer("recorded_by")
      .notNull()
      .references(() => gymAccounts.id),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
    updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [check("expense_positive_amount", sql`${table.amount} > 0`)]
);

// A designation is explicit metadata, never inferred from a name, signup order,
// local network address, or whether the member happens to be archived.
export const gymTestRecords = pgTable(
  "gym_test_records",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    entityType: varchar("entity_type", { length: 24 }).notNull(),
    entityId: integer("entity_id").notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    declaredBy: integer("declared_by")
      .notNull()
      .references(() => gymAccounts.id),
    declaredAt: datetime("declared_at", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [
    uniqueIndex("test_record_entity_unique").on(
      table.entityType,
      table.entityId
    ),
  ]
);

export const gymMemberArchives = pgTable("gym_member_archives", {
  memberId: integer("member_id")
    .primaryKey()
    .references(() => gymMembers.id),
  archivedAt: datetime("archived_at", { mode: "date", fsp: 3 }).notNull(),
  archivedBy: integer("archived_by")
    .notNull()
    .references(() => gymAccounts.id),
  previousActive: boolean("previous_active").notNull(),
});

// Target IDs deliberately have no FK: consumed confirmations and audit events
// must remain valid after the confirmed test entity is removed.
export const gymActionPreviews = pgTable("gym_action_previews", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  actorId: integer("actor_id")
    .notNull()
    .references(() => gymAccounts.id),
  action: varchar("action", { length: 32 }).notNull(),
  entityType: varchar("entity_type", { length: 24 }).notNull(),
  entityId: integer("entity_id").notNull(),
  snapshotHash: varchar("snapshot_hash", { length: 64 }).notNull(),
  expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
  consumedAt: datetime("consumed_at", { mode: "date", fsp: 3 }),
});

export const gymManagementAudit = pgTable("gym_management_audit", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  actorId: integer("actor_id")
    .notNull()
    .references(() => gymAccounts.id),
  action: varchar("action", { length: 32 }).notNull(),
  entityType: varchar("entity_type", { length: 24 }).notNull(),
  entityId: integer("entity_id").notNull(),
  details: text("details").notNull(),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
});

// URL tags are configurable entry points, not a proof of physical presence.
// No row is created until the administrator configures the HTTPS app origin.
export const gymAttendanceTags = pgTable("gym_attendance_tags", {
  id: integer("id").primaryKey(),
  origin: varchar("origin", { length: 255 }).notNull(),
  checkInKey: varchar("check_in_key", { length: 64 }).notNull(),
  checkOutKey: varchar("check_out_key", { length: 64 }).notNull(),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
});

// An expiring confirmation binds a tag action to the authenticated account and
// attendance state. It is consumed atomically with the existing visit write.
export const gymNfcConfirmations = pgTable(
  "gym_nfc_confirmations",
  {
    tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => gymAccounts.id),
    memberId: integer("member_id")
      .notNull()
      .references(() => gymMembers.id),
    action: varchar("action", { length: 16 }).notNull(),
    tagKeyHash: varchar("tag_key_hash", { length: 64 }).notNull(),
    expectedVisitId: integer("expected_visit_id"),
    expectedLatestVisitId: integer("expected_latest_visit_id"),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
    expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
    consumedAt: datetime("consumed_at", { mode: "date", fsp: 3 }),
    result: text("result"),
  },
  table => [index("nfc_confirmation_member").on(table.memberId)]
);
