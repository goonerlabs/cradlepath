import { call } from "./api.js";
import { el, choice, field, form, openDialog, textOf } from "./dom.js";

/**
 * @param {{ invited: boolean, onDone: () => Promise<void> }} options
 * @returns {Promise<Node[]>}
 */
export async function showSignIn({ invited, onDone }) {
  const consent = await call("GET", "/consent");
  const place = el("div", {});

  const showForm = (/** @type {"in" | "up"} */ kind) => {
    const isNew = kind === "up";
    const signInForm = form(
      {
        button: isNew ? "Create account" : "Sign in",
        send: async (data) => {
          const account = { email: textOf(data, "email"), password: String(data.get("password")) };
          await (isNew ? call("POST", "/account", { ...account, consentVersion: consent.version }) : call("POST", "/session", account));
          await onDone();
        },
      },
      field("Email address", { name: "email", type: "email", required: true, autocomplete: "email" }),
      field(
        "Password",
        { name: "password", type: "password", required: true, minLength: isNew ? 12 : 1, autocomplete: isNew ? "new-password" : "current-password" },
        isNew ? "At least 12 characters. Four words that you remember are good." : "",
      ),
      isNew && el("div", {}, el("h2", {}, "What CradlePath keeps"), el("p", { className: "pre" }, consent.text), choice("I agree", { required: true })),
    );
    place.replaceChildren(.../** @type {Node[]} */ ([
      el("h2", {}, isNew ? "Create an account" : "Sign in"),
      signInForm,
      el("p", {}, el("button", { type: "button", className: "link", onclick: () => showForm(isNew ? "in" : "up") }, isNew ? "I have an account" : "Create an account")),
      !isNew && el("p", {}, el("a", { href: "#/reset" }, "I forgot my password")),
    ].filter(Boolean)));
  };
  showForm(invited ? "up" : "in");

  return [
    el("h1", {}, invited ? "You are invited to share a vaccine card" : "Your child's vaccine card, with the next date"),
    el("p", {}, invited ? "Sign in or create an account. Then you can accept the invitation." : "Copy the doses from the paper card. CradlePath shows what is given, what is late and when to go next."),
    el("section", {}, place),
  ];
}

/** @returns {Promise<Node[]>} */
export async function showAccount() {
  const { account } = await call("GET", "/export");
  const signOut = form({
    button: "Sign out",
    send: async () => {
      await call("DELETE", "/session");
      location.assign("/");
    },
  });
  return [
    el("h1", {}, "Account"),
    el("p", {}, `You are signed in as ${account.email}.`),
    signOut,
    el("section", {}, el("h2", {}, "Email reminders"), ...remindersPart(account)),
    el("section", {}, el("h2", {}, "Your data"), el("p", {}, "Download everything that CradlePath keeps about you and your children."),
      el("a", { className: "button second", href: "/api/export", download: "cradlepath-export.json" }, "Download my data")),
    el("section", {}, el("h2", {}, "Delete the account"),
      el("p", {}, "This deletes your account and each child that no other parent shares. Nobody can undo it."),
      el("button", { type: "button", className: "danger", onclick: confirmDelete }, "Delete my account")),
  ];
}

/** @param {{ emailConfirmedAt: string | null, reminderEmails: boolean }} account */
function remindersPart({ emailConfirmedAt, reminderEmails }) {
  const status = el("p", { role: "status" });
  if (!emailConfirmedAt) {
    const again = form({
      button: "Send the link again",
      send: async () => {
        await call("POST", "/email-proof");
        status.textContent = "The email is on its way. It can take a few minutes. Look in the spam folder too.";
      },
    });
    return [el("p", {}, "Your email address is not confirmed, so you get no reminders. Open the link in the email that we sent you."), again, status];
  }
  const settings = form(
    {
      button: "Save",
      send: async (data) => {
        await call("PUT", "/account/reminders", { reminderEmails: data.has("reminderEmails") });
        status.textContent = "Saved.";
      },
    },
    choice("Send me an email 3 days before a visit, when it is due and when it is late", { name: "reminderEmails", checked: reminderEmails }),
  );
  return [settings, status];
}

function confirmDelete() {
  openDialog("Delete my account", (close) => [
    form(
      {
        button: "Delete my account",
        danger: true,
        onCancel: close,
        send: async (data) => {
          await call("DELETE", "/account", { password: String(data.get("password")) });
          location.assign("/");
        },
      },
      el("p", {}, "Download your data first if you want to keep it."),
      field("Your password", { name: "password", type: "password", required: true, autocomplete: "current-password" }),
    ),
  ]);
}
