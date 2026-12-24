import { showAccount, showSignIn } from "./account-pages.js";
import { showConfirm, showReset } from "./email-pages.js";
import { ApiError, call } from "./api.js";
import { showChild } from "./child-page.js";
import { showChildren, showInvitation } from "./children-pages.js";
import { showClinics } from "./clinics-page.js";
import { el } from "./dom.js";

const page = /** @type {HTMLElement} */ (document.getElementById("page"));
const topLinks = /** @type {HTMLElement} */ (document.getElementById("top-links"));
/** Counts the opened pages, so that a slow answer for an old page does not replace a newer one. */
let opened = 0;

/** @returns {Promise<Node[]>} */
async function build() {
  const [, name = "", id = ""] = location.hash.split("/");
  if (name === "child") return showChild(id, open);
  if (name === "invite") {
    // The other pages get data, and so they find out if the parent is signed in. This one must ask.
    await call("GET", "/children");
    return showInvitation(id);
  }
  if (name === "confirm") return showConfirm(id);
  if (name === "reset") return showReset(id);
  if (name === "clinics") return showClinics();
  if (name === "account") return showAccount();
  return showChildren();
}

async function open() {
  const turn = ++opened;
  let signedIn = true;
  /** @type {Node[]} */
  let content;
  try {
    content = await build();
  } catch (problem) {
    signedIn = !(problem instanceof ApiError && problem.code === "NotSignedIn");
    content = signedIn ? showProblem(problem) : await showSignIn({ invited: location.hash.startsWith("#/invite/"), onDone: open }).catch(showProblem);
  }
  if (turn !== opened) return;
  const link = (/** @type {string} */ href, /** @type {string} */ text) => el("a", { href }, text);
  topLinks.replaceChildren(link("#/clinics", "Clinics"), ...(signedIn ? [link("#/", "Children"), link("#/account", "Account")] : [link("#/", "Sign in")]));
  page.replaceChildren(...content);
}

/** @param {unknown} problem */
function showProblem(problem) {
  const text = problem instanceof Error ? problem.message : "Something went wrong.";
  return [el("h1", {}, "This page did not open"), el("p", {}, text), el("button", { type: "button", onclick: () => void open() }, "Try again")];
}

window.addEventListener("hashchange", async () => {
  document.querySelectorAll("dialog").forEach((dialog) => dialog.close());
  await open();
  window.scrollTo(0, 0);
  page.focus();
});
void open();
