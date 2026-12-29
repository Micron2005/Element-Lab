import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/chemical/route";

const PROPERTIES = { PropertyTable: { Properties: [{ Title: "Acetone", IUPACName: "propan-2-one", MolecularFormula: "C3H6O", MolecularWeight: "58.08", ConnectivitySMILES: "CC(=O)C", XLogP: -0.1 }] } };
const ask = async (safety: () => Response, found = true) => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/cids/") ? (found ? Response.json({ IdentifierList: { CID: [180] } }) : new Response("", { status: 404 })) : url.includes("/property/") ? Response.json(PROPERTIES) : safety())));
  const response = await GET(new Request("https://x.test/api/chemical?q=acetone"));
  return { status: response.status, body: await response.json() };
};
afterEach(() => { vi.unstubAllGlobals(); });

describe("looking up a substance", () => {
  it("tells no hazards from hazards that could not be fetched", async () => {
    expect((await ask(() => new Response("", { status: 404 }))).body).toMatchObject({ name: "Acetone", hazardsKnown: true, hazardStatements: [] });
    expect((await ask(() => new Response("busy", { status: 503 }))).body).toMatchObject({ name: "Acetone", hazardsKnown: false });
    expect((await ask(() => { throw new TypeError("fetch failed"); })).body).toMatchObject({ name: "Acetone", hazardsKnown: false });
  });
  it("reads the hazards that are there", async () => {
    const section = { Record: { Section: [{ TOCHeading: "GHS Classification", Information: [{ Name: "Signal", Value: { StringWithMarkup: [{ String: "Danger" }] } }, { Name: "GHS Hazard Statements", Value: { StringWithMarkup: [{ String: "H225: Highly Flammable liquid and vapor" }] } }] }] } };
    expect((await ask(() => Response.json(section))).body).toMatchObject({ hazardsKnown: true, signalWord: "Danger", hazardStatements: ["H225: Highly Flammable liquid and vapor"] });
  });
  it("says when nothing goes by that name", async () => { expect((await ask(() => Response.json({}), false)).status).toBe(404); });
});
