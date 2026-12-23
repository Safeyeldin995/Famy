/**
 * Shared setup and page checks for the admin specs (admin-*.spec.ts).
 *
 * Setup without a product UI: accounts, service requests and price changes go
 * through the same RPCs the app calls; complaint reports and the expiring
 * document are rows written with the service role on the local stack.
 * `cleanupStack()` removes those rows.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import type { Browser, Page } from "@playwright/test";
import en from "../../src/lib/i18n/locales/en";
import { captureErrors } from "../tests/helpers";
import { stubExternalNetwork } from "../local-ci/stub-network";
import { storageStateFor } from "../local-ci/tests/fixtures";
import {
  db, seed, waitForHydration, expect, authenticatedClient, newProviderAccount,
  submitInHomeAndTeachingApplication, serviceBySlug,
} from "./fixtures";

export async function openAdmin(
  browser: Browser,
  opts: { lang?: "ar" | "en"; width?: number; height?: number } = {},
) {
  const lang = opts.lang ?? "ar";
  const state = JSON.parse(fs.readFileSync(storageStateFor("admin"), "utf8"));
  for (const cookie of state.cookies) if (cookie.name === "famio_lang") cookie.value = lang;
  for (const origin of state.origins) {
    for (const item of origin.localStorage) if (item.name === "famio.lang") item.value = lang;
  }
  const context = await browser.newContext({
    storageState: state,
    viewport: { width: opts.width ?? 1280, height: opts.height ?? 900 },
  });
  await stubExternalNetwork(context);
  const page = await context.newPage();
  const errors = captureErrors(page);
  return { context, page, errors };
}

/** The page and its lists have finished loading. */
export async function settle(page: Page) {
  await waitForHydration(page);
  // A loaded machine can take a while to pass the role and two-factor checks.
  await expect(page.getByRole("main")).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".animate-pulse, .animate-spin")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/^(جار التحميل…|Loading…)$/)).toHaveCount(0, { timeout: 30_000 });
}

const KEY_PATTERN = `(?<![\\w@.-])(${Object.keys(en).join("|")})(\\.[a-z][A-Za-z0-9_]+)+`;

/**
 * What a person would see as broken: the page scrolling sideways, text cut off,
 * a translation key instead of a sentence, or Arabic-Indic digits.
 */
export async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate((keyPattern) => {
    const problems: string[] = [];
    const viewport = document.documentElement.clientWidth;
    const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);
    const name = (el: Element) =>
      `<${el.tagName.toLowerCase()} class="${(el.getAttribute("class") ?? "").slice(0, 70)}">`;

    if (document.documentElement.scrollWidth > viewport + 1) {
      problems.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${viewport}`);
    }
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      const own = Array.from(el.childNodes).filter(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
      );
      const control = el.matches("button, a, input, select, textarea, img");
      if (!own.length && !control) continue;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      // Nothing to see: hidden, or screen-reader only.
      if (box.width <= 1 || box.height <= 1 || style.visibility === "hidden") continue;
      if (el.closest(".sr-only, [aria-hidden='true'], option")) continue;
      const text = short(own.map((n) => n.textContent).join(" ") || el.getAttribute("aria-label") || "");

      // A box that scrolls on purpose (a wide table) may hold content past its edge.
      let scroller = false;
      let clipper: DOMRect | null = null;
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const overflowX = getComputedStyle(up).overflowX;
        if (overflowX === "auto" || overflowX === "scroll") {
          scroller = true;
          break;
        }
        if (!clipper && (overflowX === "hidden" || overflowX === "clip")) {
          clipper = up.getBoundingClientRect();
        }
      }
      if (!scroller) {
        const left = clipper ? Math.max(0, clipper.left) : 0;
        const right = clipper ? Math.min(viewport, clipper.right) : viewport;
        if (box.right > right + 1 || box.left < left - 1) {
          problems.push(`cut off at the edge: ${name(el)} «${text}»`);
        }
      }
      if (!own.length || el.matches("input, select, textarea")) continue;
      const clipsX = style.overflowX === "hidden" || style.overflowX === "clip";
      const clipsY = style.overflowY === "hidden" || style.overflowY === "clip";
      if (
        (clipsX && el.scrollWidth > el.clientWidth + 1) ||
        (clipsY && el.scrollHeight > el.clientHeight + 2)
      ) {
        problems.push(`clipped text: ${name(el)} «${text}»`);
      }
    }

    const visible = [
      document.body.innerText,
      ...Array.from(document.querySelectorAll<HTMLInputElement>("input, textarea")).map(
        (i) => `${i.value} ${i.placeholder}`,
      ),
    ].join("\n");
    const key = visible.match(new RegExp(keyPattern));
    if (key) problems.push(`raw translation key: ${key[0]}`);
    const digits = visible.match(/.{0,20}[\u0660-\u0669\u06f0-\u06f9].{0,20}/);
    if (digits) problems.push(`Arabic-Indic digits: «${short(digits[0])}»`);
    return problems;
  }, KEY_PATTERN);
}

export const LONG_NAME_SUFFIX = "عبدالرحمن المنشاوي الإسكندراني";

/** Undo functions for rows written by the helpers below, newest first. */
export function cleanupStack() {
  const undo: Array<() => PromiseLike<unknown>> = [];
  return {
    add: (fn: () => PromiseLike<unknown>) => undo.unshift(fn),
    run: async () => {
      for (const fn of undo.splice(0)) await fn();
    },
  };
}

function must<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
}

/**
 * The admin's own decisions on an application, through the RPCs the review page
 * calls: every pending document accepted, then every pending service (rejected
 * with its reason when listed in `reject`, by service id), then every pending
 * subject group of an accepted service. Approve-all refuses while anything is
 * still pending (20261224100000).
 */
export async function decidePendingItems(providerId: string, reject: Record<string, string> = {}) {
  const admin = authenticatedClient("admin");
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await admin.rpc(fn as never, args as never);
    if (error) throw new Error(`${fn}: ${error.message}`);
  };
  const docs = must(
    await db.from("provider_documents").select("id").eq("provider_id", providerId).eq("status", "pending"),
    "pending documents",
  )!;
  for (const doc of docs) {
    await call("admin_review_provider_document", { p_document_id: doc.id, p_status: "approved" });
  }
  const services = must(
    await db
      .from("provider_services")
      .select("id, service_id")
      .eq("provider_id", providerId)
      .eq("status", "pending"),
    "pending services",
  )!;
  for (const row of services) {
    const reason = reject[row.service_id];
    await call("admin_set_provider_service_status", {
      p_id: row.id,
      p_status: reason ? "rejected" : "approved",
      p_reason: reason ?? null,
    });
  }
  const approved = new Set(
    must(
      await db
        .from("provider_services")
        .select("service_id")
        .eq("provider_id", providerId)
        .eq("status", "approved"),
      "approved services",
    )!.map((row) => row.service_id),
  );
  const groups = must(
    await db
      .from("provider_teaching_capabilities")
      .select("id, service_id, subject_id, curriculum_id, session_duration_min, session_price")
      .eq("provider_id", providerId)
      .eq("status", "pending"),
    "pending subject groups",
  )!;
  const byGroup = new Map<string, string[]>();
  for (const row of groups.filter((g) => approved.has(g.service_id))) {
    const key = [row.service_id, row.subject_id, row.curriculum_id, row.session_duration_min, row.session_price].join("|");
    byGroup.set(key, [...(byGroup.get(key) ?? []), row.id]);
  }
  for (const ids of byGroup.values()) {
    await call("admin_review_teaching_group", { p_ids: ids, p_status: "approved", p_review_note: null });
  }
}

/** A fresh provider, approved by the admin through the same RPCs the review page uses. */
export async function approvedProvider(label: string) {
  const account = await newProviderAccount(label);
  const application = await submitInHomeAndTeachingApplication(account);
  await decidePendingItems(application.providerId);
  const { error } = await authenticatedClient("admin").rpc(
    "admin_approve_provider_application_all",
    { p_provider_id: application.providerId },
  );
  if (error) throw new Error(`approve ${label}: ${error.message}`);
  return { account, providerId: application.providerId };
}

/**
 * A pending service request and a pending price change, asked for by an approved
 * provider through the provider's own RPCs.
 */
export async function seedProviderRequests(label: string) {
  const { account, providerId } = await approvedProvider(label);
  const hourly = await serviceBySlug("hourly-babysitting");
  // A second babysitting service: switched on in the catalog only while it is requested.
  const other = must(
    await db
      .from("services")
      .select("id, is_active, minimum_price, provider_pricing_allowed")
      .eq("slug", "full-day-babysitting")
      .single(),
    "second service",
  )!;
  const setActive = async (active: boolean) =>
    must(await db.from("services").update({ is_active: active }).eq("id", other.id), "catalog");
  await setActive(true);
  try {
    must(
      await account.client.rpc("provider_request_service", {
        p_service_id: other.id,
        p_payload: other.provider_pricing_allowed
          ? { price_override: Math.max(Number(other.minimum_price ?? 0), 300) }
          : {},
      }),
      "service request",
    );
  } finally {
    await setActive(other.is_active);
  }
  must(
    await account.client.rpc("provider_request_price_change", {
      p_service_id: hourly.id,
      p_price: 275,
    }),
    "price change",
  );
  const rows = must(
    await db.from("provider_services").select("id, service_id").eq("provider_id", providerId),
    "requests",
  )!;
  return {
    providerId,
    serviceRequestId: rows.find((r) => r.service_id === other.id)!.id as string,
    priceChangeId: rows.find((r) => r.service_id === hourly.id)!.id as string,
  };
}

export async function seedUgcReport(undo: ReturnType<typeof cleanupStack>) {
  const bookingId = seed.bookings.upcoming_paid.bookingId;
  const existing = must(
    await db.from("conversations").select("id").eq("booking_id", bookingId).maybeSingle(),
    "conversation",
  );
  const conversation =
    existing ??
    must(
      await db
        .from("conversations")
        .insert({
          booking_id: bookingId,
          customer_id: seed.users.customer,
          provider_user_id: seed.users.tutor,
        })
        .select("id")
        .single(),
      "new conversation",
    )!;
  if (!existing) undo.add(() => db.from("conversations").delete().eq("id", conversation.id));
  const row = must(
    await db
      .from("ugc_reports")
      .insert({
        subject_type: "chat_thread",
        conversation_id: conversation.id,
        booking_id: bookingId,
        reported_by: seed.users.customer,
        reporter_role: "customer",
        reason: "spam",
      })
      .select("id")
      .single(),
    "ugc report",
  )!;
  undo.add(() => db.from("ugc_reports").delete().eq("id", row.id));
}

export async function seedLessonIssue(undo: ReturnType<typeof cleanupStack>) {
  const row = must(
    await db
      .from("online_lesson_issue_reports")
      .insert({
        booking_id: seed.bookings.upcoming_paid.bookingId,
        reported_by: seed.users.customer,
        reporter_role: "customer",
        category: "connection",
        description: "انقطع الصوت أكثر من مرة خلال الحصة",
      })
      .select("id")
      .single(),
    "lesson issue",
  )!;
  undo.add(() => db.from("online_lesson_issue_reports").delete().eq("id", row.id));
}

export async function seedExpiringDocument(undo: ReturnType<typeof cleanupStack>) {
  const path = `${seed.providerId}/admin-expiring-${randomUUID()}.jpg`;
  must(
    await db.from("provider_documents").insert({
      provider_id: seed.providerId,
      type: "criminal_record",
      status: "approved",
      storage_path: path,
      expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    }),
    "expiring document",
  );
  undo.add(() => db.from("provider_documents").delete().eq("storage_path", path));
}

/** An online lesson waiting for the admin's review. */
export async function seedSessionReview(undo: ReturnType<typeof cleanupStack>) {
  const bookingId = seed.bookings.upcoming_paid.bookingId;
  const row = must(
    await db
      .from("online_session_admin_reviews")
      .insert({ booking_id: bookingId, reason: "attendance_missing" })
      .select("id")
      .single(),
    "session review",
  )!;
  undo.add(() => db.from("online_session_admin_reviews").delete().eq("id", row.id));
}

/** A pending document uploaded by an approved provider (counted in «مستندات للمراجعة»). */
export async function seedPendingDocument(undo: ReturnType<typeof cleanupStack>) {
  const path = `${seed.providerId}/admin-pending-${randomUUID()}.jpg`;
  must(
    await db.from("provider_documents").insert({
      provider_id: seed.providerId,
      type: "criminal_record",
      status: "pending",
      storage_path: path,
    }),
    "pending document",
  );
  undo.add(() => db.from("provider_documents").delete().eq("storage_path", path));
}

/** A new subject group waiting for approval from an approved tutor («مواد للمراجعة»). */
export async function seedPendingTeachingGroup(undo: ReturnType<typeof cleanupStack>) {
  const { providerId } = await approvedProvider("badge-teaching");
  const approved = must(
    await db
      .from("provider_teaching_capabilities")
      .select("service_id, subject_id, curriculum_id, session_duration_min, session_price")
      .eq("provider_id", providerId)
      .eq("status", "approved")
      .limit(1)
      .single(),
    "approved group",
  )!;
  const level = must(
    await db.from("teaching_levels").select("id").eq("code", "g8").single(),
    "level g8",
  )!;
  const row = must(
    await db
      .from("provider_teaching_capabilities")
      .insert({ ...approved, provider_id: providerId, level_id: level.id, session_price: 450, status: "pending" })
      .select("id")
      .single(),
    "pending group",
  )!;
  undo.add(() => db.from("provider_teaching_capabilities").delete().eq("id", row.id));
  return providerId;
}

/** A pending certificate of a provider («شهادات للمراجعة», unless the application is in review). */
export async function seedPendingCertificate(
  undo: ReturnType<typeof cleanupStack>,
  providerId: string,
  title: string,
) {
  const row = must(
    await db
      .from("provider_certificates")
      .insert({
        provider_id: providerId,
        title,
        issuer: "جهة تدريب محلية",
        file_path: `${providerId}/certificate-${randomUUID()}.pdf`,
        status: "pending",
      })
      .select("id")
      .single(),
    "pending certificate",
  )!;
  undo.add(() => db.from("provider_certificates").delete().eq("id", row.id));
}
