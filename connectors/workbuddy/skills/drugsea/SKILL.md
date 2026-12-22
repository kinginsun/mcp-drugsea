---
name: drugsea
display_name: 药海 DrugSEA
description: >-
  药海/Yaohai：国内上市、国药准字、批准文号、注册审评、CDE受理、在研、医保、集采、临床试验。
  Route DrugSEA MCP tools (yaohai-search, product-cn-*, reg-cn-*, yaohai-facets).
  Triggers: 药海, 国药准字, 批准文号, CDE, 医保, 集采, 临床试验, DrugSEA, Yaohai.
  china_new_drugs and generic_cn are hidden — do not query them.
description_zh: 药海数据库查询路由：选库、字段键、facet、高基数护栏与常见坑。触发词：药海、国药准字、批准文号、CDE、医保、集采、临床试验。
description_en: DrugSEA/Yaohai routing for marketed vs pipeline search, field keys, facets, and export. Triggers include 药海, 国药准字, CDE, DrugSEA.
version: 0.16.1
author: kinginsun
---

# DrugSEA / 药海遨游 one-stop search

DrugSEA exposes pharmaceutical databases (MCP catalog is 61; `china_new_drugs` and
`generic_cn` are hidden and must not be queried). This skill is documentation only — it tells you which
database to hit, which field keys to use, and what value shape each field accepts.
There are no scripts to run.

Tools come from the **mcp-drugsea** server (`@kinginsun/mcp-drugsea`). On Cursor they appear under the `user-drugsea` namespace. On WorkBuddy they are the tools of the installed **mcp-drugsea** connector (same names: `yaohai-search`, `product-cn-facets`, …). The user supplies `YAOHAI_MCP_TOKEN` in the connector form; never ask them to paste the token into chat.

## Golden rule: you are the router

You (the LLM) do the routing yourself:

1. Read the user's question and decide **which database(s)** answer it.
2. Look up that database's **field keys** in the matching `reference/db-*.md` file.
3. **Prepare the keywords yourself** — normalize names, translate, expand synonyms,
   pick the right field key and value type.
4. Call the specific search tool (`product-cn-search`, `reg-cn-search`,
   `yaohai-global-search`, or `yaohai-search`).

If you are unsure which database to use, call `yaohai-catalog` (optionally with
`category` or `q`).

## Tool map

| MCP tool | Use for | Key args |
|---|---|---|
| `yaohai-catalog` | Discover a `dbname`; confirm category / keywords | `category?`, `q?` |
| `yaohai-global-search` | Cross-database hit counts (`global_search` / homepage `/search`) | `q` or `query.term`; `top` (default 15, 0=all); no Excel |
| `product-cn-search` | **Marketed** China drugs (批准文号 / 国药准字) | `query`, `limit` (≤100), `offset`, `view_type?`, `action=output` |
| `product-cn-fields` | Field keys for `product_cn` | none (`{}`) |
| `product-cn-facets` | Facet distributions for `product_cn` | `query?`, **`facets` (required)** — not `fields` |
| `product-cn-detail` | One `product_cn` record | `id` (encrypted preferred; 批准文号 fallback) |
| `reg-cn-search` | **Pipeline** / CDE registration & review | `query`, `limit` (≤100), `offset`, `view_type?`, `action=output` |
| `reg-cn-fields` | Field keys for `reg_cn` | none (`{}`) |
| `reg-cn-facets` | Facet distributions for `reg_cn` | `query?`, **`facets` (required)** — not `fields` |
| `reg-cn-detail` | One `reg_cn` record | `id` (encrypted preferred; 受理号 fallback) |
| `yaohai-search` | Any of the other 60 databases | **`dbname`**, `query`, `limit` (≤50), `offset`, `action=output` |
| `yaohai-facets` | Facet distributions for **56** databases (`/in` + dedicated-route 条件筛选) | `dbname`, **`fields?`** (not `facets`), `query?` |
| `yaohai-detail` | One record from any database | `dbname`, `id` |

### Check the server version before using `yaohai-facets`

`yaohai-facets` was added in **mcp-drugsea v0.4.0**. An older connected session does not
have it, and a running MCP server keeps its old tool list until it is reloaded.

**The only signal that matters is whether `yaohai-facets` is listed.** Check for it
directly. Do not infer the version from anything else — getting it wrong sends you to a
call that cannot succeed:

| Version | `yaohai-facets` | Facets for `/in` + dedicated-route DBs |
|---|---|---|
| ≤ 0.3.x | absent | unavailable |
| 0.4.0–0.9.x | **present** | `/in` dbs only (44) |
| ≥ 0.10.0 | **present** | 56 dbs / 200 terms (dedicated-route + static lists; `china_new_drugs` / `generic_cn` hidden; incl. high-card drug/company on zhaobiao/jicai) |

When `yaohai-facets` is missing: tell the user the MCP server needs a reload to pick up
v0.4.0, and fall back to `product-cn-facets` / `reg-cn-facets`, which cover `product_cn` /
`reg_cn`. Do not guess filter values to work around it, and do not report a facet
breakdown you could not actually fetch — say which dimension was unavailable (see
[result-presentation.md](reference/result-presentation.md#supported-false-is-not-an-error)).

## Facets: SPA 条件筛选 vs MCP bucket-fetch

Every list page has a「条件筛选」panel. **Source of truth is that page's
`ConditionSearchPanel.js`** — the `queryKey` on each **rendered** `ConditionExpandView`
(props defined but omitted from `return` are not SPA facets). `/in/*` databases share
`frontend/src/routes/more/DBS/components/commonSearch/ConditionSearchPanel.js`. 随心汇
`drugreg_cn` uses `is_condition: true` in
`frontend/src/routes/more/aggs/config/data.js`.

Those keys are valid `query` filters. `zhaobiao`, `cn_company`, `ct_cn`, `sales_cn` and
the other custom-route databases **do have facets**; they are listed in the matching
`db-*.md`.

MCP **bucket-fetch** (value/count distributions) is a narrower wrapper on top of that:

| Tool | Covers | Fields |
|---|---|---|
| `product-cn-facets` | `product_cn` only | 24 (19 multiple, 2 date, 3 range); `drug_name` / `manufacture` are high-cardinality |
| `reg-cn-facets` | `reg_cn` only | 24 (19 multiple, 2 date, 3 range); `drug_name` / `enterprise` are high-cardinality |
| `yaohai-facets` | **56** databases (`/in` + dedicated-route 条件筛选; `china_new_drugs` / `generic_cn` hidden) | 200, **`terms` only** (+ hardcoded SPA lists; high-card `drug_name`/`manufacture` on zhaobiao/jicai) |

`yaohai-facets` is dual-mode, and the mode depends only on whether `fields` is present:

```jsonc
// DISCOVERY — no `fields`. Lists all facet-capable databases and their fields.
{}
// DISCOVERY — one database's facetable fields, with filter_type and the URL prefix.
{"dbname": "yibao"}
// FETCH — `dbname` + `fields`. Returns value/count buckets.
{"dbname": "yibao", "fields": ["drug_type"], "query": {"province": "江西"}}
```

Rules that cost you a failed call if ignored:

- **`fields` requires `dbname`.** `{"fields": ["province"]}` errors. An empty array also errors.
- **Fetch without `query` is the full-database distribution.** `{"dbname": "yibao",
  "fields": ["drug_type"]}` is valid and expected, but it is **not** scoped to a
  previous search. To facet inside a result set, pass the same `query` you used
  in `yaohai-search`.
- **One HTTP request fires per field.** Ask for the 2–4 you need, never all of them.
- **Unknown field names throw**, unlike search. `{"dbname": "yibao", "fields": ["item"]}`
  returns `Unknown facet field(s) for yibao: item. Valid fields: province, drug_type,
  insurance_level, std_catalog_version.` Use discovery mode when unsure.
- **`product_cn` / `reg_cn` are not in the `yaohai-facets` catalog.** Passing them returns
  `supported: false` plus a hint naming the dedicated tool — not an error.
- **Each distribution has its own `success` flag.** A quota limit or a bad field can fail
  one while others succeed, so check every entry rather than assuming the call worked.
- **`drugsales` is the only database with an auto-injected query**: `groupid=205` is merged
  into every facet call and appears in `query_applied`. Your own `query` value overrides it.

`yaohai-facets` fetches buckets for those 56 catalogs. Dedicated-route dbnames
(`zhaobiao`, `ct_cn`, `product_us`, `sales_cn`, …) are included. `sales_cn` /
`sales_global` return hardcoded SPA lists (`count` is null). Date pickers
(器械备案 `filing_date`, …) are still not in the catalog. `product_cn` / `reg_cn`
keep their dedicated tools.

See [query-syntax.md](reference/query-syntax.md#spa-condition-filters-vs-yaohai-facets).

## First decision: marketed vs pipeline

This is the single most common routing mistake.

| Signal in the question | Database | Tool |
|---|---|---|
| 已上市, 批准文号, 国药准字, 上市药品, 医保, 集采, 一致性评价 | `product_cn` | `product-cn-search` |
| 在研, 受理号, 申报, 审评, CDE, IND, NDA 进度, 尚未上市 | `reg_cn` | `reg-cn-search` |
| Ambiguous, or "which databases mention this name?" | `global_search` | `yaohai-global-search` |

A drug can appear in both: `product_cn` holds approved marketing authorizations,
`reg_cn` holds every CDE submission (including ones that later became approved).
For "what's the competitive landscape of X", query **both** and say which came from where.

## Second decision: which of the MCP-visible databases

| If the question is about… | dbname | Reference file |
|---|---|---|
| Which DBs have hits for this name (then drill in) | `global_search` | [db-core.md](reference/db-core.md) |
| China marketed drugs | `product_cn` | [db-core.md](reference/db-core.md) |
| China CDE registration / review | `reg_cn` | [db-core.md](reference/db-core.md) |
| China clinical trials (CTR) | `ct_cn` | [db-core.md](reference/db-core.md) |
| Global clinical trials (ClinicalTrials.gov) | `ct_global` | [db-core.md](reference/db-core.md) |
| US FDA drugs / Orange Book / ANDA / NDA | `product_us` | [db-marketed.md](reference/db-marketed.md) |
| US NDC product listing | `fda_ndc` | [db-marketed.md](reference/db-marketed.md) |
| US DMF (drug master files) | `fda_dmf` | [db-marketed.md](reference/db-marketed.md) |
| EU / EMA medicines | `product_eu` | [db-marketed.md](reference/db-marketed.md) |
| EU mutual-recognition / decentralized procedure | `hma` | [db-marketed.md](reference/db-marketed.md) |
| UK EMC / SmPC | `uk_emc` | [db-marketed.md](reference/db-marketed.md) |
| Japan PMDA approved drugs | `product_jp` | [db-marketed.md](reference/db-marketed.md) |
| Japan DMF registrations | `japan_dmf` | [db-marketed.md](reference/db-marketed.md) |
| Canada DPD | `dpd` | [db-marketed.md](reference/db-marketed.md) |
| Taiwan FDA licences | `tw_fda` | [db-marketed.md](reference/db-marketed.md) |
| HK registered Chinese patent medicines | `cmchk_pcm` | [db-marketed.md](reference/db-marketed.md) |
| HK marketed drugs (Department of Health) | `hk_doh` | [db-marketed.md](reference/db-marketed.md) |
| Macau marketed drugs | `isaf_drugs` | [db-marketed.md](reference/db-marketed.md) |
| Macau TCM & natural drugs | `isaf_tcm` | [db-marketed.md](reference/db-marketed.md) |
| 【随心汇】注册审评聚合 | `drugreg_cn` | [db-registration.md](reference/db-registration.md) |
| 一致性评价品种 (first-pass) | `yzpj_products` | [db-registration.md](reference/db-registration.md) |
| 仿制药立项调研 (`generic_cn`, MCP hidden) | — do not query — | `yzpj_products` / `product_cn` (`is_passed_yizhi`) |
| 创新药研究报告 (`china_new_drugs`, MCP hidden) | — do not query — | `reg_cn` |
| 原辅包 (CDE YFB) 登记 | `cde_yfb_registration` | [db-registration.md](reference/db-registration.md) |
| 国产药品批准文号 (NMPA) | `nmpa_guochan` | [db-registration.md](reference/db-registration.md) |
| 进口药品注册证 (NMPA) | `nmpa_jinkou` | [db-registration.md](reference/db-registration.md) |
| 药品注册专利 / 专利期 | `nmpa_reg_patent` | [db-registration.md](reference/db-registration.md) |
| 补充申请备案 | `nmpa_buchongbeian` | [db-registration.md](reference/db-registration.md) |
| GMP 证书 | `nmpa_gmp` | [db-registration.md](reference/db-registration.md) |
| 中药保护品种 | `nmpa_tcm_protection` | [db-registration.md](reference/db-registration.md) |
| 中药配方颗粒备案 | `nmpa_tcm_granules` | [db-registration.md](reference/db-registration.md) |
| 医保目录 (NHSA) | `yibao` | [db-access-sales.md](reference/db-access-sales.md) |
| 医保编码 / 药品代码 | `nhsa_code` | [db-access-sales.md](reference/db-access-sales.md) |
| 基本药物目录 (基药) | `jiyao` | [db-access-sales.md](reference/db-access-sales.md) |
| 中药饮片医保 | `nhsa_herbs` | [db-access-sales.md](reference/db-access-sales.md) |
| 医疗机构制剂 | `nhsa_hospital_prepration` | [db-access-sales.md](reference/db-access-sales.md) |
| 国家集采中选结果 | `jicai` | [db-access-sales.md](reference/db-access-sales.md) |
| 国家与地方集采目录 / 品种 | `jicai_mulu` | [db-access-sales.md](reference/db-access-sales.md) |
| 招标中标 (挂网价) | `zhaobiao` | [db-access-sales.md](reference/db-access-sales.md) |
| 医院销售 | `sales_cn` | [db-access-sales.md](reference/db-access-sales.md) |
| 全球年报销售额 | `sales_global` | [db-access-sales.md](reference/db-access-sales.md) |
| 全球药品销售明细 | `drugsales` | [db-access-sales.md](reference/db-access-sales.md) |
| 生物制品批签发 (疫苗) | `bio_issue` | [db-access-sales.md](reference/db-access-sales.md) |
| 医疗器械注册证 (国产) | `medical_device` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 医疗器械备案 (国产 I 类) | `medical_device_beian` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 进口医疗器械注册证 | `medical_device_jinkou` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 进口医疗器械备案 | `medical_device_jinkou_beian` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 国产保健食品批文 | `nmpa_tsspxx_gc` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 进口保健食品批文 | `nmpa_tsspxx_jk` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 中国橙皮书 (目录集) | `cn_orange_book` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 参比制剂 | `cn_reference_drugs` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 参比制剂公示 | `cn_reference_drugs_publicity` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 政府网站药品目录 | `gov_drugs` | [db-policy-devices.md](reference/db-policy-devices.md) |
| 中国医药企业 / 生产许可证 | `cn_company` | [db-reference-news.md](reference/db-reference-news.md) |
| 药品说明书 | `shuomingshu` | [db-reference-news.md](reference/db-reference-news.md) |
| 药物靶点 | `targets` | [db-reference-news.md](reference/db-reference-news.md) |
| 中药材 / 中草药 | `herbs` | [db-reference-news.md](reference/db-reference-news.md) |
| 中药方剂 | `herb_formulas` | [db-reference-news.md](reference/db-reference-news.md) |
| 专利登记 (化学药) | `zldj` | [db-reference-news.md](reference/db-reference-news.md) |
| 专利声明 | `zlsm` | [db-reference-news.md](reference/db-reference-news.md) |
| 药闻 / 行业新闻 | `zb_news` | [db-reference-news.md](reference/db-reference-news.md) |
| 上市公司公告 | `se_notice` | [db-reference-news.md](reference/db-reference-news.md) |
| 药政法规 | `drug_law` | [db-reference-news.md](reference/db-reference-news.md) |

Categories and their database counts (from `yaohai-catalog`, MCP-visible): 上市情报 15, NMPA基础库 13,
行业参考 7, 市场情报 7, 市场准入 5, 注册情报 4, 药政参考 4, 药闻速递 3, 临床试验 2,
综合 1 — **61 visible**. `china_new_drugs` and `generic_cn` are hidden from MCP.

## How to prepare keywords (your job, not a tool's)

Before calling a search tool, do this normalization yourself:

1. **Pick the language the database expects.** Chinese databases (`product_cn`,
   `reg_cn`, `yibao`, `jiyao`, `jicai`, `zhaobiao`) match best on Chinese names. International
   databases (`product_us`, `fda_ndc`, `dpd`, `uk_emc`) match best on English INNs.
   `yaohai-global-search` takes one `term` (Chinese or English) and returns per-DB hit counts.
2. **Strip noise.** Remove dose forms, strengths and pack info from the keyword
   unless you deliberately search `specification` / `std_dosage_form`.
   `阿托伐他汀钙片 20mg` → `item: 阿托伐他汀` + `std_dosage_form: 片剂`.
3. **Use `item` for fuzzy intent, a specific key for precision.** Almost every
   database has an `item` key that searches several fields at once. Use it first;
   switch to `drug_name` / `enterprise` / `auth_num` when you need to narrow.
4. **Prefer facets over guessed values.** Never invent a facet value such as
   `register_type=化药3类`. Fetch it first — `product-cn-facets` / `reg-cn-facets` for
   those two databases, `yaohai-facets` for the other 56 — and copy the exact string.
5. **Use ATC letters for therapeutic areas.** Disease questions ("oncology drugs",
   "降糖药") map to an ATC first-level letter, not a keyword. See
   [atc-therapeutic-classes.md](reference/atc-therapeutic-classes.md).
6. **Split compound questions into separate calls.** "医保目录里有没有阿托伐他汀，
   集采中标了吗" = `yibao` search + `jicai` search, then combine in your answer.

## Query value formats

| Intent | Value shape | Example |
|---|---|---|
| Keyword / phrase | `string` | `{"item": "阿托伐他汀"}` |
| Single enumerated value | `string` | `{"drug_type": "化学药品"}` |
| Multiple enumerated values | `string[]` | `{"province": ["北京市", "上海市"]}` |
| Date range | `"YYYY-MM-DD to YYYY-MM-DD"` | `{"approve_date": "2023-01-01 to 2023-12-31"}` |
| Numeric range | `"min to max"` | `{"general_name_count": "10 to 50"}` |
| Numeric equality | `number` | `{"year": 2024}` |
| Boolean-ish flag | `1` / `0` | `{"only_active": 1}`, `{"rows_excluded": 1}` |

Full semantics — including how `search_mode` changes matching, and the silent-drop
behaviour for malformed ranges — are in [query-syntax.md](reference/query-syntax.md).

## Limits and pagination

| Tool | Default `limit` | Max `limit` |
|---|---|---|
| `product-cn-search`, `reg-cn-search` | 20 | 100 |
| `yaohai-search` | 10 | 50 |
| `yaohai-global-search` | 15 (`top`) | 100 (`top=0` = all hits) |

Use `offset` to page. The total match count comes back as `total` (the raw API
field is `tnum`). Never request more than you will actually show.

**1000-row window per query condition (client + server enforced):** `offset + limit`
is capped at 1000 for one set of filters — changing `offset` never unlocks more rows.
When you hit the edge, narrow the filters (date / province / ATC / enterprise) and
re-query; each new condition gets its own window.

**Excel export (`action=output`):** first search and read `total`. If `total` is
1–999, call the same search tool again with `action: "output"`. The backend counts
again, generates xlsx through the list API (`action=output`), uploads it to OSS, and
returns `download_url` (plus `oss_url`). It never streams a binary file. If
`total` is 0 or `≥ 1000`, narrow the query instead of exporting. Give the user the
OSS link; do not paste the spreadsheet. `yaohai-global-search` does **not** support
Excel. Export responses set `quota_pool: "export"` — `quota_remain` /
`quota_remain_route` after `action=output` are **导出专用配额** (daily / per-route
export caps), not the search-credits remainder from a normal query.

## Standard workflow

1. Route (tables above) → pick `dbname` + tool.
2. Open the matching `reference/db-*.md` file → confirm keyword keys, SPA 条件筛选
   keys, `filter_type`, `view_types`, `has_detail`. **Facetable** `✓` = MCP can fetch
   buckets; `SPA list` = hardcoded values (`count` null). For most dbs, discovery mode
   (`{"dbname": "<db>"}`) lists the `yaohai-facets` fields.
3. Prepare the query per "How to prepare keywords".
4. If the question implies a category filter you don't know the exact value of,
   call `product-cn-facets` / `reg-cn-facets` / `yaohai-facets` (see
   "Facets: SPA 条件筛选 vs MCP bucket-fetch").
5. Search. Read `total`.
6. If `total > 20`, do **not** dump the table — follow
   [result-presentation.md](reference/result-presentation.md). When the user wants
   the full set (导出 / Excel / 完整清单) and `total` is 1–999, call the same
   search tool again with `action: "output"` and give them `download_url`.
7. Drill down with the detail tool only when the user needs one record. Prefer the
   encrypted `id` from search items. A raw 批准文号 / 受理号 is accepted as a
   fallback and resolves the same record.
8. When the result carries a frontend link, include it so the user can verify.

## Gotchas

- **Do not query `china_new_drugs` or `generic_cn`.** They are hidden from MCP catalog, search, detail, and facets. 仿制药 → `yzpj_products` / `product_cn` (`is_passed_yizhi`). 创新药管线 → `reg_cn`.
- **`product_cn` defaults to `search_mode=3` (partial match); `reg_cn` defaults to
  `search_mode=1` (related).** Same keyword, different result sets. Set it explicitly
  when comparing across the two.
- **`reg_cn` defaults to `rows_excluded=1`** — 备案 (filing) submissions are dropped.
  Pass `rows_excluded=0` to include them.
- **`approve_date` is the latest re-registration date, not first launch.** For
  "when was X first approved" use `first_approve_date`.
- **`ATC_code` facets return only the first-level letter** (e.g. `C`), not full codes
  like `C10AA05`. Use [atc-therapeutic-classes.md](reference/atc-therapeutic-classes.md).
- **`global_search` is homepage `/search` hit counts**, not 全球药品. Only `term`.
  No facets, no detail, no Excel. After it, query the DBs with the largest `count`.
- **`product-cn-facets` / `reg-cn-facets` responses always report `filter_type: "multiple"`**
  even for their date and range fields, and date facet values come back as epoch
  milliseconds. There is no `type` key in the payload — `filter_type` is the only one.
  `yaohai-facets` cannot hit this: it exposes `terms` fields only, so no date or range
  field is ever fetchable through it. The `date` / `range` / `tree` `filter_type` in the
  reference tables is the *frontend* rendering hint and tells you which value grammar to
  send back when filtering — not what the facet response will say.
- **A date facet is not a timeline, and 1 January is not a day.** Date facets return one
  bucket per distinct day, count-sorted and capped at 100, so the default view is the 100
  *busiest* days. On `product_cn`, 29 of those are `YYYY-01-01` placeholders holding 86% of
  the reported rows, because older records store **year only** (`listing_date: "1996"`) and
  the backend materializes the year as 1 January. Never say "approved on 1996-01-01"; for a
  by-year breakdown, run one filtered search per year and read `total`. See
  [result-presentation.md](reference/result-presentation.md#year-only-dates-masquerade-as-1-january).
- **Never facet the same field you are filtering on.** The facet call strips that field
  from the query first, so you get the *unfiltered* distribution and a false sense of
  confirmation. Facet `ATC_code` to *discover* a molecule's class; use a plain search and
  read `total` to *confirm* a class filter worked.
- **`drugsales` requires VIP (`groupid=205`)** and is slow without filters — always
  pass `year` and a drug/company key.
- **15 databases have `has_detail: false`** — a detail call will fail or return nothing.
  Use the list fields instead. They are: `nmpa_tcm_protection`, `nmpa_buchongbeian`,
  `japan_dmf`, `product_jp`, `isaf_drugs`, `isaf_tcm`, `fda_dmf`, `cmchk_pcm`,
  `drugsales`, `sales_cn`, `sales_global`, `yzpj_products`,
  `herb_formulas`, `herbs`, `global_search`.
- **`yaohai-search` with `dbname=product_cn` or `dbname=reg_cn` is a mistake** when the
  dedicated tools apply — they add view types, facets and field discovery.
- **`reg-cn-search` `item` is the keyword box** (中英药名/企业/适应症/受理号). `slh_types`
  is 申报类型 only (`申请临床` / `补充申请` / `再注册` / …). Putting a drug name in
  `slh_types` used to look like a full-db dump; MCP now rewrites it to `item`
  (`query_aliases.slh_types→item`). Prefer `item` or `drug_name` for 药名.
- **Unknown field keys: fixed on MCP.** Aliases are rewritten (`query_aliases`), leftover
  unknown keys are listed in `query_ignored`, and a query whose **every** user filter
  key is unknown **errors** instead of returning the whole database. The web list APIs
  still silent-drop. If an old session still returns 243k rows for `bogus_field`,
  **reload the MCP server**.
- **Unknown `dbname` returns `did_you_mean`.** `yaohai-search` / detail / output fail with
  `Unknown database: <name>` plus near-match ids (typos, hyphen vs underscore).
  `yaohai-facets` returns `supported: false` with the same list. Retry a suggested id;
  do not retry the misspelled one. `product_cn` / `reg_cn` on `yaohai-facets` still
  point at `product-cn-facets` / `reg-cn-facets` instead of guessing a sibling DB.
- **`yaohai-global-search` `top` (default 15) truncates `hits[]`.** `hit_sources` is the
  pre-truncation count; `hits_truncated` is true when rows were dropped. Pass `top=0`
  for the full list. The bulky `categories` grouping is omitted — use `hits[].category`.
  Top-level `q` is the search term (`query.term`); do not send `query.q`.
- **`zb_news` / `se_notice` / `drug_law` `publish_date` 已支持 `"YYYY-MM-DD to YYYY-MM-DD"`。**
  Not facetable (`yaohai-facets` still throws if you put it in `fields`). Live: `zb_news`
  `2026-09-15 to 2026-09-15` → 1; `se_notice` `2026-09-01 to 2026-09-15` → 398;
  `drug_law` same range → 68. Ingestion can lag 1–2 days behind the source sites.
- **`zhaobiao` is Elasticsearch (`/es/zhaobiao/list`), not MySQL.** Keyword keys
  match the SPA panel: `item`, `category`, `drug_name`, `manufacture`, `auth_num`,
  `dosage_form`, `specification`, `quality_level`, `switch`, `bid_price`. Prefer
  `manufacture`; MCP aliases `company` → `manufacture`.
- **`sales_cn` keyword keys match the SPA panel:** `drug_name` (成分词),
  `xd_drug_name` (通用名), `company`, `xd_company`, `dosage_form`, `xd_dosage_form`,
  `specification`, `xd_specification`. MCP aliases `item` → `drug_name`,
  `product` → `xd_drug_name`, `year` → `years` (`query_aliases` in the response).
  Prefer the panel keys. 「精确查询」is `exact: 1`.
- **`ct_cn` keyword keys match the SPA panel:** `item`, `PI`, `PI_company`, `title`,
  `drug_name`, `study_sponsor`, `indication`, `register_num`. Prefer `study_sponsor`;
  MCP aliases `sponsor` → `study_sponsor`.
- **`ct_global` keyword keys match the SPA panel:** `item`, `title`, `interventions`
  (plural), `study_sponsor`, `identifier`. MCP aliases `intervention` / `sponsor`.
  Names are English-only.
- **`reg_cn` keyword keys match the SPA panel:** `item`, `drug_name`（中文药名）,
  `enterprise`, `slh`, `indication`. `general_name` is not a keyword box. Default
  `rows_excluded=1`（排除备案）and `search_mode=1`（相关搜索）.
- **`cn_company` keyword keys match the SPA panel:** `manufacture`（不是 `company`）,
  `legal_representative`, `CreditCode`（大小写敏感）, `classification`, `serial_num`,
  `production_range`. `province` is a facet, not a keyword box.
- **`shuomingshu` keyword keys match the SPA panel:** `drug_name`, `manufacture`
  （不是 `company`）, `indication`, `brand_name`, `auth_num`.
- **`product_cn` keyword keys match the SPA panel:** `item`, `drug_name`（中文药名）,
  `manufacture`, `license_holder`, `specification`（原始规格）, `std_specification`,
  `auth_num`, `brand_name`, `indication`. `general_name_cn` is not a keyword box.
  「仅有效文号」is `only_active=1`; default `search_mode=3`. `in_sfda=0` on eslist
  returns invalid approvals. ATC letters include **Z=中药（非 WHO）** and **W=原料药**.
- **Malformed ranges do the opposite: they hard-error with HTTP 400.**
  `"20-50"` → `number_format_exception`; `"2024/01/01-2024-12-31"` → `parse_exception`.
  Only `"A to B"` is accepted. A 400 means your syntax was wrong, not that the filter
  matched nothing.
- **`gj_passed_yizhi` is a virtual OR filter** on `product_cn`: it matches
  `is_passed_yizhi=1 OR is_orange_book=1`. It does not exist as a stored field.
- **`detail_url` containing `/api/disabled` is not usable** — ignore it and call the
  detail tool with the item's `id` (encrypted preferred; 批准文号 / 受理号 as fallback).
  `yaohai-search` returns working `detail_url` values. `yaohai-global-search` returns
  `hits[].frontend_url` (SPA pages), not record details.
- **Attachments (附件) in `yaohai-detail`** — the `attachments` field is a
  semicolon-separated string. Each attachment has these segments (in order):
  `file_hash; file_id; filename; original_source_url; file_extension; dp2_attachments_path`.
  When `dp2_attachments_path` is present, **prefer it** and download via DrugSEA's
  QingCloud OSS proxy:
  `https://db.drugsea.cn/api/oss/{dp2_attachments_path}`
  Example: `https://db.drugsea.cn/api/oss/dp2_attachments/78544f94d967d68cb4d9a14b9f6378bb`
  Do not use `original_source_url` unless the OSS path is empty — source URLs may
  expire or require authentication. Use this for PDF/XLS/XLSX attachments from news
  databases like `zb_news`, `se_notice`, `drug_law`, etc.
- **`ATC_code` in returned rows is a Chinese class name** (e.g. `心血管系统`), but the
  **filter value is a single letter** (e.g. `C`). Do not copy row values into filters.
- **Result item shape differs between tools.** `product-cn-search` and `reg-cn-search`
  return each row **flattened** (`items[0].drug_name`). `yaohai-search` returns each row
  **nested** (`items[0].fields.drug_name`, with `items[0].detail_url` as a sibling).
  `yaohai-global-search` is **not** a row list: read `hits[]` (`title`, `count`,
  `frontend_url`). Check the shape before you read fields.
- **Every response includes `field_labels`** — a key → Chinese label map for the
  columns it returned. Use it to label your output instead of guessing.

## Reference files

| File | Contents |
|---|---|
| [reference/query-syntax.md](reference/query-syntax.md) | Value type → ES clause, `search_mode` per DB, date/range grammar, caps, MCP ignored-keys |
| [reference/atc-therapeutic-classes.md](reference/atc-therapeutic-classes.md) | ATC first-level letters ↔ therapeutic areas, disease → letter mapping |
| [reference/db-core.md](reference/db-core.md) | `global_search`, `product_cn`, `reg_cn`, `ct_cn`, `ct_global` — full field/facet detail |
| [reference/db-marketed.md](reference/db-marketed.md) | 上市情报 international (US/EU/UK/JP/CA/TW/HK/Macau) — 14 DBs |
| [reference/db-registration.md](reference/db-registration.md) | 注册情报 + NMPA approval records — 12 DBs |
| [reference/db-access-sales.md](reference/db-access-sales.md) | 市场准入 + 市场情报 + 其他 — 12 DBs |
| [reference/db-policy-devices.md](reference/db-policy-devices.md) | Devices, health food, 药政参考 — 10 DBs |
| [reference/db-reference-news.md](reference/db-reference-news.md) | 行业参考 + 药闻速递 — 10 DBs |
| [reference/examples.md](reference/examples.md) | ~15 end-to-end question → exact tool call cookbook |
| [reference/result-presentation.md](reference/result-presentation.md) | `total > 20` summarizing rules and output templates |
