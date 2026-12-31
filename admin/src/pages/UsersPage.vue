<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { api, type Role, type UserStatus } from "../api";
import DataState from "../components/DataState.vue";
import FlashMessage from "../components/FlashMessage.vue";
import ModalDialog from "../components/ModalDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import PaginationNav from "../components/PaginationNav.vue";
import StatusLabel from "../components/StatusLabel.vue";
import { isEmail, loginMethod, userStatus } from "../components/userStatus";
import { useAction, useLoader } from "../composables/async";
import { formatDate, formatNumber } from "../composables/format";
import { notify } from "../composables/toast";

const filter = reactive({ search: "", role: "" as Role | "", status: "" as UserStatus | "" });
const page = ref(1);
const { data, error, loading, reload } = useLoader(() => api.users({ ...filter, page: page.value }));
const filtered = computed(() => !!(filter.search || filter.role || filter.status));

let timer: ReturnType<typeof setTimeout>;
watch(filter, () => {
  clearTimeout(timer);
  timer = setTimeout(() => (page.value === 1 ? reload() : (page.value = 1)), 250);
});
watch(page, reload);
const clearFilter = () => Object.assign(filter, { search: "", role: "", status: "" });

const creating = ref(false);
const submitted = ref(false);
const draft = reactive({ name: "", email: "", password: "", role: "user" as Role });
const { pending, error: createError, run } = useAction();
const router = useRouter();
const problems = computed(() => ({
  name: draft.name.trim() ? "" : "Nama wajib diisi.",
  email: isEmail(draft.email) ? "" : "Masukkan alamat email yang valid.",
  password: draft.password.length >= 8 && draft.password.length <= 128 ? "" : "Password awal harus 8 sampai 128 karakter.",
}));
function openCreate() {
  Object.assign(draft, { name: "", email: "", password: "", role: "user" });
  submitted.value = false;
  createError.value = null;
  creating.value = true;
}
async function create() {
  submitted.value = true;
  if (Object.values(problems.value).some(Boolean)) return;
  await run(async () => {
    const user = await api.createUser({ ...draft, name: draft.name.trim() });
    creating.value = false;
    await router.push({ name: "user", params: { id: user.id } });
    notify(`Pengguna ${user.email} dibuat.`);
  });
}
</script>

<template>
  <PageHeader title="Pengguna">
    <button type="button" class="btn btn-primary" @click="openCreate">Tambah pengguna</button>
  </PageHeader>

  <form class="filters" role="search" @submit.prevent="reload">
    <div class="field search"><label for="search">Cari nama atau email</label><input id="search" v-model="filter.search" class="input" type="search" /></div>
    <div class="field"><label for="role">Role</label>
      <select id="role" v-model="filter.role" class="input"><option value="">Semua</option><option value="admin">Admin</option><option value="user">User</option></select></div>
    <div class="field"><label for="status">Status</label>
      <select id="status" v-model="filter.status" class="input"><option value="">Semua</option><option v-for="(item, key) in userStatus" :key="key" :value="key">{{ item.label }}</option></select></div>
  </form>

  <section class="box" aria-label="Daftar pengguna">
    <div class="box-header"><strong>{{ data ? `${formatNumber(data.total)} pengguna` : "Pengguna" }}</strong></div>
    <DataState :loading="loading && !data" :error="error" what="pengguna" :empty="!data?.items.length" @retry="reload">
      <template #empty>
        <template v-if="filtered"><p>Tidak ada pengguna yang cocok dengan pencarian ini.</p><button type="button" class="btn" @click="clearFilter">Hapus filter</button></template>
        <p v-else>Belum ada pengguna. Akun muncul di sini setelah seseorang mendaftar lewat aplikasi atau Anda menambahkannya.</p>
      </template>
      <table class="table" :aria-busy="loading">
        <thead><tr><th scope="col">Pengguna</th><th scope="col">Status</th><th scope="col">Role</th><th scope="col">Login lewat</th><th scope="col">Terdaftar</th></tr></thead>
        <tbody>
          <tr v-for="user in data?.items" :key="user.id">
            <td class="lead"><RouterLink :to="{ name: 'user', params: { id: user.id } }"><strong>{{ user.name }}</strong></RouterLink><div class="muted small">{{ user.email }}</div></td>
            <td data-label="Status"><StatusLabel :tone="userStatus[user.status].tone">{{ userStatus[user.status].label }}</StatusLabel></td>
            <td data-label="Role">{{ user.role === "admin" ? "Admin" : "User" }}</td>
            <td data-label="Login lewat">{{ user.loginMethods.map((method) => loginMethod[method]).join(", ") }}</td>
            <td data-label="Terdaftar">{{ formatDate(user.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
    </DataState>
  </section>
  <PaginationNav v-if="data" v-model="page" :total="data.total" label="Halaman pengguna" />

  <ModalDialog v-if="creating" v-slot="{ close }" title="Tambah pengguna" @close="creating = false">
    <form class="stack" novalidate @submit.prevent="create">
      <FlashMessage v-if="createError">{{ createError }}</FlashMessage>
      <div class="field"><label for="new-name">Nama</label>
        <input id="new-name" v-model="draft.name" class="input" autocomplete="off" :aria-invalid="submitted && !!problems.name" aria-describedby="new-name-error" />
        <p v-if="submitted && problems.name" id="new-name-error" class="field-error">{{ problems.name }}</p></div>
      <div class="field"><label for="new-email">Email</label>
        <input id="new-email" v-model="draft.email" class="input" type="email" autocomplete="off" :aria-invalid="submitted && !!problems.email" aria-describedby="new-email-error" />
        <p v-if="submitted && problems.email" id="new-email-error" class="field-error">{{ problems.email }}</p></div>
      <div class="field"><label for="new-user-password">Password awal</label>
        <input id="new-user-password" v-model="draft.password" class="input" type="password" autocomplete="new-password" :aria-invalid="submitted && !!problems.password" aria-describedby="new-user-password-note" />
        <p id="new-user-password-note" :class="submitted && problems.password ? 'field-error' : 'field-hint'">{{ (submitted && problems.password) || "8 sampai 128 karakter. Sampaikan ke pengguna lewat jalur yang aman." }}</p></div>
      <div class="field"><label for="new-role">Role</label>
        <select id="new-role" v-model="draft.role" class="input"><option value="user">User, hanya aplikasi mobile</option><option value="admin">Admin, akses penuh ke panel ini</option></select></div>
      <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Tambah pengguna" }}</button><button type="button" class="btn" @click="close">Batal</button></div>
    </form>
  </ModalDialog>
</template>

<style scoped>
.filters { display: grid; grid-template-columns: minmax(0, 1fr) 140px 180px; gap: 12px; }
@media (max-width: 767px) { .filters { grid-template-columns: 1fr 1fr; } .search { grid-column: 1 / -1; } }
</style>
