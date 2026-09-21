# mcp-drugsea 全库测试 2026-09-20（网关修复后）

- package: **0.14.6** local `dist/`
- 上游: `.env` `YAOHAI_BASE_URL=https://db3.drugsea.cn/api`（Cursor 会话同样已能 search）
- tools/list: **13**，无 smart-search
- catalog: **61**，分类计数正确，隐藏库未出现
- facets discovery: **56 / 196**

## 门禁摘要

| 层 | 结果 |
|---|---|
| P0 密封脚本 | 此前已全绿（sanitize / 1000 窗 / quota 字段 / update-check stdout） |
| P1 13 工具冒烟 `test-all-tools.mjs` | **14/14 通过**（含 yibao / product_cn / reg_cn 的 search + detail） |
| P2 61 库 search | **57 库有命中**；2 库曾 VIP 拒绝（**19:27 升权后已过**）；4 库探针 A/B 为 0（换关键词后 4/4 都能搜到） |
| P3 facets | 升权后 `drugsales` 也过；先前 Agent Credits / 500 已消失 |
| P4 detail | 绝大多数 `has_detail:true` 可打开；**`nmpa_guochan` / `nmpa_jinkou` MCP detail = not found**（网站 GET `/f/.../detail/{id}` 有数据） |
| P5 契约 | C2/C7/C8/C10/C11/C16 过；C9/C15 是探针取值问题，不是网关 500 |
| P6 VIP | **2026-09-20 19:27 升权后重测通过**（见下） |

Excel：`yzpj_products` + 阿托伐他汀 → `download_url` 成功。

## P1 冒烟（修复后）

`yaohai-search` yibao 阿司匹林 total=165；`product-cn-search` 855；`reg-cn-search` 司美格鲁肽 542；`yaohai-global-search` 达格列净 hits=31 / total=29973；三条 detail 都打开。

## P2 Search

VIP 销售库（**token 升权后 19:27 重测，search/facets 全过**；三库均为 `has_detail: false`，detail 负例符合预期）：

| dbname | search | facets | 备注 |
|---|---|---|---|
| `drugsales` | 阿托伐他汀 + year=2024 → **total=130165**，quota_cost=5 | `drug_type`/`year` live buckets；`query_applied.groupid=205` | 行内 `year` 可能是 2025（库内多年度切片） |
| `sales_cn` | 阿托伐他汀 + years=2024 → **total=2**，quota_cost=5 | static `years`/`drug_type`，count=null | 专业/旗舰已放行 |
| `sales_global` | atorvastatin + years=2019 → **total=3** | static `years` n=15 | 升权前就能搜 |

矩阵里 total=0、换探针后恢复：

| dbname | 原探针 | 有效探针 | total |
|---|---|---|---|
| `product_jp` | `drug_name=atorvastatin` → 0 | `item=atorvastatin` | 181（`has_detail:false`） |
| `product_eu` | `active_substance=atorvastatin` / Lipitor → 0 | `active_substance=Osimertinib` | 1，detail 可打开 |
| `zldj` | `drug_name=阿托伐他汀` → 0 | `drug_name=布洛芬` | 2，detail 可打开 |
| `targets` | `target_name=EGFR`（精确无行） | `item=EGFR` | 6，detail 可打开 |

`product_jp` 的 `item` 会搜中英日多名；`drug_name` 框对英文 INN 不命中。`targets.target_name` 不是模糊字段。

## P3 Facets

本轮失败只剩 `drugsales`（同上 VIP）。`yzpj_products` `latest_status` n=3 正常。`nmpa_*` `/f/` 库的 Agent Credits 错误未再出现。

## P4 Detail

**确认缺陷（P2）：** `yaohai-detail` 对 `nmpa_guochan` / `nmpa_jinkou` 返回 `not found`。同一加密 id：

- MCP POST `/g/mcp/yaohai/detail` → not found
- GET `https://db3.drugsea.cn/api/f/nmpa_guochan/detail/{id}` → 200，阿司匹林肠溶片 / 国药准字H20265180

同属 `/f/` 的 `nmpa_tcm_granules`、`nmpa_tsspxx_gc`、`nmpa_reg_patent`、`nmpa_tsspxx_jk` 详情是通的，只有国产/进口药品这两库 MCP 详情坏。

**产品形态，不是故障：** `drugreg_cn` 随心汇 list 是按成分词聚合（`general_name` + `count`），行上没有加密 id，无法从 search 进 detail。`slh=CYHS` 仍然返回聚合行。

`has_detail:false` 15 库：按预期没有误开。

## P5 契约

| ID | 结果 | 说明 |
|---|---|---|
| C2 rows_excluded | 形式上过 | 司美格鲁肽 excl 0/1 都是 542（该词可能无备案差） |
| C7 ATC=`C` | 过 | product_cn 阿托伐他汀 total=279 |
| C8 zb_news 日期 | 过 | `2026-09-15 to 2026-09-15` total=22 |
| C9 多省 | 矩阵误用 `北京市` | 侧面真值是 **`北京`**；`province=北京` + 阿司匹林 total=8 |
| C10 offset=1000 | 过 | 客户端拒窗 |
| C11 Excel | 过 | `download_url` |
| C15 中英 INN | 矩阵 atorvastatin 欧库为 0 | Osimertinib 英文=1；不是语言路由坏了 |
| C16 cn_company alias | 过 | `company→manufacture`，total=8 |

## 仍建议修的上游 / MCP 网关

1. **`nmpa_guochan`、`nmpa_jinkou` 的 MCP detail**（list 有 id，网站 GET 有详情，MCP 说 not found）。
2. （可选）随心汇 `drugreg_cn`：聚合 list 无法 detail；若 catalog `has_detail:true`，应能从某键下钻到受理号行。

## 产物

- `scripts/test-all-tools.mjs`：14 passed
- `scripts/test-all-databases.mjs`：196 行；脚本 exit 1 是把 VIP + 探针 0 + 两库 detail 算进 FAIL
- JSONL：`test-reports/2026-09-20/all-databases.jsonl`
