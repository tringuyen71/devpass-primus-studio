import type { AppMode } from "../types";
import { demoProvider } from "./demo";
import { createLiveProvider } from "./live";
import type { PrimusProvider } from "./types";

export function getProvider(mode: AppMode): PrimusProvider {
  return mode === "demo" ? demoProvider : createLiveProvider();
}

export type { PrimusProvider } from "./types";
