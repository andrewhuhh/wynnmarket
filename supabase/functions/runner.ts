// Runs the Edge Functions on a schedule outside Supabase. Nothing listens beyond this process's loopback.
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const functions = { "sync-prices": 8001, "refresh-avg30d": 8002 };

for (const [name, port] of Object.entries(functions)) {
  new Deno.Command(Deno.execPath(), {
    args: ["run", "--cached-only", "--no-lock", "--allow-env", "--allow-net", `${import.meta.dirname}/${name}/index.ts`],
    env: { DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}` },
  }).spawn().status.then(({ code }) => {
    console.error(`${name} exited with ${code}`);
    Deno.exit(1);
  });
}

async function call(name: keyof typeof functions, body: unknown) {
  const response = await fetch(`http://127.0.0.1:${functions[name]}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  console.log(new Date().toISOString(), name, response.status, JSON.stringify(result).slice(0, 1000));
  if (!response.ok) throw new Error(`${name} returned ${response.status}`);
  return result;
}

async function refreshMarketStats() {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/refresh_recent_market_stats`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!response.ok) throw new Error(`refresh_recent_market_stats: ${response.status} ${await response.text()}`);
}

async function refreshAverages() {
  for (let page = 0; ; page += 1) {
    const result = await call("refresh-avg30d", { page });
    if (!result.fetched_items || result.fetched_items < result.page_size) return;
  }
}

async function every(interval: number, offset: number, job: () => Promise<unknown>) {
  while (true) {
    const now = Date.now();
    const next = Math.floor((now - offset) / interval + 1) * interval + offset;
    await new Promise((resolve) => setTimeout(resolve, next - now));
    await job().catch((error) => console.error(new Date().toISOString(), error));
  }
}

every(5 * MINUTE, 0, () => call("sync-prices", { mode: "full" }));
every(5 * MINUTE, MINUTE, refreshMarketStats);
every(DAY, 4 * 60 * MINUTE, refreshAverages);
