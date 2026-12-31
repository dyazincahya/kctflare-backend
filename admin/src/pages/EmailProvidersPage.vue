<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { api, type EmailProvider, type EmailProviderInput, type ProviderHealth } from "../api";
import AppIcon from "../components/AppIcon.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import DataState from "../components/DataState.vue";
import FlashMessage from "../components/FlashMessage.vue";
import ModalDialog from "../components/ModalDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import StatusLabel, { type Tone } from "../components/StatusLabel.vue";
import { isEmail } from "../components/userStatus";
import { useAction, useLoader } from "../composables/async";
import { formatDateTime, formatNumber } from "../composables/format";
import { notify } from "../composables/toast";

const health: Record<ProviderHealth, { tone: Tone; label: string }> = {
  healthy: { tone: "success", label: "Siap dipakai" },
  quota_exhausted: { tone: "attention", label: "Kuota habis" },
  cooling_down: { tone: "attention", label: "Dijeda sementara" },
  needs_attention: { tone: "danger", label: "Perlu diperbaiki" },
};
const { data: providers, error, loading, reload } = useLoader(() => api.providers());
const nextInLine = computed(() => providers.value?.find((provider) => provider.enabled && provider.health === "healthy"));
const usage = (used: number, limit: number | null) => (limit ? `${formatNumber(used)} dari ${formatNumber(limit)}` : `${formatNumber(used)}, tanpa batas`);

const order = useAction();
const move = (index: number, offset: -1 | 1) => order.run(async () => {
  const list = [...(providers.value ?? [])];
  const [item] = list.splice(index, 1);
  list.splice(index + offset, 0, item!);
  await api.reorderProviders(list.map((provider) => provider.id));
  providers.value = list;
  notify(`${item!.name} sekarang di urutan ${index + offset + 1}.`);
});

const editing = ref<EmailProvider | "new" | null>(null);
const submitted = ref(false);
const blank: EmailProviderInput = { type: "resend", name: "", fromName: "", fromAddress: "", enabled: true, dailyLimit: null, monthlyLimit: null, host: "", port: 465, username: "", credential: "" };
const draft = reactive({ ...blank });
const save = useAction();
const problems = computed(() => {
  const smtp = draft.type === "smtp";
  const badLimit = (value: unknown) => value !== null && value !== "" && (!Number.isInteger(value) || (value as number) < 1);
  return {
    name: draft.name.trim() ? "" : "Beri nama agar mudah dikenali di riwayat.",
    from: isEmail(draft.fromAddress) ? "" : "Masukkan alamat pengirim yang valid.",
    host: !smtp || /^[a-z0-9.-]+$/i.test(draft.host) ? "" : "Masukkan nama host tanpa http:// atau spasi.",
    port: !smtp || draft.port === 465 || draft.port === 587 ? "" : "Gunakan port 465 atau 587. Port lain, termasuk 25, tidak didukung.",
    username: !smtp || draft.username.trim() ? "" : "Username SMTP wajib diisi.",
    credential: editing.value !== "new" || draft.credential ? "" : smtp ? "Password SMTP wajib diisi." : "API key wajib diisi.",
    limits: badLimit(draft.dailyLimit) || badLimit(draft.monthlyLimit) ? "Batas harus berupa angka bulat mulai dari 1." : "",
  };
});
const shown = (key: keyof typeof problems.value) => (submitted.value ? problems.value[key] : "");
function edit(provider: EmailProvider | "new") {
  const source = provider === "new" ? blank : provider;
  for (const key of Object.keys(blank) as (keyof EmailProviderInput)[]) Object.assign(draft, { [key]: key === "credential" ? "" : source[key] });
  submitted.value = false;
  save.error.value = null;
  editing.value = provider;
}
async function submit() {
  submitted.value = true;
  if (Object.values(problems.value).some(Boolean)) return;
  await save.run(async () => {
    const target = editing.value;
    // Cleared number inputs arrive as an empty string.
    await api.saveProvider(target === "new" ? null : target!.id, { ...draft, dailyLimit: draft.dailyLimit || null, monthlyLimit: draft.monthlyLimit || null });
    editing.value = null;
    notify("Provider email disimpan.");
    await reload();
  });
}

const testing = ref<EmailProvider | null>(null);
const recipient = ref("");
const test = useAction();
function openTest(provider: EmailProvider) {
  test.error.value = null;
  testing.value = provider;
}
async function sendTest() {
  await test.run(async () => {
    await api.testProvider(testing.value!.id, recipient.value);
    notify(`Email percobaan dikirim ke ${recipient.value}.`);
    testing.value = null;
  });
  // Either result can change the account's status and usage.
  void reload();
}

const deleting = ref<EmailProvider | null>(null);
async function remove() {
  await api.deleteProvider(deleting.value!.id);
  notify("Provider email dihapus.");
  void reload();
}
</script>

<template>
  <PageHeader title="Provider email" description="Email dikirim lewat provider teratas yang siap dipakai. Jika kuotanya habis atau gagal, sistem pindah ke urutan berikutnya.">
    <button type="button" class="btn btn-primary" @click="edit('new')">Tambah provider</button>
  </PageHeader>
  <FlashMessage v-if="order.error.value">{{ order.error.value }}</FlashMessage>
  <FlashMessage v-if="providers?.length && !nextInLine">Tidak ada provider yang siap dipakai. Pendaftaran lewat email dan reset password tidak berfungsi.</FlashMessage>

  <section class="box" aria-label="Urutan provider">
    <DataState :loading="loading && !providers" :error="error" what="provider email" :empty="!providers?.length" @retry="reload">
      <template #empty>
        <p><strong>Belum ada provider email.</strong></p>
        <p>Pendaftaran lewat email dan reset password belum berfungsi sampai Anda menambahkan akun SMTP atau Resend.</p>
        <button type="button" class="btn" @click="edit('new')">Tambah provider</button>
      </template>
      <ol>
        <li v-for="(provider, index) in providers" :key="provider.id" class="box-row provider">
          <div class="order">
            <button type="button" class="btn btn-invisible btn-icon" :disabled="index === 0 || order.pending.value" :aria-label="`Naikkan ${provider.name}`" @click="move(index, -1)"><AppIcon name="arrowUp" /></button>
            <span class="position" :aria-label="`Urutan ${index + 1}`">{{ index + 1 }}</span>
            <button type="button" class="btn btn-invisible btn-icon" :disabled="index === providers!.length - 1 || order.pending.value" :aria-label="`Turunkan ${provider.name}`" @click="move(index, 1)"><AppIcon name="arrowDown" /></button>
          </div>
          <div class="info">
            <div class="row">
              <h2>{{ provider.name }}</h2>
              <span class="muted small">{{ provider.type === "resend" ? "Resend" : `SMTP ${provider.host}:${provider.port}` }}</span>
            </div>
            <div class="row">
              <StatusLabel v-if="!provider.enabled" tone="neutral">Dinonaktifkan</StatusLabel>
              <StatusLabel v-else :tone="health[provider.health].tone">{{ health[provider.health].label }}</StatusLabel>
              <strong v-if="provider.id === nextInLine?.id" class="small">Dipakai untuk email berikutnya</strong>
            </div>
            <p v-if="provider.enabled && provider.healthDetail" class="small">{{ provider.healthDetail }}<template v-if="provider.resumesAt">. Dicoba lagi {{ formatDateTime(provider.resumesAt) }}</template></p>
            <dl class="small">
              <div><dt>Pengirim</dt><dd>{{ provider.fromAddress }}</dd></div>
              <div><dt>Hari ini</dt><dd>{{ usage(provider.sentToday, provider.dailyLimit) }}</dd></div>
              <div><dt>Bulan ini</dt><dd>{{ usage(provider.sentThisMonth, provider.monthlyLimit) }}</dd></div>
            </dl>
          </div>
          <div class="row provider-actions">
            <button type="button" class="btn" :aria-label="`Kirim tes lewat ${provider.name}`" @click="openTest(provider)">Kirim tes</button>
            <button type="button" class="btn" :aria-label="`Ubah ${provider.name}`" @click="edit(provider)">Ubah</button>
            <button type="button" class="btn btn-danger" :aria-label="`Hapus ${provider.name}`" @click="deleting = provider">Hapus</button>
          </div>
        </li>
      </ol>
    </DataState>
  </section>
  <p class="muted small">Resend melarang memakai beberapa akun untuk melewati kuota. Karena itu, saat satu akun Resend kehabisan kuota, semua akun Resend dilewati dan email dikirim lewat SMTP.</p>

  <ModalDialog v-if="editing" v-slot="{ close }" :title="editing === 'new' ? 'Tambah provider' : 'Ubah provider'" @close="editing = null">
    <form class="stack" novalidate @submit.prevent="submit">
      <FlashMessage v-if="save.error.value">{{ save.error.value }}</FlashMessage>
      <div class="form-grid">
        <div class="field"><label for="type">Jenis</label>
          <select id="type" v-model="draft.type" class="input" :disabled="editing !== 'new'"><option value="resend">Resend</option><option value="smtp">SMTP</option></select></div>
        <div class="field"><label for="provider-name">Nama akun</label><input id="provider-name" v-model="draft.name" class="input" :aria-invalid="!!shown('name')" aria-describedby="provider-name-error" /><p v-if="shown('name')" id="provider-name-error" class="field-error">{{ problems.name }}</p></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="from-name">Nama pengirim</label><input id="from-name" v-model="draft.fromName" class="input" /></div>
        <div class="field"><label for="from">Alamat pengirim</label><input id="from" v-model="draft.fromAddress" class="input" type="email" placeholder="noreply@domain-anda" :aria-invalid="!!shown('from')" aria-describedby="from-error" /><p v-if="shown('from')" id="from-error" class="field-error">{{ problems.from }}</p></div>
      </div>
      <template v-if="draft.type === 'smtp'">
        <div class="form-grid">
          <div class="field"><label for="host">Host</label><input id="host" v-model.trim="draft.host" class="input" autocapitalize="none" spellcheck="false" :aria-invalid="!!shown('host')" aria-describedby="host-error" /><p v-if="shown('host')" id="host-error" class="field-error">{{ problems.host }}</p></div>
          <div class="field"><label for="port">Port</label><input id="port" v-model.number="draft.port" class="input" type="number" inputmode="numeric" :aria-invalid="!!shown('port')" aria-describedby="port-note" /><p id="port-note" :class="shown('port') ? 'field-error' : 'field-hint'">{{ shown("port") || "465 (TLS) atau 587 (STARTTLS)." }}</p></div>
        </div>
        <div class="field"><label for="smtp-username">Username</label><input id="smtp-username" v-model="draft.username" class="input" autocomplete="off" autocapitalize="none" spellcheck="false" :aria-invalid="!!shown('username')" aria-describedby="smtp-username-error" /><p v-if="shown('username')" id="smtp-username-error" class="field-error">{{ problems.username }}</p></div>
      </template>
      <div class="field"><label for="credential">{{ draft.type === "smtp" ? "Password" : "API key" }}</label>
        <input id="credential" v-model="draft.credential" class="input" type="password" autocomplete="new-password" :aria-invalid="!!shown('credential')" aria-describedby="credential-note" />
        <p id="credential-note" :class="shown('credential') ? 'field-error' : 'field-hint'">{{ shown("credential") || (editing === "new" ? "Disimpan terenkripsi dan tidak ditampilkan lagi." : "Sudah tersimpan. Isi hanya jika ingin menggantinya.") }}</p></div>
      <div class="form-grid">
        <div class="field"><label for="daily">Batas harian (opsional)</label><input id="daily" v-model.number="draft.dailyLimit" class="input" type="number" min="1" inputmode="numeric" :aria-invalid="!!shown('limits')" aria-describedby="limits-note" /></div>
        <div class="field"><label for="monthly">Batas bulanan (opsional)</label><input id="monthly" v-model.number="draft.monthlyLimit" class="input" type="number" min="1" inputmode="numeric" :aria-invalid="!!shown('limits')" aria-describedby="limits-note" /></div>
      </div>
      <p id="limits-note" :class="shown('limits') ? 'field-error' : 'field-hint'">{{ shown("limits") || "Setelah batas tercapai, email pindah ke provider berikutnya." }}</p>
      <div class="checkbox"><input id="enabled" v-model="draft.enabled" type="checkbox" /><label for="enabled">Aktifkan provider ini</label></div>
      <div class="form-actions"><button class="btn btn-primary" :disabled="save.pending.value">{{ save.pending.value ? "Menyimpan..." : "Simpan provider" }}</button><button type="button" class="btn" @click="close">Batal</button></div>
    </form>
  </ModalDialog>

  <ModalDialog v-if="testing" v-slot="{ close }" title="Kirim email percobaan" @close="testing = null">
    <form class="stack" @submit.prevent="sendTest">
      <FlashMessage v-if="test.error.value">{{ test.error.value }}</FlashMessage>
      <p>Dikirim lewat {{ testing.name }} saja, tanpa pindah ke provider lain.</p>
      <div class="field"><label for="recipient">Kirim ke</label><input id="recipient" v-model.trim="recipient" class="input" type="email" required /></div>
      <div class="form-actions"><button class="btn btn-primary" :disabled="test.pending.value">{{ test.pending.value ? "Mengirim..." : "Kirim tes" }}</button><button type="button" class="btn" @click="close">Batal</button></div>
    </form>
  </ModalDialog>
  <ConfirmDialog v-if="deleting" title="Hapus provider" confirm-label="Hapus provider" :action="remove" @close="deleting = null">Kredensial {{ deleting.name }} ikut terhapus. Email berikutnya memakai provider lain.</ConfirmDialog>
</template>

<style scoped>
ol { margin: 0; padding: 0; list-style: none; }
.provider { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 16px; align-items: start; }
.order { display: grid; justify-items: center; }
.position { font-weight: 600; }
.info { display: grid; gap: 4px; }
.info h2 { font-size: 16px; line-height: 24px; }
.info .row { gap: 4px 12px; }
dl { display: flex; flex-wrap: wrap; gap: 4px 24px; margin-top: 4px; }
dl div { display: flex; gap: 6px; min-width: 0; }
dt { color: var(--fgColor-muted); }
dd { overflow-wrap: anywhere; }
@media (max-width: 767px) { .provider { grid-template-columns: auto minmax(0, 1fr); } .provider-actions { grid-column: 1 / -1; } }
</style>
