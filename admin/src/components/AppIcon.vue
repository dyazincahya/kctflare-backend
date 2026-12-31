<script lang="ts">
import alert from "@primer/octicons/build/svg/alert-16.svg?raw";
import arrowDown from "@primer/octicons/build/svg/arrow-down-16.svg?raw";
import arrowUp from "@primer/octicons/build/svg/arrow-up-16.svg?raw";
import check from "@primer/octicons/build/svg/check-circle-16.svg?raw";
import clock from "@primer/octicons/build/svg/clock-16.svg?raw";
import device from "@primer/octicons/build/svg/device-mobile-16.svg?raw";
import graph from "@primer/octicons/build/svg/graph-16.svg?raw";
import history from "@primer/octicons/build/svg/history-16.svg?raw";
import home from "@primer/octicons/build/svg/home-16.svg?raw";
import inbox from "@primer/octicons/build/svg/inbox-16.svg?raw";
import key from "@primer/octicons/build/svg/key-16.svg?raw";
import log from "@primer/octicons/build/svg/log-16.svg?raw";
import mail from "@primer/octicons/build/svg/mail-16.svg?raw";
import menu from "@primer/octicons/build/svg/three-bars-16.svg?raw";
import people from "@primer/octicons/build/svg/people-16.svg?raw";
import signOut from "@primer/octicons/build/svg/sign-out-16.svg?raw";
import slash from "@primer/octicons/build/svg/circle-slash-16.svg?raw";
import x from "@primer/octicons/build/svg/x-16.svg?raw";
import xCircle from "@primer/octicons/build/svg/x-circle-16.svg?raw";

const icons = { alert, arrowDown, arrowUp, check, clock, device, graph, history, home, inbox, key, log, mail, menu, people, signOut, slash, x, xCircle };
export type IconName = keyof typeof icons;
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <!-- Static markup bundled from Octicons, never user input. -->
  <span class="icon" aria-hidden="true" v-html="icons[name]" />
</template>

<style scoped>
.icon { display: inline-flex; flex: none; }
.icon :deep(svg) { fill: currentColor; }
</style>
