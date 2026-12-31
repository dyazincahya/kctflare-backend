<script setup lang="ts">
import { computed, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAction } from "../composables/async";
import { session, signOut } from "../composables/session";
import AppIcon from "./AppIcon.vue";
import AppNav from "./AppNav.vue";
import BrandMark from "./BrandMark.vue";
import FlashMessage from "./FlashMessage.vue";
import SampleDataNotice from "./SampleDataNotice.vue";
import ThemeSelect from "./ThemeSelect.vue";

// Admins promoted from ordinary users have no username.
const name = computed(() => session.admin?.username || session.admin?.email);
const drawer = useTemplateRef("drawer");
const router = useRouter();
const route = useRoute();
const { pending, error, run } = useAction();
watch(() => route.fullPath, () => drawer.value?.close());

const leave = () => run(async () => {
  await signOut();
  await router.push({ name: "login" });
});
</script>

<template>
  <a class="skip btn" href="#konten">Lompat ke konten</a>
  <header class="top">
    <button type="button" class="btn btn-icon menu" aria-label="Buka menu" aria-haspopup="dialog" @click="drawer?.showModal()"><AppIcon name="menu" /></button>
    <RouterLink class="brand" :to="{ name: 'overview' }"><BrandMark /><span>KCT Admin</span></RouterLink>
    <div class="row spacer tools">
      <ThemeSelect />
      <RouterLink class="btn btn-invisible account" :to="{ name: 'account' }">{{ name }}</RouterLink>
      <button type="button" class="btn" :disabled="pending" @click="leave"><AppIcon name="signOut" /><span class="wide">Keluar</span><span class="sr-only narrow">Keluar</span></button>
    </div>
  </header>
  <SampleDataNotice />

  <dialog ref="drawer" class="drawer" aria-label="Menu">
    <div class="drawer-head"><strong>Menu</strong><button type="button" class="btn btn-invisible btn-icon" aria-label="Tutup menu" @click="drawer?.close()"><AppIcon name="x" /></button></div>
    <AppNav />
    <RouterLink class="btn drawer-account" :to="{ name: 'account' }">Akun saya ({{ name }})</RouterLink>
  </dialog>

  <div class="layout">
    <aside><AppNav /></aside>
    <main id="konten" tabindex="-1" class="stack">
      <FlashMessage v-if="error">{{ error }}</FlashMessage>
      <FlashMessage v-if="session.admin?.emailIsPlaceholder && route.name !== 'account'" tone="attention">
        Akun ini masih memakai email bawaan, jadi password tidak bisa direset lewat email.
        <RouterLink :to="{ name: 'account' }">Ganti email akun</RouterLink>
      </FlashMessage>
      <slot />
    </main>
  </div>
</template>

<style scoped>
.skip { position: absolute; left: 8px; top: -80px; z-index: 20; }
.skip:focus { top: 8px; }
.top { display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 8px 24px; background: var(--bgColor-inset); border-bottom: 1px solid var(--borderColor-default); }
.brand { display: flex; align-items: center; gap: 8px; color: var(--fgColor-default); font-weight: 600; white-space: nowrap; }
.brand:hover { text-decoration: none; }
.tools { flex-wrap: nowrap; min-width: 0; }
.account { max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
.menu, .narrow { display: none; }
.layout { display: grid; grid-template-columns: 256px minmax(0, 1fr); max-width: 1280px; margin: 0 auto; }
.layout > aside { padding: 24px 16px 24px 24px; }
main { align-content: start; gap: 24px; padding: 24px; min-height: calc(100dvh - 100px); }
main:focus { outline: none; }
.drawer { width: min(320px, 85vw); max-width: none; height: 100dvh; max-height: none; margin: 0; padding: 16px; border: 0; border-right: 1px solid var(--borderColor-default); background: var(--bgColor-default); color: var(--fgColor-default); }
.drawer::backdrop { background: var(--overlay-backdrop-bgColor); }
.drawer-account { width: 100%; margin-top: 24px; }
.drawer-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
@media (max-width: 767px) {
  .top { padding: 8px 16px; gap: 8px; }
  .menu { display: inline-flex; }
  .narrow { display: inline; }
  .wide, .account, .brand span:last-child { display: none; }
  .layout { grid-template-columns: minmax(0, 1fr); }
  .layout > aside { display: none; }
  main { padding: 16px; }
}
</style>
