<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { api, type MetricsRange } from "../api";
import DataState from "../components/DataState.vue";
import PageHeader from "../components/PageHeader.vue";
import RequestChart from "../components/RequestChart.vue";
import StatusLabel, { type Tone } from "../components/StatusLabel.vue";
import { useLoader } from "../composables/async";
import { formatNumber, formatPercent } from "../composables/format";

const range = ref<MetricsRange>("24h");
const { data: overview, error, loading, reload } = useLoader(() => api.overview());
// Waits for the overview, which knows whether there are metrics to ask for.
const { data: metrics, error: metricsError, loading: metricsLoading, reload: reloadMetrics } = useLoader(async () =>
  overview.value?.metricsConfigured ? api.metrics(range.value) : undefined,
);
watch([range, () => overview.value?.metricsConfigured], reloadMetrics);

const totals = computed(() => {
  const buckets = metrics.value?.buckets ?? [];
  const failed = buckets.reduce((sum, bucket) => sum + bucket.failed, 0);
  return { failed, total: failed + buckets.reduce((sum, bucket) => sum + bucket.ok, 0) };
});

interface Issue { key: string; tone: Tone; title: string; detail: string; to: string; action: string }
const issues = computed<Issue[]>(() => {
  const value = overview.value;
  if (!value) return [];
  const list: Issue[] = [];
  const usable = value.providers.some((provider) => provider.enabled && provider.health === "healthy");
  if (!usable) list.push({ key: "no-provider", tone: "danger", title: "Tidak ada provider email yang bisa dipakai", detail: "Pendaftaran lewat email dan reset password tidak berfungsi.", to: "email-providers", action: "Atur provider" });
  for (const provider of value.providers.filter((item) => item.enabled && item.health !== "healthy"))
    list.push({ key: provider.id, tone: provider.health === "needs_attention" ? "danger" : "attention", title: `${provider.name} dilewati`, detail: provider.healthDetail ?? "", to: "email-providers", action: "Lihat provider" });
  if (value.failedEmails) list.push({ key: "failed", tone: "attention", title: `${formatNumber(value.failedEmails)} email gagal terkirim dalam 7 hari terakhir`, detail: "Periksa alasannya di riwayat kirim.", to: "email-messages", action: "Lihat riwayat" });
  if (value.maintenanceEnabled) list.push({ key: "maintenance", tone: "attention", title: "Maintenance mode aktif", detail: "Aplikasi mobile sedang ditolak.", to: "app-config", action: "Ubah" });
  if (!value.metricsConfigured) list.push({ key: "metrics", tone: "neutral", title: "Metrik API belum terhubung", detail: "Isi token baca Cloudflare untuk melihat grafik request.", to: "metrics", action: "Hubungkan" });
  return list;
});
</script>

<template>
  <PageHeader title="Ringkasan" />

  <section class="box" aria-labelledby="issues-title">
    <div class="box-header"><h2 id="issues-title">Perlu ditindak</h2></div>
    <DataState :loading="loading" :error="error" what="status sistem" :empty="!issues.length" @retry="reload">
      <template #empty>
        <StatusLabel tone="success">Tidak ada yang perlu ditindak</StatusLabel>
      </template>
      <ul>
        <li v-for="issue in issues" :key="issue.key" class="box-row issue">
          <div>
            <StatusLabel :tone="issue.tone">{{ issue.title }}</StatusLabel>
            <p class="muted detail">{{ issue.detail }}</p>
          </div>
          <RouterLink class="btn" :to="{ name: issue.to }">{{ issue.action }}</RouterLink>
        </li>
      </ul>
    </DataState>
  </section>

  <section class="box" aria-labelledby="requests-title">
    <div class="box-header">
      <h2 id="requests-title">Berapa banyak request API yang gagal?</h2>
      <div class="spacer">
        <label class="sr-only" for="range">Rentang waktu</label>
        <select id="range" v-model="range" class="input">
          <option value="24h">24 jam terakhir</option>
          <option value="7d">7 hari terakhir</option>
          <option value="30d">30 hari terakhir</option>
        </select>
      </div>
    </div>
    <p v-if="overview && !overview.metricsConfigured" class="box-body">
      Metrik belum terhubung. <RouterLink :to="{ name: 'metrics' }">Isi Account ID dan token baca Cloudflare</RouterLink> untuk menampilkan grafik.
    </p>
    <DataState v-else :loading="metricsLoading || (loading && !overview)" :error="metricsError ?? error" what="metrik API" :empty="!totals.total" @retry="error ? reload() : reloadMetrics()">
      <template #empty><p>Belum ada request pada rentang ini. Grafik terisi setelah aplikasi memanggil API.</p></template>
      <div v-if="metrics" class="box-body stack">
        <p class="headline">
          <strong>{{ formatPercent(totals.failed / totals.total) }}</strong>
          <span>gagal: {{ formatNumber(totals.failed) }} dari {{ formatNumber(totals.total) }} request. 95% request selesai dalam {{ formatNumber(metrics.p95LatencyMs) }} ms.</span>
        </p>
        <p class="muted small">Gagal berarti status 400 ke atas, termasuk password salah dan alamat yang tidak ada. Waktu dalam WIB.</p>
        <RequestChart :buckets="metrics.buckets" />
      </div>
    </DataState>
  </section>

  <section v-if="overview?.metricsConfigured && metrics && totals.total && !metricsLoading && !metricsError" class="box" aria-labelledby="endpoints-title">
    <div class="box-header"><h2 id="endpoints-title">Endpoint dengan error terbanyak</h2></div>
    <p v-if="!metrics.failingEndpoints.length" class="box-body muted">Tidak ada endpoint yang gagal pada rentang ini.</p>
    <table v-else class="table">
      <thead><tr><th scope="col">Endpoint</th><th scope="col">Gagal</th><th scope="col">Tingkat error</th></tr></thead>
      <tbody>
        <tr v-for="endpoint in metrics.failingEndpoints" :key="endpoint.method + endpoint.route">
          <td class="lead"><code>{{ endpoint.method }} {{ endpoint.route }}</code></td>
          <td data-label="Gagal">{{ formatNumber(endpoint.failed) }} dari {{ formatNumber(endpoint.total) }}</td>
          <td data-label="Tingkat error">{{ formatPercent(endpoint.failed / endpoint.total) }}</td>
        </tr>
      </tbody>
    </table>
  </section>

  <p v-if="overview" class="muted">
    {{ formatNumber(overview.userCount) }} pengguna terdaftar, {{ formatNumber(overview.newUsersThisWeek) }} di antaranya mendaftar dalam 7 hari terakhir.
    <RouterLink :to="{ name: 'users' }">Lihat pengguna</RouterLink>
  </p>
</template>

<style scoped>
.issue { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
.issue > div { flex: 1 1 240px; min-width: 0; }
.issue :deep(.status) { font-size: 14px; }
.detail { padding-left: 22px; }
.headline { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.headline strong { font-size: 32px; line-height: 40px; font-weight: 600; }
#range { width: auto; }
</style>
