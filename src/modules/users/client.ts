// Order matters: Edge also says Chrome, Chrome also says Safari, Android also says Linux.
const BROWSERS = [["Edge", /Edg(e|A|iOS)?\//], ["Opera", /OPR\//], ["Firefox", /(Firefox|FxiOS)\//], ["Chrome", /(Chrome|CriOS)\//], ["Safari", /Safari\//]] as const;
const SYSTEMS = [["Android", /Android|okhttp/i], ["iOS", /iPhone|iPad|CFNetwork/], ["Windows", /Windows/], ["macOS", /Mac OS X/], ["Linux", /Linux/]] as const;

/** Readable name for a session's device. The header is chosen by the client: a hint, not evidence. */
export function describeClient(userAgent: string | null): string {
  if (!userAgent) return "Perangkat tidak dikenal";
  const find = (list: typeof BROWSERS | typeof SYSTEMS) => list.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const browser = find(BROWSERS);
  const system = find(SYSTEMS);
  if (browser) return system ? `${browser} di ${system}` : browser;
  return system ? `Aplikasi ${system}` : userAgent.slice(0, 60);
}
