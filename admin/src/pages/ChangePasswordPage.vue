<script setup lang="ts">
import { useRouter } from "vue-router";
import AuthLayout from "../components/AuthLayout.vue";
import PasswordForm from "../components/PasswordForm.vue";
import { session, signOut } from "../composables/session";
import { notify } from "../composables/toast";

const router = useRouter();
async function done() {
  if (session.admin) session.admin.mustChangePassword = false;
  await router.push({ name: "overview" });
  notify("Password diganti.");
}
async function leave() {
  await signOut();
  await router.push({ name: "login" });
}
</script>

<template>
  <AuthLayout title="Ganti password bawaan" description="Password bawaan diketahui umum. Menu admin terbuka setelah Anda menggantinya.">
    <div class="stack">
      <PasswordForm @changed="done" />
      <button type="button" class="btn btn-invisible" @click="leave">Keluar</button>
    </div>
  </AuthLayout>
</template>
