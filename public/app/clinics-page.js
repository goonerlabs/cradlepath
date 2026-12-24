import { call } from "./api.js";
import { showDate } from "./dates.js";
import { el } from "./dom.js";

/**
 * @typedef {{ latitude: number, longitude: number }} Position
 * @typedef {{ vaccinationDays?: string[], postnatalCare?: true, confirmedBy: string, confirmedOn: string, url?: string }} Confirmation
 * @typedef {Position & { id: string, name: string, ward: string, area: string, confirmation?: Confirmation }} Clinic
 * @typedef {{ state: string, clinics: Clinic[], source: { title: string, publisher: string, url: string, licence: string } }} ClinicList
 */

const NEAREST = 15;
const EARTH_RADIUS_KM = 6371;

/** @returns {Promise<Node[]>} */
export async function showClinics() {
  /** @type {ClinicList} */
  const { state, clinics, source } = await call("GET", "/clinics");
  const areas = [...new Set(clinics.map((clinic) => clinic.area))].sort();
  const status = el("p", { className: "hint", role: "status" });
  const list = el("ul", { className: "clinics" });

  const select = el("select", { onchange: () => showArea() }, el("option", { value: "" }, "Choose an area"), ...areas.map((area) => el("option", { value: area }, area)));
  const nearMe = el("button", { type: "button", onclick: () => void showNearest() }, "Show the clinics near me");

  function showArea() {
    const found = clinics.filter((clinic) => clinic.area === select.value).sort((a, b) => a.name.localeCompare(b.name));
    status.textContent = select.value && `${found.length} clinics in ${select.value}, by name.`;
    list.replaceChildren(...found.map((clinic) => clinicItem(clinic)));
  }

  async function showNearest() {
    nearMe.disabled = true;
    status.textContent = "Finding where you are…";
    try {
      const here = await findPosition();
      const found = clinics.map((clinic) => ({ clinic, distance: distanceKm(here, clinic) })).sort((a, b) => a.distance - b.distance).slice(0, NEAREST);
      select.value = "";
      status.textContent = `The ${found.length} nearest clinics. The distance is a straight line, so the road is longer.`;
      list.replaceChildren(...found.map(({ clinic, distance }) => clinicItem(clinic, distance)));
    } catch {
      status.textContent = "Your phone did not give your position. Choose your area.";
    } finally {
      nearMe.disabled = false;
    }
  }

  return [
    el("h1", {}, "Find a clinic"),
    el("p", {}, `Public health centres in ${state} State. Some hospitals also give vaccines, but they are not on this list. Ask the clinic about its days before you go.`),
    el("div", { className: "actions" }, nearMe),
    el("p", { className: "hint" }, "Your position stays on your phone."),
    el("label", { className: "field" }, "Local government area", select),
    status,
    list,
    el("p", { className: "hint" }, "Names and positions: ", outsideLink(source.url, source.title), `, ${source.publisher}, ${source.licence}. We chose and shortened the records. The list can have mistakes.`),
  ];
}

/** @param {Clinic} clinic @param {number} [distance] */
function clinicItem({ name, ward, area, latitude, longitude, confirmation }, distance) {
  return el("li", {},
    el("h2", {}, name),
    el("p", { className: "quiet" }, `${ward}, ${area}`, distance !== undefined && `. ${showDistance(distance)}`),
    ...(confirmation ? confirmedLines(confirmation) : [el("p", {}, "Not confirmed: ask if it gives vaccines, and on which days.")]),
    el("p", {}, outsideLink(`https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`, "Open the map")),
  );
}

/** @param {Confirmation} confirmation */
function confirmedLines({ vaccinationDays, postnatalCare, confirmedBy, confirmedOn, url }) {
  return [
    vaccinationDays
      ? el("p", { className: "days" }, `Vaccines on ${vaccinationDays.join(", ")}`)
      : el("p", {}, "Gives vaccines. The days are not confirmed: ask the clinic."),
    postnatalCare && el("p", {}, "Also cares for mothers after the birth."),
    el("p", { className: "hint" }, "Confirmed by: ", url ? outsideLink(url, confirmedBy) : confirmedBy, `, ${showDate(confirmedOn)}.`),
  ];
}

/** @param {string} href @param {string} text */
function outsideLink(href, text) {
  return el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
}

/** @returns {Promise<Position>} */
function findPosition() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords), reject, { timeout: 15_000, maximumAge: 300_000 });
  });
}

/** The length of a straight line on the globe (haversine). @param {Position} from @param {Position} to */
export function distanceKm(from, to) {
  const radians = (/** @type {number} */ degrees) => (degrees * Math.PI) / 180;
  const halfLatitude = Math.sin(radians(to.latitude - from.latitude) / 2);
  const halfLongitude = Math.sin(radians(to.longitude - from.longitude) / 2);
  const chord = halfLatitude ** 2 + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * halfLongitude ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(chord));
}

/** @param {number} km */
export function showDistance(km) {
  return km < 0.95 ? `About ${Math.max(100, Math.round(km * 10) * 100)} m` : `About ${km.toFixed(1)} km`;
}
