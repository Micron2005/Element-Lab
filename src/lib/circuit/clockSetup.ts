import { expect } from "vitest";

// Run by vitest before each test file (see vitest.config.ts). It does something only for the tests of circuits and of projects, which test circuits too:
// there the time a test is given is counted in work done, not in seconds, so that no verdict hangs on how busy the machine is.
// The app in the browser never loads this file and keeps the real clock.
if (/[\\/]src[\\/]lib[\\/](circuit|project)[\\/]/.test(expect.getState().testPath ?? "")) (await import("./clockTesting")).onWorkClock();
