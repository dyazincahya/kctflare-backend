<script setup lang="ts">
import mark from "../assets/kct-mark.svg";

withDefaults(defineProps<{ size?: number }>(), { size: 32 });
</script>

<template>
  <img :src="mark" alt="" :width="size" :height="size" />
</template>

<style scoped>
img { display: block; flex: none; }
</style>
