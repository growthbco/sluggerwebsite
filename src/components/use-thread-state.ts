"use client";

import { useState, type Dispatch, type SetStateAction } from "react";

// Keep unsent work in memory only. A pending async callback writes back to the
// conversation it started in, even if the user is now composing somewhere else.
export function useThreadState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [values, setValues] = useState(() => new Map<string, T>());
  const value = values.get(key) ?? initial;

  function setValue(next: SetStateAction<T>) {
    setValues(previous => {
      const current = previous.get(key) ?? initial;
      const result = typeof next === "function" ? (next as (old: T) => T)(current) : next;
      if (Object.is(current, result)) return previous;
      const copy = new Map(previous);
      if (Object.is(result, initial)) copy.delete(key);
      else copy.set(key, result);
      return copy;
    });
  }

  return [value, setValue];
}
