import { Router, json } from "express";
import { z, ZodError } from "zod";
import { TRPCError } from "@trpc/server";
import { parse } from "cookie";
import { gymRouter } from "../gym/router";
import {
  readSession,
  sessionToken,
  SESSION_COOKIE,
  tokenHash,
  cookieOptions,
} from "../gym/auth";
import { sessionDuration } from "../../shared/session-policy";
import {
  accountLinkSchema,
  accountLinkRoutes,
  accountCapabilities,
  ownMemberAccount,
} from "../gym/account-links";
import { appOrigin } from "../_core/hosting";
import { getPool } from "../postgres/db";
import { MemberStore, fail } from "./store";
import { memberState } from "./state";
import { attendanceEvent, saveAttendance } from "./attendance";
import { expenseBillSchema } from "../gym/expense-bills";
import { monthlyGoalProgress } from "../../member-client/shared/weight-goal";
import { csrfFor, safeAccount } from "./identity";
import { publicQuickAuth, protectedQuickAuth } from "./quick-auth";
import { profileSchema, types } from "./schemas";
import { memberSchema } from "./profile-schema";
import {
  clubPlan,
  clubWorkoutId,
  splitDays,
  monthlyBodyBadge,
} from "../../member-client/shared/club";
import { localDay, addDays, weekday } from "../../member-client/shared/domain";
import { personalRecords } from "../../shared/gym";
const identity = z.string().regex(/^[a-zA-Z0-9:_-]{1,150}$/);
const attempts = new Map<string, { count: number; until: number }>();
function rate(key: string, limit: number) {
  const now = Date.now();
  if (attempts.size > 10000)
    for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
  const old = attempts.get(key);
  if (!old && attempts.size >= 10000) fail("Try again shortly.", 429);
  const next = old && old.until > now ? old : { count: 0, until: now + 60000 };
  if (++next.count > limit) fail("Too many requests. Try again shortly.", 429);
  attempts.set(key, next);
}
export async function memberAppRouter() {
  const router = Router(),
    pool = await getPool(),
    store = new MemberStore(pool),
    origin = appOrigin();
  if (!origin) throw new Error("The member app requires APP_ORIGIN.");
  await pool.query(expenseBillSchema);
  await pool.query(accountLinkSchema);
  router.use(json({ limit: "256kb" }));
  const wrap =
    (run: (req: any, res: any) => Promise<any>) =>
    (req: any, res: any, next: any) => {
      void run(req, res).catch(next);
    };
  const caller = (req: any, res: any) =>
    gymRouter.createCaller({
      req,
      res,
      user: null,
      requestId: res.locals.requestId,
      memberAccount: req.memberAccount,
    });
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!["GET", "HEAD"].includes(req.method) && req.get("Origin") !== origin)
      return res.status(403).json({ error: "Request origin is not allowed." });
    if (req.body && Buffer.byteLength(JSON.stringify(req.body)) > 256 * 1024)
      return res.status(413).json({ error: "This request is too large." });
    next();
  });
  router.get(
    "/health",
    wrap(async (_req, res) => {
      let ready = false;
      try {
        // Zero-row reads verify required columns and runtime SELECT permissions,
        // without returning personal records or making a readiness check write data.
        await pool.query(`SELECT p.account_id,p.member_id,p.preferences,p.plan,p.updated_at,
    i.id,i.type,i.data,i.version,i.created_at,i.updated_at,
    r.key,r.item_id,l.set_index,l.workout_id,l.source_hash,
    k.id,k.public_key,k.counter,k.transports,k.password_stamp,
    c.id,c.purpose,c.challenge,c.expires_at,d.token_hash,d.password_stamp,d.expires_at
    FROM gym_member_app_profiles p
    CROSS JOIN gym_member_app_items i CROSS JOIN gym_member_app_receipts r
    CROSS JOIN gym_member_app_workout_links l CROSS JOIN gym_member_app_passkeys k
    CROSS JOIN gym_member_app_challenges c CROSS JOIN gym_member_app_devices d
    WHERE false`);
        await pool.query(
          "SELECT staff_account_id,member_account_id,member_id,active FROM gym_account_member_links WHERE false"
        );
        ready = true;
      } catch {
        /* A missing migration or unavailable database is not ready. */
      }
      res.status(ready ? 200 : 503).json({
        status: ready ? "ok" : "not_ready",
        app: "Mullaji Gym",
        memberAppVersion: "0.7.1",
      });
    })
  );
  router.use("/auth", (req, res, next) => {
    try {
      rate("auth:" + req.ip, 60);
      next();
    } catch (e) {
      next(e);
    }
  });
  router.post(
    "/auth/login",
    wrap(async (req, res) => {
      const input = z
        .object({
          username: z.string().trim().min(1).max(190),
          password: z.string().min(1).max(128),
          rememberDevice: z.boolean().optional(),
        })
        .strict()
        .parse(req.body);
      await caller(req, res).login({
        login: input.username,
        password: input.password,
      });
      const row = (
        await pool.query(
          "SELECT id,name,login,role FROM gym_accounts WHERE login=$1",
          [input.username.toLowerCase()]
        )
      ).rows[0];
      const cookie = [res.getHeader("set-cookie")]
        .flat()
        .map(String)
        .find(c => c.startsWith(SESSION_COOKIE + "="));
      const token = cookie ? parse(cookie)[SESSION_COOKIE] : null;
      if (!row || !token)
        fail("Sign in could not complete. Please try again.", 500);
      if (input.rememberDevice) {
        const maxAge = sessionDuration(true, row.role);
        await pool.query(
          "UPDATE gym_sessions SET expires_at=$1 WHERE token_hash=$2 AND account_id=$3",
          [new Date(Date.now() + maxAge), tokenHash(token), row.id]
        );
        res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge });
      }
      res.json({
        user: safeAccount(await accountCapabilities(row)),
        csrf: csrfFor(token),
      });
    })
  );
  publicQuickAuth(router, pool, origin, wrap);
  router.use((req: any, res, next) => {
    wrap(async (req, res) => {
      const account = await readSession(req);
      if (!account) fail("Sign in to access your records.", 401);
      req.account = account;
      req.csrf = csrfFor(sessionToken(req)!);
      if (
        !["GET", "HEAD"].includes(req.method) &&
        req.get("X-CSRF-Token") !== req.csrf
      )
        fail("Reload and try again.", 403);
      rate("member:" + account.id, 240);
      next();
    })(req, res, next);
  });
  router.get(
    "/auth/me",
    wrap(async (req, res) =>
      res.json({ user: safeAccount(req.account), csrf: req.csrf })
    )
  );
  router.post(
    "/auth/logout",
    wrap(async (req, res) => {
      await caller(req, res).logout();
      res.json({ ok: true });
    })
  );
  protectedQuickAuth(router, pool, origin, wrap);
  accountLinkRoutes(router, pool, wrap);
  router.use((req: any, res, next) => {
    wrap(async () => {
      if (req.account.role !== "member") {
        const own = await ownMemberAccount(pool, req.account.id);
        if (own) {
          req.memberAccount = own;
          req.account = own;
        }
      }
      next();
    })(req, res, next);
  });
  router.use((req: any, res, next) => {
    if (req.account.role !== "member" || !req.account.memberId)
      return res.status(403).json({
        error: "Use the existing club workspace for staff operations.",
      });
    next();
  });
  router.get(
    "/state",
    wrap(async (req, res) =>
      res.json(await memberState(store, req.account, caller(req, res)))
    )
  );
  router.get(
    "/gym/progress",
    wrap(async (req, res) => {
      const gym = caller(req, res),
        selection = z
          .discriminatedUnion("view", [
            z.object({ view: z.literal("weekly"), week: z.string() }).strict(),
            z
              .object({ view: z.literal("monthly"), month: z.string() })
              .strict(),
          ])
          .parse(req.query);
      const report = await gym.progress.report(selection);
      const profile = await gym.profile({});
      res.json({
        report,
        personalRecords: personalRecords(profile.workouts),
        connection: "LIVE_GYMFLOW",
      });
    })
  );
  router.put(
    "/profile",
    wrap(async (req, res) => {
      const profile = profileSchema.parse(req.body);
      await store.transaction(req.account, async tx => {
        await store.profile(tx, req.account);
        await tx.query(
          "UPDATE gym_member_app_profiles SET preferences=$1::jsonb,updated_at=now() WHERE account_id=$2",
          [JSON.stringify(profile), req.account.id]
        );
      });
      res.json({ profile });
    })
  );
  router.put(
    "/member/profile",
    wrap(async (req, res) => {
      const input = memberSchema.parse(req.body);
      const member = await store.transaction(req.account, async tx => {
        const previous = await store.profile(tx, req.account),
          today = localDay(new Date(), "Asia/Kolkata");
        const latestWeight = (
          await tx.query(
            "SELECT kg FROM gym_weights WHERE member_id=$1 AND measured_on<=$2 ORDER BY measured_on DESC,id DESC LIMIT 1",
            [req.account.memberId, today]
          )
        ).rows[0];
        const retained = Object.fromEntries(
          [
            "goalKg",
            "proteinReminderTimes",
            "waterPortionMl",
            "measurementTime",
            "reminderSetupDone",
          ]
            .filter(
              key => !(key in req.body) && previous.member?.[key] !== undefined
            )
            .map(key => [key, previous.member![key]])
        );
        const goalKg =
          "goalKg" in req.body
            ? input.goalKg
            : (previous.member?.goalKg ?? null);
        const sameGoal = previous.member?.goalKg === goalKg;
        const value = {
          ...input,
          ...retained,
          goalKg,
          ...(input.trainingPlan
            ? {
                days: splitDays[input.trainingPlan],
                frequency: input.trainingPlan === "FULL2" ? 2 : 1,
              }
            : {}),
          startedOn: previous.member?.startedOn || today,
          goalBaselineKg: sameGoal
            ? previous.member?.goalBaselineKg ||
              previous.member?.initialKg ||
              input.initialKg
            : Number(latestWeight?.kg || input.initialKg),
          goalStartedOn: sameGoal
            ? previous.member?.goalStartedOn ||
              previous.member?.startedOn ||
              today
            : today,
        };
        await tx.query(
          "UPDATE gym_member_app_profiles SET plan=$1::jsonb,updated_at=now() WHERE account_id=$2",
          [JSON.stringify(value), req.account.id]
        );
        if (!previous.member) {
          const row = await store.create(
            tx,
            req.account,
            "weight",
            {
              date: today,
              kg: input.initialKg,
              heightCm: input.initialCm,
              notes: "Initial member profile",
            },
            "member_measure_" + today
          );
          await store.syncWeight(tx, req.account, row.data, row.id);
        }
        return value;
      });
      res.json({ member });
    })
  );
  router.post(
    "/member/measurement",
    wrap(async (req, res) => {
      const input = z
        .object({
          kg: z.number().min(30).max(300),
          heightCm: z.number().min(120).max(230),
        })
        .strict()
        .parse(req.body);
      const saved = await store.transaction(req.account, async tx => {
        const profile = await store.profile(tx, req.account);
        if (!profile.member) fail("Set up your member profile first.");
        const today = localDay(new Date(), "Asia/Kolkata"),
          monday = addDays(today, -((weekday(today) + 6) % 7)),
          all = await store.all(tx, req.account),
          old = all.find(
            i =>
              i.type === "weight" &&
              i.data.heightCm &&
              i.data.date >= monday &&
              i.data.date <= today
          );
        const value = {
          ...old?.data,
          ...input,
          date: today,
          notes: old?.data.notes || "Weekly member check-in",
        };
        const row = old
          ? await store.write(
              tx,
              req.account,
              old.id,
              "weight",
              value,
              old.version
            )
          : await store.create(
              tx,
              req.account,
              "weight",
              value,
              "member_measure_" + monday
            );
        await store.syncWeight(tx, req.account, row.data, row.id);
        return row;
      });
      res.json({ item: saved });
    })
  );
  router.post(
    "/member/workout",
    wrap(async (req, res) => {
      const { date } = z
        .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
        .strict()
        .parse(req.body);
      const row = await store.transaction(req.account, async tx => {
        const { member } = await store.profile(tx, req.account);
        if (!member) fail("Set up your profile first.");
        const today = localDay(new Date(), "Asia/Kolkata");
        if (date < today || date > addDays(today, 14))
          fail("Choose a scheduled day in the next two weeks.");
        const plan = clubPlan(member, date);
        if (!plan) fail("This is a recovery day.");
        const id = clubWorkoutId(member, date);
        return (
          (await store.get(tx, req.account, id)) ||
          (await store.create(tx, req.account, "workout", plan, id))
        );
      });
      res.json({ item: row });
    })
  );
  router.post(
    "/items/:type",
    wrap(async (req, res) => {
      if (!types.includes(req.params.type))
        fail("Collection unavailable.", 404);
      const body = z
        .object({
          id: identity.optional(),
          data: z.record(z.string(), z.unknown()),
          idempotencyKey: z.string().min(8).max(150).optional(),
        })
        .strict()
        .parse(req.body);
      if (body.id?.startsWith("club_"))
        fail("This record ID is reserved.", 400);
      const saved = await store.transaction(req.account, async tx => {
        if (body.idempotencyKey) {
          const previous = (
            await tx.query(
              "SELECT item_id FROM gym_member_app_receipts WHERE account_id=$1 AND key=$2",
              [req.account.id, body.idempotencyKey]
            )
          ).rows[0];
          if (previous) {
            const row = await store.get(tx, req.account, previous.item_id);
            if (!row) fail("This saved action was removed.", 409);
            return row;
          }
        }
        const row = await store.create(
          tx,
          req.account,
          req.params.type,
          body.data,
          body.id
        );
        if (row.type === "weight")
          await store.syncWeight(tx, req.account, row.data, row.id);
        if (body.idempotencyKey)
          await tx.query(
            "INSERT INTO gym_member_app_receipts(account_id,key,item_id) VALUES($1,$2,$3)",
            [req.account.id, body.idempotencyKey, row.id]
          );
        return row;
      });
      res.status(201).json({ item: saved });
    })
  );
  router.patch(
    "/items/:id",
    wrap(async (req, res) => {
      const id = identity.parse(req.params.id),
        body = z
          .object({
            version: z.number().int().positive(),
            data: z.record(z.string(), z.unknown()),
          })
          .strict()
          .parse(req.body);
      const row = await store.transaction(req.account, tx =>
        store.update(tx, req.account, id, body.data, body.version)
      );
      res.json({ item: row });
    })
  );
  router.delete(
    "/items/:id",
    wrap(async (req, res) => {
      const id = identity.parse(req.params.id);
      await store.transaction(req.account, async tx => {
        const previous = await store.get(tx, req.account, id);
        const old = await store.reconcile(tx, req.account, id);
        if (!old) fail("Record unavailable.", 404);
        if (old.version !== previous?.version)
          fail("The club changed this record. Reload before removing it.", 409);
        if (old.data.sourceReadOnly)
          fail(
            "Review this source record in the existing club workspace.",
            409
          );
        if (old.type === "weight")
          fail(
            "Use the weekly check-in or existing club records to correct measurements."
          );
        if (old.type === "workout")
          await store.syncWorkout(tx, req.account, {
            ...old,
            data: { ...old.data, status: "PENDING" },
          });
        await tx.query(
          "DELETE FROM gym_member_app_items WHERE account_id=$1 AND id=$2",
          [req.account.id, id]
        );
      });
      res.json({ ok: true });
    })
  );
  router.post(
    "/actions/:id",
    wrap(async (req, res) => {
      const id = identity.parse(req.params.id),
        { action } = z
          .object({
            action: z.enum(["start", "complete", "skip", "undo", "restore"]),
          })
          .strict()
          .parse(req.body);
      res.json({
        item: await store.transaction(req.account, tx =>
          store.action(tx, req.account, id, action)
        ),
      });
    })
  );
  router.get(
    "/club/receipt/:id",
    wrap(async (req, res) => {
      const id = z.coerce.number().int().positive().parse(req.params.id),
        profile = await caller(req, res).profile({}),
        payment = profile.fees.payments.find(p => p.id === id);
      if (!payment) fail("Receipt unavailable.", 404);
      res.json({
        receipt: payment.receipt,
        amount: payment.amount,
        method: payment.method,
        reference: payment.note,
        paidAt: payment.paidAt,
        name: profile.person.name,
        allocations: profile.fees.allocations
          .filter(a => a.paymentId === id)
          .map(a => ({
            amount: a.amount,
            title:
              profile.fees.charges.find(c => c.id === a.chargeId)?.kind ===
              "joining"
                ? "Joining fee"
                : "Monthly membership",
            dueOn: profile.fees.charges.find(c => c.id === a.chargeId)?.dueOn,
          })),
        scope: "LIVE_GYMFLOW",
      });
    })
  );
  router.post(
    "/club/attendance/events",
    wrap(async (req, res) => {
      res.json(
        await saveAttendance(
          store,
          req.account,
          attendanceEvent.parse(req.body)
        )
      );
    })
  );
  router.post(
    "/club/nfc/prepare",
    wrap(async (req, res) => {
      const input = z
        .object({ key: z.string().regex(/^[a-f0-9]{64}$/) })
        .strict()
        .parse(req.body);
      const value = await caller(req, res).nfc.prepare(input);
      res.json({
        token: value.token,
        action: value.validAction,
        expires: value.expiresAt.getTime(),
        openVisit: value.openVisit,
      });
    })
  );
  router.post(
    "/club/nfc/confirm",
    wrap(async (req, res) => {
      const input = z
        .object({
          token: z.string().regex(/^[a-f0-9]{64}$/),
          action: z.enum(["check-in", "check-out"]),
        })
        .strict()
        .parse(req.body);
      const value = await caller(req, res).nfc.confirm(input);
      res.json({
        ...value,
        visit: { id: value.visitId, checkIn: value.start, checkOut: value.end },
      });
    })
  );
  router.get(
    "/club/leaderboard",
    wrap(async (req, res) => {
      const { month } = z
          .object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })
          .strict()
          .parse(req.query),
        today = localDay(new Date(), "Asia/Kolkata");
      if (month > today.slice(0, 7)) fail("Choose a current or past month.");
      const people = (
        await pool.query(
          "SELECT p.account_id,p.member_id,p.plan,p.preferences->>'displayName' display_name,m.name FROM gym_member_app_profiles p JOIN gym_members m ON m.id=p.member_id LEFT JOIN gym_member_archives x ON x.member_id=m.id WHERE (p.plan->>'leaderboardOptIn')::boolean IS TRUE AND m.active=true AND x.member_id IS NULL"
        )
      ).rows;
      const ids = people.map(p => p.member_id),
        attendance = (
          await pool.query(
            "SELECT member_id,COUNT(DISTINCT (check_in AT TIME ZONE 'Asia/Kolkata')::date)::integer n FROM gym_visits WHERE member_id=ANY($1::integer[]) AND to_char(check_in AT TIME ZONE 'Asia/Kolkata','YYYY-MM')=$2 AND check_in<=now() GROUP BY member_id",
            [ids, month]
          )
        ).rows,
        training = (
          await pool.query(
            "SELECT member_id,COUNT(DISTINCT performed_on)::integer n FROM gym_workouts WHERE member_id=ANY($1::integer[]) AND to_char(performed_on,'YYYY-MM')=$2 AND performed_on<=current_date GROUP BY member_id",
            [ids, month]
          )
        ).rows;
      const bodies = (
        await pool.query(
          "SELECT account_id,data FROM gym_member_app_items WHERE account_id=ANY($1::integer[]) AND type='weight' AND data->>'date' LIKE $2 AND data->>'date'<=$3",
          [
            people.filter(p => p.plan.bodyBadgeOptIn).map(p => p.account_id),
            month + "%",
            today,
          ]
        )
      ).rows;
      const rows = people
        .map(p => ({
          memberNumber: p.member_id,
          name: p.display_name || p.name,
          attendanceDays:
            attendance.find(r => r.member_id === p.member_id)?.n || 0,
          trainingDays: training.find(r => r.member_id === p.member_id)?.n || 0,
          bodyBadge: p.plan.bodyBadgeOptIn
            ? monthlyBodyBadge(
                p.plan,
                bodies
                  .filter(b => b.account_id === p.account_id)
                  .map(b => ({ type: "weight", data: b.data }) as any),
                month
              )
            : null,
          goalProgress: p.plan.bodyBadgeOptIn
            ? monthlyGoalProgress(
                p.plan,
                bodies
                  .filter(b => b.account_id === p.account_id)
                  .map(b => ({ type: "weight", data: b.data }) as any),
                month
              )
            : null,
          isYou: p.account_id === req.account.id,
        }))
        .sort(
          (a, b) =>
            b.attendanceDays - a.attendanceDays ||
            b.trainingDays - a.trainingDays ||
            a.memberNumber - b.memberNumber
        );
      res.json({ month, rows, scope: "LIVE_GYMFLOW", bodyValuesPrivate: true });
    })
  );
  router.get(
    "/export",
    wrap(async (req, res) => {
      res.set(
        "Content-Disposition",
        'attachment; filename="mullaji-gym-records.json"'
      );
      res.json({
        format: "mullaji-gym-live-1",
        ...(await memberState(store, req.account, caller(req, res), true)),
      });
    })
  );
  router.use((_req, res) =>
    res.status(404).json({ error: "Member endpoint unavailable." })
  );
  router.use((error: any, _req: any, res: any, _next: any) => {
    const code =
      error instanceof TRPCError
        ? (
            {
              UNAUTHORIZED: 401,
              FORBIDDEN: 403,
              BAD_REQUEST: 400,
              CONFLICT: 409,
              PRECONDITION_FAILED: 422,
              TOO_MANY_REQUESTS: 429,
            } as Record<string, number>
          )[error.code] || 500
        : error instanceof ZodError
          ? 400
          : typeof error.status === "number"
            ? error.status
            : 500;
    if (code >= 500)
      console.error(
        "[member-app]",
        res.locals.requestId || "",
        typeof error.code === "string" ? error.code : "INTERNAL"
      );
    res.status(code).json({
      error:
        code >= 500
          ? "The member app could not complete this request. Try again shortly."
          : error instanceof ZodError
            ? "Check the entered values and try again."
            : error.message,
    });
  });
  return router;
}
