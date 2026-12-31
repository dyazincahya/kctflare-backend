import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

// Fails any test that logs a console error or throws in the page.
const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    await use(page);
    expect(errors).toEqual([]);
  },
});

const PASSWORD = "rahasia-baru-1";
const paths = {
  ringkasan: "/admin", pengguna: "/admin/pengguna", detail: "/admin/pengguna/u2", google: "/admin/google", email: "/admin/email",
  riwayat: "/admin/email/riwayat", aplikasi: "/admin/aplikasi", audit: "/admin/audit-log", metrik: "/admin/metrik", akun: "/admin/akun",
};

async function signIn(page: Page, theme = "light") {
  await page.addInitScript(([password, colorTheme]) => {
    localStorage.setItem("kct-admin-theme", colorTheme!);
    if (sessionStorage.getItem("kct-admin-sample")) return;
    sessionStorage.setItem("kct-admin-sample", JSON.stringify({
      signedIn: true,
      admin: { id: "u1", name: "Admin", username: "admin", email: "admin@kctflare.invalid", emailIsPlaceholder: true, mustChangePassword: false, password },
    }));
  }, [PASSWORD, theme]);
}
async function ready(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(/^Memuat /)).toHaveCount(0);
}

test("default login forces a new password before the panel opens", async ({ page }) => {
  await page.goto("/admin/pengguna");
  await expect(page).toHaveURL(/\/admin\/login\?lanjut=/);
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("salah");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert")).toContainText("Username, email, atau password salah");

  await page.getByLabel("Password").fill("admin123");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Ganti password bawaan" })).toBeVisible();
  await page.goto("/admin/email");
  await expect(page).toHaveURL(/ganti-password/);

  await page.getByLabel("Password saat ini").fill("admin123");
  await page.getByLabel("Password baru", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Ulangi password baru").fill("beda");
  await page.getByRole("button", { name: "Ganti password" }).click();
  await expect(page.getByText("Ulangi password baru dengan sama persis.")).toBeVisible();
  await page.getByLabel("Ulangi password baru").fill(PASSWORD);
  await page.getByRole("button", { name: "Ganti password" }).click();
  await expect(page.getByRole("heading", { name: "Ringkasan" })).toBeVisible();

  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
});

test("login ignores redirect targets outside the panel", async ({ page }) => {
  await page.goto("/admin/login?lanjut=//example.com");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("admin123");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1.*ganti-password/);
});

test("overview changes range and links to each issue", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin");
  await expect(page.getByText("Resend utama dilewati")).toBeVisible();
  await page.getByLabel("Rentang waktu").selectOption("7d");
  await expect(page.locator("figure svg g")).toHaveCount(7);
  await page.getByText("Lihat angka per periode").click();
  await expect(page.getByRole("region", { name: "Angka request per periode" })).toBeVisible();
  await page.getByRole("link", { name: "Lihat riwayat" }).click();
  await expect(page).toHaveURL(/riwayat/);
});

test("users can be searched, paged, created, edited, banned and unbanned", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/pengguna");
  await page.getByRole("button", { name: "Berikutnya" }).click();
  await expect(page.getByText("Halaman 2 dari 2")).toBeVisible();
  await page.getByLabel("Cari nama atau email").fill("tidak-ada");
  await expect(page.getByText("Tidak ada pengguna yang cocok")).toBeVisible();
  await page.getByRole("button", { name: "Hapus filter" }).click();
  await page.getByLabel("Status").selectOption("banned");
  await expect(page.getByRole("row")).toHaveCount(4);

  await page.getByRole("button", { name: "Tambah pengguna" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Tambah pengguna" }).click();
  await expect(dialog.getByText("Nama wajib diisi.")).toBeVisible();
  await dialog.getByLabel("Nama").fill("Pengguna Baru");
  await dialog.getByLabel("Email").fill("baru@example.com");
  await dialog.getByLabel("Password awal").fill("rahasia123");
  await dialog.getByRole("button", { name: "Tambah pengguna" }).click();
  await expect(page.getByRole("heading", { name: "Pengguna Baru" })).toBeVisible();

  await page.getByRole("textbox", { name: "Nama" }).fill("Nama Diubah");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page.getByRole("heading", { name: "Nama Diubah" })).toBeVisible();
  await page.getByRole("button", { name: "Cabut semua sesi" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cabut sesi" }).click();
  await expect(page.getByText("tidak sedang login")).toBeVisible();

  await page.getByRole("button", { name: "Blokir pengguna" }).click();
  await page.getByLabel("Alasan").fill("Uji coba");
  await page.getByRole("dialog").getByRole("button", { name: "Blokir pengguna" }).click();
  await expect(page.getByText("Uji coba")).toBeVisible();
  await page.getByRole("button", { name: "Buka blokir" }).click();
  await expect(page.getByText("Aktif", { exact: true })).toBeVisible();
});

test("the last active admin cannot be banned", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/pengguna/u1");
  await page.getByRole("button", { name: "Blokir pengguna" }).click();
  await page.getByLabel("Alasan").fill("Uji coba");
  await page.getByRole("dialog").getByRole("button", { name: "Blokir pengguna" }).click();
  await expect(page.getByRole("alert")).toContainText("admin aktif terakhir");
});

test("email providers can be reordered, added, tested, edited and deleted", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/email");
  const names = page.locator(".provider h2");
  await page.getByRole("button", { name: "Naikkan SMTP kantor" }).click();
  await expect(names).toHaveText(["SMTP kantor", "Resend utama", "SMTP cadangan"]);
  await page.getByRole("button", { name: "Turunkan SMTP kantor" }).click();
  await expect(names).toHaveText(["Resend utama", "SMTP kantor", "SMTP cadangan"]);

  await page.getByRole("button", { name: "Tambah provider" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Jenis").selectOption("smtp");
  await dialog.getByLabel("Nama akun").fill("SMTP baru");
  await dialog.getByLabel("Alamat pengirim").fill("noreply@example.com");
  await dialog.getByLabel("Host").fill("smtp.example.org");
  await dialog.getByLabel("Port").fill("25");
  await dialog.getByLabel("Username").fill("user");
  await dialog.getByLabel("Password").fill("rahasia");
  await dialog.getByRole("button", { name: "Simpan provider" }).click();
  await expect(dialog.getByText(/termasuk 25, tidak didukung/)).toBeVisible();
  await dialog.getByLabel("Port").fill("587");
  await dialog.getByRole("button", { name: "Simpan provider" }).click();
  await expect(names).toHaveCount(4);

  await page.getByRole("button", { name: "Kirim tes lewat SMTP cadangan" }).click();
  await dialog.getByLabel("Kirim ke").fill("tes@example.com");
  await dialog.getByRole("button", { name: "Kirim tes" }).click();
  await expect(dialog.getByRole("alert")).toContainText("ditolak server");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Ubah SMTP kantor" }).click();
  await expect(dialog.getByLabel("Password")).toHaveValue("");
  await dialog.getByLabel("Batas harian").fill("");
  await dialog.getByRole("button", { name: "Simpan provider" }).click();
  await expect(page.locator(".provider", { hasText: "SMTP kantor" })).toContainText("37, tanpa batas");
  await page.getByRole("button", { name: "Hapus SMTP baru" }).click();
  await dialog.getByRole("button", { name: "Hapus provider" }).click();
  await expect(names).toHaveCount(3);
});

test("settings validate and save, and changes reach the audit log", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/google");
  await page.getByLabel("Aktifkan login Google").check();
  await page.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByRole("alert")).toContainText("minimal satu client ID");
  await page.getByLabel("Client ID Android").fill("contoh.apps.googleusercontent.com");
  await page.getByRole("button", { name: "Simpan pengaturan" }).click();
  await expect(page.getByText("Aktif", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Konfigurasi aplikasi" }).click();
  await page.locator("#android-min").fill("2.0.0");
  await page.getByRole("button", { name: "Simpan konfigurasi" }).click();
  await expect(page.getByText("Versi minimum tidak boleh lebih baru")).toBeVisible();
  await page.locator("#android-latest").fill("2.10.0");
  await page.getByLabel("Aktifkan maintenance mode").check();
  await page.getByRole("button", { name: "Simpan konfigurasi" }).click();
  await expect(page.getByText("Maintenance mode sedang aktif")).toBeVisible();

  await page.getByRole("link", { name: "Akses metrik" }).click();
  await page.getByLabel("API token").fill("token-contoh");
  await page.getByRole("button", { name: "Simpan akses" }).click();
  await expect(page.getByText("Akses metrik disimpan.")).toBeVisible();
  await expect(page.getByLabel("API token")).toHaveValue("");

  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByText("Mengubah login Google")).toBeVisible();
  await page.getByLabel("Bagian").selectOption("google.");
  await expect(page.getByRole("row")).toHaveCount(2);
});

test("account email and password can be changed", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/akun");
  await page.getByLabel("Nama").fill("Pemilik");
  await page.getByRole("button", { name: "Simpan akun" }).click();
  await expect(page.getByText("Akun disimpan.")).toBeVisible();

  await page.getByRole("button", { name: "Kirim kode" }).click();
  await expect(page.getByText("Masukkan alamat email yang valid.")).toBeVisible();
  await page.getByLabel("Email baru").fill("admin@example.com");
  await page.getByRole("button", { name: "Kirim kode" }).click();
  const code = page.getByLabel("Kode dari email");
  await expect(code).toBeFocused();
  await code.fill("000000");
  await page.getByRole("button", { name: "Ganti email" }).click();
  await expect(page.getByRole("alert")).toContainText("Kode salah");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await code.fill("123456");
  await code.press("Enter");
  await expect(page.getByText("Email saat ini: admin@example.com")).toBeVisible();
  await page.getByLabel("Password saat ini").fill(PASSWORD);
  await page.getByLabel("Password baru", { exact: true }).fill("rahasia-lain-2");
  await page.getByLabel("Ulangi password baru").fill("rahasia-lain-2");
  await page.getByRole("button", { name: "Ganti password" }).click();
  await expect(page.getByText("Password diganti.")).toBeVisible();
  await page.getByRole("link", { name: "Ringkasan" }).click();
  await expect(page.getByText("email bawaan")).toHaveCount(0);
});

test("phone menu opens, navigates, and closes with Escape", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await signIn(page);
  await page.goto("/admin");
  const open = page.getByRole("button", { name: "Buka menu" });
  await expect(page.getByText("Data contoh.")).toBeVisible();
  await open.click();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await page.getByRole("dialog").getByRole("link", { name: "Pengguna" }).click();
  await expect(page.getByRole("heading", { name: "Pengguna", level: 1 })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("keyboard users can skip the navigation and see focus", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin");
  await ready(page);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Lompat ke konten" });
  await expect(skip).toBeFocused();
  expect(await skip.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(page.locator("#konten")).toBeFocused();
});

for (const [name, path] of Object.entries(paths)) {
  test(`${name}: loading, error and empty states`, async ({ page }) => {
    await signIn(page);
    await page.goto(`${path}?mock=loading`);
    await expect(name === "akun" ? page.getByRole("heading", { level: 1 }) : page.getByText(/^Memuat /).first()).toBeVisible();
    if (name === "akun") return;
    await page.goto(`${path}?mock=error`);
    await expect(page.getByRole("alert").filter({ hasText: "Gagal memuat" }).first()).toContainText("req_contoh");
    await expect(page.getByRole("button", { name: "Muat ulang" }).first()).toBeVisible();
    await page.goto(`${path}?mock=empty`);
    await ready(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  for (const theme of ["light", "dark"]) {
    test(`${name}: accessible in ${theme}, no overflow on phones`, async ({ page }) => {
      await signIn(page, theme);
      await page.goto(path);
      await ready(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(" | ")}`)).toEqual([]);
      if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}-${theme}.png`, fullPage: true });
      for (const width of [320, 375, 768]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `overflow at ${width}px`).toBeLessThanOrEqual(0);
        if (process.env.SCREENSHOTS && width === 375) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}-${theme}-phone.png`, fullPage: true });
      }
    });
  }
}

for (const theme of ["light", "dark"]) {
  test(`login and dialog are accessible in ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("kct-admin-theme", value), theme);
    await page.goto("/admin/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/login-${theme}.png` });
    await signIn(page, theme);
    await page.goto("/admin/email");
    await page.getByRole("button", { name: "Tambah provider" }).click();
    await page.getByLabel("Jenis").selectOption("smtp");
    await page.getByRole("button", { name: "Simpan provider" }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id }) => id)).toEqual([]);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/dialog-${theme}.png` });
  });
}
