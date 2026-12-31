<script setup lang="ts">
import mark from "../assets/kct-mark.png";
</script>

<template>
  <span class="plate"><img :src="mark" alt="" width="85" height="148" /></span>
</template>

<style scoped>
/* The navy half of the logo disappears on dark surfaces, so the mark always sits on white. */
.plate { display: inline-grid; place-items: center; width: 32px; height: 32px; flex: none; border: 1px solid var(--borderColor-default); border-radius: var(--borderRadius-medium); background: #fff; }
img { width: auto; height: 24px; }
</style>
