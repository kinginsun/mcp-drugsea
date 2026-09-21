# mcp-drugsea 全库测试计划

> 版本锚点：`@kinginsun/mcp-drugsea` **0.14.6**（以 `package.json` 为准）。
> 范围：MCP 可见 **61** 库 + 隐藏库负例 **2**（`china_new_drugs` / `generic_cn`）。
> 工具面：13 个 MCP 工具。数据源：`yaohai-catalog` 实况、`src/dbs-facets.ts`、`src/query.ts`、`scripts/test-*.mjs`。

本文是**可执行**计划，不是实现说明。目标是证明：每个可见库都能按正确工具被搜到、筛到、点开（若支持），并且隐藏库、错误输入、窗口上限、配额与 Excel 路径不会悄悄漏数据或污染 stdout。

---

## 1. 目标

1. **目录完整**：`yaohai-catalog` 恰好 61 条；分类计数与技能文档一致；隐藏库不出现。
2. **每库可检索**：每个可见 `dbname` 用正确工具、正确关键词键、`limit=1` 能返回 `total ≥ 0` 且结构合法。`total = 0` 只允许出现在「故意用错语言/错字段」的对照用例上。
3. **Facets 对齐**：`yaohai-facets` 发现模式列出 56 库；`product_cn` / `reg_cn` 走专用工具；器械备案等无 terms 的库明确 `supported: false` 或根本不在目录里。
4. **Detail 对齐**：`has_detail: true` 的库能用搜索返回的加密 `id` 打开详情；`has_detail: false` 的库 detail 失败或空，且测试**预期失败**而不是当缺陷。
5. **契约不变**：未知字段不会扫全库；别名会改写并回显；`offset+limit ≤ 1000`；Excel 只在 `total ∈ [1, 999]` 时给 OSS 链接；stdio 上每一行都是合法 JSON-RPC。
6. **配额可观测**：搜索/facets/detail 响应带 `quota_cost` / `quota_remain`；VIP 库（`drugsales`）无权限时失败原因可读。

非目标：不对上游 Yaohai 数据正确性做金标比对；不爬全库；不把 Excel 二进制拉进会话。

---

## 2. 分层与工具路由

| 层 | 手段 | 是否打上游 | 覆盖 |
|---|---|---|---|
| L0 密封 | `node scripts/test-*.mjs` 中不联网的那些 | 否 | 查询消毒、1000 窗、配额字段、npm 更新检查 |
| L1 MCP 冒烟 | stdio JSON-RPC → `dist/index.js` | 是 | 13 工具各至少一次 |
| L2 全库矩阵 | 同上，按 61 库循环 | 是 | search / facets / detail |
| L3 契约深挖 | 语法、别名、view_type、日期/区间、Excel、附件 | 是（抽样） | 高风险库 |
| L4 鉴权 | `scripts/test-token-profiles.mjs` | 是 | 全权限 vs 无销售权限 |

**路由硬规则（测错工具算失败）：**

| 库 | 搜索 | Facets | 详情 |
|---|---|---|---|
| `product_cn` | `product-cn-search` | `product-cn-facets` | `product-cn-detail` |
| `reg_cn` | `reg-cn-search` | `reg-cn-facets` | `reg-cn-detail` |
| `global_search` | `yaohai-global-search`（仅 `term`） | 无 | 无 |
| 其余 58 库 | `yaohai-search` | `yaohai-facets`（56 库有 catalog） | `yaohai-detail`（若 `has_detail`） |

`yaohai-search` 带 `dbname=product_cn|reg_cn` **不当作主路径**；L3 可加一条「仍能工作但应提示走专用工具」的观察项。

禁止：`yaohai-smart-search`（已删除）。会话里若还能看到它，判定 MCP 进程未热加载，**整轮作废**。

---

## 3. 前置条件

```bash
node -v          # >= 18
npm run build
test -n "$YAOHAI_MCP_TOKEN" || echo "缺 token"
# 推荐用 .env；若 shell 里导出了旧 token，会覆盖 .env —— 现有脚本会警告
unset YAOHAI_MCP_TOKEN   # 仅当刚轮换过凭证时
```

- Token 格式：`ysk_` + 32 hex。
- 全库矩阵需要**能打销售库**的 token；无销售权限时 `drugsales` / `sales_cn` / `sales_global` 单独记为「鉴权预期失败」，不要把整轮判红。
- 更新检查会污染计时：全库跑时设 `YAOHAI_MCP_UPDATE_CHECK=0`（现有脚本已做）。
- 配额：粗算 L2 约 **61 search + 56 facet-discovery/fetch + ~46 detail ≈ 160+ HTTP**。一次 facets `fields` 数组是「一场调用、N 次上游 GET」。全库矩阵里每库 **只拉 1 个 facet 字段**。Excel 只跑 1～2 次。
- 输出目录建议：`test-reports/YYYY-MM-DD/`（可 gitignore）。本计划本身不创建脚本。

---

## 4. 现有脚本 vs 缺口

| 脚本 | 现状 | 缺口 |
|---|---|---|
| `scripts/test-all-tools.mjs` | 13 工具冒烟；search 只打 `yibao` / `product_cn` / `reg_cn` | 其余 58 库未搜 |
| `scripts/test-facets.mjs` | discovery 计数、隐藏库、若干专用路由、static、defaultQuery、错误路径 | 未遍历 56 库每个 fields 的 live fetch |
| `scripts/test-query-sanitize.mjs` | 仅 `sales_cn` / `sales_global` 别名 | 其余 `QUERY_ALIASES`（`product_cn`、`reg_cn`、`ct_*`、`zhaobiao`、`shuomingshu`、`cn_company`、`product_eu`、`global_search`） |
| `scripts/test-retrieval-window.mjs` | 密封 1000 窗 | 无 live「offset=1000 被拒」 |
| `scripts/test-quota-fields.mjs` | 密封拼装 | 无 live 递减断言 |
| `scripts/test-update-check.mjs` | 假 registry，stdout 纯净 | 与本计划正交，发布前仍要跑 |
| `scripts/test-token-profiles.mjs` | 两 token 打 `drugsales`/`yibao` | 未覆盖 `sales_cn` / `sales_global` |

**结论：** L0 基本有了；L1 有了但库覆盖 ≈ 3/61；L2/L3 是本计划要补的主体。

---

## 5. 通用验收标准

对**每一次**成功的 search 响应：

- JSON 可解析；`isError` 为 false。
- 有 `dbname`（或专用工具隐含 db）、`total`（数字）、`items`（数组）、`field_labels`（对象）。
- `items.length ≤ limit`。
- `yaohai-search` 行是嵌套：`items[0].fields.*`，`detail_url` 与 `id` 在行根上。
- `product-cn-search` / `reg-cn-search` 行是扁平：`items[0].drug_name`。
- 若返回 `query_aliases` / `query_ignored` / `warnings`，与本次入参一致。
- 含 `quota_cost`、`quota_remain`（若账号有配额）。

对 facets：

- discovery（无 `fields`）：`facet_capable_databases === 56`，且不含 `product_cn`、`reg_cn`、`china_new_drugs`、`generic_cn`。
- fetch：每个请求字段都有 `distributions[field].success`；**不要假设整包成功**。
- `sales_cn` / `sales_global`：`source === "static"`，`count === null`。
- `drugsales`：`query_applied.groupid === "205"`（调用方未覆盖时）。
- `yaohai-facets` 打 `product_cn`/`reg_cn` → `supported: false` + hint 指向专用工具。

对 detail：

- `has_detail: true`：详情对象非空；优先用搜索里的加密 `id`；抽 1 库验证「批准文号 / 受理号 fallback」与加密 id 指向同一条。
- `has_detail: false`：调用 detail **预期** `isError` 或空详情；记 `EXPECTED_NO_DETAIL`，不算缺陷。
- `detail_url` 含 `/api/disabled` 时，仍必须能用 `id` 打开（专用工具尤其如此）。
- 新闻类详情若有 `attachments`：分号六段；有 `dp2_attachments_path` 时 HEAD `https://db.drugsea.cn/api/oss/{path}` 应 200（抽样 `zb_news` 即可）。

对失败：

- 未知字段且**全部**用户键无效 → 硬错误，**禁止**返回全库 `total`（例如 `product_cn` 约 24 万）。
- 畸形区间 `"20-50"` / `"2024/01/01-2024-12-31"` → HTTP 400 类错误，不是 0 命中。
- 隐藏库 → 明确 `hidden from MCP`，不打上游。

---

## 6. 分阶段执行

### P0 — 密封回归（每次提交 / 发布前）

```bash
node scripts/test-query-sanitize.mjs
node scripts/test-retrieval-window.mjs
node scripts/test-quota-fields.mjs
node scripts/test-update-check.mjs
```

**扩展（计划落地时应补进 sanitize 脚本，当前未实现）：**

| dbname | 入参 | 期望 |
|---|---|---|
| `product_cn` | `{ company: "辉瑞" }` | alias → `manufacture` |
| `reg_cn` | `{ manufacture: "恒瑞" }` | alias → `enterprise` |
| `ct_cn` | `{ sponsor: "恒瑞" }` | → `study_sponsor` |
| `ct_global` | `{ intervention: "atorvastatin", sponsor: "Pfizer" }` | → `interventions`, `study_sponsor` |
| `zhaobiao` | `{ company: "齐鲁" }` | → `manufacture` |
| `shuomingshu` | `{ company: "辉瑞" }` | → `manufacture` |
| `cn_company` | `{ company: "齐鲁" }` | → `manufacture` |
| `product_eu` | `{ substance: "atorvastatin" }` | → `active_substance` |
| `global_search` | `{ item: "达格列净" }` | → `term` |
| `sales_cn` | `{ not_a_field: "x" }` | throw（已有） |
| `yibao` | `{ bogus: "x" }` | 无硬编码 whitelist 时可能不抛 —— 记录实际行为，**不要**假设与 `sales_cn` 相同 |

### P1 — 13 工具冒烟

```bash
YAOHAI_MCP_UPDATE_CHECK=0 node scripts/test-all-tools.mjs
```

额外断言（现有脚本未写死，执行时人工/新脚本要查）：

1. `tools/list` **恰好 13** 个名字：
   `yaohai-catalog`, `yaohai-search`, `yaohai-detail`, `yaohai-facets`, `yaohai-global-search`,
   `product-cn-fields`, `product-cn-search`, `product-cn-facets`, `product-cn-detail`,
   `reg-cn-fields`, `reg-cn-search`, `reg-cn-facets`, `reg-cn-detail`。
2. `yaohai-catalog` 无 `q`：`total === 61`；`databases[].id` 集合等于 §7 表；不含隐藏库。
3. `yaohai-catalog` `category=市场准入` → 5 条；`上市情报` → 15；`NMPA基础库` → 13；`临床试验` → 2；`综合` → 1（`global_search`）。
4. `product-cn-fields` / `reg-cn-fields` 含关键词键 + 22 个 facet 键（含 date/range）。
5. `yaohai-global-search` `{ q: "达格列净" }`：`hits[]` 有 `title`/`count`/`frontend_url`，**没有** `items` 行列表。

### P2 — 61 库搜索冒烟（本计划核心）

对每个可见 `dbname`：

1. 用 §7 的 **探针 A**（正向，期望 `total > 0`）。
2. `limit: 1`（`yaohai-search` max 50；专用工具 max 100 —— 冒烟一律 1）。
3. 记录：`total`、首行主键/药名、`field_labels` 键数、耗时、`quota_remain`。
4. `total === 0`：**先换探针 B**，仍为 0 再标 `DATA_OR_TOKEN`（可能是 VIP/空库/语言错），不要立刻当代码 bug。
5. 超时（现有 harness 120s）记 `TIMEOUT`，重试 1 次后再失败。

`global_search` 不走 `yaohai-search`，走 `yaohai-global-search`。
`product_cn` / `reg_cn` 不走 `yaohai-search`。

### P3 — Facets

1. `yaohai-facets {}`：56 库 / 字段总数与 `Object.keys(DBS_FACET_CATALOG)` 及各 `fields` 计数一致（当前生成器口径：**56 库、196 terms**；以构建产物为准，不要手改数字）。
2. 对 56 库各做：
   - discovery：`{ dbname }` → `facet_count` 与 catalog 一致，`facet_prefix` 非空（`sales_*` 的 prefix 允许空）。
   - fetch：`{ dbname, fields: [<该库第一个 terms 字段>] }` → `success === true` 且 `items.length ≥ 1`（static 库 count 为 null 也算过）。
3. 专用：
   - `product-cn-facets`：`facets: ["ATC_code","drug_type"]`，query `{ drug_name: "阿司匹林" }`。
   - 再测 **date**（`first_approve_date`）与 **range**（`general_name_count`）：响应里 `filter_type` 可能仍是 `"multiple"`，date bucket 值是 epoch ms —— **这是已知契约，不是 bug**。禁止把 `1996-01-01` 解读成真实日期。
   - `reg-cn-facets`：`["rd_status","drug_type"]` + `{ drug_name: "司美格鲁肽" }`。
4. 负例：`fields` 无 `dbname`、空数组、未知字段、未知 db、`product_cn` 走 `yaohai-facets`（`test-facets.mjs` 已覆盖，发布前必跑）。
5. **禁止**：同一请求里既 filter 某字段又 facet 该字段，并拿 bucket 去「验证」过滤生效（服务端会先剥掉该字段）。过滤是否生效用 search 的 `total` 对比。

无 `yaohai-facets` catalog 的可见库（P3 明确跳过 fetch，记 `NO_YAOHAI_FACETS`）：

- `product_cn`, `reg_cn`（专用工具）
- `global_search`
- `medical_device_beian`, `medical_device_jinkou_beian`（备案日期选择器，terms 未进 catalog）

### P4 — Detail

对 catalog `has_detail: true` 的库（46 个，含 `product_cn`/`reg_cn`）：

1. 用 P2 首条的加密 `id` 调对应 detail 工具。
2. 详情必须能读出与列表一致的药名/证件号（允许字段名不同，用 `field_labels`）。
3. Fallback 抽样（各 1 条即可）：
   - `product-cn-detail`：加密 id vs 批准文号（`auth_num`）。
   - `reg-cn-detail`：加密 id vs 受理号（`slh`）。

`has_detail: false`（15 个）各打 **一次** detail，断言失败/空，防止将来误开：

`nmpa_tcm_protection`, `nmpa_buchongbeian`, `japan_dmf`, `product_jp`, `isaf_drugs`, `isaf_tcm`, `fda_dmf`, `cmchk_pcm`, `drugsales`, `sales_cn`, `sales_global`, `yzpj_products`, `herb_formulas`, `herbs`, `global_search`。

### P5 — 契约深挖（抽样，高风险）

| ID | 用例 | 期望 |
|---|---|---|
| C1 | `product_cn` 默认 `search_mode` | 不传时行为等同 `3`（部分匹配）；显式 `1`/`2`/`3` 的 `total` 可不同 |
| C2 | `reg_cn` 默认 `rows_excluded=1` | 同一药名 `0` 的 total ≥ `1` 的 total |
| C3 | `product_cn` `only_active=1` | total 小于未传（或相等但不会更大） |
| C4 | `product_cn` `gj_passed_yizhi=1` | 虚拟 OR，结果应能看到过评或橙皮书标记 |
| C5 | `product_cn` view_type | `eslist` / `list_by_drug_name` / `list_by_manufacture` 都能 200 |
| C6 | `reg_cn` view_type | `eslist` / `list_by_drug_name` / `list_by_enterprise` |
| C7 | ATC | 过滤值用字母 `C`；行内 `ATC_code` 可能是「心血管系统」——不能把行值塞回过滤 |
| C8 | 日期语法 | `zb_news` `publish_date: "2026-09-15 to 2026-09-15"` total ≥ 0；畸形日期 400 |
| C9 | 多值 | `yibao` `province: ["北京市","上海市"]` total > 单省 |
| C10 | 窗口 | live `offset=1000` 被拒；`offset=980, limit=50` 收缩为 20 |
| C11 | Excel | 先 search，选 `1 ≤ total ≤ 999` 的窄查询（如 `yibao` + 药名 + 省），`action=output` 得 `download_url`；`global_search` 不支持 |
| C12 | `yaohai-search` limit | 默认 10、请求 50 成功、请求 51 被夹到 50 |
| C13 | 专用 search limit | 默认 20、max 100 |
| C14 | `ct_global` 中文药名 | `item: "阿托伐他汀"` 可能 0；`interventions: "atorvastatin"` > 0 |
| C15 | `product_eu` 中文 | `active_substance: "阿托伐他汀"` → 0；英文 INN > 0 |
| C16 | `cn_company` | 关键词键是 `manufacture` 不是 `company`（后者应被 alias）；`CreditCode` 大小写敏感 |
| C17 | `zhaobiao` | ES `/es/zhaobiao/list`；`company`→`manufacture` |
| C18 | `sales_cn` | 面板键 `drug_name`/`xd_drug_name`；`exact=1`；`year`→`years` |
| C19 | `drugsales` | 无 `year`+药名时允许慢/超时；有 `year`+`drug_name` 应成功；facet 自动 `groupid=205` |
| C20 | 附件 | `zb_news` 或 `se_notice` 详情 `attachments` 六段 + OSS |
| C21 | 隐藏库 | catalog / search / detail / facets 四条路径均拒绝 |
| C22 | `in_sfda=0` | `product_cn` eslist 能搜到无效文号（与 `only_active` 对照） |

Excel **白名单**（避免大导出打爆配额）：`yibao` 阿司匹林、`jiyao` 阿托伐、`yzpj_products` 某品种。禁止对无过滤的 `product_cn` 导出。

### P6 — 鉴权与配额

```bash
node scripts/test-token-profiles.mjs
```

补测：`limited` token 打 `sales_cn`、`sales_global`、`drugsales` 应失败且信息可读；`yibao` 仍成功。
全权限 token：连续 3 次 `yaohai-search` `yibao`，`quota_remain` 单调不增。

---

## 7. 逐库矩阵

图例：

- **工具**：S = search，F = facets，D = detail。
- **Facets**：`yaohai` = `yaohai-facets`；`product-cn` / `reg-cn` = 专用；`—` = 无 MCP bucket。
- **探针 A** 期望 `total > 0`。语言列：CN = 中文名更准，EN = 英文 INN 更准。
- **Facet 探针**：该库 catalog 里的第一个（或最稳）terms 字段，P3 只拉这一个。

### 7.1 综合（1）

| dbname | 标题 | S / F / D | 语言 | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|---|
| `global_search` | 全局搜索 | `yaohai-global-search` / — / false | 均可 | `q: "达格列净"` | — | 命中条数不是行；无 Excel。P2 之后应对 `hits` 里 count 最大的库再 search，核对数量级（允许 ingest 延迟，不要求相等） |

### 7.2 上市情报（15）

| dbname | 标题 | S / F / D | 语言 | 探针 A | 探针 B | Facet 探针 | 备注 |
|---|---|---|---|---|---|---|---|
| `product_cn` | 国内上市药品 | product-cn-* / true | CN | `{ drug_name: "阿司匹林" }` | `{ item: "阿托伐他汀" }` | `ATC_code`（专用） | 默认 `search_mode=3`；`only_active`；view_type 三条；禁止 yaohai-facets |
| `product_us` | 美国上市(橙皮书) | yaohai / yaohai / true | EN | `{ drug_name: "atorvastatin" }` | `{ appl_no: "NDA020702" }` 若已知 | `ApplyType` | custom `/fda_drugs/eslist` |
| `fda_ndc` | 美国 NDC | yaohai / yaohai / true | EN | `{ NONPROPRIETARYNAME: "atorvastatin" }` | `{ PROPRIETARYNAME: "Lipitor" }` | `PRODUCTTYPENAME` | 键名全大写 |
| `fda_dmf` | 美国 DMF | yaohai / yaohai / **false** | EN | `{ item: "atorvastatin" }` | `{ holder: "Pfizer" }` | `type` | 无详情 |
| `product_eu` | 欧盟 EMA | yaohai / yaohai / true | EN | `{ active_substance: "atorvastatin" }` | `{ drug_name: "Lipitor" }` | `drug_type` | 中文 0 命中是预期；`substance` alias |
| `hma` | 欧盟 HMA | yaohai / yaohai / true | EN | `{ item: "atorvastatin" }` | `{ product_name: "Atorvastatin" }` | `Ph_form` | |
| `uk_emc` | 英国 EMC | yaohai / yaohai / true | EN | `{ item: "atorvastatin" }` | `{ active_components: "atorvastatin" }` | `legal_category` | |
| `product_jp` | 日本 PMDA | yaohai / yaohai / **false** | 日/EN | `{ drug_name: "atorvastatin" }` | `{ company: "Pfizer" }` | `drug_type` | 无详情；view_type 有 `list_by_company` |
| `japan_dmf` | 日本 DMF | yaohai / yaohai / **false** | EN/JP | `{ item: "atorvastatin" }` | `{ dmf_code: }` 若有 | `registration_type_cn` | 无详情 |
| `dpd` | 加拿大 DPD | yaohai / yaohai / true | EN | `{ item: "atorvastatin" }` | `{ DIN: }` 若有 | `current_status` | |
| `tw_fda` | 台湾 FDA | yaohai / yaohai / true | CN/EN | `{ item: "阿托伐他汀" }` | `{ drug_name_en: "atorvastatin" }` | `mixture` | |
| `hk_doh` | 香港西药 | yaohai / yaohai / true | EN/CN | `{ item: "atorvastatin" }` | `{ product_name: "Lipitor" }` | `legal_classification` | |
| `cmchk_pcm` | 香港中成药 | yaohai / yaohai / **false** | CN | `{ item: "安宫牛黄" }` | `{ product_name_cn: "感冒" }` | `dosage_form_cn` | 无详情 |
| `isaf_drugs` | 澳门西药 | yaohai / yaohai / **false** | EN | `{ item: "atorvastatin" }` | `{ product_name: "paracetamol" }` | `dosage_form` | 无详情；前缀 isaf 不是国际安全库 |
| `isaf_tcm` | 澳门中成药 | yaohai / yaohai / **false** | CN | `{ item: "牛黄" }` | `{ product_name: "感冒" }` | `dosage_form` | 无详情 |

### 7.3 注册情报（4，不含隐藏）

| dbname | 标题 | S / F / D | 语言 | 探针 A | 探针 B | Facet 探针 | 备注 |
|---|---|---|---|---|---|---|---|
| `reg_cn` | 药品注册审评 | reg-cn-* / true | CN | `{ drug_name: "司美格鲁肽" }` | `{ item: "达格列净" }` | `rd_status`（专用） | 默认 `rows_excluded=1`、`search_mode=1`；`slh` 精确 |
| `drugreg_cn` | 随心汇 | yaohai / yaohai / true | CN | `{ drug_name: "司美格鲁肽" }` | `{ slh: }` 从 reg_cn 抄 | `drug_type` | **aggs** 路由 `/drugreg_cn/aggs/filter` |
| `yzpj_products` | 一致性评价产品 | yaohai / yaohai / **false** | CN | `{ drug_name: "阿托伐他汀" }` | `{ first_pass_enterprise: "齐鲁" }` | `latest_status` | prefix `/b/yzpj_products/list`（非 eslist） |
| `cde_yfb_registration` | 原辅包登记 | yaohai / yaohai / true | CN | `{ product_name: "乳糖" }` | `{ company: "默克" }` | `yfb_type` | |

隐藏（**只做负例，禁止正向查询**）：

| dbname | 期望 |
|---|---|
| `china_new_drugs` | catalog 不出现；search/detail/facets → hidden |
| `generic_cn` | 同上；正向替代库是 `yzpj_products` / `product_cn.is_passed_yizhi` |

### 7.4 临床试验（2）

| dbname | 标题 | S / F / D | 语言 | 探针 A | 探针 B | Facet 探针 | 备注 |
|---|---|---|---|---|---|---|---|
| `ct_cn` | 国内临床 | yaohai / yaohai / true | CN | `{ indication: "糖尿病" }` | `{ drug_name: "司美格鲁肽" }` | `study_phase` | `sponsor`→`study_sponsor`；view `list_by_drug_name` |
| `ct_global` | 全球临床 | yaohai / yaohai / true | EN | `{ interventions: "semaglutide" }` | `{ identifier: "NCT" }` 前缀检索视后端 | `study_phase` | `intervention` 单数要 alias；view `list_by_intervention` |

### 7.5 NMPA 基础库（13）

| dbname | 标题 | S / F / D | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|
| `nmpa_guochan` | 国产药品 | yaohai / yaohai / true | `{ drug_name: "阿司匹林" }` | `drug_type` | `in_sfda` |
| `nmpa_jinkou` | 进口药品 | yaohai / yaohai / true | `{ item: "阿托伐他汀" }` | `drug_type` | 厂商键 `manufacture_cn` |
| `nmpa_gmp` | GMP 认证 | yaohai / yaohai / true | `{ company: "齐鲁" }` | `std_gmp_status` | **无 `item` 键**，用 `company` |
| `nmpa_reg_patent` | 注册专利 | yaohai / yaohai / true | `{ item: "阿托伐他汀" }` | `patent_type` | |
| `nmpa_buchongbeian` | 补充申请备案 | yaohai / yaohai / **false** | `{ item: "阿司匹林" }` | `drug_type` | 无详情 |
| `nmpa_tcm_protection` | 中药保护品种 | yaohai / yaohai / **false** | `{ item: "片仔癀" }` | `protect_period` | 无详情 |
| `nmpa_tcm_granules` | 配方颗粒备案 | yaohai / yaohai / true | `{ item: "黄芪" }` | `filing_status` | |
| `nmpa_tsspxx_gc` | 国产保健食品 | yaohai / yaohai / true | `{ product_name: "维生素" }` | `in_sfda` | |
| `nmpa_tsspxx_jk` | 进口保健食品 | yaohai / yaohai / true | `{ product_name: "维生素" }` | `in_sfda` | |
| `medical_device` | 国产器械注册 | yaohai / yaohai / true | `{ product_name: "注射器" }` | `std_product_type` | |
| `medical_device_beian` | 国产器械备案 | yaohai / **—** / true | `{ product_name: "口罩" }` | — | 日期筛选 `filing_date` 可在 L3 用 `"YYYY-MM-DD to YYYY-MM-DD"`，不要放进 facets `fields` |
| `medical_device_jinkou` | 进口器械注册 | yaohai / yaohai / true | `{ product_name: "支架" }` | `std_product_type` | |
| `medical_device_jinkou_beian` | 进口器械备案 | yaohai / **—** / true | `{ product_name: "敷料" }` | — | 同备案，无 terms catalog |

### 7.6 市场准入（5）

| dbname | 标题 | S / F / D | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|
| `yibao` | 医保目录 | yaohai / yaohai / true | `{ item: "阿司匹林" }` | `drug_type` | 过滤对照：`province: "江西"` |
| `nhsa_code` | 医保编码 | yaohai / yaohai / true | `{ registered_drug_name: "阿司匹林" }` | `insurance_type` | |
| `jiyao` | 基药目录 | yaohai / yaohai / true | `{ drug_name: "阿托伐" }` | `province` | 无 `item` 键 |
| `nhsa_herbs` | 中药饮片医保 | yaohai / yaohai / true | `{ item: "黄芪" }` | `efficacy_classification` | |
| `nhsa_hospital_prepration` | 医疗机构制剂 | yaohai / yaohai / true | `{ item: "医院" }` | `region` | 注意拼写 `prepration` |

### 7.7 市场情报（7）

| dbname | 标题 | S / F / D | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|
| `jicai` | 集采中选 | yaohai / yaohai / true | `{ drug_name: "阿托伐他汀" }` | `jc_type` | |
| `jicai_mulu` | 集采目录 | yaohai / yaohai / true | `{ jc_product_name: "阿托伐他汀" }` | `jc_type` | 生成 TS 里 title 曾为 `jicai_mulu`/category「其他」—— **以 catalog 中文标题为准**，发现不一致记文档债，不挡搜索通过 |
| `zhaobiao` | 招标中标 | yaohai / yaohai / true | `{ drug_name: "阿司匹林" }` | `bid_type` | ES 专用前缀；`company` alias |
| `sales_cn` | 医院销售 | yaohai / yaohai(static) / **false** | `{ drug_name: "阿托伐他汀", years: "2024" }` | `drug_type`（count=null） | VIP 可能；ATC 静态值是 `C:心血管系统`，**过滤仍发字母 `C`** |
| `sales_global` | 年报销售 | yaohai / yaohai(static) / **false** | `{ drug_name: "atorvastatin", years: "2019" }` | `years` | `item`/`year` alias |
| `drugsales` | 全终端销售 | yaohai / yaohai / **false** | `{ drug_name: "阿托伐他汀", year: 2024 }` | `drug_type` | **必带 year**；facet 注入 `groupid=205` |
| `bio_issue` | 批签发 | yaohai / yaohai / true | `{ product_name: "新冠" }` 或 `{ product_name: "乙肝" }` | `issue_conclusion` | 疫苗名随疫情变化，0 命中时换「流感」「狂犬」 |

### 7.8 药政参考（4）+ 器械已在 NMPA

| dbname | 标题 | S / F / D | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|
| `cn_orange_book` | 中国橙皮书 | yaohai / yaohai / true | `{ item: "阿托伐他汀" }` | `is_reference_drug` | |
| `cn_reference_drugs` | 参比制剂 | yaohai / yaohai / true | `{ item: "阿托伐他汀" }` | `dosage_form` | |
| `cn_reference_drugs_publicity` | 参比公示 | yaohai / yaohai / true | `{ item: "阿托伐他汀" }` | `publicity_type` | |
| `gov_drugs` | 政府用药目录 | yaohai / yaohai / true | `{ drug_name: "阿司匹林" }` | `province` | |

### 7.9 行业参考（7）

| dbname | 标题 | S / F / D | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|
| `cn_company` | 中国医药企业 | yaohai / yaohai / true | `{ manufacture: "齐鲁" }` | `province` | **不要**把 `company` 当面板键（会被 alias）；`CreditCode` 大小写敏感；`province` 是 facet 不是关键词框 |
| `shuomingshu` | 说明书 | yaohai / yaohai / true | `{ drug_name: "阿托伐他汀" }` | `source` | `company`→`manufacture` |
| `targets` | 靶点 | yaohai / yaohai / true | `{ target_name: "EGFR" }` | `target_type` | |
| `herbs` | 中药材 | yaohai / yaohai / **false** | `{ item: "黄芪" }` | `efficacy_class` | 无详情 |
| `herb_formulas` | 方剂 | yaohai / yaohai / **false** | `{ item: "六味地黄" }` | `herbs` | 无详情；facet 字段名就叫 `herbs` |
| `zldj` | 专利登记 | yaohai / yaohai / true | `{ drug_name: "阿托伐他汀" }` | `registration_status` | |
| `zlsm` | 专利声明 | yaohai / yaohai / true | `{ drug_name: "阿托伐他汀" }` | `drug_type` | |

### 7.10 药闻速递（3）

| dbname | 标题 | S / F / D | 探针 A | Facet 探针 | 备注 |
|---|---|---|---|---|---|
| `zb_news` | 招标动态 | yaohai / yaohai / true | `{ item: "集采" }` | `city` | `publish_date` 支持 `"A to B"`，**不能**放进 facets `fields` |
| `se_notice` | 上市公司公告 | yaohai / yaohai / true | `{ item: "集采" }` | `se` | 同上日期；详情附件抽样 |
| `drug_law` | 药政法规 | yaohai / yaohai / true | `{ item: "药品管理法" }` | `source` | 同上日期 |

---

## 8. 分类计数核对（P1 目录断言）

来自 `yaohai-catalog` 实况（61 visible）：

| category | 期望条数 | 抽查 id |
|---|---|---|
| 上市情报 | 15 | `product_cn` … `cmchk_pcm` |
| NMPA基础库 | 13 | `nmpa_*` + 四条器械 |
| 行业参考 | 7 | `cn_company` … `targets` |
| 市场情报 | 7 | `jicai*` `zhaobiao` `sales_*` `drugsales` `bio_issue` |
| 市场准入 | 5 | `yibao` `jiyao` `nhsa_*` |
| 注册情报 | 4 | `reg_cn` `drugreg_cn` `yzpj_products` `cde_yfb_registration`（隐藏两条不计入） |
| 药政参考 | 4 | `cn_orange_book` `cn_reference_drugs*` `gov_drugs` |
| 药闻速递 | 3 | `zb_news` `se_notice` `drug_law` |
| 临床试验 | 2 | `ct_cn` `ct_global` |
| 综合 | 1 | `global_search` |

`catalog.total`、分类之和、§7 行数必须同为 **61**。

---

## 9. 结果形态对照（防止测对了却断言错）

| 工具 | 列表形状 | 计数字段 | 链接 |
|---|---|---|---|
| `product-cn-search` / `reg-cn-search` | 扁平 `items[i].drug_name` | `total` | 行上 `id`；`detail_url` 可能 disabled |
| `yaohai-search` | 嵌套 `items[i].fields.*` | `total` | `items[i].id` + `detail_url` |
| `yaohai-global-search` | `hits[i].title/count/frontend_url` | 每库 count | SPA 列表页，不是详情 |
| `yaohai-facets` discovery | `databases[]` 或单库 `facets` | `facet_capable_databases` / `facet_count` | `facet_prefix` |
| `yaohai-facets` fetch | `distributions[field].items[{value,count}]` | 每字段 `success` | — |
| `*-detail` | 单对象 + `field_labels` | — | 附件走 OSS |

---

## 10. 失败分级

| 级 | 含义 | 发布门禁 |
|---|---|---|
| **P0** | 13 工具缺一；catalog ≠ 61；隐藏库能搜到；未知字段扫全库；stdio 非 JSON-RPC | 阻断发布 |
| **P1** | 某可见库 search 在探针 A+B 均错误（4xx/5xx/`isError`，不是 total=0） | 阻断，除非该库标注 VIP 且当前 token 无权限 |
| **P2** | facets fetch `success: false`（非 static）；`has_detail: true` 却打不开加密 id | 阻断该库相关功能，记录组件 |
| **P3** | total=0 但网站能搜到；alias 未回显；日期 facet 被误读（文档/技能问题） | 不阻断二进制，开 issue |
| **P4** | ingest 延迟（新闻日期差 1～2 天）；静态 SPA 列表与网站勾选项偶发不同步 | 记录观察 |

VIP / 无权限：`drugsales`、可能还有 `sales_cn` / `sales_global`。用 L4 剖面证明「全 token 过、限 token 拒」，不要用限 token 跑 L2 还把销售库标 P1。

---

## 11. 建议执行顺序（半天量级）

```
T0  10 min   build + P0 四个密封脚本
T1  10 min   test-all-tools.mjs + catalog 61/分类
T2  15 min   test-facets.mjs（分支覆盖）
T3  45–90 min  P2 61 库 search（可并行但注意配额，建议串行 limit=1）
T4  30–45 min  P3 56 库各 1 个 facet field
T5  20–30 min  P4 detail：先 46 个 has_detail，再 15 个负例
T6  20 min   P5 抽样 C1–C22（Excel 只 1 次）
T7  10 min   P6 token profiles
T8  10 min   写 test-reports/<date>/SUMMARY.md
```

并行策略：按 **category** 分批，每批结束后看 `quota_remain`，低于阈值停。不要 61 路齐发。

---

## 12. 报告模板

```md
# mcp-drugsea 全库测试 <ISO-日期>
- package: 0.14.x
- token profile: full | limited_no_sales
- tools/list: 13
- catalog: 61 (hidden excluded: yes/no)

## 计数
- search pass/fail/skip
- facets pass/fail/skip
- detail pass / expected-no-detail / unexpected-fail

## P0/P1 失败
| dbname | 工具 | 入参 | 现象 | 分级 |

## VIP / 配额
- quota_remain start → end
- drugsales: ...

## 观察（P3/P4）
```

每库一行原始日志建议 JSONL：

```json
{"dbname":"yibao","op":"search","ok":true,"total":123,"ms":410,"quota_remain":18}
```

---

## 13. 落地脚本（尚未实现，本计划不强制）

若要把 L2 自动化，建议新脚本 `scripts/test-all-databases.mjs`：

1. `yaohai-catalog` 拉 61 条，作为循环源（不要手写 id 列表，避免漏库）。
2. 内置 §7 探针表；catalog 多出来的 id 用 `{ item: "阿司匹林" }` 兜底并告警「缺探针」。
3. 跳过隐藏库正向；另跑负例。
4. `has_detail` / facet catalog 以 **catalog + `DBS_FACET_CATALOG`** 为准，不要复制技能文档。
5. `--category 市场准入`、`--dbname yibao`、`--skip-detail`、`--skip-facets` 方便配额控制。
6. 退出码：任意 P0/P1 → 1；仅 P3 观察 → 0 但 stderr 汇总。

在此之前，用 MCP 会话按 §11 手工跑完也算执行本计划。

---

## 14. 回归节奏

| 时机 | 跑什么 |
|---|---|
| 每次 PR | P0 密封 + `test-facets.mjs` 的 discovery 计数（不强制 live 56 fetch） |
| 改 `query.ts` / alias | P0 sanitize 扩展 + 相关库各 1 次 live search |
| 改 `dbs-facets.ts` / extract 脚本 | `test-facets.mjs` 全绿 + 变更库 1 次 fetch |
| 改 hidden-dbs | catalog 61 + 两隐藏负例 |
| 发版 | §11 全链路；`test-update-check.mjs` 必过（stdout 纯净） |
| 上游 Yaohai 大版本 | 重跑 P2+P3，重点看 prefix 变更的 custom 路由：`zhaobiao`、`drugreg_cn`、`yzpj_products`、`sales_*` |

---

## 15. 快速对照：61 库 id 清单

按 catalog 顺序（测试循环顺序不强制）：

```
nmpa_gmp, nmpa_tcm_protection, nmpa_tcm_granules, nmpa_tsspxx_gc,
medical_device_beian, medical_device, nmpa_guochan, nmpa_buchongbeian,
nmpa_reg_patent, nmpa_tsspxx_jk, medical_device_jinkou_beian,
medical_device_jinkou, nmpa_jinkou,
dpd, tw_fda, product_cn, japan_dmf, product_jp, product_eu, hma,
isaf_drugs, isaf_tcm, fda_dmf, product_us, fda_ndc, uk_emc, hk_doh, cmchk_pcm,
ct_global, ct_cn,
jicai_mulu, nhsa_herbs, yibao, nhsa_code, nhsa_hospital_prepration, jiyao,
drugsales, sales_cn, zhaobiao, jicai, sales_global, bio_issue,
drugreg_cn, yzpj_products, cde_yfb_registration, reg_cn,
global_search,
cn_orange_book, cn_reference_drugs, cn_reference_drugs_publicity, gov_drugs,
zb_news, se_notice, drug_law,
cn_company, herb_formulas, herbs, zldj, zlsm, shuomingshu, targets
```

**不要出现在正向循环里：** `china_new_drugs`, `generic_cn`。
