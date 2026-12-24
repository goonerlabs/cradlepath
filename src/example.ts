// An invented child. Run: npm run example
import { loadNigeriaSchedule } from "./schedule/load.ts";
import { planDoses } from "./schedule/plan.ts";

const plan = planDoses({
  schedule: loadNigeriaSchedule(),
  today: "2030-05-20",
  child: {
    birthDate: "2030-01-31",
    sex: "girl",
    given: ["bcg", "opv-0", "hepb-0"].map((doseId) => ({ doseId, date: "2030-01-31" }))
      .concat(["penta-1", "pcv-1", "opv-1", "rota-1", "ipv-1"].map((doseId) => ({ doseId, date: "2030-05-06" }))),
  },
});
for (const dose of plan.doses) {
  console.log(`${(dose.date ?? "no date").padEnd(11)} ${dose.status.padEnd(11)} ${dose.label.padEnd(24)} ${dose.reason}`);
}
console.log("\nNext visit:", plan.nextVisit);
