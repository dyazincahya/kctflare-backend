<script setup lang="ts">
import { onMounted, useId, useTemplateRef } from "vue";
import AppIcon from "./AppIcon.vue";

defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = useTemplateRef("dialog");
const titleId = useId();
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <!-- The native dialog handles Escape, the focus trap and returning focus. -->
  <dialog ref="dialog" :aria-labelledby="titleId" @close="emit('close')">
    <header>
      <h2 :id="titleId">{{ title }}</h2>
      <button type="button" class="btn btn-invisible btn-icon" aria-label="Tutup dialog" @click="dialog?.close()"><AppIcon name="x" /></button>
    </header>
    <div class="body"><slot :close="() => dialog?.close()" /></div>
  </dialog>
</template>

<style scoped>
dialog { width: min(560px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: 0; border: 1px solid var(--borderColor-default); border-radius: var(--borderRadius-large); background: var(--bgColor-default); color: var(--fgColor-default); box-shadow: var(--shadow-floating-large); }
dialog::backdrop { background: var(--overlay-backdrop-bgColor); }
header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 8px 8px 16px; border-bottom: 1px solid var(--borderColor-default); }
.body { padding: 16px; }
</style>
