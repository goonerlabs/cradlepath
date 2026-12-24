import assert from "node:assert/strict";
import { test } from "node:test";
import { toClinics } from "../src/clinics/grid3.ts";
import type { Grid3Record } from "../src/clinics/grid3.ts";
import { joinClinics, loadClinics } from "../src/clinics/load.ts";
import { distanceKm, showDistance } from "../public/app/clinics-page.js";
import type { ClinicFile, Confirmation } from "../src/clinics/types.ts";

const FILE: ClinicFile = {
  state: "Test",
  source: { title: "List", publisher: "Nobody", url: "https://example.com", licence: "CC BY 4.0", readOn: "2030-01-01" },
  clinics: [
    { id: "a", name: "Clinic A", ward: "Ward 1", area: "North", latitude: 7.4, longitude: 3.9 },
    { id: "b", name: "Clinic B", ward: "Ward 2", area: "North", latitude: 7.5, longitude: 3.8 },
  ],
};
const CONFIRMED: Confirmation = { clinicId: "a", vaccinationDays: ["Tuesday"], confirmedBy: "The clinic, by phone", confirmedOn: "2030-01-02" };

test("the list of Oyo State loads, with each area and the clinics that the council named", () => {
  const { clinics, source } = loadClinics();
  assert.equal(new Set(clinics.map((clinic) => clinic.area)).size, 33);
  assert.equal(source.licence, "CC BY 4.0");
  const confirmed = clinics.filter((clinic) => clinic.confirmation);
  assert.ok(confirmed.length >= 6);
  assert.ok(confirmed.some((clinic) => clinic.name === "Onireke Primary Health Centre"));
});

test("a confirmation goes to its own clinic, and the other clinic stays not confirmed", () => {
  const { clinicId, ...confirmation } = CONFIRMED;
  assert.deepEqual(joinClinics(FILE, [CONFIRMED]).clinics, [{ ...FILE.clinics[0], confirmation }, FILE.clinics[1]]);
});

test("a mistake in the data stops the load and names the clinic", () => {
  const [a, b] = FILE.clinics as [ClinicFile["clinics"][0], ClinicFile["clinics"][0]];
  const files: [Partial<typeof a>, RegExp][] = [
    [{ id: "a" }, /a: used two times/],
    [{ ward: "" }, /b: no name, ward or area/],
    [{ latitude: b.longitude, longitude: b.latitude }, /b: the position is not in Nigeria/],
  ];
  for (const [change, message] of files) assert.throws(() => joinClinics({ ...FILE, clinics: [a, { ...b, ...change }] }, []), message);

  const confirmations: [object, RegExp][] = [
    [{ clinicId: "z" }, /unknown clinic "z"/],
    [{ vaccinationDays: ["Tuseday"] }, /a: unknown day "Tuseday"/],
    [{ vaccinationDays: [] }, /a: has an empty list of days/],
    [{ confirmedBy: "" }, /a: does not tell who confirmed it/],
    [{ confirmedOn: "2030-02-30" }, /a: confirmedOn/],
    [{ url: "javascript:alert(1)" }, /a: the address of the source is not https/],
  ];
  for (const [change, message] of confirmations) assert.throws(() => joinClinics(FILE, [{ ...CONFIRMED, ...change }]), message);
  assert.throws(() => joinClinics(FILE, [CONFIRMED, CONFIRMED]), /a: confirmed two times/);
});

test("the import keeps only working centres of the national agency that have a position", () => {
  const record: Grid3Record = {
    unique_id: "SN_2", facility_name: "Clinic", ward_standard: "Ward", lga_standard: "Area",
    latitude: 7.123456, longitude: 3.9, functional: "Unknown", input_data_sources: "grid3oyo, nphcda",
  };
  const clinics = toClinics([
    record,
    { ...record, unique_id: "SN_1" },
    { ...record, unique_id: "SN_3", functional: "Not-Functional" },
    { ...record, unique_id: "SN_4", input_data_sources: "grid3oyo, nhfr2026" },
    { ...record, unique_id: "SN_5", latitude: null },
  ]);
  assert.deepEqual(clinics.map((clinic) => clinic.id), ["SN_1", "SN_2"]);
  assert.deepEqual(clinics[1], { id: "SN_2", name: "Clinic", ward: "Ward", area: "Area", latitude: 7.12346, longitude: 3.9 });
});

test("the distance is a straight line on the globe, and a short one shows in metres", () => {
  const oneDegreeNorth = distanceKm({ latitude: 7, longitude: 3.9 }, { latitude: 8, longitude: 3.9 });
  assert.ok(Math.abs(oneDegreeNorth - 111.2) < 0.1, String(oneDegreeNorth));
  // Far from the equator, one degree to the east is half as long. A formula that forgets this passes in Nigeria.
  const oneDegreeEast = distanceKm({ latitude: 60, longitude: 3 }, { latitude: 60, longitude: 4 });
  assert.ok(Math.abs(oneDegreeEast - 55.6) < 0.1, String(oneDegreeEast));
  assert.deepEqual([0.01, 0.44, 0.97, 1.24].map(showDistance), ["About 100 m", "About 400 m", "About 1.0 km", "About 1.2 km"]);
});
