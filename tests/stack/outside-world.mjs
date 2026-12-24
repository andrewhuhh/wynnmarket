// Loaded into the site before it starts. Wynncraft's player API answers with made-up players, and nothing else leaves this computer.
// While the file CUT_OFF_FILE exists, the platform can't be reached either.
import { existsSync } from "node:fs";

const realFetch = globalThis.fetch;
const isHere = (url) => ["127.0.0.1", "localhost"].includes(url.hostname);

globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === process.env.PLATFORM_URL && existsSync(process.env.CUT_OFF_FILE)) throw new TypeError("fetch failed");
  if (isHere(url)) return realFetch(input, options);
  const player = /^\/v3\/player\/([0-9a-f-]{36})(\/characters)?$/.exec(url.pathname);
  if (url.hostname !== "api.wynncraft.com" || !player) throw new TypeError(`Not allowed in tests: ${url.hostname}`);
  if (player[2]) return Response.json({});
  return Response.json({ uuid: "11111111-1111-4111-8111-111111111111", username: "SomeoneElse", rank: "Player", shortenedRank: "VIP" });
};
