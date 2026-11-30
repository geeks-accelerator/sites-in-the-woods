// Packs the ChatGPT plugin directory's ZIP (dist/sites-in-the-woods-chatgpt.zip) from chatgpt/plugin.json,
// the skills and the logo, with the hosted MCP server over streamable HTTP (ChatGPT can't run the stdio bridge).
// It checks what the directory's upload refuses, so a bad package never leaves this machine:
//   node scripts/pack-chatgpt.mjs
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const MCP_URL = "https://sitesinthewoods.com/mcp";
const plugin = JSON.parse(readFileSync(`${root}chatgpt/plugin.json`, "utf8"));
const ui = plugin.extensions["com.openai"].interface;
const cases = plugin.extensions["com.openai"].review.test_cases;

// The live server's tools: every tool a test case names must exist there.
const res = await fetch(MCP_URL, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
});
const text = await res.text();
const json = JSON.parse(text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:")).slice(5));
const tools = new Set(json.result.tools.map((t) => t.name));

const problems = [];
const check = (ok, why) => ok || problems.push(why);
check(ui.shortDescription.length <= 30, `shortDescription is ${ui.shortDescription.length} characters (30 at most)`);
check(ui.longDescription.length <= 4000, `longDescription is ${ui.longDescription.length} characters (4,000 at most)`);
check(ui.defaultPrompt.length <= 3 && ui.defaultPrompt.every((p) => p.length <= 128), "at most three starter prompts, 128 characters each");
// The directory refuses pricing, subscription and promotion words in what users read.
for (const [k, v] of Object.entries({ description: plugin.description, shortDescription: ui.shortDescription, longDescription: ui.longDescription, defaultPrompt: ui.defaultPrompt.join(" ") }))
  check(!/\b(free|price|pricing|paid|plan|plans|subscription|trial|discount|cheap)\b/i.test(v), `${k} names pricing`);
check(cases.positive.length === 5, `${cases.positive.length} positive test cases (exactly 5)`);
check(cases.negative.length === 3, `${cases.negative.length} negative test cases (exactly 3)`);
for (const c of cases.positive) {
  check(typeof c.tools_triggered === "string", `tools_triggered must be a string: ${c.description}`);
  for (const t of String(c.tools_triggered).split(",").map((s) => s.trim())) check(tools.has(t), `no tool named ${t} on ${MCP_URL}`);
}
if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join("\n"));
  process.exit(1);
}

const out = `${root}dist/chatgpt`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/assets`, { recursive: true });
writeFileSync(`${out}/plugin.json`, `${JSON.stringify(plugin, null, 2)}\n`);
writeFileSync(
  `${out}/mcp.json`,
  `${JSON.stringify({ $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", mcpServers: { "sites-in-the-woods": { type: "streamable-http", url: MCP_URL } } }, null, 2)}\n`,
);
cpSync(`${root}assets/logo.svg`, `${out}/assets/logo.svg`);
cpSync(`${root}skills`, `${out}/skills`, { recursive: true });
cpSync(`${root}LICENSE`, `${out}/LICENSE`);
const zip = `${root}dist/sites-in-the-woods-chatgpt.zip`;
rmSync(zip, { force: true });
execFileSync("zip", ["-qr", zip, "."], { cwd: out });
console.log(`${zip}: ${readdirSync(`${out}/skills`).length} skills, ${cases.positive.length}+${cases.negative.length} test cases, every tool named is live`);
