<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { api, type Role, type User, type UserSession } from "../api";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import DataState from "../components/DataState.vue";
import FlashMessage from "../components/FlashMessage.vue";
import ModalDialog from "../components/ModalDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusLabel from "../components/StatusLabel.vue";
import { loginMethod, userStatus } from "../components/userStatus";
import { useAction, useLoader } from "../composables/async";
import { formatDate, formatDateTime } from "../composables/format";
import { notify } from "../composables/toast";

const id = useRoute().params.id as string;
const { data: user, error, loading, reload } = useLoader(() => api.user(id));
const { data: sessions, error: sessionsError, loading: sessionsLoading, reload: reloadSessions } = useLoader(() => api.sessions(id));

const form = reactive({ name: "", role: "user" as Role });
watch(user, (value) => value && Object.assign(form, { name: value.name, role: value.role }));
const { pending, error: saveError, run } = useAction();
const save = () => run(async () => {
  user.value = await api.updateUser(id, { name: form.name.trim(), role: form.role });
  notify("Perubahan pengguna disimpan.");
});

const banning = ref(false);
const ban = reactive({ reason: "", until: "" });
const banAction = useAction();
const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("sv-SE");
function applyUser(next: User, message: string) {
  user.value = next;
  notify(message);
  void reloadSessions();
}
const submitBan = () => banAction.run(async () => {
  const next = await api.banUser(id, ban.reason.trim(), ban.until ? new Date(`${ban.until}T00:00`).toISOString() : null);
  banning.value = false;
  applyUser(next, "Pengguna diblokir dan semua sesinya dicabut.");
});
const unban = () => banAction.run(async () => applyUser(await api.unbanUser(id), "Blokir dibuka."));

const revoking = ref<UserSession | "all" | null>(null);
async function revoke() {
  if (revoking.value === "all") await api.revokeAllSessions(id);
  else if (revoking.value) await api.revokeSession(id, revoking.value.id);
  notify("Sesi dicabut.");
  void reloadSessions();
}
</script>

<template>
  <p><RouterLink :to="{ name: 'users' }">Pengguna</RouterLink> <span class="muted">/ {{ user?.name ?? "Detail" }}</span></p>
  <DataState :loading="loading" :error="error" what="pengguna" @retry="reload">
    <div v-if="user" class="stack sections">
      <PageHeader :title="user.name" :description="user.email">
        <button v-if="user.status === 'banned'" type="button" class="btn" :disabled="banAction.pending.value" @click="unban">Buka blokir</button>
        <button v-else type="button" class="btn btn-danger" @click="banning = true">Blokir pengguna</button>
      </PageHeader>
      <FlashMessage v-if="banAction.error.value && !banning">{{ banAction.error.value }}</FlashMessage>

      <dl class="facts">
        <div><dt>Status</dt><dd><StatusLabel :tone="userStatus[user.status].tone">{{ userStatus[user.status].label }}</StatusLabel></dd></div>
        <div><dt>Login lewat</dt><dd>{{ user.loginMethods.map((method) => loginMethod[method]).join(", ") }}</dd></div>
        <div><dt>Terdaftar</dt><dd>{{ formatDate(user.createdAt) }}</dd></div>
        <div v-if="user.banReason"><dt>Alasan blokir</dt><dd>{{ user.banReason }}<template v-if="user.banExpiresAt">, sampai {{ formatDate(user.banExpiresAt) }}</template></dd></div>
      </dl>

      <section class="box" aria-labelledby="sessions-title">
        <div class="box-header"><h2 id="sessions-title">Sesi aktif</h2>
          <button v-if="sessions?.length" type="button" class="btn btn-danger spacer" @click="revoking = 'all'">Cabut semua sesi</button></div>
        <DataState :loading="sessionsLoading && !sessions" :error="sessionsError" what="sesi" :empty="!sessions?.length" @retry="reloadSessions">
          <template #empty><p>Pengguna ini tidak sedang login di perangkat mana pun.</p></template>
          <table class="table">
            <thead><tr><th scope="col">Perangkat</th><th scope="col">Alamat IP</th><th scope="col">Login</th><th scope="col">Berakhir</th><th scope="col"><span class="sr-only">Tindakan</span></th></tr></thead>
            <tbody><tr v-for="item in sessions" :key="item.id">
              <td class="lead">{{ item.client }}<span v-if="item.current" class="muted"> (sesi Anda)</span></td>
              <td data-label="Alamat IP">{{ item.ipAddress }}</td>
              <td data-label="Login">{{ formatDateTime(item.createdAt) }}</td>
              <td data-label="Berakhir">{{ formatDateTime(item.expiresAt) }}</td>
              <td class="actions"><button v-if="!item.current" type="button" class="btn" :aria-label="`Cabut sesi ${item.client}`" @click="revoking = item">Cabut</button></td>
            </tr></tbody>
          </table>
        </DataState>
      </section>

      <section class="box" aria-labelledby="edit-title">
        <div class="box-header"><h2 id="edit-title">Nama dan role</h2></div>
        <form class="box-body stack" @submit.prevent="save">
          <FlashMessage v-if="saveError">{{ saveError }}</FlashMessage>
          <div class="form-grid">
            <div class="field"><label for="name">Nama</label><input id="name" v-model="form.name" class="input" required /></div>
            <div class="field"><label for="user-role">Role</label>
              <select id="user-role" v-model="form.role" class="input" aria-describedby="role-hint"><option value="user">User</option><option value="admin">Admin</option></select>
              <p id="role-hint" class="field-hint">Admin mendapat akses penuh ke panel ini.</p></div>
          </div>
          <div class="form-actions"><button class="btn btn-primary" :disabled="pending">{{ pending ? "Menyimpan..." : "Simpan perubahan" }}</button></div>
        </form>
      </section>
    </div>
  </DataState>

  <ModalDialog v-if="banning" v-slot="{ close }" title="Blokir pengguna" @close="banning = false">
    <form class="stack" @submit.prevent="submitBan">
      <FlashMessage v-if="banAction.error.value">{{ banAction.error.value }}</FlashMessage>
      <p>{{ user?.name }} langsung keluar dari semua perangkat dan tidak bisa login lagi.</p>
      <div class="field"><label for="reason">Alasan</label><textarea id="reason" v-model="ban.reason" class="input" required /></div>
      <div class="field"><label for="until">Berlaku sampai (opsional)</label><input id="until" v-model="ban.until" class="input" type="date" :min="tomorrow" aria-describedby="until-hint" /><p id="until-hint" class="field-hint">Kosongkan untuk memblokir tanpa batas waktu.</p></div>
      <div class="form-actions"><button class="btn btn-danger" :disabled="banAction.pending.value">{{ banAction.pending.value ? "Memblokir..." : "Blokir pengguna" }}</button><button type="button" class="btn" @click="close">Batal</button></div>
    </form>
  </ModalDialog>
  <ConfirmDialog v-if="revoking" :title="revoking === 'all' ? 'Cabut semua sesi' : 'Cabut sesi'" confirm-label="Cabut sesi" :action="revoke" @close="revoking = null">
    {{ revoking === "all" ? "Pengguna keluar dari semua perangkat, kecuali sesi yang sedang Anda pakai." : `Sesi ${revoking.client} langsung berakhir.` }} Pengguna perlu login lagi.
  </ConfirmDialog>
</template>

<style scoped>
.sections { gap: 24px; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 16px; }
.facts dt { color: var(--fgColor-muted); font-size: 12px; }
</style>
