/** Shared by the test server and the tests, which run in different processes. */
export const BACKEND_URL = "http://localhost:5198";
export const WORK_DIR = "node_modules/.cache/e2e-backend";
export const OUTBOX = `${WORK_DIR}/outbox.jsonl`;
export const METRICS_TOKEN = "token-metrik-uji_123";
