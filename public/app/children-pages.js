import { call } from "./api.js";
import { clinicToday } from "./dates.js";
import { el, choice, field, form, openDialog, textOf } from "./dom.js";

/** @typedef {{ label: string, birthDate: string, sex?: "girl" | "boy", regionalSeries: string[] }} Details */

/** @returns {Promise<Node[]>} */
export async function showChildren() {
  /** @type {{ children: { id: string, label: string }[] }} */
  const { children } = await call("GET", "/children");
  const add = el("button", { type: "button", onclick: openAddChild }, "Add a child");
  if (children.length === 0) {
    return [el("h1", {}, "Add your child"), el("p", {}, "You need the birth date and the paper vaccine card."), add];
  }
  const list = children.map(({ id, label }) => el("li", {}, el("a", { href: `#/child/${id}` }, label)));
  return [el("h1", {}, "Your children"), el("ul", { className: "children" }, ...list), add];
}

function openAddChild() {
  openDialog("Add a child", (close) => [
    detailsForm({
      button: "Add the child",
      onCancel: close,
      send: async (details) => {
        const { id } = await call("POST", "/children", details);
        location.hash = `#/child/${id}`;
      },
    }),
  ]);
}

/** @param {{ button: string, onCancel: () => void, details?: Details, send: (details: Details) => Promise<void> }} options */
export function detailsForm({ button, onCancel, details, send }) {
  const sexChoice = (/** @type {string} */ label, /** @type {string} */ value) =>
    choice(label, { type: "radio", name: "sex", value, checked: (details?.sex ?? "") === value });
  return form(
    {
      button,
      onCancel,
      send: (data) => {
        const sex = textOf(data, "sex");
        return send({
          label: textOf(data, "label"),
          birthDate: textOf(data, "birthDate"),
          ...(sex === "girl" || sex === "boy" ? { sex } : {}),
          regionalSeries: data.has("malaria") ? ["malaria"] : [],
        });
      },
    },
    field("Name to show", { name: "label", required: true, maxLength: 60, value: details?.label ?? "", autocomplete: "off" }, "A short name is enough. It also shows in your calendar."),
    field("Birth date", { name: "birthDate", type: "date", required: true, max: clinicToday(), value: details?.birthDate ?? "" }),
    el("fieldset", {}, el("legend", {}, "Girl or boy"), sexChoice("Girl", "girl"), sexChoice("Boy", "boy"), sexChoice("I do not want to say", "")),
    choice("Our clinic gives the malaria vaccine", { name: "malaria", checked: details?.regionalSeries.includes("malaria") ?? false }),
    el("p", { className: "hint" }, "Only some states give it. If you are not sure, leave it empty and ask the clinic."),
  );
}

/** @param {string} token @returns {Promise<Node[]>} */
export async function showInvitation(token) {
  return [
    el("h1", {}, "Share a vaccine card"),
    el("p", {}, "When you accept, you can see and change the card of this child, together with the parent who invited you."),
    form({
      button: "Accept the invitation",
      send: async () => {
        const { childId } = await call("POST", "/invitations/accept", { token });
        location.replace(`#/child/${childId}`);
      },
    }),
  ];
}
