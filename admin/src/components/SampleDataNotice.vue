<script setup lang="ts">
import { usesSampleData } from "../api";
</script>

<template>
  <aside v-if="usesSampleData" class="notice" aria-label="Data contoh"><strong>Data contoh.</strong> Semua nama, angka, dan aktivitas di panel ini bukan data nyata.</aside>
</template>

<style scoped>
.notice { padding: 6px 16px; background: var(--bgColor-attention-muted); border-bottom: 1px solid var(--borderColor-attention-muted); font-size: 12px; text-align: center; }
</style>
