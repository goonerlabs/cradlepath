const SHOWN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const MS_PER_DAY = 86_400_000;

/** @param {string} date */
export function showDate(date) {
  return SHOWN.format(new Date(`${date}T00:00:00Z`));
}

/** The day in Nigeria, which is one hour before UTC midnight and has no summer time. */
export function clinicToday() {
  return new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
}

/** @param {string} birthDate @param {string} today */
export function showAge(birthDate, today) {
  const days = Math.round((Date.parse(today) - Date.parse(birthDate)) / MS_PER_DAY);
  const months = ageInMonths(birthDate, today);
  if (days < 14) return count(days, "day");
  if (months < 6) return count(Math.floor(days / 7), "week");
  return months < 24 ? count(months, "month") : count(Math.floor(months / 12), "year");
}

/** Full months only. @param {string} birthDate @param {string} today */
export function ageInMonths(birthDate, today) {
  const [birthYear = 0, birthMonth = 0, birthDay = 0] = birthDate.split("-").map(Number);
  const [year = 0, month = 0, day = 0] = today.split("-").map(Number);
  return (year - birthYear) * 12 + month - birthMonth - (day < birthDay ? 1 : 0);
}

/** @param {number} number @param {string} unit */
function count(number, unit) {
  return `${number} ${unit}${number === 1 ? "" : "s"} old`;
}
