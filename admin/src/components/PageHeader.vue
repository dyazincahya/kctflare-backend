<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <header>
    <div>
      <h1>{{ title }}</h1>
      <p v-if="description" class="muted">{{ description }}</p>
    </div>
    <div class="row"><slot /></div>
  </header>
</template>

<style scoped>
header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
header > div:first-child { flex: 1 1 280px; min-width: 0; }
/* Buttons and status labels share the height of the title line. */
.row { min-height: 32px; }
p { max-width: 72ch; margin-top: 4px; }
</style>
