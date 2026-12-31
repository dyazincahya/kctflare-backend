<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import { api } from "../api";
import FlashMessage from "../components/FlashMessage.vue";
import PageHeader from "../components/PageHeader.vue";
import PasswordForm from "../components/PasswordForm.vue";
import { isEmail } from "../components/userStatus";
import { useAction } from "../composables/async";
import { session } from "../composables/session";
import { notify } from "../composables/toast";

const admin = session.admin!;
const form = reactive({ name: admin.name, username: admin.username });
const { pending, error, run } = useAction();
const submitted = ref(false);
const problems = computed(() => ({
  name: form.name.trim() ? "" : "Nama wajib diisi.",
  username: /^[a-z0-9_.]{3,30}$/i.test(form.username) ? "" : "Username 3 sampai 30 karakter: huruf, angka, titik, atau garis bawah.",
}));
async function save() {
  submitted.value = true;
  if (Object.values(problems.value).some(Boolean)) return;
  await run(async () => {
    session.admin = await api.updateAccount({ ...form, name: form.name.trim() });
    notify("Akun disimpan.");
  });
}

const email = ref("");
const code = ref("");
/** The address a code was sent to. Null while choosing one. */
const awaiting = ref<string | null>(null);
const emailSubmitted = ref(false);
const emailAction = useAction();
const emailProblem = computed(() => (isEmail(email.value) ? "" : "Masukkan alamat email yang valid."));
async function sendCode() {
  emailSubmitted.value = true;
  if (emailProblem.value) return;
  await emailAction.run(async () => {
    await api.requestEmailChange(email.value);
    code.value = "";
    awaiting.value = email.value;
    await nextTick();
    document.getElementById("email-code")?.focus();
  });
}
const confirmCode = () => emailAction.run(async () => {
  session.admin = await api.confirmEmailChange(code.value);
  awaiting.value = null;
  email.value = "";
  emailSubmitted.value = false;
  notify("Email akun diganti.");
});
function changeAddress() {
  emailAction.error.value = null;
  awaiting.value = null;
}
</script>

<template>
  <PageHeader title="Akun saya" />
  <section class="box" aria-labelledby="identity-title">
    <div class="box-header"><h2 id="identity-title">Identitas</h2></div>
    <form class="box-body stack" novalidate @submit.prevent="save">
      <FlashMessage v-if="error">{{ error }}</FlashMessage>
      <div class="form-grid">
        <div class="field"><label for="account-name">Nama</label><input id="account-name" v-model="form.name" class="input" autocomplete="name" :aria-invalid="submitted && !!problems.name" aria-describedby="account-name-error" /><p v-if="submitted && problems.name" id="account-name-error" class="field-error">{{ problems.name }}</p></div>
        <div class="field"><label for="account-username">Username</label><input id="account-username" v-model.trim="form.username" class="input" autocomplete="username" autocapitalize="none" spellcheck="false" :aria-invalid="submitted && !!problems.username" aria-describedby="account-username-error" /><p v-if="submitted && problems.username" id="account-username-error" class="field-error">{{ problems.username }}</p></div>
      </div>
      <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Simpan akun" }}</button></div>
    </form>
  </section>
  <section class="box" aria-labelledby="email-title">
    <div class="box-header"><h2 id="email-title">Email</h2></div>
    <div class="box-body stack">
      <p>{{ session.admin?.emailIsPlaceholder ? "Akun ini belum punya email, jadi reset password lewat email belum bisa dipakai." : `Email saat ini: ${session.admin?.email}` }}</p>
      <FlashMessage v-if="emailAction.error.value">{{ emailAction.error.value }}</FlashMessage>
      <form v-if="awaiting === null" class="stack narrow" novalidate @submit.prevent="sendCode">
        <div class="field"><label for="account-email">Email baru</label><input id="account-email" v-model.trim="email" class="input" type="email" autocomplete="email" :aria-invalid="emailSubmitted && !!emailProblem" aria-describedby="account-email-note" /><p id="account-email-note" :class="emailSubmitted && emailProblem ? 'field-error' : 'field-hint'">{{ (emailSubmitted && emailProblem) || "Kami mengirim kode ke alamat ini untuk memastikan alamatnya benar." }}</p></div>
        <div class="form-actions"><button class="btn btn-primary" :disabled="emailAction.pending.value">{{ emailAction.pending.value ? "Mengirim..." : "Kirim kode" }}</button></div>
      </form>
      <form v-else class="stack narrow" @submit.prevent="confirmCode">
        <div class="field"><label for="email-code">Kode dari email</label><input id="email-code" v-model.trim="code" class="input" inputmode="numeric" autocomplete="one-time-code" pattern="\d{6}" maxlength="6" required aria-describedby="email-code-note" /><p id="email-code-note" class="field-hint">Masukkan 6 angka yang dikirim ke {{ awaiting }}. Kode berlaku 10 menit.</p></div>
        <div class="form-actions"><button class="btn btn-primary" :disabled="emailAction.pending.value">{{ emailAction.pending.value ? "Memeriksa..." : "Ganti email" }}</button><button type="button" class="btn" :disabled="emailAction.pending.value" @click="changeAddress">Pakai alamat lain</button></div>
      </form>
    </div>
  </section>
  <section class="box" aria-labelledby="password-title">
    <div class="box-header"><h2 id="password-title">Password</h2></div>
    <div class="box-body password"><PasswordForm @changed="notify('Password diganti. Sesi Anda di perangkat lain dicabut.')" /></div>
  </section>
</template>

<style scoped>
.password, .narrow { max-width: 400px; }
</style>
