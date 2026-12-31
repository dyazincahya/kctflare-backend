import type { AdminApi } from "./types";
import { api as http } from "./http";

/** Sample data exists only with `--mode sample`. Every other build drops the import. */
export const usesSampleData = import.meta.env.MODE === "sample";
export const api: AdminApi = import.meta.env.MODE === "sample" ? (await import("./mock")).api : http;
export * from "./types";
