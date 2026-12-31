<script setup lang="ts">
import AppIcon from "./AppIcon.vue";

withDefaults(defineProps<{ tone?: "danger" | "attention" | "accent" }>(), { tone: "danger" });
</script>

<template>
  <div class="flash" :class="tone" :role="tone === 'danger' ? 'alert' : undefined">
    <AppIcon name="alert" />
    <div class="content"><slot /></div>
  </div>
</template>

<style scoped>
.flash { display: flex; gap: 12px; padding: 12px 16px; border: 1px solid; border-radius: var(--borderRadius-medium); }
.flash > .icon { margin-top: 2px; }
/* An error keeps its request ID on a line of its own. */
.content { min-width: 0; overflow-wrap: anywhere; white-space: pre-line; }
.danger { background: var(--bgColor-danger-muted); border-color: var(--borderColor-danger-muted); }
.danger > .icon { color: var(--fgColor-danger); }
.attention { background: var(--bgColor-attention-muted); border-color: var(--borderColor-attention-muted); }
.attention > .icon { color: var(--fgColor-attention); }
.accent { background: var(--bgColor-accent-muted); border-color: var(--borderColor-accent-muted); }
.accent > .icon { color: var(--fgColor-accent); }
</style>
