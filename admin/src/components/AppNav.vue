<script setup lang="ts">
import type { IconName } from "./AppIcon.vue";
import AppIcon from "./AppIcon.vue";

const groups: { label: string; items: { to: string; label: string; icon: IconName; section?: string }[] }[] = [
  { label: "Pantau", items: [
    { to: "overview", label: "Ringkasan", icon: "home" },
    { to: "audit-log", label: "Audit log", icon: "log" },
  ] },
  { label: "Akses", items: [
    { to: "users", label: "Pengguna", icon: "people", section: "user" },
    { to: "google", label: "Login Google", icon: "key" },
  ] },
  { label: "Email", items: [
    { to: "email-providers", label: "Provider", icon: "mail" },
    { to: "email-messages", label: "Riwayat kirim", icon: "history" },
  ] },
  { label: "Sistem", items: [
    { to: "app-config", label: "Konfigurasi aplikasi", icon: "device" },
    { to: "metrics", label: "Akses metrik", icon: "graph" },
  ] },
];
</script>

<template>
  <nav aria-label="Menu utama">
    <section v-for="group in groups" :key="group.label">
      <p class="group">{{ group.label }}</p>
      <ul>
        <li v-for="item in group.items" :key="item.to">
          <RouterLink :to="{ name: item.to }" :class="{ current: $route.name === item.to || $route.name === item.section }" :aria-current="$route.name === item.to ? 'page' : undefined">
            <AppIcon :name="item.icon" />{{ item.label }}
          </RouterLink>
        </li>
      </ul>
    </section>
  </nav>
</template>

<style scoped>
nav { display: grid; gap: 16px; }
.group { padding: 0 8px 4px; color: var(--fgColor-muted); font-size: 12px; font-weight: 600; }
a { position: relative; display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 6px 8px; border-radius: var(--borderRadius-medium); color: var(--fgColor-default); }
a .icon { color: var(--fgColor-muted); }
a:hover { background: var(--control-transparent-bgColor-hover); text-decoration: none; }
a:active { background: var(--control-transparent-bgColor-active); }
a.current { background: var(--control-transparent-bgColor-selected); font-weight: 600; }
a.current .icon { color: var(--fgColor-accent); }
/* Marks the current page by shape, not only by tint. */
a.current::before { content: ""; position: absolute; left: -8px; top: 6px; bottom: 6px; width: 4px; border-radius: var(--borderRadius-small); background: var(--bgColor-accent-emphasis); }
@media (pointer: coarse) { a { min-height: 44px; } }
</style>
