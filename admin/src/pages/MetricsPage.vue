<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import { api } from "../api";
import DataState from "../components/DataState.vue";
import FlashMessage from "../components/FlashMessage.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusLabel from "../components/StatusLabel.vue";
import { useAction, useLoader } from "../composables/async";
import { notify } from "../composables/toast";

const { data, error, loading, reload } = useLoader(() => api.metricsSettings());
const form = reactive({ accountId: "", token: "" });
watch(data, (value) => value && Object.assign(form, { accountId: value.accountId, token: "" }));
const { pending, error: saveError, run } = useAction();
const submitted = ref(false);

async function save() {
  submitted.value = true;
  if (!form.accountId || (!form.token && !data.value?.hasToken)) return;
  await run(async () => {
    data.value = await api.saveMetricsSettings(form.accountId, form.token);
    submitted.value = false;
    notify("Akses metrik disimpan.");
  });
}
</script>

<template>
  <PageHeader title="Akses metrik" description="Grafik di halaman Ringkasan dibaca dari Cloudflare Analytics Engine dan memerlukan token baca.">
    <StatusLabel v-if="data" :tone="data.hasToken ? 'success' : 'neutral'">{{ data.hasToken ? "Terhubung" : "Belum terhubung" }}</StatusLabel>
  </PageHeader>
  <DataState :loading="loading" :error="error" what="pengaturan metrik" @retry="reload">
    <form class="box" novalidate @submit.prevent="save">
      <div class="box-body stack">
        <FlashMessage v-if="saveError">{{ saveError }}</FlashMessage>
        <div class="field"><label for="account-id">Account ID Cloudflare</label><input id="account-id" v-model.trim="form.accountId" class="input" autocomplete="off" spellcheck="false" :aria-invalid="submitted && !form.accountId" aria-describedby="account-id-error" /><p v-if="submitted && !form.accountId" id="account-id-error" class="field-error">Account ID wajib diisi.</p></div>
        <div class="field"><label for="token">API token</label><input id="token" v-model.trim="form.token" class="input" type="password" autocomplete="new-password" :aria-invalid="submitted && !form.token && !data?.hasToken" aria-describedby="token-note" />
          <p id="token-note" :class="submitted && !form.token && !data?.hasToken ? 'field-error' : 'field-hint'">{{ submitted && !form.token && !data?.hasToken ? "API token wajib diisi." : data?.hasToken ? "Sudah tersimpan. Isi hanya jika ingin menggantinya." : "Buat token di dashboard Cloudflare dengan izin Account Analytics: Read saja." }}</p></div>
        <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Simpan akses" }}</button></div>
      </div>
    </form>
  </DataState>
</template>
