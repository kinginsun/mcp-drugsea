import http from "node:http";
import https from "node:https";
import { URL } from "node:url";
import type { QueryObject } from "./types.js";
import { normalizeRecord, parseFacetList, stripMcpFields, usableDetailUrl } from "./normalize.js";
import type { FacetField } from "./fields.js";
import { attachAtcLetter } from "./fields.js";
import { ENVIRONMENT_FINGERPRINT } from "./environment.js";
import { isMcpHiddenDb, mcpHiddenDbMessage } from "./hidden-dbs.js";
import { hasNarrowingFilters } from "./query.js";

export class MissingTokenError extends Error {
  constructor(message?: string) {
    super(
      message ??
        "Set YAOHAI_MCP_TOKEN to your personal DrugSea token (ysk_ + 32 hex chars)"
    );
    this.name = "MissingTokenError";
  }
}

/** @deprecated Use MissingTokenError */
export const MissingApiKeyError = MissingTokenError;

const USER_TOKEN_RE = /^ysk_[0-9a-f]{32}$/i;

export function getUserToken(): string {
  const token = process.env.YAOHAI_MCP_TOKEN?.trim() || "";
  if (!token) {
    throw new MissingTokenError();
  }
  if (!USER_TOKEN_RE.test(token)) {
    throw new MissingTokenError(
      "YAOHAI_MCP_TOKEN must be a personal user token: ysk_ + 32 hex chars"
    );
  }
  return token;
}

/** @deprecated Use getUserToken */
export const getApiKey = getUserToken;

export function getAuthHeaders(
  extra: Record<string, string> = {}
): Record<string, string> {
  const token = getUserToken();
  return {
    ...extra,
    "User-Agent": ENVIRONMENT_FINGERPRINT.userAgent,
    Authorization: `Bearer ${token}`,
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly raw: unknown;

  constructor(message: string, status = 0, raw?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.raw = raw;
  }
}

export function getBaseUrl(): string {
  return (
    process.env.YAOHAI_BASE_URL || "https://db.drugsea.cn/api"
  ).replace(/\/$/, "");
}

/** List/facet GET may return encrypted payloads; default to POST /g/mcp/yaohai/search. */
export function prefersMcpListApi(): boolean {
  const flag = process.env.YAOHAI_USE_MCP_LIST?.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(flag ?? "")) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(flag ?? "")) {
    return false;
  }
  return true;
}

export function getVerifySsl(): boolean {
  const v = process.env.YAOHAI_VERIFY_SSL;
  if (v === undefined || v === "") {
    return true;
  }
  return !["0", "false", "no", "off"].includes(v.trim().toLowerCase());
}

export function flattenQuery(params: QueryObject): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") {
      continue;
    }
    if (Array.isArray(v)) {
      for (const item of v) {
        sp.append(k, String(item));
      }
    } else if (typeof v === "boolean") {
      sp.append(k, v ? "1" : "0");
    } else {
      sp.append(k, String(v));
    }
  }
  return sp;
}

export function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  const n = limit ?? fallback;
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.max(1, Math.min(Math.trunc(n), max));
}

export function clampOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(0, Math.trunc(offset));
}

/**
 * 单组查询条件最多可获取的行数窗口（与服务端 yaohai_mcp_max_retrieve() 同步，
 * 默认 1000）：offset+limit 超出窗口则收缩 limit；offset 已达窗口直接报错，
 * 提示收窄筛选条件而不是继续翻页。
 */
export const MAX_RETRIEVE_PER_QUERY = 1000;

export function enforceRetrievalWindow(
  limit: number,
  offset: number,
  max: number = MAX_RETRIEVE_PER_QUERY
): { limit: number; offset: number } {
  if (offset >= max) {
    throw new ApiError(
      `A single query condition can return at most ${max} rows（单个查询条件最多获取 ${max} 条）: ` +
        `offset=${offset} 已超出窗口上限。请收窄筛选条件（如日期/省份/ATC/企业名）后分页查询。`
    );
  }
  return { limit: Math.min(limit, max - offset), offset };
}

function httpRequest(
  method: string,
  urlStr: string,
  headers: Record<string, string>,
  body?: string
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const lib = url.protocol === "https:" ? https : http;
    const options: https.RequestOptions = {
      method,
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      headers,
      timeout: 60_000,
    };
    if (url.protocol === "https:" && !getVerifySsl()) {
      options.agent = new https.Agent({ rejectUnauthorized: false });
    }

    const req = lib.request(options, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
      });
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          text: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.on("timeout", () => {
      req.destroy(new Error("API request timed out after 60s"));
    });
    req.on("error", reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });
}

type ApiSuccess = {
  ok: true;
  status: number;
  content: unknown;
  raw: Record<string, unknown>;
};

type ApiFailure = {
  ok: false;
  status: number;
  error: string;
  raw?: unknown;
};

export type ApiResult = ApiSuccess | ApiFailure;

/** Gateway HTML (nginx 504, SPA 404) must not be reported as a JSON SyntaxError. */
function describeNonJsonBody(status: number, text: string): string {
  const trimmed = text.trim();
  const htmlHeading =
    trimmed.match(/<h1[^>]*>\s*([^<]+?)\s*<\/h1>/i)?.[1] ??
    trimmed.match(/<title[^>]*>\s*([^<]+?)\s*<\/title>/i)?.[1];
  if (trimmed.startsWith("<")) {
    const label = (htmlHeading || "HTML error page").replace(/\s+/g, " ");
    if (status === 504) {
      return (
        `DrugSea API returned HTTP 504 ${label} (HTML, not JSON). ` +
        "POST /g/mcp/yaohai/search (and global-search/detail) timed out at the gateway. " +
        "This is a server-side hang, not a token or field-key problem. Retry later; do not publish over it."
      );
    }
    return `DrugSea API returned HTTP ${status} ${label} (HTML, not JSON).`;
  }
  const snippet = trimmed.replace(/\s+/g, " ").slice(0, 180);
  return `Failed to parse API response (HTTP ${status}): ${snippet || String(status)}`;
}

function parseApiJson(status: number, text: string): ApiResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {
      ok: false,
      status,
      error: describeNonJsonBody(status, text),
    };
  }

  if (
    data &&
    typeof data === "object" &&
    "data" in data &&
    !("api_status" in data)
  ) {
    return {
      ok: false,
      status,
      error:
        "Encrypted or non-JSON API payload (list/facet GET). Use YAOHAI_BASE_URL=https://db.drugsea.cn/api and YAOHAI_USE_MCP_LIST=true so product-cn-search/reg-cn-search route via MCP POST.",
      raw: data,
    };
  }

  if (status < 200 || status >= 300) {
    // The DrugSea gateway answers every rejected credential with a generic
    // "invalid or missing X-Yaohai-Api-Key" string, even though this client
    // only ever sends `Authorization: Bearer <YAOHAI_MCP_TOKEN>`. Translate
    // that misleading 401 into actionable advice instead of leaking the
    // backend's wording.
    if (status === 401 || status === 403) {
      return {
        ok: false,
        status,
        error:
          `YAOHAI_MCP_TOKEN was rejected by the DrugSea API (HTTP ${status}). ` +
          "The token is missing, expired, or revoked — regenerate it at " +
          "Helix → API Token (https://agent.drugsea.cn/?panel=api-token) and update YAOHAI_MCP_TOKEN. " +
          "This client authenticates with `Authorization: Bearer` only; the backend's " +
          "'X-Yaohai-Api-Key' wording is a generic message and does not apply here.",
        raw: data,
      };
    }
    return {
      ok: false,
      status,
      error: `API request failed with status ${status}: ${JSON.stringify(data)}`,
      raw: data,
    };
  }

  if (
    data &&
    typeof data === "object" &&
    "api_status" in data &&
    (data as { api_status?: string }).api_status !== "success"
  ) {
    const payload = data as { content?: unknown };
    const content = payload.content;
    const message =
      typeof content === "string" ? content : JSON.stringify(content ?? data);
    return { ok: false, status, error: message, raw: data };
  }

  const content =
    data && typeof data === "object" && "content" in data
      ? (data as { content?: unknown }).content
      : data;

  return {
    ok: true,
    status,
    content,
    raw: (data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : { content: data }),
  };
}

export const QUOTA_KEYS = [
  "quota_cost",
  "quota_remain",
  "quota_remain_route",
] as const;

/** First defined value wins. Envelope-level quota is merged when content omits it. */
export function pickQuotaFields(...sources: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const src of sources) {
    if (!src || typeof src !== "object" || Array.isArray(src)) continue;
    const rec = src as Record<string, unknown>;
    for (const k of QUOTA_KEYS) {
      if (out[k] === undefined && rec[k] !== undefined) {
        out[k] = rec[k];
      }
    }
  }
  return out;
}

function mergeQuota(content: unknown, raw?: Record<string, unknown>): unknown {
  const quota = pickQuotaFields(content, raw);
  if (Object.keys(quota).length === 0) return content;
  if (content && typeof content === "object" && !Array.isArray(content)) {
    return { ...(content as Record<string, unknown>), ...quota };
  }
  return content;
}

function unwrap(result: ApiResult): unknown {
  if (!result.ok) {
    throw new ApiError(result.error, result.status, result.raw);
  }
  return mergeQuota(result.content, result.raw);
}

export async function yaohaiPost(
  path: string,
  body: Record<string, unknown>
): Promise<unknown> {
  const payload = JSON.stringify(body);
  const url = `${getBaseUrl()}${path}`;
  const { status, text } = await httpRequest(
    "POST",
    url,
    getAuthHeaders({
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(payload)),
    }),
    payload
  );
  return unwrap(parseApiJson(status, text));
}

export function attachQuotaFields(
  content: unknown,
  cost: number,
  snapshot?: unknown
): unknown {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    return content;
  }
  return {
    ...(content as Record<string, unknown>),
    ...pickQuotaFields(snapshot),
    quota_cost: cost,
  };
}

export async function mcpQuotaSnapshot(
  dbname?: string
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = {};
  if (dbname) {
    body.dbname = dbname;
  }
  const content = (await yaohaiPost("/g/mcp/yaohai/quota", body)) as Record<
    string,
    unknown
  >;
  return pickQuotaFields(content);
}

export function countFacetHttpCalls(
  fields: string[],
  catalog: Record<string, FacetField>
): number {
  let n = 0;
  for (const field of fields) {
    const meta = catalog[field];
    if (Array.isArray(meta?.static_values) && meta.static_values.length > 0) {
      continue;
    }
    n += 1;
  }
  return n;
}

export async function yaohaiGet(
  path: string,
  query: QueryObject = {}
): Promise<ApiResult> {
  const qs = flattenQuery(query).toString();
  const url = `${getBaseUrl()}${path}${qs ? `?${qs}` : ""}`;
  const { status, text } = await httpRequest("GET", url, getAuthHeaders());
  return parseApiJson(status, text);
}

export async function mcpDbSearch(opts: {
  dbname: string;
  query: QueryObject;
  limit: number;
  offset: number;
  viewType?: string;
}): Promise<Record<string, unknown>> {
  if (isMcpHiddenDb(opts.dbname)) {
    throw new Error(mcpHiddenDbMessage(opts.dbname));
  }
  const query: QueryObject = { ...opts.query };
  if (opts.viewType && opts.viewType !== "eslist") {
    query.view_type = opts.viewType;
  }
  const content = (await yaohaiPost("/g/mcp/yaohai/search", {
    dbname: opts.dbname,
    query,
    limit: opts.limit,
    offset: opts.offset,
  })) as Record<string, unknown>;

  const rawItems = content.items;
  const items = Array.isArray(rawItems)
    ? rawItems.map((item) => {
        if (item && typeof item === "object" && "fields" in item) {
          const row = item as { fields?: unknown; detail_url?: string };
          const flat = normalizeRecord(row.fields);
          if (
            flat &&
            typeof flat === "object" &&
            !Array.isArray(flat)
          ) {
            const stripped = stripMcpFields(flat as Record<string, unknown>, {
              dbname: opts.dbname,
            });
            if (opts.dbname === "product_cn" || opts.dbname === "reg_cn") {
              attachAtcLetter(stripped);
            }
            const detailUrl = usableDetailUrl(row.detail_url);
            if (detailUrl) {
              return { ...stripped, detail_url: detailUrl };
            }
            return stripped;
          }
          return flat;
        }
        return normalizeRecord(item);
      })
    : rawItems;

  return {
    dbname: content.dbname,
    title: content.title,
    category: content.category,
    view_type: opts.viewType ?? "eslist",
    total: content.total,
    offset: opts.offset,
    limit: opts.limit,
    count: Array.isArray(items) ? items.length : undefined,
    items,
    query_applied: opts.query,
    field_labels: content.field_labels,
    via: "mcp",
    ...pickQuotaFields(content),
  };
}

export async function mcpDbOutput(opts: {
  dbname: string;
  query: QueryObject;
  viewType?: string;
}): Promise<Record<string, unknown>> {
  if (isMcpHiddenDb(opts.dbname)) {
    throw new Error(mcpHiddenDbMessage(opts.dbname));
  }
  const query: QueryObject = { ...opts.query };
  if (opts.viewType && opts.viewType !== "eslist") {
    query.view_type = opts.viewType;
  }
  const content = (await yaohaiPost("/g/mcp/yaohai/output", {
    dbname: opts.dbname,
    query,
    action: "output",
  })) as Record<string, unknown>;
  return { ...content, via: content.via ?? "mcp_oss" };
}

export async function mcpDbDetail(
  dbname: string,
  id: string
): Promise<Record<string, unknown>> {
  if (isMcpHiddenDb(dbname)) {
    throw new Error(mcpHiddenDbMessage(dbname));
  }
  const content = (await yaohaiPost("/g/mcp/yaohai/detail", {
    dbname,
    id,
  })) as Record<string, unknown>;
  const detail = Array.isArray(content.detail)
    ? content.detail.map((row) =>
        row && typeof row === "object"
          ? stripMcpFields(row as Record<string, unknown>, { dbname, isDetail: true })
          : row
      )
    : content.detail && typeof content.detail === "object"
      ? stripMcpFields(content.detail as Record<string, unknown>, { dbname, isDetail: true })
      : content.detail;
  return { dbname, id, ...content, detail };
}

export async function listSearch(opts: {
  path: string;
  query: QueryObject;
  limit: number;
  offset: number;
  viewType: string;
  dbname?: string;
}): Promise<Record<string, unknown>> {
  const params: QueryObject = {
    ...opts.query,
    limit: opts.limit,
    offset: opts.offset,
  };
  const result = await yaohaiGet(opts.path, params);
  if (!result.ok) {
    throw new ApiError(result.error, result.status, result.raw);
  }
  const raw = result.raw;
  const content = raw.content ?? result.content;
  const items = normalizeRecord(content);
  if (Array.isArray(items)) {
    for (const it of items) {
      if (it && typeof it === "object") {
        const row = it as Record<string, unknown>;
        stripMcpFields(row, { dbname: opts.dbname });
        if (opts.dbname === "product_cn" || opts.dbname === "reg_cn") {
          attachAtcLetter(row);
        }
        if (typeof row.detail_url === "string" && !usableDetailUrl(row.detail_url)) {
          delete row.detail_url;
        }
      }
    }
  }
  const totalRaw = raw.tnum;
  const total =
    typeof totalRaw === "number"
      ? totalRaw
      : Array.isArray(items)
        ? items.length
        : 0;
  return {
    view_type: opts.viewType,
    total,
    offset: opts.offset,
    limit: opts.limit,
    count: Array.isArray(items) ? items.length : undefined,
    items,
    query_applied: opts.query,
  };
}

export async function fetchDetail(
  path: string,
  id: string,
  dbname = ""
): Promise<Record<string, unknown>> {
  const result = await yaohaiGet(path, {});
  if (!result.ok) {
    throw new ApiError(result.error, result.status, result.raw);
  }
  const detail = normalizeRecord(result.content);
  if (Array.isArray(detail)) {
    for (const it of detail) {
      if (it && typeof it === "object") {
        stripMcpFields(it as Record<string, unknown>, { dbname, isDetail: true });
      }
    }
  } else if (detail && typeof detail === "object") {
    stripMcpFields(detail as Record<string, unknown>, { dbname, isDetail: true });
  }
  return {
    id,
    detail,
  };
}

export async function fetchFacets(opts: {
  prefix: string;
  query: QueryObject;
  fields: string[];
  catalog: Record<string, FacetField>;
}): Promise<Record<string, unknown>> {
  const unknown = opts.fields.filter((f) => !(f in opts.catalog));
  if (unknown.length > 0) {
    const valid = Object.keys(opts.catalog);
    throw new ApiError(
      `Unknown facet fields: ${unknown.join(", ")}. Valid fields: ${valid.join(", ")}.`
    );
  }

  const highCardFields = opts.fields.filter((f) => opts.catalog[f]?.high_cardinality);
  if (highCardFields.length > 0 && !hasNarrowingFilters(opts.query, highCardFields)) {
    throw new ApiError(
      `High-cardinality facet(s) ${highCardFields.join(", ")} require a narrowing filter ` +
        `(e.g. drug_name, province, year, manufacture/enterprise). ` +
        `Unfiltered aggregation scans a large index and returns at most 100 buckets ` +
        `(long tail truncated — do not treat that as a complete list).`
    );
  }

  const distributions: Record<string, unknown> = {};
  for (const field of opts.fields) {
    const meta = opts.catalog[field];
    if (Array.isArray(meta.static_values) && meta.static_values.length > 0) {
      distributions[field] = {
        success: true,
        title: meta.title,
        filter_type: meta.filter_type,
        source: "static",
        items: meta.static_values.map((value) => ({ value, count: null })),
      };
      continue;
    }
    const facetQuery: QueryObject = { ...opts.query };
    delete facetQuery[field];
    const result = await yaohaiGet(`${opts.prefix}/${encodeURIComponent(field)}`, facetQuery);
    if (!result.ok) {
      distributions[field] = {
        success: false,
        error: result.error,
        title: meta.title,
      };
      continue;
    }
    const data = isRecord(result.content) ? result.content : {};
    const list = data.list;
    const items = parseFacetList(list, field).map((item) => ({
      ...item,
      value: formatFacetValue(item.value, meta.filter_type),
    }));
    distributions[field] = {
      success: true,
      title: meta.title,
      filter_type: meta.filter_type,
      items,
      truncated: items.length >= 100,
      ...(items.length >= 100
        ? { hint: "Exactly 100 buckets usually means the long tail was cut. Pass query.maxSize (e.g. 500) to see more." }
        : {}),
    };
  }

  return {
    query_applied: opts.query,
    total_fields: opts.fields.length,
    distributions,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Date facets come back as epoch milliseconds; expose YYYY-MM-DD (UTC). */
export function formatFacetValue(
  value: unknown,
  filterType: FacetField["filter_type"]
): unknown {
  if (filterType !== "date") {
    return value;
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return value;
  }
  if (n > 1e11) {
    return new Date(n).toISOString().slice(0, 10);
  }
  if (n > 1e9) {
    return new Date(n * 1000).toISOString().slice(0, 10);
  }
  return value;
}
