<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../api";
import { useAction } from "../composables/async";
import FlashMessage from "./FlashMessage.vue";

const emit = defineEmits<{ changed: [] }>();
const current = ref("");
const next = ref("");
const repeat = ref("");
const submitted = ref(false);
const { pending, error, run } = useAction();

const nextError = computed(() => {
  if (next.value.length < 8) return "Password baru minimal 8 karakter.";
  if (next.value.length > 128) return "Password baru maksimal 128 karakter.";
  return next.value === current.value ? "Password baru harus berbeda dari password saat ini." : "";
});
const repeatError = computed(() => (repeat.value === next.value ? "" : "Ulangi password baru dengan sama persis."));

async function submit() {
  submitted.value = true;
  if (nextError.value || repeatError.value) return;
  if (await run(() => api.changePassword(current.value, next.value))) {
    current.value = next.value = repeat.value = "";
    submitted.value = false;
    emit("changed");
  }
}
</script>

<template>
  <form class="stack" novalidate @submit.prevent="submit">
    <FlashMessage v-if="error">{{ error }}</FlashMessage>
    <div class="field">
      <label for="current-password">Password saat ini</label>
      <input id="current-password" v-model="current" class="input" type="password" autocomplete="current-password" />
    </div>
    <div class="field">
      <label for="new-password">Password baru</label>
      <input id="new-password" v-model="next" class="input" type="password" autocomplete="new-password" :aria-invalid="submitted && !!nextError" aria-describedby="new-password-note" />
      <p id="new-password-note" :class="submitted && nextError ? 'field-error' : 'field-hint'">{{ (submitted && nextError) || "8 sampai 128 karakter." }}</p>
    </div>
    <div class="field">
      <label for="repeat-password">Ulangi password baru</label>
      <input id="repeat-password" v-model="repeat" class="input" type="password" autocomplete="new-password" :aria-invalid="submitted && !!repeatError" aria-describedby="repeat-password-note" />
      <p v-if="submitted && repeatError" id="repeat-password-note" class="field-error">{{ repeatError }}</p>
    </div>
    <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Ganti password" }}</button></div>
  </form>
</template>
