"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CUSTOM_STORAGE,
  parseStoredCustom,
} from "@/lib/bench/custom";
import { entries, keepUnread, readKept } from "@/lib/keep";
import { setCustomIngredients } from "@/lib/bench/library";
import type { BenchIngredient } from "@/lib/bench/types";

const MAX_CUSTOM_INGREDIENTS = 100;
export const TOO_MANY = "too-many";

export function loadCustomIngredients(): BenchIngredient[] {
  const list = parseStoredCustom(readKept(CUSTOM_STORAGE).value).slice(0, MAX_CUSTOM_INGREDIENTS);
  setCustomIngredients(list);
  return list;
}

export function useCustomIngredients(): {
  list: BenchIngredient[];
  ready: boolean;
  save(ingredient: BenchIngredient): void;
  saveMany(ingredients: BenchIngredient[]): BenchIngredient[];
  remove(id: string): void;
} {
  const [list, setList] = useState<BenchIngredient[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setList(loadCustomIngredients());
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const persist = useCallback((next: BenchIngredient[], from: BenchIngredient[]) => {
    keepUnread(CUSTOM_STORAGE, entries(), from.length);
    localStorage.setItem(CUSTOM_STORAGE, JSON.stringify(next));
    setCustomIngredients(next);
    setList(next);
  }, []);

  // Another tab may have added some since this page opened, so each change starts from what is kept now.
  function save(ingredient: BenchIngredient) {
    const list = loadCustomIngredients();
    const existing = list.some((item) => item.id === ingredient.id);
    if (!existing && list.length >= MAX_CUSTOM_INGREDIENTS) {
      throw new Error(TOO_MANY);
    }
    const next = existing
      ? list.map((item) => (item.id === ingredient.id ? ingredient : item))
      : [...list, ingredient];
    persist(next, list);
  }

  const saveMany = useCallback((ingredients: BenchIngredient[]) => {
    const list = loadCustomIngredients();
    const next = [...list];
    for (const ingredient of ingredients) {
      const existingIndex = next.findIndex((item) => item.id === ingredient.id);
      if (existingIndex >= 0) {
        next[existingIndex] = ingredient;
      } else if (next.length < MAX_CUSTOM_INGREDIENTS) {
        next.push(ingredient);
      }
    }
    persist(next, list);
    return next;
  }, [persist]);

  function remove(id: string) {
    const list = loadCustomIngredients();
    persist(list.filter((ingredient) => ingredient.id !== id), list);
  }

  return { list, ready, save, saveMany, remove };
}
