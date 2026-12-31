<script setup lang="ts">
import AppIcon from "./AppIcon.vue";

defineProps<{ loading: boolean; error: string | null; empty?: boolean; what: string }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div v-if="error" class="state" role="alert">
    <AppIcon name="alert" />
    <p><strong>Gagal memuat {{ what }}.</strong></p>
    <p class="muted">{{ error }}</p>
    <button type="button" class="btn" @click="$emit('retry')">Muat ulang</button>
  </div>
  <div v-else-if="loading" class="state muted" role="status">Memuat {{ what }}...</div>
  <div v-else-if="empty" class="state"><slot name="empty" /></div>
  <slot v-else />
</template>

<style scoped>
.state { display: grid; justify-items: center; gap: 8px; padding: 40px 16px; text-align: center; }
.state > :deep(p) { max-width: 52ch; }
</style>
