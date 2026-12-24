// Reads the newest GRID3 list and writes clinics/oyo.json. Look at the difference in git before you keep it.
import { writeFileSync } from "node:fs";
import { toClinics } from "./grid3.ts";
import type { Grid3Record } from "./grid3.ts";
import type { ClinicSource } from "./types.ts";

const LAYER = "https://services3.arcgis.com/BU6Aadhn6tbBEdyk/arcgis/rest/services/GRID3_NGA_Health_Facilities_v4_0/FeatureServer/0/query";
const query = new URLSearchParams({
  where: "state_standard='Oyo' AND facility_ownership='Public' AND facility_level='Primary'",
  outFields: "unique_id,facility_name,ward_standard,lga_standard,latitude,longitude,functional,input_data_sources",
  returnGeometry: "false",
  f: "json",
});

const response = await fetch(`${LAYER}?${query}`, { signal: AbortSignal.timeout(60_000) });
const answer = await response.json() as { features?: { attributes: Grid3Record }[]; exceededTransferLimit?: boolean };
if (!answer.features || answer.exceededTransferLimit) throw new Error("GRID3 did not send the full list");

const clinics = toClinics(answer.features.map((feature) => feature.attributes));
const source: ClinicSource = {
  title: "GRID3 NGA - Health Facilities v4.0",
  publisher: "CIESIN, Columbia University",
  url: "https://www.arcgis.com/home/item.html?id=9df52e12d0b5422f8f73c44d0dc91f8b",
  licence: "CC BY 4.0",
  readOn: new Date().toISOString().slice(0, 10),
};
// One clinic on each line, so that git shows which clinics changed.
const lines = clinics.map((clinic) => `    ${JSON.stringify(clinic)}`).join(",\n");
writeFileSync(new URL("../../clinics/oyo.json", import.meta.url), `{\n  "state": "Oyo",\n  "source": ${JSON.stringify(source)},\n  "clinics": [\n${lines}\n  ]\n}\n`);
console.log(`${clinics.length} clinics written`);
