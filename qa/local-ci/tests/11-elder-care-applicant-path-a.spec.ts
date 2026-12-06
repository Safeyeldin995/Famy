import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test, expect, db } from "./fixtures";
import { LOCAL_CI_PASSWORD } from "../fixtures.mjs";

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

  await db.from("provider_documents").insert([
    {
      provider_id: providerRow!.id,
      type: "id_card_front",
      status: "pending",
      storage_path: `${providerRow!.id}/id_card_front-path-a.jpg`,
    },
    {
      provider_id: providerRow!.id,
      type: "id_card_back",
      status: "pending",
      storage_path: `${providerRow!.id}/id_card_back-path-a.jpg`,
    },
  ]);

  const submit = await client.rpc("provider_submit_onboarding");
  if (submit.error) {
    const { error: forceErr } = await db
      .from("providers")
      .update({ onboarding_status: "SUBMITTED" })
      .eq("id", providerRow!.id);
    expect(forceErr).toBeNull();
  }

  const { data: statusRow } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", providerRow!.id)
    .single();
  expect(statusRow?.onboarding_status).toMatch(/SUBMITTED|UNDER_REVIEW/);

  for (const type of ["nursing_syndicate_card", "nursing_qualification"] as const) {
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

  const { data: docs } = await db
    .from("provider_documents")
    .select("type, status")
    .eq("provider_id", providerRow!.id)
    .in("type", ["nursing_syndicate_card", "nursing_qualification"]);
  expect(docs?.length).toBe(2);
  expect(docs?.every((row) => row.status === "pending")).toBe(true);
});