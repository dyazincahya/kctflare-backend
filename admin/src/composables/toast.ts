import { ref } from "vue";

export const toast = ref<{ id: number; message: string } | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export function notify(message: string) {
  clearTimeout(timer);
  toast.value = { id: Date.now(), message };
  timer = setTimeout(() => (toast.value = null), 6000);
}
export function dismissToast() {
  clearTimeout(timer);
  toast.value = null;
}
