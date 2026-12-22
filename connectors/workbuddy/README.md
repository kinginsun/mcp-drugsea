# WorkBuddy connector — mcp-drugsea

Local **stdio** MCP connector for [WorkBuddy 开放平台](https://open.workbuddy.cn).
WorkBuddy starts its own Node 20 (`command: node` plus `runtime`) and loads
`server/index.js` from this package. The user's `YAOHAI_MCP_TOKEN` is written
into the empty env placeholder of the same name. No token is stored here.

Requires WorkBuddy **≥ 4.24.0** (`auth_mode: token` + bilingual examples).

## Layout

| File | Role |
|---|---|
| `connector-meta.json` | Marketplace metadata (`source`: `mcp-drugsea`) |
| `mcp.json` | stdio `node`, bundled server, empty `YAOHAI_MCP_TOKEN` placeholder |
| `package.json` | `"type": "commonjs"` so `server/index.js` stays CommonJS |
| `server/index.js` | Bundled `@kinginsun/mcp-drugsea@0.16.1`, started as `server/index.js` |
| `token-schema.json` | Password field for the DrugSEA personal token |
| `icon.svg` | 药海吉祥物，取自 `drugsea/frontend` 的 `drugsea_logo_01.png`（透明底，64×64） |
| `skills/drugsea/` | Routing skill copied from `skills/drugsea/` |

## Sync the skill

After editing `skills/drugsea/`, refresh the copy:

```bash
rm -rf connectors/workbuddy/skills/drugsea
cp -R skills/drugsea connectors/workbuddy/skills/drugsea
```

`connector-meta.json` `version` must be greater than the connector version
already on WorkBuddy, even when the bundled server is unchanged. Rebuild the bundle from `src/`
with `esbuild` (`--platform=node --target=node20 --format=cjs`) into
`server/index.js` before packing. `mcp.json` args must be a package-relative
path and must not contain `${...}`.

## Pack (zip root = these files)

```bash
cd connectors/workbuddy
zip -r ../../mcp-drugsea-connector.zip \
  connector-meta.json mcp.json token-schema.json package.json icon.svg skills server \
  -x '*.DS_Store'
```

Upload `mcp-drugsea-connector.zip` at 发布管理 → 连接器. Do not put a real
`ysk_` token in the zip.

## Smoke test

Install on WorkBuddy ≥ 4.24.0, paste a personal token, then confirm 13 tools
(`yaohai-catalog` … `reg-cn-detail`) and ask: 「氯雷他定有哪些上市企业」.
