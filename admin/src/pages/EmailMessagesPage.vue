<script setup lang="ts">
import { ref, watch } from "vue";
import { api, type EmailMessage } from "../api";
import DataState from "../components/DataState.vue";
import PageHeader from "../components/PageHeader.vue";
import PaginationNav from "../components/PaginationNav.vue";
import StatusLabel, { type Tone } from "../components/StatusLabel.vue";
import { useLoader } from "../composables/async";
import { formatDateTime } from "../composables/format";

const page = ref(1);
const { data, error, loading, reload } = useLoader(() => api.emailMessages(page.value));
watch(page, reload);
const kinds: Record<EmailMessage["kind"], string> = { verification: "Verifikasi email", password_reset: "Reset password", email_change: "Ganti email admin", test: "Email percobaan" };
const statuses: Record<EmailMessage["status"], { tone: Tone; label: string }> = {
  queued: { tone: "attention", label: "Menunggu" },
  sent: { tone: "success", label: "Terkirim" },
  failed: { tone: "danger", label: "Gagal" },
};
</script>

<template>
  <PageHeader title="Riwayat kirim" description="Isi email dan kode verifikasi tidak disimpan di sini." />
  <section class="box" aria-label="Riwayat email">
    <DataState :loading="loading && !data" :error="error" what="riwayat email" :empty="!data?.items.length" @retry="reload">
      <template #empty><p>Belum ada email yang dikirim. Email muncul di sini setelah seseorang mendaftar, mereset password, atau Anda mengirim tes.</p></template>
      <table class="table" :aria-busy="loading">
        <thead><tr><th scope="col">Penerima</th><th scope="col">Status</th><th scope="col">Percobaan</th><th scope="col">Waktu</th></tr></thead>
        <tbody><tr v-for="message in data?.items" :key="message.id">
          <td class="lead">{{ message.to }}<div class="muted small">{{ kinds[message.kind] }}</div></td>
          <td data-label="Status"><StatusLabel :tone="statuses[message.status].tone">{{ statuses[message.status].label }}</StatusLabel></td>
          <td data-label="Percobaan"><ol><li v-for="(attempt, index) in message.attempts" :key="index">{{ attempt.provider }}: <span :class="{ failed: !attempt.ok }">{{ attempt.detail }}</span></li></ol></td>
          <td data-label="Waktu">{{ formatDateTime(message.createdAt) }}</td>
        </tr></tbody>
      </table>
    </DataState>
  </section>
  <PaginationNav v-if="data" v-model="page" :total="data.total" label="Halaman riwayat email" />
</template>

<style scoped>
ol { margin: 0; padding: 0; list-style: none; }
.failed { color: var(--fgColor-danger); }
</style>
