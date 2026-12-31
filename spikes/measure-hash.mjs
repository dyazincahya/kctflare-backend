// Usage: node spikes/measure-hash.mjs <base-url>. Measures round-trip latency, not billed CPU time.
const base = process.argv[2];
for (const [path, runs] of [["/baseline", 30], ["/hash", 30]]) {
  await fetch(base + path);
  const times = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    const response = await fetch(base + path);
    await response.text();
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const at = (q) => times[Math.ceil(q * times.length) - 1].toFixed(1);
  console.log(`${path} n=${runs} median=${at(0.5)}ms p95=${at(0.95)}ms`);
}
