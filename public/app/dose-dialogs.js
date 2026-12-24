import { call } from "./api.js";
import { clinicToday, showDate } from "./dates.js";
import { el, choice, field, form, openDialog, textOf } from "./dom.js";

/** @typedef {import("./child-page.js").Context} Context @typedef {import("./child-page.js").Dose} Dose */

/** @param {Context} context @param {{ date?: string, place?: string | undefined }} [given] */
function dateAndPlace({ child }, given) {
  return [
    field("Date on the card", { name: "date", type: "date", required: true, min: child.birthDate, max: clinicToday(), value: given?.date ?? "" }),
    field("Clinic", { name: "place", maxLength: 120, value: given?.place ?? "", autocomplete: "off" }, "You can leave this empty."),
  ];
}

/** An empty text is left out, because the server keeps "not known" and not an empty text. @param {FormData} data */
function doseFrom(data) {
  const [place, batchNumber] = [textOf(data, "place"), textOf(data, "batchNumber")];
  return { date: textOf(data, "date"), ...(place && { place }), ...(batchNumber && { batchNumber }) };
}

/** Records the vaccines of one visit together. @param {Context} context @param {Dose[]} doses */
export function openVisit(context, doses) {
  const boxes = new Map(doses.map((dose) => [dose.doseId, choice(dose.label, { name: "dose", value: dose.doseId, checked: true })]));
  openDialog("Record vaccines", (close) => [
    form(
      {
        button: "Save to the card",
        onCancel: () => { close(); void context.reload(); },
        send: async (data) => {
          const doseIds = data.getAll("dose").map(String);
          if (doseIds.length === 0) throw new Error("Choose at least one vaccine.");
          for (const doseId of doseIds) {
            await call("POST", `/children/${context.child.id}/doses`, { doseId, ...doseFrom(data) });
            // A saved dose leaves the list, so that a second try after an error sends only the others.
            boxes.get(doseId)?.remove();
          }
          close();
          await context.reload();
        },
      },
      el("fieldset", {}, el("legend", {}, "Which vaccines are on the card?"), ...boxes.values()),
      ...dateAndPlace(context),
    ),
  ]);
}

/** @param {Context} context @param {Dose} dose */
export function openDose(context, dose) {
  const { child, reload } = context;
  const given = child.given.find((entry) => entry.doseId === dose.doseId);
  const doses = `/children/${child.id}/doses`;
  openDialog(dose.label, (close) => {
    const finish = async () => { close(); await reload(); };
    const when = given ? `Given on ${showDate(given.date)}.` : dose.date ? `Planned for ${showDate(dose.date)}.` : "";
    return [
      el("p", {}, `Protects against ${dose.protectsAgainst}.`),
      el("p", {}, [when, dose.reason, ...dose.checks].filter(Boolean).join(" ")),
      form(
        {
          button: given ? "Save the correction" : "Save to the card",
          onCancel: close,
          send: async (data) => {
            await (given ? call("PUT", `${doses}/${dose.doseId}`, doseFrom(data)) : call("POST", doses, { doseId: dose.doseId, ...doseFrom(data) }));
            await finish();
          },
        },
        ...dateAndPlace(context, given),
        field("Batch number", { name: "batchNumber", maxLength: 40, value: given?.batchNumber ?? "", autocomplete: "off" }, "You can leave this empty."),
      ),
      given && form({ button: "Remove from the card", danger: true, send: async () => { await call("DELETE", `${doses}/${dose.doseId}`); await finish(); } },
        el("p", { className: "hint" }, "Only if it was recorded by mistake.")),
    ];
  });
}
