import { reactive } from "vue";
import { api, type Admin } from "../api";

export const session = reactive<{ admin: Admin | null; error: string | null }>({ admin: null, error: null });
let loaded = false;

export async function loadSession() {
  if (loaded) return;
  try {
    session.admin = await api.me();
    session.error = null;
    loaded = true;
  } catch (error) {
    session.error = (error as Error).message;
  }
}

/** The server no longer accepts this session: it expired, was revoked, or lost the admin role. */
export function dropSession(reason: string) {
  session.admin = null;
  session.error = reason;
}

export async function signIn(username: string, password: string) {
  session.admin = await api.signIn(username, password);
  session.error = null;
  loaded = true;
}

export async function signOut() {
  await api.signOut();
  session.admin = null;
}
