import { call } from "./api.js";
import { el, field, form, textOf } from "./dom.js";

/** The button is there because some mail programs open each link to check it. @param {string} token */
export function showConfirm(token) {
  const place = el("div", {}, form({
    button: "Confirm my address",
    send: async () => {
      await call("POST", "/email-proof/finish", { token });
      place.replaceChildren(el("p", { role: "status" }, "Your address is confirmed. CradlePath now sends you reminders."), el("a", { href: "#/" }, "Go to the vaccine card"));
    },
  }));
  return [el("h1", {}, "Confirm your email address"), place];
}

/** Without a token it asks for the address, and with one it asks for the new password. @param {string} token */
export function showReset(token) {
  return [el("h1", {}, "Choose a new password"), token ? newPasswordPart(token) : askPart()];
}

function askPart() {
  const place = el("div", {}, form(
    {
      button: "Send me a link",
      send: async (data) => {
        await call("POST", "/password-reset", { email: textOf(data, "email") });
        place.replaceChildren(el("p", { role: "status" }, "If this address has an account, an email with a link is on its way. It can take a few minutes. Look in the spam folder too."));
      },
    },
    field("Email address", { name: "email", type: "email", required: true, autocomplete: "email" }),
  ));
  return place;
}

/** @param {string} token */
function newPasswordPart(token) {
  const place = el("div", {}, form(
    {
      button: "Save the password",
      send: async (data) => {
        await call("POST", "/password-reset/finish", { token, password: String(data.get("password")) });
        place.replaceChildren(el("p", { role: "status" }, "Your new password works now. We signed you out on all devices."), el("a", { href: "#/" }, "Sign in"));
      },
    },
    field("New password", { name: "password", type: "password", required: true, minLength: 12, autocomplete: "new-password" }, "At least 12 characters. Four words that you remember are good."),
  ));
  return place;
}
