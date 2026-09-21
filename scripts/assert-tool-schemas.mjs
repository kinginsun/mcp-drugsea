#!/usr/bin/env node
/**
 * Hermetic: spawn the MCP server and assert tools/list JSON Schema is populated.
 * Usage: node scripts/assert-tool-schemas.mjs
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = join(ROOT, "dist/index.js");

let seq = 0;
let buffer = "";
let pending = null;

const child = spawn("node", [SERVER], {
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, YAOHAI_MCP_UPDATE_CHECK: "0" },
});

child.stderr.on("data", (d) => {
  const s = d.toString();
  if (s.trim()) process.stderr.write(`[server stderr] ${s}`);
});

child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  while (true) {
    const nl = buffer.indexOf("\n");
    if (nl === -1) break;
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (pending && msg.id === pending.id) {
      pending.resolve(msg);
      pending = null;
    }
  }
});

function rpc(method, params) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending = null;
      reject(new Error(`timeout ${method}`));
    }, 15_000);
    pending = {
      id,
      resolve: (msg) => {
        clearTimeout(timer);
        resolve(msg);
      },
    };
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

let failed = 0;
function check(label, cond, detail) {
  const ok = Boolean(cond);
  console.log(`${ok ? " OK " : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
}

function propsOf(schema) {
  return schema?.properties && typeof schema.properties === "object" ? schema.properties : null;
}

async function main() {
  await rpc("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "assert-tool-schemas", version: "1.0.0" },
  });
  notify("notifications/initialized", {});

  const listed = await rpc("tools/list", {});
  const tools = listed.result?.tools ?? [];
  check("tools/list has 13 tools", tools.length === 13, `${tools.length}`);

  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  const noArg = new Set(["product-cn-fields", "reg-cn-fields"]);

  for (const tool of tools) {
    const schema = tool.inputSchema ?? tool.parameters;
    check(`${tool.name} has object inputSchema`, schema?.type === "object");
    const props = propsOf(schema);
    check(`${tool.name} has properties object`, props !== null);
    if (noArg.has(tool.name)) {
      check(`${tool.name} properties are empty (no-arg tool)`, Object.keys(props || {}).length === 0);
    } else {
      check(
        `${tool.name} properties are non-empty`,
        Object.keys(props || {}).length > 0,
        JSON.stringify(Object.keys(props || {}))
      );
    }
    if (tool.parameters) {
      check(
        `${tool.name} parameters alias matches inputSchema`,
        JSON.stringify(tool.parameters) === JSON.stringify(tool.inputSchema)
      );
    }
  }

  const searchProps = propsOf(byName["yaohai-search"]?.inputSchema);
  check("yaohai-search has dbname", Boolean(searchProps?.dbname));
  check("yaohai-search has query", Boolean(searchProps?.query));
  check(
    "yaohai-search query.properties documents item",
    Boolean(searchProps?.query?.properties?.item)
  );

  const gs = propsOf(byName["yaohai-global-search"]?.inputSchema);
  check("yaohai-global-search has q", Boolean(gs?.q));
  check("yaohai-global-search has top", Boolean(gs?.top));
  check("yaohai-global-search query.properties.term", Boolean(gs?.query?.properties?.term));

  const yf = propsOf(byName["yaohai-facets"]?.inputSchema);
  check("yaohai-facets has fields (not facets)", Boolean(yf?.fields) && !yf?.facets);
  const pcf = propsOf(byName["product-cn-facets"]?.inputSchema);
  check("product-cn-facets has facets (not fields)", Boolean(pcf?.facets) && !pcf?.fields);

  child.stdin.end();
  child.kill();
  console.log(failed === 0 ? "\nAll tool-schema checks passed." : `\n${failed} check(s) failed.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  child.kill();
  process.exit(1);
});
