<script setup lang="ts">
import AppShell from "./components/AppShell.vue";
import ToastRegion from "./components/ToastRegion.vue";
</script>

<template>
  <RouterView v-slot="{ Component, route }">
    <AppShell v-if="route.meta.shell">
      <component :is="Component" />
    </AppShell>
    <component :is="Component" v-else />
  </RouterView>
  <ToastRegion />
</template>
