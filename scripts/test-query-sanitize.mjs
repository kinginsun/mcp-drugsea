#!/usr/bin/env node
/**
 * Hermetic test: sanitizeQuery aliases for sales_cn / sales_global.
 * Usage: node scripts/test-query-sanitize.mjs
 */
import { hasNarrowingFilters, sanitizeQuery } from "../dist/query.js";
import { suggestDbnames } from "../dist/suggest-db.js";

let failed = 0;
function check(desc, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? " OK " : "FAIL"}  ${desc}: ${JSON.stringify(got)}`);
  if (!ok) {
    console.log(`      expected: ${JSON.stringify(want)}`);
    failed++;
  }
}

const salesItem = sanitizeQuery("sales_cn", { item: "阿托伐他汀" });
check("sales_cn item→drug_name alias", salesItem.query_aliases, { item: "drug_name" });
check("sales_cn item becomes drug_name", salesItem.query, { drug_name: "阿托伐他汀" });
check("sales_cn item is not ignored", salesItem.query_ignored, []);

const salesProduct = sanitizeQuery("sales_cn", { product: "阿托伐他汀" });
check("sales_cn product→xd_drug_name", salesProduct.query_aliases, { product: "xd_drug_name" });
check("sales_cn product becomes xd_drug_name", salesProduct.query, { xd_drug_name: "阿托伐他汀" });

const salesYear = sanitizeQuery("sales_cn", { year: "2024" });
check("sales_cn year→years", salesYear.query_aliases, { year: "years" });
check("sales_cn year becomes years", salesYear.query, { years: "2024" });

const salesPanel = sanitizeQuery("sales_cn", { drug_name: "阿托伐他汀" });
check("sales_cn drug_name passthrough", salesPanel.query, { drug_name: "阿托伐他汀" });
check("sales_cn drug_name has no alias", salesPanel.query_aliases, {});

try {
  sanitizeQuery("sales_cn", { not_a_field: "阿托伐他汀" });
  console.log("FAIL  sales_cn unknown-only query should throw");
  failed++;
} catch (error) {
  const msg = String(error.message);
  const ok = msg.includes("not_a_field") && msg.includes("sales_cn");
  console.log(`${ok ? " OK " : "FAIL"}  sales_cn unknown-only throws: ${msg.slice(0, 80)}…`);
  if (!ok) failed++;
}

const productKeyword = sanitizeQuery("product_cn", { keyword: "阿托伐他汀", search_mode: 3 });
check("product_cn keyword→item alias", productKeyword.query_aliases, { keyword: "item" });
check("product_cn keyword becomes item", productKeyword.query, { item: "阿托伐他汀", search_mode: 3 });
check("product_cn keyword is not ignored", productKeyword.query_ignored, []);

const regQ = sanitizeQuery("reg_cn", { q: "阿托伐他汀" });
check("reg_cn q→item alias", regQ.query_aliases, { q: "item" });
check("reg_cn q becomes item", regQ.query, { item: "阿托伐他汀" });

const regItem = sanitizeQuery("reg_cn", { item: "奥希替尼" });
check("reg_cn item passthrough", regItem.query, { item: "奥希替尼" });
check("reg_cn item has no alias", regItem.query_aliases, {});

const regSlhOk = sanitizeQuery("reg_cn", { slh_types: "申请临床" });
check("reg_cn slh_types enum passthrough", regSlhOk.query, { slh_types: "申请临床" });

const regSlhDrug = sanitizeQuery("reg_cn", { slh_types: "奥希替尼" });
check("reg_cn slh_types drug→item", regSlhDrug.query, { item: "奥希替尼" });
check("reg_cn slh_types→item alias", regSlhDrug.query_aliases, { slh_types: "item" });

const globalItem = sanitizeQuery("sales_global", { item: "atorvastatin", year: 2019 });
check("sales_global item→drug_name", globalItem.query_aliases, { item: "drug_name", year: "years" });
check("sales_global rewritten query", globalItem.query, { drug_name: "atorvastatin", years: 2019 });

const yiboa = suggestDbnames("yiboa", ["yibao", "jiyao", "jicai", "product_cn"]);
check("suggest yiboa→yibao", yiboa[0], "yibao");
const hyphen = suggestDbnames("product-cn", ["product_cn", "product_us", "reg_cn"]);
check("suggest product-cn→product_cn", hyphen[0], "product_cn");
const short = suggestDbnames("cn", ["product_cn", "reg_cn", "yibao"]);
check("short needle cn does not substring-flood", short.includes("product_cn"), false);

check("narrowing: empty", hasNarrowingFilters({}), false);
check("narrowing: control-only", hasNarrowingFilters({ search_mode: 3, maxSize: 100 }), false);
check("narrowing: drug_name", hasNarrowingFilters({ drug_name: "氯雷他定" }), true);
check(
  "narrowing: exclude facet field",
  hasNarrowingFilters({ drug_name: "氯雷他定" }, ["drug_name"]),
  false
);
check(
  "narrowing: other filter remains",
  hasNarrowingFilters({ drug_name: "氯雷他定", province: "江苏" }, ["drug_name"]),
  true
);

console.log(failed === 0 ? "\nAll query-sanitize checks passed." : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
