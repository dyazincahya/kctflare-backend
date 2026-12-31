<script setup lang="ts">
import PageHeader from "../components/PageHeader.vue";
</script>

<template>
  <PageHeader title="Halaman tidak ditemukan" description="Alamat ini tidak ada di panel. Periksa lagi tautannya atau kembali ke ringkasan." />
  <p><RouterLink class="btn" :to="{ name: 'overview' }">Kembali ke ringkasan</RouterLink></p>
</template>
