import { ref } from "vue";

export type Theme = "auto" | "light" | "dark";
const KEY = "kct-admin-theme";
const saved = localStorage.getItem(KEY);
export const theme = ref<Theme>(saved === "light" || saved === "dark" ? saved : "auto");

export function applyStoredTheme() {
  document.documentElement.dataset.colorMode = theme.value;
}

export function setTheme(next: Theme) {
  theme.value = next;
  localStorage.setItem(KEY, next);
  applyStoredTheme();
}
