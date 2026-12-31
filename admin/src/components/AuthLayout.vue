<script setup lang="ts">
import BrandMark from "./BrandMark.vue";
import SampleDataNotice from "./SampleDataNotice.vue";

defineProps<{ title: string; description: string }>();
</script>

<template>
  <div class="page">
    <SampleDataNotice />
    <main>
      <div class="card">
        <BrandMark :size="56" fetchpriority="high" />
        <header>
          <h1>{{ title }}</h1>
          <p class="muted">{{ description }}</p>
        </header>
        <slot />
      </div>
    </main>
  </div>
</template>

<style scoped>
.page { display: grid; grid-template-rows: auto 1fr; min-height: 100dvh; }
/* The lower padding is larger, so the card sits slightly above the middle. */
main { grid-row: 2; display: grid; place-items: center; padding: 32px 16px 80px; }
/* The only raised surface on the page. */
.card { display: grid; gap: 24px; width: min(400px, 100%); padding: 40px; border: 1px solid var(--borderColor-default); border-radius: var(--borderRadius-large); background: var(--bgColor-default); box-shadow: var(--shadow-resting-medium); }
/* The square mark has empty space beside it; this lines its edge up with the text. */
.card > img { margin-left: -12px; }
header { display: grid; gap: 4px; }
.card :deep(.stack) { gap: 20px; }
.card :deep(.field) { gap: 6px; }
.card :deep(.form-actions .btn) { flex: 1; }
.card :deep(.input), .card :deep(.btn) { min-height: 40px; }
@media (pointer: coarse) { .card :deep(.input), .card :deep(.btn) { min-height: 44px; } }
@media (max-width: 480px) {
  main { place-items: start center; padding: 16px 16px 32px; }
  .card { padding: 24px; }
}
</style>
