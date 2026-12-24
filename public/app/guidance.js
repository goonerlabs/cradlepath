import { ageInMonths, showDate } from "./dates.js";
import { el } from "./dom.js";

/**
 * Short advice from official pages, in our own words. It never tells what a child has or which medicine to give.
 * @typedef {{ name: string, url: string, readOn: string }} Source
 * @typedef {{ fromMonth: number, title: string, can: string[], play: string[], ask: string[], source: Source }} AgeTips
 * @typedef {Pick<import("./child-page.js").Dose, "label" | "status" | "checks">} DoseToAsk
 */

const READ_ON = "2026-12-24";
/** The tips stop here, because the next age that has a page is not in this list yet. */
const TIPS_END_MONTH = 6;

/** @type {Source} */
const VISIT_SOURCE = { name: "NHS, vaccination tips for parents", url: "https://www.nhs.uk/vaccinations/vaccination-tips-for-parents/", readOn: READ_ON };
/** @type {Source} */
const DANGER_SOURCE = { name: "WHO, newborn mortality", url: "https://www.who.int/news-room/fact-sheets/detail/newborn-mortality", readOn: READ_ON };
/** @type {Source} */
const FOOD_SOURCE = { name: "WHO, infant and young child feeding", url: "https://www.who.int/news-room/fact-sheets/detail/infant-and-young-child-feeding", readOn: READ_ON };

/** @type {AgeTips[]} */
export const AGE_TIPS = [
  {
    fromMonth: 2,
    title: "At 2 months",
    can: ["Starts to smile at people", "Turns to a sound and makes soft sounds", "Follows people and things with the eyes", "Holds the head up when lying on the tummy"],
    play: ["Hold your baby close to your face and look at each other.", "When your baby makes a sound, answer.", "Put your baby on the tummy, stay in front, and talk."],
    ask: ["does not feed well, or loses much milk from the mouth", "does not smile at people", "does not react to loud sounds", "does not follow things with the eyes", "does not bring the hands to the mouth", "cannot hold the head up on the tummy"],
    source: { name: "UNICEF, milestones at 2 months", url: "https://www.unicef.org/parenting/child-development/your-babys-developmental-milestones-2-months", readOn: READ_ON },
  },
  {
    fromMonth: 4,
    title: "At 4 months",
    can: ["Smiles without help", "Babbles and copies sounds", "Holds the head up without support", "Reaches for a toy with one hand"],
    play: ["Say the sounds of your baby back.", "Put a rattle near, so that your baby can reach it.", "Talk about what you do and what you see."],
    ask: ["does not smile at people", "does not make sounds", "cannot hold the head steady", "does not bring the hands to the mouth", "does not push down with the legs on a hard surface", "cannot move one or both eyes in each direction"],
    source: { name: "UNICEF, milestones at 4 months", url: "https://www.unicef.org/parenting/child-development/your-babys-developmental-milestones-4-months", readOn: READ_ON },
  },
];

/**
 * The tips for the last age that the child has reached. A younger child gets none: a sign for a later age can worry a parent.
 * @param {number} months
 */
export function tipsForAge(months) {
  return months < TIPS_END_MONTH ? AGE_TIPS.findLast((tips) => tips.fromMonth <= months) : undefined;
}

/** What to ask at the clinic: first what this card needs, then what each visit needs. @param {DoseToAsk[]} doses */
export function questionsFor(doses) {
  const unclear = doses.filter((dose) => dose.status === "ask-clinic").map((dose) => dose.label);
  const onCard = doses.filter((dose) => dose.status === "given").flatMap((dose) => dose.checks.map((check) => `${dose.label}: ${check}`));
  return [
    ...onCard,
    ...(unclear.length > 0 ? [`Does my child need these: ${unclear.join(", ")}?`] : []),
    ...(doses.some((dose) => dose.status === "late") ? ["Some vaccines are late. Do the next dates change?"] : []),
    "Which vaccines does my child get today?",
    "What do I do if my child gets a fever after the vaccines?",
    "When do we come back?",
  ];
}

/** @param {DoseToAsk[]} doses */
export function visitChecklist(doses) {
  return el("section", {}, el("h2", {}, "For the clinic visit"),
    el("h3", {}, "Take with you"),
    list(["The paper vaccine card", "Clothes that open easily: a baby gets most injections in the thigh", "A clean nappy", "Your phone number, for the records of the clinic"]),
    sourceLine(VISIT_SOURCE),
    el("h3", {}, "Ask the health worker"), list(questionsFor(doses)),
    el("h3", {}, "Before you leave"),
    list(["The card shows each vaccine of today, with the date.", "The card shows the next date.", "You recorded the vaccines here."]));
}

/** @param {string} birthDate @param {string} today @returns {Node[]} */
export function ageGuidance(birthDate, today) {
  const months = ageInMonths(birthDate, today);
  if (months >= TIPS_END_MONTH) return [];
  const tips = tipsForAge(months);
  return [
    el("section", {}, el("h2", {}, "Get help at once"),
      el("p", {}, "Go to a health worker now if your baby feeds badly, moves less than usual, breathes with difficulty, has a fever or fits, or feels cold."),
      el("p", {}, "WHO gives these signs for a new baby. Ask a health worker each time that you worry, at any age."),
      sourceLine(DANGER_SOURCE)),
    ...(tips ? [growing(tips)] : []),
    el("section", {}, el("h2", {}, "Food"),
      el("p", {}, "For the first 6 months, WHO recommends only breast milk: no other food or drink, not even water, unless a health worker tells you. Other food starts at 6 months."),
      sourceLine(FOOD_SOURCE)),
  ];
}

/** @param {AgeTips} tips */
function growing(tips) {
  return el("section", {}, el("h2", {}, tips.title),
    el("p", {}, "Each baby grows at a different speed. Many babies of this age do this:"), list(tips.can),
    el("h3", {}, "Play together"), list(tips.play),
    el("h3", {}, "Tell a health worker if your baby"), list(tips.ask),
    sourceLine(tips.source));
}

/** @param {string[]} items */
function list(items) {
  return el("ul", { className: "advice" }, ...items.map((item) => el("li", {}, item)));
}

/** @param {Source} source */
function sourceLine({ name, url, readOn }) {
  return el("p", { className: "hint" }, "Source: ", el("a", { href: url, rel: "noreferrer" }, name), `, read on ${showDate(readOn)}.`);
}
