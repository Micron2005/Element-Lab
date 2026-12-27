import { expect, it } from "vitest";
import { ASSISTANT_ENABLED } from "@/lib/features";
import { GET, POST } from "./route";

it.skipIf(ASSISTANT_ENABLED)("answers 404 while the assistant is switched off", async () => {
  expect((await GET()).status).toBe(404);
  expect((await POST(new Request("http://localhost/api/assistant", { method: "POST" }))).status).toBe(404);
});
