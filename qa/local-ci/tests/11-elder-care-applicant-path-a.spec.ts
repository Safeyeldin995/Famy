import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { test, expect, db } from "./fixtures";
import { LOCAL_CI_PASSWORD } from "../fixtures.mjs";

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

  const { error: phoneErr } = await db
    .from("profiles")
    .update({ phone: "01008887766" })
    .eq("id", userId!);
  expect(phoneErr).toBeNull();

  const { data: elderService, error: serviceErr } = await db
    .from("services")
    .select("id, minimum_price, maximum_price")
    .eq("slug", "elderly-companionship")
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

  await saveSection(client, "personal", { legal_name: "مقدم رعاية تجربة" });
  await saveSection(client, "services", { service_ids: [elderService!.id] });
  await saveSection(client, "coverage", { zone_ids: [zoneRow!.id] });
  await saveSection(client, "review", { confirmed: true });

  const price = Math.max(250, Number(elderService!.minimum_price ?? 220));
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