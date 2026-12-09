import { readFile, writeFile, mkdir } from "node:fs/promises";
const fixtures = JSON.parse(
  await readFile("qa-results/policy-ui-fixtures.json", "utf8")
);
if (
  fixtures.length !== 3 ||
  !fixtures.every(
    f =>
      f.login.startsWith("attendance-qa-policy-") &&
      f.password === "Fictional-Policy!2026"
  )
)
  throw Error("Expected fictional policy fixtures");
await mkdir(".local", { recursive: true });
await writeFile(
  ".local/policy-ui-run.js",
  (await readFile("qa/attendance-policy-browser.js", "utf8")).replace(
    /\/\*__FIXTURES__\*\/\s*null/,
    JSON.stringify(fixtures)
  )
);
const member = fixtures[2];
const saved = await fetch(
  "http://localhost:4120/api/member-app/member/profile",
  {
    method: "PUT",
    headers: {
      Origin: "http://localhost:4120",
      "Content-Type": "application/json",
      Cookie: member.cookie,
      "X-CSRF-Token": member.csrf,
    },
    body: JSON.stringify({
      goal: "FIT",
      frequency: 1,
      days: [1],
      age: 30,
      sex: "MALE",
      activity: "MODERATE",
      initialKg: 68,
      initialCm: 175,
      goalKg: 68,
      trainingPlan: "SPLIT6",
      reminderSetupDone: true,
    }),
  }
);
if (!saved.ok) throw Error("Fictional native profile setup failed");
await writeFile(
  ".local/native-policy-run.js",
  (await readFile("qa/native-offline-browser.js", "utf8")).replace(
    /\/\*__FIXTURE__\*\/\s*null/,
    JSON.stringify(member)
  )
);
console.log(
  "Prepared fictional loopback web/native UI cases; no production target."
);
