import { redactSensitiveText } from "../error-logging";

/** The patterns are slow on a long unbroken run (the email one is quadratic). */
const MAX_TEXT_LENGTH = 2000;
/** The characters of a token, phone number, email or id. */
const TOKEN_CHARACTER = /[\w.%+@-]/;

/** Cuts a long text. The word at the cut goes too: half a token no longer matches its pattern. */
function cutText(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text;
  let end = MAX_TEXT_LENGTH;
  while (end > 0 && TOKEN_CHARACTER.test(text.charAt(end - 1))) end--;
  return `${text.slice(0, end)}...`;
}

function redactText(text: string): string {
  return redactSensitiveText(cutText(text));
}

const SENSITIVE_USER_FIELDS = ["email", "username", "name", "ip_address", "geo"] as const;

/** Object keys whose values must never be sent to Sentry (redact before recursing). */
const SENSITIVE_OBJECT_KEYS = new Set([
  "password",
  "token",
  "otp",
  "secret",
  "authorization",
  "apikey",
  "phone",
  "email",
]);

function normalizeObjectKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** @see SENSITIVE_OBJECT_KEYS — matches exact keys and common suffixes (e.g. `phoneNumber`). */
export function isSensitiveScrubKey(key: string): boolean {
  const normalized = normalizeObjectKey(key);
  if (!normalized) return false;
  if (SENSITIVE_OBJECT_KEYS.has(normalized)) return true;
  for (const sensitive of SENSITIVE_OBJECT_KEYS) {
    if (normalized.endsWith(sensitive) && normalized.length > sensitive.length) {
      return true;
    }
  }
  return false;
}

/**
 * Query keys that carry one-time auth secrets in URLs (OAuth `code`/`state`, magic links, and
 * the mobile sign-in nonce `oauth_nonce` in famy://auth/callback).
 */
const SENSITIVE_URL_PARAMS = new Set(["code", "state", "tokenhash", "nonce", "oauthnonce"]);

function isSensitiveUrlParam(key: string): boolean {
  return SENSITIVE_URL_PARAMS.has(normalizeObjectKey(key)) || isSensitiveScrubKey(key);
}

/** Web URLs and the app's own famy:// links (the OAuth callback carries tokens). */
const URL_IN_TEXT = /(?:https?|famy):\/\/[^\s"'<>]+/gi;

/**
 * Sentry names a page element `svg[aria-label="..."] > path` (clicks, click speed, largest element),
 * and these attributes can hold a person's name. The attribute stays, its value goes.
 */
const ELEMENT_ATTRIBUTE_VALUE = /\[(aria-label|alt|name|title)=".*?(?:"\]|$)/gs;

/** Redacts PII and scrubs the query of every URL inside free text (span descriptions, breadcrumbs). */
export function scrubTextWithUrls(text: string): string {
  return redactText(
    cutText(text)
      .replace(ELEMENT_ATTRIBUTE_VALUE, "[$1]")
      .replace(URL_IN_TEXT, (url) => scrubRequestUrl(url)),
  );
}

/** Sentry also keeps the query and the fragment of a request on their own (`http.query`). */
function scrubField(key: string, value: unknown): unknown {
  if (isSensitiveScrubKey(key)) return "[redacted]";
  if (typeof value === "string" && /^(?:http|url)\.query$/.test(key)) return scrubQueryString(value);
  if (typeof value === "string" && /^(?:http|url)\.fragment$/.test(key)) return scrubFragment(value);
  // An app path has no scheme, so the URL pattern does not see its query (`/auth/callback?code=…`).
  if (typeof value === "string" && /^(?:from|to|url)$/.test(key) && value.startsWith("/")) {
    return scrubRequestUrl(value);
  }
  return scrubUnknown(value);
}

export function scrubUnknown(value: unknown): unknown {
  if (typeof value === "string") return scrubTextWithUrls(value);
  if (Array.isArray(value)) return value.map(scrubUnknown);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = scrubField(key, nested);
    }
    return out;
  }
  return value;
}

export type ScrubbableRequest = {
  url?: string;
  query_string?: string;
  headers?: Record<string, string>;
  data?: unknown;
  cookies?: Record<string, string> | string;
  method?: string;
};

export type ScrubbableSpan = { description?: string; data?: Record<string, unknown> };

export type ScrubbableSentryEvent = {
  message?: string;
  /** Transaction events: the page or request name (often a URL with ids). */
  transaction?: string;
  spans?: ScrubbableSpan[];
  user?: Record<string, unknown>;
  breadcrumbs?: Array<{ message?: string; data?: Record<string, unknown> }>;
  extra?: Record<string, unknown>;
  contexts?: Record<string, Record<string, unknown>>;
  request?: ScrubbableRequest;
  exception?: {
    values?: Array<{ type?: string; value?: string }>;
  };
};

const SENSITIVE_HEADER_NAMES = new Set([
  "cookie",
  "authorization",
  "set-cookie",
  "x-api-key",
  "api-key",
]);

function scrubSearchParams(params: URLSearchParams): void {
  for (const key of [...params.keys()]) {
    const value = params.get(key);
    // A database text search holds what the person typed, which can be a name.
    if (isSensitiveUrlParam(key) || value?.includes("ilike.")) {
      params.set(key, "[redacted]");
      continue;
    }
    if (value) params.set(key, redactText(value));
  }
}

/**
 * The implicit OAuth flow returns the session in the fragment
 * (#access_token=…&refresh_token=…): scrub it like a query string.
 */
function scrubFragment(hash: string): string {
  const raw = cutText(hash).replace(/^#/, "");
  if (!raw) return hash;
  if (!raw.includes("=")) return `#${redactText(raw)}`;
  const params = new URLSearchParams(raw);
  scrubSearchParams(params);
  return `#${params.toString()}`;
}

/** @param url Absolute or app-relative URL with optional query. */
export function scrubRequestUrl(url: string): string {
  const trimmed = cutText(url.trim());
  if (!trimmed) return url;
  try {
    const hasProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
    const parsed = new URL(trimmed, hasProtocol ? undefined : "https://famy.local");
    scrubSearchParams(parsed.searchParams);
    const hash = scrubFragment(parsed.hash);
    if (parsed.hash) parsed.hash = hash;
    const pathAndQuery = `${parsed.pathname}${parsed.search ? `?${parsed.searchParams.toString()}` : ""}${hash}`;
    const out = hasProtocol ? parsed.toString() : pathAndQuery;
    return redactText(out);
  } catch {
    return redactText(trimmed);
  }
}

export function scrubQueryString(queryString: string): string {
  const trimmed = cutText(queryString.trim()).replace(/^\?/, "");
  if (!trimmed) return queryString;
  const params = new URLSearchParams(trimmed);
  scrubSearchParams(params);
  return params.toString();
}

function scrubRequestHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const normalized = key.toLowerCase();
    if (SENSITIVE_HEADER_NAMES.has(normalized) || isSensitiveScrubKey(key)) {
      out[key] = "[redacted]";
    } else {
      out[key] = redactText(value);
    }
  }
  return out;
}

export function scrubRequest(request: ScrubbableRequest): ScrubbableRequest {
  const out: ScrubbableRequest = { ...request };
  if (typeof out.url === "string") out.url = scrubRequestUrl(out.url);
  if (typeof out.query_string === "string") out.query_string = scrubQueryString(out.query_string);
  if (out.headers) out.headers = scrubRequestHeaders(out.headers);
  if (typeof out.cookies === "string") {
    out.cookies = "[redacted]";
  } else if (out.cookies && typeof out.cookies === "object") {
    out.cookies = Object.fromEntries(Object.keys(out.cookies).map((key) => [key, "[redacted]"]));
  }
  if (out.data !== undefined) out.data = scrubUnknown(out.data);
  return out;
}

function scrubExceptionValues(exception: ScrubbableSentryEvent["exception"]): void {
  for (const value of exception?.values ?? []) {
    if (typeof value.value === "string") {
      value.value = scrubTextWithUrls(value.value);
    }
    if (typeof value.type === "string") {
      value.type = redactText(value.type);
    }
  }
}

export function scrubSpan<T extends ScrubbableSpan>(span: T): T {
  return {
    ...span,
    description:
      typeof span.description === "string" ? scrubTextWithUrls(span.description) : span.description,
    data: span.data ? (scrubUnknown(span.data) as Record<string, unknown>) : span.data,
  };
}

/** Console objects can be whole database rows; the breadcrumb's message keeps the text. */
function scrubBreadcrumbData(data: Record<string, unknown>): Record<string, unknown> {
  const { arguments: _objects, ...rest } = data;
  return scrubUnknown(rest) as Record<string, unknown>;
}

export function applySentryScrubRules<T extends ScrubbableSentryEvent>(event: T): T {
  if (typeof event.message === "string") {
    event.message = scrubTextWithUrls(event.message);
  }

  scrubExceptionValues(event.exception);

  if (event.user) {
    for (const field of SENSITIVE_USER_FIELDS) {
      delete event.user[field];
    }
    if (event.user.id) {
      event.user.id = "[redacted]";
    }
  }

  if (event.breadcrumbs?.length) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      message: typeof crumb.message === "string" ? scrubTextWithUrls(crumb.message) : crumb.message,
      data: crumb.data ? scrubBreadcrumbData(crumb.data) : crumb.data,
    }));
  }

  if (event.extra) {
    event.extra = scrubUnknown(event.extra) as Record<string, unknown>;
  }

  if (event.contexts) {
    event.contexts = scrubUnknown(event.contexts) as Record<string, Record<string, unknown>>;
  }

  if (event.request) {
    event.request = scrubRequest(event.request);
  }

  // Performance traces (beforeSendTransaction): names, span descriptions and
  // span data carry URLs such as /online/auth/callback?code=… and REST queries with ids.
  if (typeof event.transaction === "string") {
    event.transaction = event.transaction.startsWith("/")
      ? scrubRequestUrl(event.transaction)
      : scrubTextWithUrls(event.transaction);
  }
  if (event.spans?.length) {
    event.spans = event.spans.map(scrubSpan);
  }

  return event;
}