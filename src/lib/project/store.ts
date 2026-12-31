import { makeStore } from "../shelf";
import { cleanProject } from "./clean";
import type { Project } from "./types";

export { deviceShelf, MAX_DESIGNS, type Listed, type SaveResult, type Shelf } from "../shelf";
export const PROJECT_KEY = "elementlab.project.designs";
export const PROJECT_OPEN_KEY = "elementlab.project.open";
/** Projects kept in this browser. Each holds the ids of its body and its circuit, not copies of them. */
export const projects = makeStore<Project>(PROJECT_KEY, PROJECT_OPEN_KEY, cleanProject);
