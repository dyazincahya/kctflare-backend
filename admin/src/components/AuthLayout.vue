<script setup lang="ts">
import logo from "../assets/kct-logo.png";
import SampleDataNotice from "./SampleDataNotice.vue";
import ThemeSelect from "./ThemeSelect.vue";

defineProps<{ title: string }>();
</script>

<template>
  <SampleDataNotice />
  <main>
    <div class="logo"><img :src="logo" alt="Kreasindo Cipta Teknologi" width="400" height="166" fetchpriority="high" /></div>
    <h1>{{ title }}</h1>
    <div class="panel"><slot /></div>
    <ThemeSelect />
  </main>
</template>

<style scoped>
main { display: grid; justify-items: center; gap: 16px; width: min(340px, calc(100vw - 32px)); margin: 0 auto; padding: 48px 0; }
/* White plate keeps the navy and grey of the logo legible in the dark theme. */
.logo { padding: 12px 16px; border-radius: var(--borderRadius-medium); background: #fff; }
.logo img { display: block; width: 180px; height: auto; }
h1 { font-weight: 400; text-align: center; }
.panel { width: 100%; padding: 16px; border: 1px solid var(--borderColor-default); border-radius: var(--borderRadius-medium); background: var(--bgColor-muted); }
</style>
