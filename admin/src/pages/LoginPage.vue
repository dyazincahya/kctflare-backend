<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import AuthLayout from "../components/AuthLayout.vue";
import FlashMessage from "../components/FlashMessage.vue";
import { useAction } from "../composables/async";
import { session, signIn } from "../composables/session";

const username = ref("");
const password = ref("");
const { pending, error, run } = useAction();
const route = useRoute();
const router = useRouter();

const submit = () => run(async () => {
  await signIn(username.value.trim(), password.value);
  const next = route.query.lanjut;
  // Only paths inside the panel, so the link cannot send an admin to another site.
  await router.push(typeof next === "string" && /^\/admin(\/|$|\?)/.test(next) ? next : { name: "overview" });
});
</script>

<template>
  <AuthLayout title="KCT Admin" description="Masuk untuk mengelola layanan API.">
    <form class="stack" @submit.prevent="submit">
      <FlashMessage v-if="error || session.error">{{ error ?? session.error }}</FlashMessage>
      <div class="field">
        <label for="username">Username atau email</label>
        <input id="username" v-model="username" class="input" autocomplete="username" autocapitalize="none" spellcheck="false" required />
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" v-model="password" class="input" type="password" autocomplete="current-password" required />
      </div>
      <button class="btn btn-primary" :disabled="pending">{{ pending ? "Memeriksa..." : "Masuk" }}</button>
    </form>
  </AuthLayout>
</template>
