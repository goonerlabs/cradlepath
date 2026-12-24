// An invented child. Run: npm run example, or npm run example:calendar > plan.ics
import { writeCalendar } from "./calendar/calendar-file.ts";
import { loadNigeriaSchedule } from "./schedule/load.ts";
import { planDoses } from "./schedule/plan.ts";

const today = "2030-05-20";
const plan = planDoses({
  schedule: loadNigeriaSchedule(),
  today,
  child: {
    birthDate: "2030-01-31",
    sex: "girl",
    given: ["bcg", "opv-0", "hepb-0"].map((doseId) => ({ doseId, date: "2030-01-31" }))
      .concat(["penta-1", "pcv-1", "opv-1", "rota-1", "ipv-1"].map((doseId) => ({ doseId, date: "2030-05-06" }))),
  },
});
if (process.argv.includes("--calendar")) {
  process.stdout.write(writeCalendar({ plan, today, calendarId: "example", childLabel: "Example child", generatedAt: new Date() }));
} else {
  for (const dose of plan.doses) {
    console.log(`${(dose.date ?? "no date").padEnd(11)} ${dose.status.padEnd(11)} ${dose.label.padEnd(24)} ${dose.reason}`);
  }
  console.log("\nNext visit:", plan.nextVisit);
}
