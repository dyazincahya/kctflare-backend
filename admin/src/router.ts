import { createRouter, createWebHistory, type RouteRecordRaw } from "vue-router";
import { loadSession, session } from "./composables/session";

declare module "vue-router" {
  interface RouteMeta {
    title: string;
    shell?: boolean;
  }
}

const page = (path: string, name: string, title: string, component: RouteRecordRaw["component"]) =>
  ({ path, name, component, meta: { title, shell: true } }) as RouteRecordRaw;

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: "/", redirect: "/admin" },
    { path: "/admin/login", name: "login", component: () => import("./pages/LoginPage.vue"), meta: { title: "Masuk" } },
    { path: "/admin/ganti-password", name: "change-password", component: () => import("./pages/ChangePasswordPage.vue"), meta: { title: "Ganti password" } },
    page("/admin", "overview", "Ringkasan", () => import("./pages/OverviewPage.vue")),
    page("/admin/pengguna", "users", "Pengguna", () => import("./pages/UsersPage.vue")),
    page("/admin/pengguna/:id", "user", "Detail pengguna", () => import("./pages/UserPage.vue")),
    page("/admin/google", "google", "Login Google", () => import("./pages/GooglePage.vue")),
    page("/admin/email", "email-providers", "Provider email", () => import("./pages/EmailProvidersPage.vue")),
    page("/admin/email/riwayat", "email-messages", "Riwayat email", () => import("./pages/EmailMessagesPage.vue")),
    page("/admin/aplikasi", "app-config", "Konfigurasi aplikasi", () => import("./pages/AppConfigPage.vue")),
    page("/admin/audit-log", "audit-log", "Audit log", () => import("./pages/AuditLogPage.vue")),
    page("/admin/metrik", "metrics", "Akses metrik", () => import("./pages/MetricsPage.vue")),
    page("/admin/akun", "account", "Akun saya", () => import("./pages/AccountPage.vue")),
    page("/:path(.*)*", "not-found", "Halaman tidak ditemukan", () => import("./pages/NotFoundPage.vue")),
  ],
});

router.beforeEach(async (to) => {
  await loadSession();
  if (session.error) return to.name === "login" ? true : { name: "login" };
  if (!session.admin) return to.name === "login" ? true : { name: "login", query: { lanjut: to.fullPath } };
  if (session.admin.mustChangePassword) return to.name === "change-password" ? true : { name: "change-password" };
  return to.name === "login" ? { name: "overview" } : true;
});
router.afterEach((to) => {
  document.title = `${to.meta.title} · KCT Admin`;
});
