import type { UserStatus } from "../api";
import type { Tone } from "./StatusLabel.vue";

export const userStatus: Record<UserStatus, { tone: Tone; label: string }> = {
  active: { tone: "success", label: "Aktif" },
  unverified: { tone: "attention", label: "Belum verifikasi" },
  banned: { tone: "danger", label: "Diblokir" },
};
export const loginMethod = { email: "Email", google: "Google" } as const;
export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
