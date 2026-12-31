<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { api } from "../api";
import DataState from "../components/DataState.vue";
import FlashMessage from "../components/FlashMessage.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusLabel from "../components/StatusLabel.vue";
import { useAction, useLoader } from "../composables/async";
import { notify } from "../composables/toast";

const { data, error, loading, reload } = useLoader(() => api.google());
const form = reactive({ enabled: false, webClientId: "", androidClientId: "", iosClientId: "" });
watch(data, (value) => value && Object.assign(form, value));
const { pending, error: saveError, run } = useAction();
const submitted = ref(false);
const fields = [
  { key: "webClientId", label: "Client ID Web" },
  { key: "androidClientId", label: "Client ID Android" },
  { key: "iosClientId", label: "Client ID iOS" },
] as const;
const invalid = (value: string) => value !== "" && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(value);
const missing = computed(() => form.enabled && fields.every(({ key }) => !form[key]));

async function save() {
  submitted.value = true;
  if (missing.value || fields.some(({ key }) => invalid(form[key]))) return;
  await run(async () => {
    data.value = await api.saveGoogle({ ...form });
    notify("Pengaturan Google disimpan. Aplikasi mengikutinya paling lambat 60 detik lagi.");
  });
}
</script>

<template>
  <PageHeader title="Login Google" description="Pengguna aplikasi mobile bisa masuk dengan akun Google mereka. Perubahan berlaku tanpa deploy ulang.">
    <StatusLabel v-if="data" :tone="data.enabled ? 'success' : 'neutral'">{{ data.enabled ? "Aktif" : "Nonaktif" }}</StatusLabel>
  </PageHeader>
  <DataState :loading="loading" :error="error" what="pengaturan Google" @retry="reload">
    <form class="box" novalidate @submit.prevent="save">
      <div class="box-body stack">
        <FlashMessage v-if="saveError">{{ saveError }}</FlashMessage>
        <FlashMessage v-if="submitted && missing">Isi minimal satu client ID sebelum mengaktifkan login Google.</FlashMessage>
        <div v-for="field in fields" :key="field.key" class="field">
          <label :for="field.key">{{ field.label }}</label>
          <input :id="field.key" v-model.trim="form[field.key]" class="input" autocapitalize="none" spellcheck="false" placeholder="xxxx.apps.googleusercontent.com" :aria-invalid="submitted && invalid(form[field.key])" :aria-describedby="`${field.key}-error`" />
          <p v-if="submitted && invalid(form[field.key])" :id="`${field.key}-error`" class="field-error">Client ID harus berakhiran .apps.googleusercontent.com.</p>
        </div>
        <p class="field-hint">Client ID dibuat di Google Cloud Console, satu untuk tiap platform. Client secret tidak diperlukan.</p>
        <div class="checkbox"><input id="google-enabled" v-model="form.enabled" type="checkbox" aria-describedby="google-hint" />
          <div><label for="google-enabled">Aktifkan login Google</label><p id="google-hint" class="field-hint">Menonaktifkannya mencegah login baru. Pengguna yang sudah masuk tidak dikeluarkan.</p></div></div>
        <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Simpan pengaturan" }}</button></div>
      </div>
    </form>
  </DataState>
</template>
