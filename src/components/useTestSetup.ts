"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { loadTestSetup, saveTestSetup, type TestSetups } from "@/lib/bench/testSetups";

/**
 * Keeps one Bench test's settings across runs and reloads. The tests only ever mount in the browser,
 * after a run, so reading storage for the first value cannot cause a hydration mismatch.
 */
export function useTestSetup<Id extends keyof TestSetups>(
  id: Id,
): [TestSetups[Id], Dispatch<SetStateAction<TestSetups[Id]>>] {
  const [setup, setSetup] = useState<TestSetups[Id]>(() => loadTestSetup(id));
  useEffect(() => saveTestSetup(id, setup), [id, setup]);
  return [setup, setSetup];
}
