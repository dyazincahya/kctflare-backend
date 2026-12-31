<script setup lang="ts">
import { setTheme, theme, type Theme } from "../composables/theme";
</script>

<template>
  <label class="sr-only" for="theme">Tema tampilan</label>
  <select id="theme" class="input" :value="theme" @change="setTheme(($event.target as HTMLSelectElement).value as Theme)">
    <option value="auto">Tema sistem</option>
    <option value="light">Terang</option>
    <option value="dark">Gelap</option>
  </select>
</template>

<style scoped>
select { width: auto; }
</style>
