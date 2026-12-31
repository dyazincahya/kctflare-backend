<script setup lang="ts">
import AppIcon, { type IconName } from "./AppIcon.vue";

export type Tone = "success" | "attention" | "danger" | "neutral";
defineProps<{ tone: Tone }>();
const icons: Record<Tone, IconName> = { success: "check", attention: "clock", danger: "xCircle", neutral: "slash" };
</script>

<template>
  <span class="status" :class="tone"><AppIcon :name="icons[tone]" /><slot /></span>
</template>

<style scoped>
.status { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; line-height: 20px; }
.success { color: var(--fgColor-success); }
.attention { color: var(--fgColor-attention); }
.danger { color: var(--fgColor-danger); }
.neutral { color: var(--fgColor-muted); }
</style>
