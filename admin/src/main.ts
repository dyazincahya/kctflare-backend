import "@primer/primitives/dist/css/primitives.css";
import "@primer/primitives/dist/css/functional/themes/light.css";
import "@primer/primitives/dist/css/functional/themes/dark.css";
import "./styles/theme.css";
import "./styles/base.css";
import { createApp } from "vue";
import App from "./App.vue";
import { applyStoredTheme } from "./composables/theme";
import { router } from "./router";

applyStoredTheme();
createApp(App).use(router).mount("#app");
