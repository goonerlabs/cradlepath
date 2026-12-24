import { call } from "./api.js";
import { photosSection } from "./card-photos.js";
import { detailsForm } from "./children-pages.js";
import { clinicToday, showAge, showDate } from "./dates.js";
import { el, form, openDialog } from "./dom.js";
import { ageGuidance, visitChecklist } from "./guidance.js";
import { openDose, openVisit } from "./dose-dialogs.js";

/**
 * @typedef {{ doseId: string, label: string, protectsAgainst: string, status: "given" | "late" | "due" | "upcoming" | "ask-clinic",
 *   date?: string, reason: string, checks: string[], confirmed: boolean }} Dose
 * @typedef {{ doses: Dose[], nextVisit?: { date: string, doseIds: string[] } }} Plan
 * @typedef {{ doseId: string, date: string, place?: string, batchNumber?: string }} GivenDose
 * @typedef {import("./children-pages.js").Details & { id: string, given: GivenDose[] }} Child
 * @typedef {{ child: Child, plan: Plan, reload: () => Promise<void> }} Context
 */

const MARKS = { given: "Given", late: "Late", due: "Due now", upcoming: "Next", "ask-clinic": "Ask" };

/** @param {string} id @param {() => Promise<void>} reload @returns {Promise<Node[]>} */
export async function showChild(id, reload) {
  const path = `/children/${encodeURIComponent(id)}`;
  const [child, plan, link, { photos }] = await Promise.all([call("GET", path), call("GET", `${path}/plan`), call("GET", `${path}/calendar-link`), call("GET", `${path}/photos`)]);
  /** @type {Context} */
  const context = { child, plan, reload };
  return [
    el("h1", {}, child.label),
    el("p", { className: "quiet" }, `${showAge(child.birthDate, clinicToday())}. Born ${showDate(child.birthDate)}.`),
    ...nextVisit(context),
    el("section", { className: "print" }, el("h2", {}, "Vaccine card"), el("p", { className: "hint" }, "Press a vaccine to record, correct or remove it."), card(context),
      !plan.doses.every((/** @type {Dose} */ dose) => dose.confirmed) && el("p", { className: "hint" }, "These dates come from a draft guide and are not confirmed. Compare them with the paper card."),
      el("div", { className: "actions" }, el("button", { type: "button", className: "second", onclick: () => window.print() }, "Print the card"))),
    photosSection({ path, photos, reload }),
    ...(plan.nextVisit ? [visitChecklist(plan.doses)] : []),
    ...ageGuidance(child.birthDate, clinicToday()),
    calendarSection(path, link.createdAt !== null, reload),
    sharingSection(path, child, reload),
  ];
}

/** @param {Context} context @returns {Node[]} */
function nextVisit(context) {
  const { nextVisit: visit, doses } = context.plan;
  if (!visit) return [el("p", {}, "No dose is left to plan.")];
  const due = doses.filter((dose) => visit.doseIds.includes(dose.doseId));
  const isNow = visit.date <= clinicToday();
  const late = due.some((dose) => dose.status === "late");
  return [
    el("div", { className: "next" },
      el("h2", {}, late ? "Some vaccines are late. Go to the clinic" : isNow ? "Go to the clinic" : "Next clinic visit"),
      el("div", { className: "date" }, isNow ? "as soon as you can" : showDate(visit.date)),
      el("ul", {}, ...due.map((dose) => el("li", {}, dose.label))),
      el("div", { className: "actions" }, el("button", { type: "button", onclick: () => openVisit(context, due) }, "Record these vaccines"))),
  ];
}

/** One group for each day, in the order of the paper card. Doses without a date come last. @param {Context} context */
function card(context) {
  /** @type {Map<string, Dose[]>} */
  const visits = new Map();
  for (const dose of context.plan.doses) {
    const key = `${dose.date ?? "9999"} ${dose.status === "given" ? "given" : "open"}`;
    visits.set(key, [...(visits.get(key) ?? []), dose]);
  }
  const groups = [...visits].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, doses]) => doses);
  return el("div", { className: "card" }, ...groups.map((doses) => visitGroup(context, doses)));
}

/** @param {Context} context @param {Dose[]} doses */
function visitGroup(context, doses) {
  const [first] = doses;
  const canRecordTogether = doses.length > 1 && (first?.status === "late" || first?.status === "due");
  return el("div", { className: "visit" },
    el("div", { className: "visit-head" },
      el("h3", {}, first?.date ? showDate(first.date) : "Ask the health worker"),
      canRecordTogether && el("button", { type: "button", className: "link", onclick: () => openVisit(context, doses) }, "Record this visit")),
    el("ul", {}, ...doses.map((dose) => el("li", {}, doseRow(context, dose)))));
}

/** @param {Context} context @param {Dose} dose */
function doseRow(context, dose) {
  const note = dose.status === "ask-clinic" ? `${dose.reason} If it is on the card, press here to record it.` : dose.checks[0] ?? `Protects against ${dose.protectsAgainst}.`;
  return el("button", { type: "button", className: "dose", onclick: () => openDose(context, dose) },
    el("span", {}, el("strong", {}, dose.label), el("span", { className: "hint" }, note)),
    el("span", { className: `mark ${dose.status}` }, MARKS[dose.status]));
}

/** @param {string} path @param {boolean} hasLink @param {() => Promise<void>} reload */
function calendarSection(path, hasLink, reload) {
  const make = async () => {
    const { path: address } = await call("POST", `${path}/calendar-link`);
    await reload();
    showSecret("Your calendar link", new URL(address, location.origin).href, [
      "Google Calendar: on a computer, open Other calendars, then From URL, and paste the link.",
      "iPhone: open Calendar, then Calendars, Add Calendar, Add Subscription Calendar, and paste the link.",
      "Copy it now. CradlePath cannot show it again. Anyone with this link can read the dates.",
    ]);
  };
  return el("section", {}, el("h2", {}, "Dates in your calendar"),
    el("p", {}, hasLink ? "Your private link works. The calendar changes when the card changes, but some apps need a day to show it." : "Make a private link, and your phone calendar shows each visit."),
    form({ button: hasLink ? "Replace the link" : "Make a calendar link", send: make }, hasLink && el("p", { className: "hint" }, "A new link stops the old one.")),
    hasLink && form({ button: "Stop the link", danger: true, send: async () => { await call("DELETE", `${path}/calendar-link`); await reload(); } }));
}

/** @param {string} path @param {Child} child @param {() => Promise<void>} reload */
function sharingSection(path, child, reload) {
  const invite = async () => {
    const { token, expiresAt } = await call("POST", `${path}/invitation`);
    showSecret("Invitation for the other parent", `${location.origin}/#/invite/${token}`, [
      `Send this link to the other parent only. It works one time, until ${showDate(expiresAt.slice(0, 10))}.`,
      "The other parent can then see and change this card.",
    ]);
  };
  return el("section", {}, el("h2", {}, "This child"),
    form({ button: "Invite the other parent", send: invite }),
    el("div", { className: "actions" },
      el("button", { type: "button", className: "second", onclick: () => openEdit(path, child, reload) }, "Change the details"),
      el("button", { type: "button", className: "danger", onclick: () => openRemove(path, child) }, "Remove this child")));
}

/** @param {string} title @param {string} secret @param {string[]} notes */
function showSecret(title, secret, notes) {
  openDialog(title, (close) => {
    const copied = el("p", { role: "status" });
    const copy = async () => {
      copied.textContent = await navigator.clipboard.writeText(secret).then(() => "Copied.", () => "Press and hold the link to copy it.");
    };
    return [
      el("p", { className: "secret" }, secret), ...notes.map((note) => el("p", {}, note)), copied,
      el("div", { className: "actions" }, el("button", { type: "button", onclick: () => void copy() }, "Copy the link"), el("button", { type: "button", className: "second", onclick: close }, "Close")),
    ];
  });
}

/** @param {string} path @param {Child} child @param {() => Promise<void>} reload */
function openEdit(path, child, reload) {
  openDialog("Change the details", (close) => [
    detailsForm({ button: "Save the details", details: child, onCancel: close, send: async (details) => { await call("PUT", path, details); close(); await reload(); } }),
  ]);
}

/** @param {string} path @param {Child} child */
function openRemove(path, child) {
  openDialog(`Remove ${child.label}`, (close) => [
    form({ button: "Remove this child", danger: true, onCancel: close, send: async () => { await call("DELETE", path); location.hash = "#/"; } },
      el("p", {}, "You lose the card. If no other parent shares it, the record is deleted, and nobody can undo it.")),
  ]);
}
