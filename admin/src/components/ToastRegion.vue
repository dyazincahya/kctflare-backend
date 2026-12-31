<script setup lang="ts">
import { dismissToast, toast } from "../composables/toast";
import AppIcon from "./AppIcon.vue";
</script>

<template>
  <div class="region" role="status" aria-live="polite">
    <div v-if="toast" :key="toast.id" class="toast">
      <AppIcon name="check" />
      <span>{{ toast.message }}</span>
      <button type="button" class="btn btn-invisible btn-icon" aria-label="Tutup pemberitahuan" @click="dismissToast"><AppIcon name="x" /></button>
    </div>
  </div>
</template>

<style scoped>
.region { position: fixed; bottom: 16px; left: 16px; right: 16px; z-index: 10; display: flex; pointer-events: none; }
.toast { display: flex; align-items: center; gap: 8px; max-width: 480px; padding: 8px 8px 8px 16px; border: 1px solid var(--borderColor-default); border-radius: var(--borderRadius-medium); background: var(--bgColor-default); box-shadow: var(--shadow-floating-small); pointer-events: auto; }
.toast > .icon { color: var(--fgColor-success); }
</style>
