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
  it("keeps codes apart that differ in their letters", async () => {
    const lines = ["H360D (40%): May damage the unborn child", "H360F (12%): May damage fertility", "H360F (3%): May damage fertility", "H360Fd: May damage fertility; Suspected of damaging the unborn child", "H350i: May cause cancer by inhalation", "H350: May cause cancer", "H300 + H310: Fatal", "H300+H310 (9%): Fatal"];
    const section = { Record: { Section: [{ TOCHeading: "GHS Classification", Information: [{ Name: "GHS Hazard Statements", Value: { StringWithMarkup: lines.map((String) => ({ String })) } }] }] } };
    const { hazardStatements } = (await ask(() => Response.json(section))).body as { hazardStatements: string[] };
    expect(hazardStatements.map((line) => line.split(/[:(]/)[0].trim())).toEqual(["H360D", "H360F", "H360Fd", "H350i", "H350", "H300 + H310"]);
  });
  it("says when nothing goes by that name", async () => { expect((await ask(() => Response.json({}), false)).status).toBe(404); });
  // Z17-34: turned away because PubChem is busy. The page tells people to try again in a moment, so the reason has to come through.
  it("says when the library is busy, not that the lookup failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    const busy = await GET(new Request("https://x.test/api/chemical?q=acetone"));
    expect(busy.status).toBe(503);
    expect(await busy.json()).toMatchObject({ error: expect.stringContaining("busy") });
    vi.unstubAllGlobals();
    // Anything else it cannot answer is still a lookup that failed.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect((await GET(new Request("https://x.test/api/chemical?q=acetone"))).status).toBe(502);
  });
});
