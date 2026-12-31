import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { BACKEND_URL, METRICS_TOKEN, OUTBOX } from "./backend";

// The production panel against the real Worker and a new local database. The tests build on each other.
test.describe.configure({ mode: "serial" });
test.use({ baseURL: BACKEND_URL });

const PASSWORD = "rahasia-baru-1";
const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
const SECRETS = ["re_benar", "rahasia-smtp", METRICS_TOKEN, PASSWORD];
let page: Page;
const errors: string[] = [];
const leaks: string[] = [];

/** Newest email to an address, once it arrived. */
async function mail(to: string) {
  const find = () =>
    existsSync(OUTBOX) ? readFileSync(OUTBOX, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { to: string[]; text: string }).findLast((item) => item.to.includes(to)) : undefined;
  await expect.poll(find).toBeTruthy();
  return find()!;
}
const code = async (to: string) => (await mail(to)).text.match(/\b\d{6}\b/)![0];
const box = (name: string) => page.getByRole("region", { name });
const menu = (name: string) => page.getByRole("navigation", { name: "Menu utama" }).getByRole("link", { name, exact: true });
const dialog = () => page.getByRole("dialog");

async function signIn(login: string, password: string) {
  await page.getByLabel("Username atau email").fill(login);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Masuk" }).click();
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BACKEND_URL, locale: "id-ID" });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  // Includes violations of the Content Security Policy. Refused requests are part of some tests.
  page.on("console", (message) => message.type() === "error" && !message.text().startsWith("Failed to load resource") && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", async (response) => {
    if (!response.url().includes("/api/")) return;
    const body = await response.text().catch(() => "");
    leaks.push(...SECRETS.filter((secret) => body.includes(secret)).map((secret) => `${response.url()}: ${secret}`));
  });
});
test.afterAll(() => page.context().close());
test.afterEach(() => {
  expect(errors).toEqual([]);
  expect(leaks).toEqual([]);
});

test("the installed admin signs in and must replace the password", async () => {
  await page.goto("/admin/pengguna");
  await signIn("admin", "salah-sekali");
  await expect(page.getByRole("alert")).toContainText("Username, email, atau password salah");
  await signIn("admin", "admin123");
  await expect(page.getByRole("heading", { name: "Ganti password bawaan" })).toBeVisible();

  await page.getByLabel("Password saat ini").fill("admin123");
  for (const label of ["Password baru", "Ulangi password baru"]) await page.getByLabel(label, { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Ganti password" }).click();
  await expect(page.getByRole("heading", { name: "Ringkasan" })).toBeVisible();
  await expect(page.getByText("Tidak ada provider email yang bisa dipakai")).toBeVisible();
  await expect(page.getByText("Metrik belum terhubung.")).toBeVisible();
  await expect(page.getByText("1 pengguna terdaftar")).toBeVisible();
  await expect(page.getByText("masih memakai email bawaan")).toBeVisible();
  await expect(page.getByText("Data contoh.")).toHaveCount(0);
});

test("the panel is served with a strict policy that the browser enforces", async () => {
  const headers = (await page.goto("/admin"))!.headers();
  expect(headers["content-security-policy"]).toContain("script-src 'self';");
  expect(headers["content-security-policy"]).not.toContain("unsafe");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  const ran = await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.head.append(script);
    return "injected" in window;
  });
  expect(ran).toBe(false);
  // Proves that violations reach this list, then clears the one made here.
  await expect.poll(() => errors.join()).toContain("Content Security Policy");
  errors.length = 0;
});

test("email providers can be added, ordered, edited and tested", async () => {
  await menu("Provider").click();
  await expect(page.getByText("Belum ada provider email.")).toBeVisible();
  await page.getByRole("button", { name: "Tambah provider" }).first().click();
  await dialog().getByLabel("Jenis").selectOption("smtp");
  await dialog().getByLabel("Nama akun").fill("SMTP kantor");
  await dialog().getByLabel("Alamat pengirim").fill("noreply@example.com");
  await dialog().getByLabel("Host").fill("localhost");
  await dialog().getByLabel("Username").fill("kantor");
  await dialog().getByLabel("Password").fill("rahasia-smtp");
  await dialog().getByRole("button", { name: "Simpan provider" }).click();
  const names = page.locator(".provider h2");
  await expect(names).toHaveText(["SMTP kantor"]);

  await page.getByRole("button", { name: "Tambah provider" }).click();
  await dialog().getByLabel("Nama akun").fill("Resend utama");
  await dialog().getByLabel("Nama pengirim").fill("KCT <x>");
  await dialog().getByLabel("Alamat pengirim").fill("noreply@example.com");
  await dialog().getByLabel("API key").fill("re_salah");
  await dialog().getByLabel("Batas harian").fill("100");
  await dialog().getByRole("button", { name: "Simpan provider" }).click();
  await expect(dialog().getByRole("alert")).toContainText("Nama pengirim tidak boleh memuat");
  await dialog().getByLabel("Nama pengirim").fill("KCT");
  await dialog().getByRole("button", { name: "Simpan provider" }).click();

  await expect(names).toHaveText(["SMTP kantor", "Resend utama"]);
  await page.getByRole("button", { name: "Naikkan Resend utama" }).click();
  await expect(names).toHaveText(["Resend utama", "SMTP kantor"]);
  await page.reload();
  await expect(names).toHaveText(["Resend utama", "SMTP kantor"]);

  const resend = page.locator(".provider", { hasText: "Resend utama" });
  await page.getByRole("button", { name: "Kirim tes lewat Resend utama" }).click();
  await dialog().getByLabel("Kirim ke").fill("tes@example.com");
  await dialog().getByRole("button", { name: "Kirim tes" }).click();
  await expect(dialog().getByRole("alert")).toContainText("API key ditolak Resend");
  await page.keyboard.press("Escape");
  await expect(resend).toContainText("Perlu diperbaiki");

  await page.getByRole("button", { name: "Ubah Resend utama" }).click();
  await expect(dialog().getByLabel("API key")).toHaveValue("");
  await dialog().getByLabel("API key").fill("re_benar");
  await dialog().getByRole("button", { name: "Simpan provider" }).click();
  await expect(resend).toContainText("Dipakai untuk email berikutnya");
  await page.getByRole("button", { name: "Kirim tes lewat Resend utama" }).click();
  await dialog().getByRole("button", { name: "Kirim tes" }).click();
  await expect(page.getByText("Email percobaan dikirim ke tes@example.com.")).toBeVisible();
  await expect(resend).toContainText(/\d dari 100/);
  await mail("tes@example.com");

  await menu("Riwayat kirim").click();
  await expect(page.getByRole("row", { name: /tes@example\.com.*Terkirim/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /tes@example\.com.*Gagal/ })).toBeVisible();
});

test("someone who signs up in the app can be found and banned", async () => {
  const api = page.request;
  const budi = { email: "budi@example.com", password: "rahasia-budi-1" };
  const post = (path: string, data: object) => api.post(`/api/auth${path}`, { data });
  expect((await post("/sign-up/email", { name: "Budi", ...budi })).status()).toBe(200);
  expect((await post("/email-otp/verify-email", { email: budi.email, otp: await code(budi.email) })).status()).toBe(200);
  const { token } = (await (await post("/sign-in/email", budi)).json()) as { token: string };
  const profile = () => api.get("/api/v1/me", { headers: { authorization: `Bearer ${token}` } });
  expect((await profile()).status()).toBe(200);

  await menu("Pengguna").click();
  await page.getByLabel("Cari nama atau email").fill("BUDI@");
  await expect(page.getByText("1 pengguna", { exact: true })).toBeVisible();
  await box("Daftar pengguna").getByRole("link", { name: "Budi" }).click();
  await expect(box("Sesi aktif").getByRole("row")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Blokir pengguna" }).click();
  await page.getByLabel("Alasan").fill("Uji coba");
  await dialog().getByRole("button", { name: "Blokir pengguna" }).click();
  await expect(page.getByText("Uji coba")).toBeVisible();
  await expect(page.getByText("tidak sedang login")).toBeVisible();
  expect((await profile()).status()).toBe(401);
  expect((await post("/sign-in/email", budi)).status()).toBe(403);
  await page.getByRole("button", { name: "Buka blokir" }).click();
  await expect(page.getByText("Aktif", { exact: true })).toBeVisible();
  expect((await post("/sign-in/email", budi)).status()).toBe(200);
});

test("the last admin is protected and duplicate emails are refused", async () => {
  await menu("Pengguna").click();
  await page.getByRole("button", { name: "Tambah pengguna" }).click();
  await dialog().getByLabel("Nama").fill("Budi kedua");
  await dialog().getByLabel("Email").fill("budi@example.com");
  await dialog().getByLabel("Password awal").fill("rahasia-lain-1");
  await dialog().getByRole("button", { name: "Tambah pengguna" }).click();
  await expect(dialog().getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await box("Daftar pengguna").getByRole("link", { name: "Admin", exact: true }).click();
  await page.getByLabel("Role", { exact: true }).selectOption("user");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page.getByRole("alert")).toContainText("admin aktif terakhir");
});

test("settings are stored and reach the app", async () => {
  await menu("Login Google").click();
  await page.getByLabel("Aktifkan login Google").check();
  await page.getByLabel("Client ID Android").fill("contoh.apps.googleusercontent.com");
  await page.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByText("Aktif", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Client ID Android")).toHaveValue("contoh.apps.googleusercontent.com");
  expect((await (await page.request.get("/api/v1/auth-methods")).json()).google.androidClientId).toBe("contoh.apps.googleusercontent.com");

  await menu("Konfigurasi aplikasi").click();
  await page.locator("#android-latest").fill("2.10.0");
  await page.getByLabel("Aktifkan maintenance mode").check();
  await page.getByRole("button", { name: "Simpan konfigurasi" }).click();
  await expect(page.getByText("Maintenance mode sedang aktif")).toBeVisible();
  expect((await page.request.get("/api/v1/auth-methods")).status()).toBe(503);
  await page.getByLabel("Aktifkan maintenance mode").uncheck();
  await page.getByRole("button", { name: "Simpan konfigurasi" }).click();
  await expect(page.getByText("Maintenance mode sedang aktif")).toHaveCount(0);
  expect((await (await page.request.get("/api/v1/app-config?platform=android")).json()).latestVersion).toBe("2.10.0");
});

test("metrics access is checked, stored without showing the token, and fills the overview", async () => {
  await menu("Akses metrik").click();
  await page.getByLabel("Account ID Cloudflare").fill(ACCOUNT_ID);
  await page.getByLabel("API token").fill("token-salah");
  await page.getByRole("button", { name: "Simpan akses" }).click();
  await expect(page.getByRole("alert")).toContainText("Cloudflare menolak");
  await page.getByLabel("API token").fill(METRICS_TOKEN);
  await page.getByRole("button", { name: "Simpan akses" }).click();
  await expect(page.getByText("Terhubung", { exact: true })).toBeVisible();
  await expect(page.getByLabel("API token")).toHaveValue("");
  await menu("Ringkasan").click();
  await expect(page.getByText("gagal: 5 dari 200 request. 95% request selesai dalam 42 ms.")).toBeVisible();
  await expect(page.getByText("GET /api/v1/me")).toBeVisible();
  await page.getByLabel("Rentang waktu").selectOption("30d");
  await expect(page.locator("figure svg g")).toHaveCount(30);
});

test("the admin's email changes with the code that was sent to it", async () => {
  await page.getByRole("link", { name: "Ganti email akun" }).click();
  await page.getByLabel("Email baru").fill("pemilik@example.com");
  await page.getByRole("button", { name: "Kirim kode" }).click();
  await page.getByLabel("Kode dari email").fill(await code("pemilik@example.com"));
  await page.getByRole("button", { name: "Ganti email" }).click();
  await expect(page.getByText("Email saat ini: pemilik@example.com")).toBeVisible();
  await page.getByLabel("Username").fill("pemilik");
  await page.getByRole("button", { name: "Simpan akun" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "pemilik" })).toBeVisible();
});

test("the audit log lists what was done, in words", async () => {
  await menu("Audit log").click();
  for (const action of ["Memblokir pengguna", "Mengubah urutan provider", "Mengubah akses metrik", "Mengganti email akun"])
    await expect(page.getByRole("cell", { name: action }).first()).toBeVisible();
  await page.getByLabel("Bagian").selectOption("google.");
  await expect(page.getByRole("row")).toHaveCount(2);
});

test("every page works by keyboard, on phones, and within the policy", async () => {
  test.setTimeout(120_000);
  for (const path of ["", "/pengguna", "/google", "/email", "/email/riwayat", "/aplikasi", "/audit-log", "/metrik", "/akun", "/tidak-ada"]) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/admin${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/^Memuat /)).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => `${path}: ${id}`)).toEqual([]);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Lompat ke konten" })).toBeFocused();
    await page.setViewportSize({ width: 375, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("an ended session leads to the login page and back", async () => {
  await page.goto("/admin");
  await expect(page.getByText("pengguna terdaftar")).toBeVisible();
  await page.context().clearCookies();
  await menu("Audit log").click();
  await expect(page.getByRole("alert")).toContainText("Silakan login lagi");
  await signIn("pemilik@example.com", PASSWORD);
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await page.request.get("/api/admin/overview")).status()).toBe(401);
});
