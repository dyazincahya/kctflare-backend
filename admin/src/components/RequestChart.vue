<script setup lang="ts">
import { computed } from "vue";
import type { Metrics } from "../api";
import { formatNumber } from "../composables/format";

const props = defineProps<{ buckets: Metrics["buckets"] }>();
const HEIGHT = 160;
const max = computed(() => Math.max(1, ...props.buckets.map((bucket) => bucket.ok + bucket.failed)));
const scale = (value: number) => (value / max.value) * HEIGHT;
const ticks = computed(() => {
  const last = props.buckets.length - 1;
  return [0, Math.floor(last / 2), last].map((index) => props.buckets[index]?.label);
});
</script>

<template>
  <figure>
    <figcaption class="row small">
      <span class="key ok" />Berhasil <span class="key failed" />Gagal
      <span class="muted spacer">Batang tertinggi: {{ formatNumber(max) }} request</span>
    </figcaption>
    <svg :viewBox="`0 0 ${buckets.length * 10} ${HEIGHT}`" preserveAspectRatio="none" aria-hidden="true">
      <g v-for="(bucket, index) in buckets" :key="index">
        <title>{{ bucket.label }}: {{ bucket.ok }} berhasil, {{ bucket.failed }} gagal</title>
        <rect class="ok" :x="index * 10 + 1" width="8" :y="HEIGHT - scale(bucket.ok)" :height="scale(bucket.ok)" />
        <rect class="failed" :x="index * 10 + 1" width="8" :y="HEIGHT - scale(bucket.ok + bucket.failed)" :height="scale(bucket.failed)" />
      </g>
    </svg>
    <div class="ticks muted small" aria-hidden="true"><span v-for="(tick, index) in ticks" :key="index">{{ tick }}</span></div>
    <details>
      <summary class="small">Lihat angka per periode</summary>
      <div class="numbers" tabindex="0" role="region" aria-label="Angka request per periode">
        <table class="plain small">
          <thead><tr><th scope="col">Periode</th><th scope="col">Berhasil</th><th scope="col">Gagal</th></tr></thead>
          <tbody><tr v-for="(bucket, index) in buckets" :key="index"><td>{{ bucket.label }}</td><td>{{ formatNumber(bucket.ok) }}</td><td>{{ formatNumber(bucket.failed) }}</td></tr></tbody>
        </table>
      </div>
    </details>
  </figure>
</template>

<style scoped>
figure { margin: 0; display: grid; gap: 8px; }
svg { width: 100%; height: 160px; border-bottom: 1px solid var(--borderColor-default); }
rect.ok, .key.ok { fill: var(--bgColor-accent-emphasis); background: var(--bgColor-accent-emphasis); }
rect.failed, .key.failed { fill: var(--bgColor-danger-emphasis); background: var(--bgColor-danger-emphasis); }
.key { width: 12px; height: 12px; border-radius: 2px; }
.ticks { display: flex; justify-content: space-between; }
summary { color: var(--fgColor-link); padding: 4px 0; }
.numbers { max-height: 240px; overflow: auto; margin-top: 8px; }
.plain { width: 100%; border-collapse: collapse; }
.plain th, .plain td { padding: 4px 8px; text-align: right; border-bottom: 1px solid var(--borderColor-muted); }
.plain th:first-child, .plain td:first-child { text-align: left; }
</style>
