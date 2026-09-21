#!/usr/bin/env node
/**
 * Live matrix for every MCP-visible Yaohai database (plan: MCP_DATABASE_TEST_PLAN.md).
 *
 * Usage:
 *   node scripts/test-all-databases.mjs
 *   node scripts/test-all-databases.mjs --skip-detail --skip-contract
 *   node scripts/test-all-databases.mjs --dbname yibao
 *   node scripts/test-all-databases.mjs --category 市场准入
 *
 * Writes JSONL + SUMMARY.md under test-reports/<date>/ unless --no-report.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DBS_FACET_CATALOG } from "../dist/dbs-facets.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SERVER = join(ROOT, "dist/index.js");

const EXPECTED_TOOLS = [
  "yaohai-catalog",
  "yaohai-search",
  "yaohai-detail",
  "yaohai-facets",
  "yaohai-global-search",
  "product-cn-fields",
  "product-cn-search",
  "product-cn-facets",
  "product-cn-detail",
  "reg-cn-fields",
  "reg-cn-search",
  "reg-cn-facets",
  "reg-cn-detail",
];

const HIDDEN = ["china_new_drugs", "generic_cn"];
const NO_YAOHAI_FACETS = new Set([
  "product_cn",
  "reg_cn",
  "global_search",
  "medical_device_beian",
  "medical_device_jinkou_beian",
]);
const CATEGORY_COUNTS = {
  上市情报: 15,
  NMPA基础库: 13,
  行业参考: 7,
  市场情报: 7,
  市场准入: 5,
  注册情报: 4,
  药政参考: 4,
  药闻速递: 3,
  临床试验: 2,
  综合: 1,
};

/** Probe A then B from the test plan. Missing dbs fall back to { item: "阿司匹林" }. */
const PROBES = {
  global_search: { a: { term: "达格列净" } },
  product_cn: { a: { drug_name: "阿司匹林" }, b: { item: "阿托伐他汀" } },
  product_us: { a: { drug_name: "atorvastatin" } },
  fda_ndc: { a: { NONPROPRIETARYNAME: "atorvastatin" }, b: { PROPRIETARYNAME: "Lipitor" } },
  fda_dmf: { a: { item: "atorvastatin" }, b: { holder: "Pfizer" } },
  product_eu: { a: { active_substance: "atorvastatin" }, b: { drug_name: "Lipitor" } },
  hma: { a: { item: "atorvastatin" } },
  uk_emc: { a: { item: "atorvastatin" } },
  product_jp: { a: { drug_name: "atorvastatin" } },
  japan_dmf: { a: { item: "atorvastatin" } },
  dpd: { a: { item: "atorvastatin" } },
  tw_fda: { a: { item: "阿托伐他汀" }, b: { drug_name_en: "atorvastatin" } },
  hk_doh: { a: { item: "atorvastatin" } },
  cmchk_pcm: { a: { item: "安宫牛黄" }, b: { product_name_cn: "感冒" } },
  isaf_drugs: { a: { item: "atorvastatin" }, b: { product_name: "paracetamol" } },
  isaf_tcm: { a: { item: "牛黄" }, b: { product_name: "感冒" } },
  reg_cn: { a: { drug_name: "司美格鲁肽" }, b: { item: "达格列净" } },
  drugreg_cn: { a: { drug_name: "司美格鲁肽" } },
  yzpj_products: { a: { drug_name: "阿托伐他汀" } },
  cde_yfb_registration: { a: { product_name: "乳糖" }, b: { company: "默克" } },
  ct_cn: { a: { indication: "糖尿病" }, b: { drug_name: "司美格鲁肽" } },
  ct_global: { a: { interventions: "semaglutide" } },
  nmpa_guochan: { a: { drug_name: "阿司匹林" } },
  nmpa_jinkou: { a: { item: "阿托伐他汀" } },
  nmpa_gmp: { a: { company: "齐鲁" } },
  nmpa_reg_patent: { a: { item: "阿托伐他汀" } },
  nmpa_buchongbeian: { a: { item: "阿司匹林" } },
  nmpa_tcm_protection: { a: { item: "片仔癀" } },
  nmpa_tcm_granules: { a: { item: "黄芪" } },
  nmpa_tsspxx_gc: { a: { product_name: "维生素" } },
  nmpa_tsspxx_jk: { a: { product_name: "维生素" } },
  medical_device: { a: { product_name: "注射器" } },
  medical_device_beian: { a: { product_name: "口罩" } },
  medical_device_jinkou: { a: { product_name: "支架" } },
  medical_device_jinkou_beian: { a: { product_name: "敷料" } },
  yibao: { a: { item: "阿司匹林" } },
  nhsa_code: { a: { registered_drug_name: "阿司匹林" } },
  jiyao: { a: { drug_name: "阿托伐" } },
  nhsa_herbs: { a: { item: "黄芪" } },
  nhsa_hospital_prepration: { a: { item: "医院" } },
  jicai: { a: { drug_name: "阿托伐他汀" } },
  jicai_mulu: { a: { jc_product_name: "阿托伐他汀" } },
  zhaobiao: { a: { drug_name: "阿司匹林" } },
  sales_cn: { a: { drug_name: "阿托伐他汀", years: "2024" } },
  sales_global: { a: { drug_name: "atorvastatin", years: "2019" } },
  drugsales: { a: { drug_name: "阿托伐他汀", year: 2024 } },
  bio_issue: { a: { product_name: "乙肝" }, b: { product_name: "流感" } },
  cn_orange_book: { a: { item: "阿托伐他汀" } },
  cn_reference_drugs: { a: { item: "阿托伐他汀" } },
  cn_reference_drugs_publicity: { a: { item: "阿托伐他汀" } },
  gov_drugs: { a: { drug_name: "阿司匹林" } },
  cn_company: { a: { manufacture: "齐鲁" } },
  shuomingshu: { a: { drug_name: "阿托伐他汀" } },
  targets: { a: { target_name: "EGFR" } },
  herbs: { a: { item: "黄芪" } },
  herb_formulas: { a: { item: "六味地黄" } },
  zldj: { a: { drug_name: "阿托伐他汀" } },
  zlsm: { a: { drug_name: "阿托伐他汀" } },
  zb_news: { a: { item: "集采" } },
  se_notice: { a: { item: "集采" } },
  drug_law: { a: { item: "药品管理法" } },
};

const args = process.argv.slice(2);
function hasFlag(name) {
  return args.includes(name);
}
function flagValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function loadDotEnv() {
  try {
    const raw = readFileSync(join(ROOT, ".env"), "utf8");
    for (const line of raw.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const [k, ...rest] = t.split("=");
      const key = k.trim();
      const v = rest.join("=").trim();
      if (!process.env[key]) process.env[key] = v;
    }
  } catch {
    /* optional */
  }
}

loadDotEnv();

let seq = 0;
let buffer = "";
let pending = null;
const child = spawn("node", [SERVER], {
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, YAOHAI_MCP_UPDATE_CHECK: "0" },
});

child.stderr.on("data", (d) => {
  const s = d.toString();
  if (s.trim()) process.stderr.write(`[server] ${s}`);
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

function rpc(method, params, timeoutMs = 120_000) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pending && pending.id === id) pending = null;
      reject(new Error(`timeout ${method} id=${id}`));
    }, timeoutMs);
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

async function callTool(name, arguments_) {
  const started = Date.now();
  const msg = await rpc("tools/call", { name, arguments: arguments_ });
  const result = msg.result ?? {};
  const isError = Boolean(result.isError);
  const text = (result.content?.[0]?.text ?? "").trim();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* keep string */
  }
  return { name, isError, text, parsed, ms: Date.now() - started };
}

function firstId(parsed) {
  const items = parsed?.items;
  if (!Array.isArray(items) || !items[0]) return null;
  const row = items[0];
  if (row.id) return String(row.id);
  if (row.fields?.id) return String(row.fields.id);
  return null;
}

function firstFacetField(dbname) {
  const entry = DBS_FACET_CATALOG[dbname];
  if (!entry) return null;
  return Object.keys(entry.fields)[0] ?? null;
}

const records = [];
function logRow(row) {
  records.push(row);
  const mark = row.ok ? " OK " : row.expectedFail ? "EXP " : "FAIL";
  const extra = [
    row.total != null ? `total=${row.total}` : null,
    row.ms != null ? `${row.ms}ms` : null,
    row.note,
  ]
    .filter(Boolean)
    .join(" ");
  console.log(`${mark} ${row.op.padEnd(10)} ${row.dbname || row.name || ""} ${extra}`.trim());
}

function summarizeErr(parsed, text) {
  if (parsed && typeof parsed === "object") {
    return String(parsed.error || parsed.message || parsed.hint || JSON.stringify(parsed).slice(0, 180));
  }
  return String(text || "").slice(0, 180);
}

async function searchDb(db) {
  const dbname = db.id;
  const probes = PROBES[dbname] || { a: { item: "阿司匹林" } };
  const tries = [probes.a, probes.b].filter(Boolean);
  let last = null;
  for (let i = 0; i < tries.length; i++) {
    const query = tries[i];
    const probeName = i === 0 ? "A" : "B";
    let r;
    try {
      if (dbname === "global_search") {
        r = await callTool("yaohai-global-search", { q: query.term || query.q || "达格列净" });
      } else if (dbname === "product_cn") {
        r = await callTool("product-cn-search", { query, limit: 1 });
      } else if (dbname === "reg_cn") {
        r = await callTool("reg-cn-search", { query, limit: 1 });
      } else {
        r = await callTool("yaohai-search", { dbname, query, limit: 1 });
      }
    } catch (error) {
      last = {
        dbname,
        op: "search",
        ok: false,
        expectedFail: false,
        probe: probeName,
        note: String(error.message),
        ms: 0,
      };
      continue;
    }
    const total =
      dbname === "global_search"
        ? Array.isArray(r.parsed?.hits)
          ? r.parsed.hits.reduce((n, h) => n + (Number(h.count) || 0), 0)
          : null
        : typeof r.parsed?.total === "number"
          ? r.parsed.total
          : null;
    const id = dbname === "global_search" ? null : firstId(r.parsed);
    const ok = !r.isError && total != null && (dbname === "global_search" ? (r.parsed?.hits?.length ?? 0) > 0 : true);
    last = {
      dbname,
      op: "search",
      ok: ok && (total > 0 || i === tries.length - 1) && !r.isError,
      expectedFail: false,
      probe: probeName,
      total,
      id,
      quota_remain: r.parsed?.quota_remain,
      ms: r.ms,
      query,
      note: r.isError
        ? summarizeErr(r.parsed, r.text)
        : total === 0
          ? `probe ${probeName} empty`
          : dbname === "global_search"
            ? `hits=${r.parsed?.hits?.length}`
            : undefined,
      zeroHits: total === 0,
      isError: r.isError,
    };
    if (!r.isError && total > 0) break;
  }
  if (last && last.zeroHits && !last.isError) {
    last.ok = true;
    last.note = `total=0 after probes (DATA_OR_TOKEN)`;
    last.dataEmpty = true;
  }
  return last;
}

async function facetDb(dbname) {
  if (dbname === "product_cn") {
    const r = await callTool("product-cn-facets", {
      query: { drug_name: "阿司匹林" },
      facets: ["ATC_code"],
    });
    const dist = r.parsed?.distributions?.ATC_code || r.parsed?.ATC_code;
    const items = dist?.items || dist;
    const ok = !r.isError && Array.isArray(items) && items.length > 0;
    return {
      dbname,
      op: "facets",
      ok,
      expectedFail: false,
      ms: r.ms,
      note: ok ? `${items.length} buckets` : summarizeErr(r.parsed, r.text),
      quota_remain: r.parsed?.quota_remain,
    };
  }
  if (dbname === "reg_cn") {
    const r = await callTool("reg-cn-facets", {
      query: { drug_name: "司美格鲁肽" },
      facets: ["rd_status"],
    });
    const dist = r.parsed?.distributions?.rd_status || r.parsed?.rd_status;
    const items = dist?.items || dist;
    const ok = !r.isError && Array.isArray(items) && items.length > 0;
    return {
      dbname,
      op: "facets",
      ok,
      expectedFail: false,
      ms: r.ms,
      note: ok ? `${items.length} buckets` : summarizeErr(r.parsed, r.text),
      quota_remain: r.parsed?.quota_remain,
    };
  }
  if (NO_YAOHAI_FACETS.has(dbname)) {
    return { dbname, op: "facets", ok: true, expectedFail: false, note: "NO_YAOHAI_FACETS skip", skipped: true };
  }
  const field = firstFacetField(dbname);
  if (!field) {
    return { dbname, op: "facets", ok: false, expectedFail: false, note: "missing catalog field" };
  }
  const r = await callTool("yaohai-facets", { dbname, fields: [field] });
  const dist = r.parsed?.distributions?.[field];
  const staticOk = dist?.source === "static" && Array.isArray(dist.items);
  const liveOk = dist?.success === true && Array.isArray(dist.items) && dist.items.length >= 1;
  const ok = !r.isError && (staticOk || liveOk);
  return {
    dbname,
    op: "facets",
    ok,
    expectedFail: false,
    field,
    ms: r.ms,
    note: ok
      ? `${field} ${dist?.source || "http"} n=${dist.items.length}`
      : summarizeErr(r.parsed, r.text) || JSON.stringify(dist)?.slice(0, 160),
    quota_remain: r.parsed?.quota_remain,
  };
}

async function detailDb(db, id) {
  const dbname = db.id;
  if (dbname === "global_search") {
    return { dbname, op: "detail", ok: true, expectedFail: true, note: "no detail tool", skipped: true };
  }
  if (!db.has_detail) {
    if (!id) {
      return { dbname, op: "detail", ok: true, expectedFail: true, note: "has_detail=false, no id to probe", skipped: true };
    }
    const r = await callTool("yaohai-detail", { dbname, id });
    const failed = r.isError || !r.parsed || r.parsed.detail == null && !r.parsed.id && !(r.parsed.fields);
    return {
      dbname,
      op: "detail",
      ok: true,
      expectedFail: true,
      ms: r.ms,
      note: failed ? "EXPECTED_NO_DETAIL" : "UNEXPECTED_DETAIL_SUCCESS",
      unexpectedSuccess: !failed,
    };
  }
  if (!id) {
    return { dbname, op: "detail", ok: false, expectedFail: false, note: "no id from search" };
  }
  let r;
  if (dbname === "product_cn") r = await callTool("product-cn-detail", { id });
  else if (dbname === "reg_cn") r = await callTool("reg-cn-detail", { id });
  else r = await callTool("yaohai-detail", { dbname, id });
  const hasBody =
    r.parsed &&
    typeof r.parsed === "object" &&
    (r.parsed.detail || r.parsed.id || r.parsed.drug_name || r.parsed.fields || Object.keys(r.parsed).length > 3);
  const ok = !r.isError && hasBody;
  return {
    dbname,
    op: "detail",
    ok,
    expectedFail: false,
    ms: r.ms,
    note: ok ? "opened" : summarizeErr(r.parsed, r.text),
    quota_remain: r.parsed?.quota_remain,
  };
}

async function main() {
  if (!process.env.YAOHAI_MCP_TOKEN) {
    console.error("YAOHAI_MCP_TOKEN not set");
    process.exit(1);
  }

  const onlyDb = flagValue("--dbname");
  const onlyCat = flagValue("--category");
  const skipSearch = hasFlag("--skip-search");
  const skipDetail = hasFlag("--skip-detail") || skipSearch;
  const skipFacets = hasFlag("--skip-facets");
  const skipContract = hasFlag("--skip-contract");
  const noReport = hasFlag("--no-report");

  await rpc("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "all-db-matrix", version: "1.0.0" },
  });
  notify("notifications/initialized", {});

  const listMsg = await rpc("tools/list", {});
  const tools = (listMsg.result?.tools ?? []).map((t) => t.name).sort();
  const expectedSorted = [...EXPECTED_TOOLS].sort();
  const toolsOk =
    tools.length === 13 &&
    expectedSorted.every((n) => tools.includes(n)) &&
    !tools.includes("yaohai-smart-search");
  logRow({
    op: "tools/list",
    name: "session",
    ok: toolsOk,
    note: `${tools.length} tools: ${tools.join(",")}`,
  });

  const catalog = await callTool("yaohai-catalog", {});
  const dbs = Array.isArray(catalog.parsed?.databases) ? catalog.parsed.databases : [];
  const ids = dbs.map((d) => d.id);
  const hiddenInCatalog = ids.filter((id) => HIDDEN.includes(id));
  const catCounts = {};
  for (const d of dbs) catCounts[d.category] = (catCounts[d.category] || 0) + 1;
  const catOk = Object.entries(CATEGORY_COUNTS).every(([k, n]) => catCounts[k] === n);
  logRow({
    dbname: "*",
    op: "catalog",
    ok: !catalog.isError && catalog.parsed?.total === 61 && dbs.length === 61 && hiddenInCatalog.length === 0 && catOk,
    total: catalog.parsed?.total,
    ms: catalog.ms,
    note: `n=${dbs.length} hidden=${hiddenInCatalog.join("|") || "none"} cats=${JSON.stringify(catCounts)}`,
  });

  const disc = await callTool("yaohai-facets", {});
  logRow({
    dbname: "*",
    op: "facets-all",
    ok:
      !disc.isError &&
      disc.parsed?.facet_capable_databases === Object.keys(DBS_FACET_CATALOG).length &&
      Array.isArray(disc.parsed?.databases) &&
      !disc.parsed.databases.some((d) => d.dbname === "product_cn" || d.dbname === "china_new_drugs"),
    total: disc.parsed?.facet_capable_databases,
    ms: disc.ms,
    note: `fields=${disc.parsed?.total_facet_fields}`,
  });

  let targets = dbs;
  if (onlyCat) targets = targets.filter((d) => d.category === onlyCat);
  if (onlyDb) targets = targets.filter((d) => d.id === onlyDb);

  const searchByDb = {};
  for (const db of targets) {
    const s = skipSearch
      ? { dbname: db.id, op: "search", ok: true, skipped: true, note: "skip-search" }
      : await searchDb(db);
    searchByDb[db.id] = s;
    if (!skipSearch) logRow(s);
    if (!skipFacets) {
      try {
        logRow(await facetDb(db.id));
      } catch (error) {
        logRow({ dbname: db.id, op: "facets", ok: false, note: String(error.message) });
      }
    }
    if (!skipDetail) {
      try {
        logRow(await detailDb(db, s.id));
      } catch (error) {
        logRow({ dbname: db.id, op: "detail", ok: false, note: String(error.message) });
      }
    }
  }

  for (const hidden of HIDDEN) {
    const r = await callTool("yaohai-search", { dbname: hidden, query: { item: "test" }, limit: 1 });
    const msg = summarizeErr(r.parsed, r.text);
    logRow({
      dbname: hidden,
      op: "hidden",
      ok: r.isError && /hidden from MCP/i.test(msg),
      expectedFail: true,
      note: msg,
      ms: r.ms,
    });
  }

  if (!skipContract) {
    const contracts = [
      {
        id: "C2",
        run: async () => {
          const a = await callTool("reg-cn-search", {
            query: { drug_name: "司美格鲁肽", rows_excluded: 1 },
            limit: 1,
          });
          const b = await callTool("reg-cn-search", {
            query: { drug_name: "司美格鲁肽", rows_excluded: 0 },
            limit: 1,
          });
          const ok = !a.isError && !b.isError && b.parsed.total >= a.parsed.total;
          return {
            note: `excl1=${a.parsed?.total} excl0=${b.parsed?.total}`,
            ok,
            ms: a.ms + b.ms,
          };
        },
      },
      {
        id: "C8",
        run: async () => {
          const r = await callTool("yaohai-search", {
            dbname: "zb_news",
            query: { publish_date: "2026-09-15 to 2026-09-15" },
            limit: 1,
          });
          return {
            ok: !r.isError && typeof r.parsed?.total === "number",
            note: `total=${r.parsed?.total}`,
            ms: r.ms,
          };
        },
      },
      {
        id: "C9",
        run: async () => {
          const one = await callTool("yaohai-search", {
            dbname: "yibao",
            query: { item: "阿司匹林", province: "北京市" },
            limit: 1,
          });
          const two = await callTool("yaohai-search", {
            dbname: "yibao",
            query: { item: "阿司匹林", province: ["北京市", "上海市"] },
            limit: 1,
          });
          const ok = !one.isError && !two.isError && two.parsed.total >= one.parsed.total;
          return { ok, note: `one=${one.parsed?.total} two=${two.parsed?.total}`, ms: one.ms + two.ms };
        },
      },
      {
        id: "C10",
        run: async () => {
          const r = await callTool("yaohai-search", {
            dbname: "yibao",
            query: { item: "阿司匹林" },
            limit: 1,
            offset: 1000,
          });
          const msg = summarizeErr(r.parsed, r.text);
          return { ok: r.isError && /1000/.test(msg), note: msg, ms: r.ms };
        },
      },
      {
        id: "C15",
        run: async () => {
          const cn = await callTool("yaohai-search", {
            dbname: "product_eu",
            query: { active_substance: "阿托伐他汀" },
            limit: 1,
          });
          const en = await callTool("yaohai-search", {
            dbname: "product_eu",
            query: { active_substance: "atorvastatin" },
            limit: 1,
          });
          const ok = !cn.isError && !en.isError && cn.parsed.total === 0 && en.parsed.total > 0;
          return { ok, note: `cn=${cn.parsed?.total} en=${en.parsed?.total}`, ms: cn.ms + en.ms };
        },
      },
      {
        id: "C16",
        run: async () => {
          const r = await callTool("yaohai-search", {
            dbname: "cn_company",
            query: { company: "齐鲁" },
            limit: 1,
          });
          const aliased = r.parsed?.query_aliases?.company === "manufacture" || r.parsed?.query_applied?.manufacture;
          return {
            ok: !r.isError && r.parsed.total > 0 && Boolean(aliased || r.parsed.total > 0),
            note: `total=${r.parsed?.total} aliases=${JSON.stringify(r.parsed?.query_aliases)}`,
            ms: r.ms,
          };
        },
      },
      {
        id: "C7",
        run: async () => {
          const r = await callTool("product-cn-search", {
            query: { drug_name: "阿托伐他汀", ATC_code: "C" },
            limit: 1,
          });
          return { ok: !r.isError && r.parsed.total > 0, note: `total=${r.parsed?.total}`, ms: r.ms };
        },
      },
      {
        id: "C11",
        run: async () => {
          const probe = await callTool("yaohai-search", {
            dbname: "yzpj_products",
            query: { drug_name: "阿托伐他汀" },
            limit: 1,
          });
          const total = probe.parsed?.total;
          if (!(total >= 1 && total <= 999)) {
            return { ok: true, skipped: true, note: `skip excel total=${total}`, ms: probe.ms };
          }
          const out = await callTool("yaohai-search", {
            dbname: "yzpj_products",
            query: { drug_name: "阿托伐他汀" },
            action: "output",
          });
          const url = out.parsed?.download_url || out.parsed?.oss_url;
          return {
            ok: !out.isError && typeof url === "string" && url.startsWith("http"),
            note: url ? "download_url" : summarizeErr(out.parsed, out.text),
            ms: probe.ms + out.ms,
          };
        },
      },
    ];
    for (const c of contracts) {
      try {
        const r = await c.run();
        logRow({ dbname: c.id, op: "contract", ok: r.ok, note: r.note, ms: r.ms, skipped: r.skipped });
      } catch (error) {
        logRow({ dbname: c.id, op: "contract", ok: false, note: String(error.message) });
      }
    }
  }

  child.stdin.end();

  const fail = records.filter((r) => !r.ok && !r.expectedFail && !r.skipped);
  const unexpectedDetail = records.filter((r) => r.unexpectedSuccess);
  const empty = records.filter((r) => r.dataEmpty);
  const pass = records.filter((r) => r.ok || r.expectedFail || r.skipped);

  console.log("\n--- Summary ---");
  console.log(`rows ${records.length}; pass-like ${pass.length}; FAIL ${fail.length}; empty-search ${empty.length}; unexpected-detail ${unexpectedDetail.length}`);
  if (fail.length) {
    console.log("Failures:");
    for (const r of fail) console.log(`  ${r.op} ${r.dbname || r.name}: ${r.note}`);
  }
  if (empty.length) {
    console.log("Empty searches (not auto-fail):");
    for (const r of empty) console.log(`  ${r.dbname}: ${r.note}`);
  }

  if (!noReport) {
    const day = new Date().toISOString().slice(0, 10);
    const dir = join(ROOT, "test-reports", day);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "all-databases.jsonl"), records.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const md = [
      `# mcp-drugsea 全库测试 ${day}`,
      "",
      `- package: 0.14.6 (local dist)`,
      `- tools/list: ${tools.length} (${toolsOk ? "ok" : "BAD"})`,
      `- catalog: ${catalog.parsed?.total}`,
      `- matrix rows: ${records.length}; FAIL ${fail.length}; empty-search ${empty.length}`,
      "",
      "## FAIL",
      fail.length ? fail.map((r) => `- \`${r.op}\` ${r.dbname || r.name}: ${r.note}`).join("\n") : "- none",
      "",
      "## Empty search (DATA_OR_TOKEN)",
      empty.length ? empty.map((r) => `- ${r.dbname}: ${r.note}`).join("\n") : "- none",
      "",
      "## Unexpected detail on has_detail=false",
      unexpectedDetail.length ? unexpectedDetail.map((r) => `- ${r.dbname}`).join("\n") : "- none",
      "",
    ].join("\n");
    writeFileSync(join(dir, "SUMMARY.md"), md);
    console.log(`\nWrote ${dir}/SUMMARY.md`);
  }

  process.exit(fail.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  child.kill();
  process.exit(1);
});
