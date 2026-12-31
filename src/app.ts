import { accountRoutes } from "./modules/account/routes";
import { adminRoutes } from "./modules/admin/routes";
import { authRoutes } from "./modules/auth/routes";
import { identify } from "./modules/auth/session";
import { maintenance } from "./modules/settings/app-config";
import { publicSettingsRoutes } from "./modules/settings/routes";
import { systemRoutes } from "./modules/system/routes";
import { createPlatformApp } from "./platform/app";

export const app = createPlatformApp(identify);

app.use("/api/v1/*", maintenance);

app.route("/api/auth", authRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/v1", systemRoutes);
app.route("/api/v1", publicSettingsRoutes);
app.route("/api/v1", accountRoutes);

app.doc31("/api/v1/openapi.json", {
  openapi: "3.1.0",
  info: { title: "KCT API", version: "1.0.0", description: "API untuk aplikasi mobile KCT." },
});
