/** @typedef {Node | string | null | undefined | false} Part */

/**
 * Makes an element. Text always goes in as text, so a name with HTML in it shows as it was typed.
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {Tag} tag
 * @param {Partial<Omit<HTMLElementTagNameMap[Tag], "style">>} properties
 * @param {...Part} parts
 * @returns {HTMLElementTagNameMap[Tag]}
 */
export function el(tag, properties, ...parts) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(.../** @type {(Node | string)[]} */ (parts.filter(Boolean)));
  return element;
}

/**
 * @param {string} label
 * @param {Partial<HTMLInputElement>} properties
 * @param {string} [hint]
 */
export function field(label, properties, hint) {
  return el("label", { className: "field" }, label, hint && el("span", { className: "hint" }, hint), el("input", properties));
}

/**
 * @param {string} label
 * @param {Partial<HTMLInputElement>} properties
 */
export function choice(label, properties) {
  return el("label", { className: "choice" }, el("input", { type: "checkbox", ...properties }), label);
}

/**
 * A form that sends one time for each press, and that shows the error next to the button.
 * @param {{ button: string, danger?: true, onCancel?: () => void, send: (data: FormData) => Promise<void> }} options
 * @param {...Part} parts
 */
export function form({ button, danger, onCancel, send }, ...parts) {
  const submit = el("button", { type: "submit", className: danger ? "danger" : "" }, button);
  const error = el("p", { className: "error", role: "alert" });
  const cancel = onCancel && el("button", { type: "button", className: "second", onclick: onCancel }, "Cancel");
  const element = el("form", {}, ...parts, error, el("div", { className: "actions" }, submit, cancel));
  element.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    try {
      await send(new FormData(element));
    } catch (problem) {
      error.textContent = problem instanceof Error ? problem.message : "Something went wrong. Try again.";
    } finally {
      submit.disabled = false;
    }
  });
  return element;
}

/**
 * Opens a dialog. `fill` gets the function that closes it.
 * @param {string} title
 * @param {(close: () => void) => Part[]} fill
 */
export function openDialog(title, fill) {
  const heading = el("h2", { id: "dialog-title" }, title);
  const dialog = el("dialog", {}, heading);
  dialog.setAttribute("aria-labelledby", heading.id);
  dialog.append(.../** @type {(Node | string)[]} */ (fill(() => dialog.close()).filter(Boolean)));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** @param {FormData} data @param {string} name */
export function textOf(data, name) {
  return String(data.get(name) ?? "").trim();
}
