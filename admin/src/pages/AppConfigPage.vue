<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { api, type AppConfig, type PlatformConfig } from "../api";
import DataState from "../components/DataState.vue";
import FlashMessage from "../components/FlashMessage.vue";
import PageHeader from "../components/PageHeader.vue";
import { useAction, useLoader } from "../composables/async";
import { notify } from "../composables/toast";

const { data, error, loading, reload } = useLoader(() => api.appConfig());
const platform = (): PlatformConfig => ({ minimumVersion: "", latestVersion: "", storeUrl: "" });
const form = reactive<AppConfig>({ maintenance: { enabled: false, message: "" }, android: platform(), ios: platform() });
watch(data, (value) => value && Object.assign(form, JSON.parse(JSON.stringify(value))));
const { pending, error: saveError, run } = useAction();
const submitted = ref(false);
const platforms = [{ key: "android", label: "Android" }, { key: "ios", label: "iOS" }] as const;

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function isNewer(a: string, b: string) {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number)) as [number[], number[]];
  const index = left.findIndex((part, position) => part !== right[position]);
  return index >= 0 && left[index]! > right[index]!;
}
const versionProblem = ({ minimumVersion, latestVersion }: PlatformConfig) => {
  if (!SEMVER.test(minimumVersion) || !SEMVER.test(latestVersion)) return "Tulis versi dengan format 1.2.3.";
  return isNewer(minimumVersion, latestVersion) ? "Versi minimum tidak boleh lebih baru daripada versi terbaru." : "";
};
const urlProblem = (url: string) => (url && !/^https:\/\/\S+$/.test(url) ? "Tautan harus diawali https://." : "");
const problems = computed(() => ({
  android: { version: versionProblem(form.android), url: urlProblem(form.android.storeUrl) },
  ios: { version: versionProblem(form.ios), url: urlProblem(form.ios.storeUrl) },
  message: form.maintenance.enabled && !form.maintenance.message.trim() ? "Tulis pesan yang akan dibaca pengguna." : "",
}));

async function save() {
  submitted.value = true;
  const { android, ios, message } = problems.value;
  if (android.version || android.url || ios.version || ios.url || message) return;
  await run(async () => {
    data.value = await api.saveAppConfig(JSON.parse(JSON.stringify(form)) as AppConfig);
    notify("Konfigurasi aplikasi disimpan.");
  });
}
</script>

<template>
  <PageHeader title="Konfigurasi aplikasi" description="Dibaca aplikasi mobile setiap kali dibuka." />
  <DataState :loading="loading" :error="error" what="konfigurasi aplikasi" @retry="reload">
    <form class="stack sections" novalidate @submit.prevent="save">
      <FlashMessage v-if="saveError">{{ saveError }}</FlashMessage>
      <FlashMessage v-if="data?.maintenance.enabled" tone="attention">Maintenance mode sedang aktif. Aplikasi mobile tidak bisa dipakai.</FlashMessage>
      <fieldset v-for="item in platforms" :key="item.key" class="box">
        <legend class="sr-only">{{ item.label }}</legend>
        <div class="box-header"><h2>{{ item.label }}</h2></div>
        <div class="box-body stack">
          <div class="form-grid">
            <div class="field"><label :for="`${item.key}-min`">Versi minimum</label><input :id="`${item.key}-min`" v-model.trim="form[item.key].minimumVersion" class="input" inputmode="decimal" :aria-invalid="submitted && !!problems[item.key].version" :aria-describedby="`${item.key}-version`" /></div>
            <div class="field"><label :for="`${item.key}-latest`">Versi terbaru</label><input :id="`${item.key}-latest`" v-model.trim="form[item.key].latestVersion" class="input" inputmode="decimal" :aria-invalid="submitted && !!problems[item.key].version" :aria-describedby="`${item.key}-version`" /></div>
          </div>
          <p :id="`${item.key}-version`" :class="submitted && problems[item.key].version ? 'field-error' : 'field-hint'">{{ (submitted && problems[item.key].version) || "Aplikasi di bawah versi minimum diminta memperbarui sebelum bisa dipakai." }}</p>
          <div class="field"><label :for="`${item.key}-store`">Tautan toko aplikasi</label><input :id="`${item.key}-store`" v-model.trim="form[item.key].storeUrl" class="input" type="url" placeholder="https://" :aria-invalid="submitted && !!problems[item.key].url" :aria-describedby="`${item.key}-store-error`" /><p v-if="submitted && problems[item.key].url" :id="`${item.key}-store-error`" class="field-error">{{ problems[item.key].url }}</p></div>
        </div>
      </fieldset>
      <fieldset class="box">
        <legend class="sr-only">Maintenance mode</legend>
        <div class="box-header"><h2>Maintenance mode</h2></div>
        <div class="box-body stack">
          <div class="checkbox"><input id="maintenance" v-model="form.maintenance.enabled" type="checkbox" aria-describedby="maintenance-hint" /><div><label for="maintenance">Aktifkan maintenance mode</label><p id="maintenance-hint" class="field-hint">Semua pengguna aplikasi mobile melihat pesan di bawah. Panel admin tetap bisa dipakai.</p></div></div>
          <div class="field"><label for="message">Pesan untuk pengguna</label><textarea id="message" v-model="form.maintenance.message" class="input" :aria-invalid="submitted && !!problems.message" aria-describedby="message-error" /><p v-if="submitted && problems.message" id="message-error" class="field-error">{{ problems.message }}</p></div>
        </div>
      </fieldset>
      <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Simpan konfigurasi" }}</button></div>
    </form>
  </DataState>
</template>
