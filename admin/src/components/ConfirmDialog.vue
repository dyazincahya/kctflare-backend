<script setup lang="ts">
import { useAction } from "../composables/async";
import FlashMessage from "./FlashMessage.vue";
import ModalDialog from "./ModalDialog.vue";

const props = defineProps<{ title: string; confirmLabel: string; action: () => Promise<void> }>();
defineEmits<{ close: [] }>();
const { pending, error, run } = useAction();
</script>

<template>
  <ModalDialog v-slot="{ close }" :title="title" @close="$emit('close')">
    <div class="stack">
      <FlashMessage v-if="error">{{ error }}</FlashMessage>
      <p><slot /></p>
      <div class="form-actions">
        <button type="button" class="btn btn-danger" :disabled="pending" @click="run(props.action).then((ok) => ok && close())">
          {{ pending ? "Memproses..." : confirmLabel }}
        </button>
        <button type="button" class="btn" @click="close">Batal</button>
      </div>
    </div>
  </ModalDialog>
</template>
