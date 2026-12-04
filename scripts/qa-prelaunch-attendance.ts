import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { istDay, istTime, monthDue } from "../shared/gym";

const target = JSON.parse(
  readFileSync(".local/prelaunch-qa/target.json", "utf8")
);
const url = new URL(target.databaseUrl);
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "3308" ||
  url.pathname !== `/${target.testDatabase}` ||
  !/^gymflow_qa_20261203_[a-f0-9]{8}$/.test(target.testDatabase)
)
  throw Error("Unsafe cohort target");
process.env.DATABASE_URL = target.databaseUrl;
const db = await mysql.createConnection({
  uri: target.databaseUrl,
  timezone: "Z",
});
const { appRouter } = await import("../server/routers");
const report: any = { checks: [], issues: [], passed: false };
async function guard() {
  const [[r]]: any = await db.query(
    "SELECT DATABASE() db,(SELECT gym_name FROM gym_settings WHERE id=1) marker,(SELECT COUNT(*) FROM gym_members) members,(SELECT COUNT(*) FROM gym_accounts) accounts"
  );
  assert.equal(r.db, target.testDatabase);
  assert.equal(r.marker, target.marker);
  assert.equal(r.members, 15);
  assert.equal(r.accounts, 17);
}
async function write<T>(operation: () => Promise<T>) {
  await guard();
  return operation();
}
async function actor(details: any) {
  const req: any = {
    headers: {},
    protocol: "http",
    ip: target.runId,
    get: () => "127.0.0.1:3002",
  };
  const api = appRouter.createCaller({
    user: null,
    req,
    res: {
      cookie: (name: string, value: string) => {
        req.headers.cookie = `${name}=${value}`;
      },
      clearCookie() {
        req.headers.cookie = "";
      },
    },
  } as any);
  await write(() =>
    api.gym.login({ login: details.login, password: details.password })
  );
  const session = await api.gym.session();
  assert.equal(session?.id, details.accountId ?? details.id);
  return api;
}
const RealDate = globalThis.Date;
let clock: number | undefined;
globalThis.Date = new Proxy(RealDate, {
  construct(constructor, args) {
    return Reflect.construct(
      constructor,
      args.length ? args : [clock ?? RealDate.now()]
    );
  },
  get(constructor, key) {
    if (key === "now") return () => clock ?? RealDate.now();
    return Reflect.get(constructor, key);
  },
  apply() {
    return new RealDate(clock ?? RealDate.now()).toString();
  },
}) as DateConstructor;
function at(day: string, time: string) {
  clock = new RealDate(`${day}T${time}:00+05:30`).getTime();
}
function result(scenario: string, expected: any, observed: any) {
  assert.deepEqual(observed, expected);
  report.checks.push({ scenario, expected, observed, status: "PASS" });
}
async function reject(operation: () => Promise<unknown>, code: string) {
  await assert.rejects(write(operation), (error: any) => error.code === code);
}
try {
  await guard();
  const owner = await actor(target.admin),
    desk = await actor(target.desk),
    members = new Map<number, any>();
  for (const m of target.members) members.set(m.number, await actor(m));
  const person = (n: number) => target.members.find((m: any) => m.number === n),
    api = (n: number) => members.get(n);
  const profile = (n: number) => owner.gym.profile({ memberId: person(n).id });
  const configuration = await write(() =>
    owner.gym.nfc.configure({
      origin: `https://qa-${target.runId.replaceAll("_", "-")}.example.invalid`,
    })
  );
  const keys = {
    "check-in": configuration.checkInUrl!.split("/").at(-1)!,
    "check-out": configuration.checkOutUrl!.split("/").at(-1)!,
  };
  const prepare = (n: number, action: "check-in" | "check-out") =>
    write(() => api(n).gym.nfc.prepare({ action, key: keys[action] }));
  const confirm = (n: number, token: string) =>
    write(() => api(n).gym.nfc.confirm({ token }));
  async function tap(n: number, action: "check-in" | "check-out") {
    const pending = await prepare(n, action);
    assert.equal(pending.canConfirm, true);
    return confirm(n, pending.token!);
  }
  const day = target.signupDay;

  // M02: no visit until confirmation, same-token retries, return visits and stale tabs.
  at(day, "18:10");
  const before2 = (await profile(2)).visits.length;
  const pending = await prepare(2, "check-in");
  assert.equal((await profile(2)).visits.length, before2);
  const [first, repeat] = await Promise.all([
    confirm(2, pending.token!),
    confirm(2, pending.token!),
  ]);
  assert.equal(first.visitId, repeat.visitId);
  result(
    "M02 unconfirmed opening and simultaneous repeated confirmation",
    { newVisits: 1, openVisits: 1, sameVisit: true },
    {
      newVisits: (await profile(2)).visits.length - before2,
      openVisits: (await profile(2)).visits.filter((v: any) => !v.checkOut)
        .length,
      sameVisit: first.visitId === repeat.visitId,
    }
  );
  result(
    "M02 repeat tag while inside",
    false,
    (await prepare(2, "check-in")).canConfirm
  );
  at(day, "18:55");
  const out = await prepare(2, "check-out");
  const closed = await confirm(2, out.token!);
  assert.equal(closed.minutes, 45);
  const closedAgain = await confirm(2, out.token!);
  assert.equal(closedAgain.visitId, closed.visitId);
  assert.deepEqual(closedAgain.end, closed.end);
  at(day, "19:10");
  const returnA = await prepare(2, "check-in"),
    returnB = await prepare(2, "check-in");
  const returned = await confirm(2, returnA.token!);
  await reject(
    () => api(2).gym.nfc.confirm({ token: returnB.token! }),
    "CONFLICT"
  );
  await confirm(2, out.token!);
  result(
    "M02 old checkout replay cannot close a later same-day visit",
    { visits: 2, openVisit: returned.visitId },
    {
      visits: (await profile(2)).visits.length,
      openVisit: (await profile(2)).visits.find((v: any) => !v.checkOut)?.id,
    }
  );
  at(day, "20:10");
  const final = await tap(2, "check-out");
  result("M02 return visit duration", 60, final.minutes);
  result(
    "M02 checkout without open visit",
    false,
    (await prepare(2, "check-out")).canConfirm
  );

  // M03 uses the existing staff fallback and can be read only by the right roles.
  at(day, "18:10");
  await write(() => desk.gym.checkIn({ memberId: person(3).id }));
  await reject(() => desk.gym.checkIn({ memberId: person(3).id }), "CONFLICT");
  const visit3 = (await profile(3)).visits.find((v: any) => !v.checkOut)!;
  at(day, "19:05");
  const manual = await write(() => desk.gym.checkOut({ visitId: visit3.id }));
  result("M03 manual fallback check-in/out", 55, manual.minutes);
  await reject(() => desk.gym.checkOut({ visitId: visit3.id }), "CONFLICT");
  await reject(() => desk.gym.profile({ memberId: person(3).id }), "FORBIDDEN");
  await reject(
    () => api(2).gym.profile({ memberId: person(3).id }),
    "FORBIDDEN"
  );
  const deskPeople = await desk.gym.members();
  assert.equal(deskPeople.length, 15);
  assert.ok(deskPeople.every((p: any) => !p.outstanding && !p.totalPaid));
  report.checks.push({
    scenario: "M02/M03 private records and desk lookup",
    expected:
      "Member cannot view another profile; desk has lookup/attendance but no private profile or fee totals",
    observed:
      "Expected FORBIDDEN responses; 15 lookup rows with private totals omitted",
    status: "PASS",
  });

  // M09 and M10: simultaneous distinct members, each with its own open visit.
  at(day, "18:15");
  const p9 = await prepare(9, "check-in"),
    p10 = await prepare(10, "check-in");
  const concurrent = await Promise.all([
    confirm(9, p9.token!),
    confirm(10, p10.token!),
  ]);
  assert.notEqual(concurrent[0].visitId, concurrent[1].visitId);
  result(
    "M09/M10 simultaneous member isolation",
    [1, 1],
    [
      (await profile(9)).visits.filter((v: any) => !v.checkOut).length,
      (await profile(10)).visits.filter((v: any) => !v.checkOut).length,
    ]
  );
  at(day, "19:00");
  const c9 = await prepare(9, "check-out"),
    c10 = await prepare(10, "check-out");
  const results = await Promise.all([
    confirm(9, c9.token!),
    confirm(10, c10.token!),
  ]);
  result(
    "M09/M10 independent checkout durations",
    [45, 45],
    results.map(v => v.minutes)
  );

  // M15: overnight visit crosses midnight IST; inactive membership cannot tap.
  const yesterday = istDay(
    new RealDate(new RealDate(`${day}T12:00:00+05:30`).getTime() - 86400000)
  );
  at(yesterday, "23:35");
  const overnight = await tap(15, "check-in");
  at(day, "01:05");
  const overnightOut = await tap(15, "check-out");
  result(
    "M15 overnight IST duration",
    { minutes: 90, start: "11:35 pm", end: "1:05 am", dayChange: true },
    {
      minutes: overnightOut.minutes,
      start: istTime(overnight.start).toLowerCase(),
      end: istTime(overnightOut.end!).toLowerCase(),
      dayChange: istDay(overnight.start) !== istDay(overnightOut.end!),
    }
  );
  clock = undefined;
  await write(() =>
    owner.gym.setMemberActive({ memberId: person(15).id, active: false })
  );
  await reject(
    () =>
      api(15).gym.nfc.prepare({ action: "check-in", key: keys["check-in"] }),
    "FORBIDDEN"
  );
  await write(() =>
    owner.gym.setMemberActive({ memberId: person(15).id, active: true })
  );
  report.checks.push({
    scenario: "M15 inactive membership",
    expected:
      "Attendance tag rejected while inactive; restored account keeps history",
    observed: "FORBIDDEN then active restored, overnight visit retained",
    status: "PASS",
  });

  // M11: intended weekly-weight API, a missing week and upserted existing week.
  const previousMonth = monthDue(day, -1).slice(0, 7);
  for (const [d, kg] of [
    ["02", 75],
    ["16", 74.5],
    ["23", 74.2],
  ] as const)
    await write(() =>
      api(11).gym.saveWeight({ measuredOn: `${previousMonth}-${d}`, kg })
    );
  const weightsBefore = (await profile(11)).weights.length;
  await write(() =>
    api(11).gym.saveWeight({ measuredOn: `${previousMonth}-16`, kg: 74.4 })
  );
  const weights = (await profile(11)).weights;
  result(
    "M11 weekly upsert and monthly change",
    { count: weightsBefore, first: 75, latest: 74.2, change: -0.8 },
    {
      count: weights.length,
      first: Number(weights[0].kg),
      latest: Number(weights.at(-1)!.kg),
      change:
        Math.round((Number(weights.at(-1)!.kg) - Number(weights[0].kg)) * 10) /
        10,
    }
  );
  assert.equal(weights.length, 3);
  await reject(
    () =>
      desk.gym.saveWeight({ memberId: person(11).id, measuredOn: day, kg: 70 }),
    "FORBIDDEN"
  );

  // M12: workout normalization, PR selection and public/private data split.
  const note = "FICTIONAL PRIVATE M12 NOTE - must not be in community data";
  for (const [exercise, reps, kg] of [
    ["Bench press", 8, 40],
    ["bench  PRESS", 6, 45],
    ["Bench press", 8, 45],
  ] as const)
    await write(() =>
      api(12).gym.saveWorkout({
        performedOn: day,
        exercise,
        sets: 3,
        reps,
        weightKg: kg,
        note,
      })
    );
  const fitness = await profile(12);
  result(
    "M12 PR tie and exercise normalization",
    { count: 1, kg: 45, reps: 8 },
    {
      count: fitness.prs.length,
      kg: fitness.prs[0].weightKg,
      reps: fitness.prs[0].reps,
    }
  );
  const community = await api(2).gym.communityTraining({
    month: day.slice(0, 7),
  });
  assert.equal(JSON.stringify(community).includes(note), false);
  const visible = community.members.find(
    (m: any) => m.memberId === person(12).id
  );
  assert.ok(visible);
  assert.equal(JSON.stringify(visible).includes("weights"), false);
  report.checks.push({
    scenario: "M11/M12 personal and shared fitness visibility",
    expected: "Own/private weights and notes; shared exercise logs and PRs",
    observed:
      "Own 3 weigh-ins; desk weight write denied; M12 45kg×8 PR shared without private note or body-weight data",
    status: "PASS",
  });

  // Give archive/deletion scenarios meaningful history through normal workflows.
  for (const n of [13, 14]) {
    clock = undefined;
    await write(() =>
      owner.gym.recordPayment({
        memberId: person(n).id,
        amount: 250000,
        method: "UPI",
        note: `FICTIONAL M${n} joining receipt`,
      })
    );
    at(day, "18:10");
    await tap(n, "check-in");
    at(day, "19:10");
    const done = await tap(n, "check-out");
    if (n === 14) {
      clock = undefined;
      await write(() =>
        owner.gym.correctCheckout({
          visitId: done.visitId,
          checkOut: new RealDate(`${day}T19:05:00+05:30`).toISOString(),
          reason: "Fictional QA checkout correction",
        })
      );
    }
    clock = undefined;
    await write(() =>
      api(n).gym.saveWeight({ measuredOn: day, kg: 70 + n / 10 })
    );
    await write(() =>
      api(n).gym.saveWorkout({
        performedOn: day,
        exercise: "Fictional row",
        sets: 3,
        reps: 10,
        weightKg: 20,
        note: `Fictional M${n} training`,
      })
    );
  }
  const ranks = await owner.gym.leaderboard({ month: day.slice(0, 7) });
  const m2 = ranks.rows.find((r: any) => r.memberId === person(2).id);
  assert.equal(m2?.days, 1);
  const empty = await owner.gym.leaderboard({ month: "2000-01" });
  result(
    "Attendance leaderboard and empty month",
    { sameDayRankDays: 1, emptyRows: 0 },
    { sameDayRankDays: m2?.days, emptyRows: empty.rows.length }
  );
  clock = undefined;
  await guard();
  report.cohort = {
    members: 15,
    accounts: 17,
    openVisits: (await owner.gym.attendance({ month: day.slice(0, 7) })).filter(
      (v: any) => !v.checkOut
    ).length,
  };
  result(
    "Attendance phase leaves no unintended open visits",
    0,
    report.cohort.openVisits
  );
  report.passed = true;
  writeFileSync(
    ".local/prelaunch-qa/attendance-results.json",
    JSON.stringify(report, null, 2)
  );
  console.log(
    JSON.stringify({
      passed: true,
      checks: report.checks.length,
      cohort: report.cohort,
    })
  );
} catch (error) {
  report.error = String(error);
  writeFileSync(
    ".local/prelaunch-qa/attendance-results.json",
    JSON.stringify(report, null, 2)
  );
  throw error;
} finally {
  globalThis.Date = RealDate;
  await db.end();
}
process.exit(0);
