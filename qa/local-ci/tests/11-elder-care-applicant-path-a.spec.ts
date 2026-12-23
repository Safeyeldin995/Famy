import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { test, expect, db } from "./fixtures";
import { LOCAL_CI_PASSWORD } from "../fixtures.mjs";

// Smallest valid JPEG (1x1), the same bytes the journeys upload.
const AVATAR_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

async function saveSection(
  client: SupabaseClient,
  section: string,
  payload: Record<string, unknown>,
) {
  const { error } = await client.rpc("provider_save_onboarding_section", {
    p_section: section,
    p_payload: payload,
  });
  expect(error).toBeNull();
}

async function uploadDocument(client: SupabaseClient, type: string) {
  const prepared = await client.rpc("provider_prepare_document_upload", {
    p_type: type,
    p_content_type: "image/jpeg",
    p_size_bytes: 512,
  });
  expect(prepared.error).toBeNull();
  const path = (prepared.data as { path: string }).path;
  const finalized = await client.rpc("provider_finalize_document_upload", {
    p_path: path,
    p_type: type,
  });
  expect(finalized.error).toBeNull();
}

/**
 * Path A: a new elder-care applicant can upload nursing credentials while the
 * application is SUBMITTED (before admin document review).
 */
let restoreAllowCompanions: unknown = undefined;
test.afterEach(async () => {
  if (restoreAllowCompanions === undefined) return;
  if (restoreAllowCompanions === null) {
    await db.from("settings").delete().eq("key", "elder_care_allow_companions");
  } else {
    await db.from("settings").update({ value: restoreAllowCompanions }).eq("key", "elder_care_allow_companions");
  }
  restoreAllowCompanions = undefined;
});

test("path A: submitted applicant uploads nursing documents via RPC", async () => {
  const email = `elder-path-a-${randomUUID()}@famy-local-ci.test`;
  const password = LOCAL_CI_PASSWORD;
  const created = await db.auth.admin.createUser({
    email,
    email_confirm: true,
    password,
    user_metadata: { signup_role: "provider", full_name: "مقدم رعاية تجربة" },
  });
  expect(created.error).toBeNull();
  const userId = created.data.user?.id;
  expect(userId).toBeTruthy();

  const client = createClient(
    process.env.LOCAL_SUPABASE_URL!,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const signIn = await client.auth.signInWithPassword({ email, password });
  expect(signIn.error).toBeNull();

  const started = await client.rpc("provider_start_onboarding");
  expect(started.error).toBeNull();

  const { data: providerRow } = await db
    .from("providers")
    .select("id")
    .eq("profile_id", userId!)
    .single();
  expect(providerRow?.id).toBeTruthy();
  const providerId = providerRow!.id;

  // Photo as the wizard stores it: the object in the avatars bucket, then its path in
  // profiles.avatar_url (required before submit). A path with no object fails to sign later.
  const { error: photoErr } = await db.storage
    .from("avatars")
    .upload(`${userId}/avatar.jpg`, AVATAR_JPEG, { contentType: "image/jpeg", upsert: true });
  expect(photoErr).toBeNull();
  const { error: phoneErr } = await db
    .from("profiles")
    .update({ phone: "01008887766", avatar_url: `${userId}/avatar.jpg` })
    .eq("id", userId!);
  expect(phoneErr).toBeNull();

  const { data: elderService, error: serviceErr } = await db
    .from("services")
    .select("id, minimum_price, maximum_price")
    // A companion offers daily care; the home nursing visit is for nurses only.
    .eq("slug", "elderly-daily-assistance")
    .single();
  expect(serviceErr).toBeNull();
  expect(elderService?.id).toBeTruthy();

  const { data: zoneRow, error: zoneErr } = await db
    .from("zones")
    .select("id")
    .eq("name_en", "Local CI Zone")
    .maybeSingle();
  expect(zoneErr).toBeNull();
  expect(zoneRow?.id).toBeTruthy();

  // What the wizard sends for an elder-care applicant: birth date, gender and care type
  // (one requirement list for submit and approval, 20261217090000). A companion submits
  // without nursing documents; the nursing documents are uploaded after submit (path A).
  await saveSection(client, "personal", {
    legal_name: "مقدم رعاية تجربة",
    date_of_birth: "1988-03-01",
    gender: "female",
  });
  const { data: previousAllow } = await db
    .from("settings")
    .select("value")
    .eq("key", "elder_care_allow_companions")
    .maybeSingle();
  test.info().annotations.push({ type: "restore", description: "elder_care_allow_companions" });
  restoreAllowCompanions = previousAllow ? previousAllow.value : null;
  const allowCompanions = await db
    .from("settings")
    .upsert({ key: "elder_care_allow_companions", value: true }, { onConflict: "key" });
  expect(allowCompanions.error).toBeNull();
  const terms = await client.rpc("provider_set_elder_care_terms", {
    p_care_type: "companion",
    p_skills: [],
  });
  expect(terms.error).toBeNull();
  const { data: visit } = await db
    .from("services")
    .select("id")
    .eq("slug", "elderly-companionship")
    .single();
  const refused = await client.rpc("provider_save_onboarding_section", {
    p_section: "services",
    p_payload: { service_ids: [visit!.id] },
  });
  expect(refused.error?.message).toContain("ELDER_CARE_NURSE_ONLY_SERVICE");
  await saveSection(client, "services", { service_ids: [elderService!.id] });
  await saveSection(client, "coverage", { zone_ids: [zoneRow!.id] });
  await saveSection(client, "review", { confirmed: true });

  // Companion hourly price inside the server range (elder_care_companion_price_range).
  const { data: range } = await db
    .from("settings")
    .select("value")
    .eq("key", "elder_care_companion_price_range")
    .maybeSingle();
  const bounds = (range?.value ?? { min: 100, max: 200 }) as { min: number; max: number };
  const price = Math.round((Number(bounds.min) + Number(bounds.max)) / 2);
  const { error: priceErr } = await db
    .from("provider_services")
    .update({ price_override: price })
    .eq("provider_id", providerId)
    .eq("service_id", elderService!.id);
  expect(priceErr).toBeNull();

  for (const type of ["id_card_front", "id_card_back"] as const) {
    await uploadDocument(client, type);
  }

  const submittable = await client.rpc("provider_onboarding_submittable", {
    p_provider_id: providerId,
  });
  expect(submittable.error).toBeNull();
  expect(submittable.data?.complete).toBe(true);

  const submit = await client.rpc("provider_submit_onboarding");
  expect(submit.error).toBeNull();
  expect(submit.data?.ok).toBe(true);

  const { data: statusRow } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", providerId)
    .single();
  expect(statusRow?.onboarding_status).toMatch(/SUBMITTED|UNDER_REVIEW/);

  for (const type of ["nursing_syndicate_card", "nursing_qualification"] as const) {
    await uploadDocument(client, type);
  }

  const { data: docs } = await db
    .from("provider_documents")
    .select("type, status")
    .eq("provider_id", providerId)
    .in("type", ["nursing_syndicate_card", "nursing_qualification"]);
  expect(docs?.length).toBe(2);
  expect(docs?.every((row) => row.status === "pending")).toBe(true);
});