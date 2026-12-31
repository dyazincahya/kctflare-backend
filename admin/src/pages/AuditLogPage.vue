<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { api } from "../api";
import DataState from "../components/DataState.vue";
import PageHeader from "../components/PageHeader.vue";
import PaginationNav from "../components/PaginationNav.vue";
import { useLoader } from "../composables/async";
import { formatDateTime } from "../composables/format";

const filter = reactive({ actor: "", action: "", from: "" });
const page = ref(1);
const { data, error, loading, reload } = useLoader(() => api.auditLog({ ...filter, page: page.value }));
const filtered = computed(() => Object.values(filter).some(Boolean));
let timer: ReturnType<typeof setTimeout>;
watch(filter, () => {
  clearTimeout(timer);
  timer = setTimeout(() => (page.value === 1 ? reload() : (page.value = 1)), 250);
});
watch(page, reload);

const areas = { user: "Pengguna", email_provider: "Provider email", google: "Login Google", app_config: "Konfigurasi aplikasi", metrics: "Akses metrik", account: "Akun admin" };
const actions: Record<string, string> = {
  "user.create": "Menambah pengguna", "user.update": "Mengubah pengguna", "user.role.update": "Mengubah role", "user.ban": "Memblokir pengguna", "user.unban": "Membuka blokir",
  "user.session.revoke": "Mencabut satu sesi", "user.sessions.revoke": "Mencabut semua sesi",
  "email_provider.create": "Menambah provider email", "email_provider.update": "Mengubah provider email", "email_provider.delete": "Menghapus provider email", "email_provider.reorder": "Mengubah urutan provider",
  "google.update": "Mengubah login Google", "app_config.update": "Mengubah konfigurasi aplikasi", "metrics.update": "Mengubah akses metrik",
  "account.update": "Mengubah akun", "account.email.update": "Mengganti email akun", "account.password.update": "Mengganti password", "account.recover": "Memulihkan akses admin",
};
</script>

<template>
  <PageHeader title="Audit log" description="Catatan tindakan admin, disimpan 365 hari dan tidak bisa diubah." />
  <form class="form-grid" role="search" @submit.prevent="reload">
    <div class="field"><label for="actor">Pelaku</label><input id="actor" v-model.trim="filter.actor" class="input" type="search" /></div>
    <div class="field"><label for="action">Bagian</label><select id="action" v-model="filter.action" class="input"><option value="">Semua</option><option v-for="(label, key) in areas" :key="key" :value="key + '.'">{{ label }}</option></select></div>
    <div class="field"><label for="from-date">Sejak tanggal</label><input id="from-date" v-model="filter.from" class="input" type="date" /></div>
  </form>
  <section class="box" aria-label="Entri audit log">
    <DataState :loading="loading && !data" :error="error" what="audit log" :empty="!data?.items.length" @retry="reload">
      <template #empty>
        <template v-if="filtered"><p>Tidak ada tindakan yang cocok dengan filter ini.</p><button type="button" class="btn" @click="Object.assign(filter, { actor: '', action: '', from: '' })">Hapus filter</button></template>
        <p v-else>Belum ada tindakan admin yang tercatat.</p>
      </template>
      <table class="table" :aria-busy="loading">
        <thead><tr><th scope="col">Tindakan</th><th scope="col">Target</th><th scope="col">Pelaku</th><th scope="col">Waktu</th><th scope="col">Request ID</th></tr></thead>
        <tbody><tr v-for="entry in data?.items" :key="entry.id">
          <td class="lead"><strong>{{ actions[entry.action] ?? entry.action }}</strong></td>
          <td data-label="Target">{{ entry.target }}</td>
          <td data-label="Pelaku"><div>{{ entry.actor }}<div class="muted small">{{ entry.ipAddress }}</div></div></td>
          <td data-label="Waktu">{{ formatDateTime(entry.at) }}</td>
          <td data-label="Request ID"><code>{{ entry.requestId }}</code></td>
        </tr></tbody>
      </table>
    </DataState>
  </section>
  <PaginationNav v-if="data" v-model="page" :total="data.total" label="Halaman audit log" />
</template>
