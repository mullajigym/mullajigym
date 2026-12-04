import "dotenv/config";
import { eq } from "drizzle-orm";
import * as S from "../drizzle/schema";
import { database, hashPassword } from "../server/gym/auth";
import { istDay, weekStart } from "../shared/gym";
if (process.env.GYMFLOW_LOCAL_PREVIEW !== "1")
  throw new Error("Sample data is only enabled in the local preview.");
const db = await database();
if ((await db.select().from(S.gymAccounts).limit(1)).length) {
  console.log("Preview is already initialized; existing records kept.");
  process.exit(0);
}
const password = process.env.PREVIEW_PASSWORD;
if (!password || password.length < 12) throw new Error("Set a unique PREVIEW_PASSWORD of at least 12 characters for optional fictional fixtures.");
const passwordHash = await hashPassword(password);
const today = istDay();
const year = Number(today.slice(0, 4));
const currentMonth = today.slice(0, 7);
const previous = new Date(`${currentMonth}-01T12:00:00Z`);
previous.setUTCMonth(previous.getUTCMonth() - 1);
const previousMonth = previous.toISOString().slice(0, 7);
const ist = (day: string, hour: number, minute = 0) =>
  new Date(
    `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:30`
  );
await db.transaction(async tx => {
  await tx
    .insert(S.gymSettings)
    .values({
      id: 1,
      gymName: "Mulla ji gym",
      joiningFee: null,
      monthlyFee: null,
      openDays: "0,1,2,3,4,5,6",
    });
  const [{ id: administratorId }] = await tx
    .insert(S.gymAccounts)
    .values({
      name: "Gym Administrator",
      login: "admin@gymflow.local",
      passwordHash,
      role: "admin",
    })
    .$returningId();
  await tx
    .insert(S.gymAccounts)
    .values({
      name: "Front Desk",
      login: "desk@gymflow.local",
      passwordHash,
      role: "frontdesk",
    });
  const names = [
    "Rahul Sharma",
    "Priya Nair",
    "Aman Patel",
    "Mira Desai",
    "Arjun Mehta",
    "Dev Malhotra",
    "Anika Rao",
    "Kabir Singh",
    "Vikram Shah",
  ];
  for (let index = 0; index < names.length; index++) {
    const name = names[index];
    const joinedOn = `${previousMonth}-01`;
    const firstDueOn = `${currentMonth}-${String(index < 5 ? 1 : 5).padStart(2, "0")}`;
    const [{ id }] = await tx
      .insert(S.gymMembers)
      .values({
        name,
        phone: `98765000${String(index + 1).padStart(2, "0")}`,
        joinedOn,
        firstDueOn,
        active: true,
      })
      .$returningId();
    await tx
      .insert(S.gymAccounts)
      .values({
        name,
        login: `${name.split(" ")[0].toLowerCase()}@gymflow.local`,
        passwordHash,
        role: "member",
        memberId: id,
      });
    // Historical sample charges are snapshots, never initial configured prices.
    const [{ id: chargeId }] = await tx
      .insert(S.gymCharges)
      .values({
        memberId: id,
        chargeKey: `monthly:${currentMonth}`,
        kind: "monthly",
        dueOn: firstDueOn,
        amount: 100000,
      })
      .$returningId();
    if (index < 3) {
      const paid = index === 2 ? 50000 : 100000;
      const [{ id: paymentId }] = await tx
        .insert(S.gymPayments)
        .values({
          memberId: id,
          receipt: `SAMPLE-${year}-${String(id).padStart(4, "0")}`,
          amount: paid,
          method: index === 1 ? "Cash" : "UPI",
          note: "Historical sample payment for preview",
          paidAt: ist(`${currentMonth}-01`, 9),
          recordedBy: administratorId,
        })
        .$returningId();
      await tx
        .insert(S.gymAllocations)
        .values({ chargeId, paymentId, amount: paid });
    }
    for (const chosenMonth of [previousMonth, currentMonth]) {
      const cursor = new Date(`${chosenMonth}-01T12:00:00Z`);
      while (cursor.toISOString().slice(0, 7) === chosenMonth) {
        const date = cursor.toISOString().slice(0, 10);
        const day = cursor.getUTCDate();
        if (
          date < today &&
          (day + index) % (index < 3 ? 7 : 3) !== 0 &&
          (index < 5 || day % 2 === 0)
        ) {
          const checkIn = ist(date, 18, 10 + index);
          const checkOut = new Date(
            checkIn.getTime() + (55 + index * 2) * 60000
          );
          await tx
            .insert(S.gymVisits)
            .values({ memberId: id, checkIn, checkOut, openMemberId: null });
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    }
    if (index < 3)
      await tx
        .insert(S.gymVisits)
        .values({
          memberId: id,
          checkIn: new Date(Date.now() - (55 - index * 12) * 60000),
          openMemberId: id,
        });
    for (const dayNumber of [3, 10, 17, 24]) {
      const measuredOn = `${previousMonth}-${String(dayNumber).padStart(2, "0")}`;
      await tx
        .insert(S.gymWeights)
        .values({
          memberId: id,
          measuredOn,
          weekStart: weekStart(measuredOn),
          kg: (78 + index * 1.2 - dayNumber / 35).toFixed(2),
        });
    }
    await tx
      .insert(S.gymWeights)
      .values({
        memberId: id,
        measuredOn: `${currentMonth}-01`,
        weekStart: weekStart(`${currentMonth}-01`),
        kg: (77.2 + index * 1.2).toFixed(2),
      });
    for (const [exercise, kg, reps] of [
      ["Bench press", 50 + index * 2.5, 8],
      ["Squat", 70 + index * 5, 6],
      ["Deadlift", 90 + index * 5, 5],
    ] as const) {
      await tx
        .insert(S.gymWorkouts)
        .values({
          memberId: id,
          performedOn: `${previousMonth}-24`,
          exercise,
          sets: 3,
          reps,
          weightKg: String(kg),
          note: "Sample workout",
        });
      await tx
        .insert(S.gymWorkouts)
        .values({
          memberId: id,
          performedOn: `${currentMonth}-01`,
          exercise,
          sets: 3,
          reps: reps + 2,
          weightKg: String(kg),
          note: "Sample workout",
        });
    }
  }
});
console.log(
  "Sample gym ready. Fees remain unset; preview accounts use the supplied PREVIEW_PASSWORD."
);
process.exit(0);
