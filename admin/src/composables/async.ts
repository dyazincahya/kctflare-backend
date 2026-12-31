import { ref, shallowRef } from "vue";
import { ApiError } from "../api";
import { router } from "../router";
import { dropSession } from "./session";

/** Sends the admin back to the login page when the session is gone, and here again afterwards. */
function leaveWhenSignedOut(error: unknown) {
  if (!(error instanceof ApiError) || !["UNAUTHORIZED", "FORBIDDEN"].includes(error.code)) return;
  if (router.currentRoute.value.name === "login") return;
  dropSession(error.message);
  void router.push({ name: "login", query: { lanjut: router.currentRoute.value.fullPath } });
}

const describe = (error: unknown) => {
  if (!(error instanceof ApiError)) return "Terjadi kesalahan yang tidak terduga.";
  return error.requestId ? `${error.message} (ID: ${error.requestId})` : error.message;
};

/** Loads data for a view. A newer load wins over an older one that finishes late. */
export function useLoader<T>(load: () => Promise<T>) {
  const data = shallowRef<T>();
  const error = ref<string | null>(null);
  const loading = ref(true);
  let latest = 0;

  async function reload() {
    const current = ++latest;
    loading.value = true;
    error.value = null;
    try {
      const result = await load();
      if (current === latest) data.value = result;
    } catch (cause) {
      leaveWhenSignedOut(cause);
      if (current === latest) error.value = describe(cause);
    } finally {
      if (current === latest) loading.value = false;
    }
  }
  void reload();
  return { data, error, loading, reload };
}

/** Runs a mutation once at a time and keeps its error for display next to the form. */
export function useAction() {
  const pending = ref(false);
  const error = ref<string | null>(null);

  async function run(action: () => Promise<void>) {
    if (pending.value) return false;
    pending.value = true;
    error.value = null;
    try {
      await action();
      return true;
    } catch (cause) {
      leaveWhenSignedOut(cause);
      error.value = describe(cause);
      return false;
    } finally {
      pending.value = false;
    }
  }
  return { pending, error, run };
}
