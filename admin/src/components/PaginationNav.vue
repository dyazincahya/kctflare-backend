<script setup lang="ts">
import { computed } from "vue";
import { PAGE_SIZE } from "../api";
import { formatNumber } from "../composables/format";

const props = defineProps<{ total: number; label: string }>();
const page = defineModel<number>({ required: true });
const pages = computed(() => Math.max(1, Math.ceil(props.total / PAGE_SIZE)));
</script>

<template>
  <nav v-if="pages > 1" class="row" :aria-label="label">
    <button type="button" class="btn" :disabled="page <= 1" @click="page--">Sebelumnya</button>
    <span class="muted" aria-live="polite">Halaman {{ page }} dari {{ pages }} <span class="total">({{ formatNumber(total) }} entri)</span></span>
    <button type="button" class="btn" :disabled="page >= pages" @click="page++">Berikutnya</button>
  </nav>
</template>

<style scoped>
nav { justify-content: center; }
/* Keeps both buttons on one line on phones. */
@media (max-width: 480px) { .total { display: none; } }
</style>
