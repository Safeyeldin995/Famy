import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test, expect, db, seed } from "./fixtures";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS } from "../fixtures.mjs";
import { saveProviderElderCareTerms } from "../../../src/lib/provider/elderCareTerms";

/**
 * Path B: an already-approved tutor adds elder care, uploads nursing credentials,
 * admin approves them, and the service can activate once nurse verification passes.
 */
test.describe.serial("approved provider elder care", () => {
  test("path B: terms, service request, nursing review, and activation gate", async () => {
    const providerId = seed.providerId;

    const { data: elderService, error: elderErr } = await db
      .from("services")
      .select("id")
      .eq("slug", "elderly-companionship")
      .single();
    expect(elderErr).toBeNull();
    expect(elderService?.id).toBeTruthy();

    const { data: zoneRow } = await db
      .from("zone_providers")
      .select("zone_id")
      .eq("provider_id", providerId)
      .maybeSingle();
    expect(zoneRow?.zone_id).toBeTruthy();
    const { error: zoneLinkErr } = await db
      .from("zone_services")
      .upsert(
        { zone_id: zoneRow!.zone_id, service_id: elderService!.id },
        { onConflict: "zone_id,service_id" },
      );
    expect(zoneLinkErr).toBeNull();

    const { error: genderErr } = await db
      .from("provider_onboarding_details")
      .upsert({ provider_id: providerId, gender: "female" }, { onConflict: "provider_id" });
    expect(genderErr).toBeNull();

    for (const type of ["id_card_front", "id_card_back"] as const) {
      const { data: existing } = await db
        .from("provider_documents")
        .select("id, status")
        .eq("provider_id", providerId)
        .eq("type", type)
        .maybeSingle();
      if (existing?.status === "approved") continue;
      if (existing?.id) {
        await db.from("provider_documents").delete().eq("id", existing.id);
      }
      const { error } = await db.from("provider_documents").insert({
        provider_id: providerId,
        type,
        status: "approved",
        storage_path: `${providerId}/${type}-path-b.jpg`,
      });
      expect(error).toBeNull();
    }

    const tutor = createClient(
      process.env.LOCAL_SUPABASE_URL!,
      process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const signIn = await tutor.auth.signInWithPassword({
      email: LOCAL_CI_USERS.tutor.email,
      password: LOCAL_CI_PASSWORD,
    });
    expect(signIn.error).toBeNull();

    await saveProviderElderCareTerms(tutor, { care_type: "nurse", skills: ["diabetes"] });

    const { data: careRow } = await db
      .from("providers")
      .select("care_type")
      .eq("id", providerId)
      .single();
    expect(careRow?.care_type).toBe("nurse");

    const { error: requestErr } = await tutor.rpc("provider_request_service", {
      p_service_id: elderService!.id,
      p_payload: { price_override: 300 },
      p_idempotency_key: randomUUID(),
    });
    expect(requestErr).toBeNull();

    for (const type of ["nursing_syndicate_card", "nursing_qualification"] as const) {
      const prepared = await tutor.rpc("provider_prepare_document_upload", {
        p_type: type,
        p_content_type: "image/jpeg",
        p_size_bytes: 256,
      });
      expect(prepared.error).toBeNull();
      const path = (prepared.data as { path: string }).path;
      const finalized = await tutor.rpc("provider_finalize_document_upload", {
        p_path: path,
        p_type: type,
      });
      expect(finalized.error).toBeNull();
    }

    const nurseTypes = ["nursing_syndicate_card", "nursing_qualification"] as const;
    const { data: pendingNursing } = await db
      .from("provider_documents")
      .select("status")
      .eq("provider_id", providerId)
      .in("type", [...nurseTypes]);
    expect(pendingNursing?.every((row) => row.status === "pending")).toBe(true);

    const admin = createClient(
      process.env.LOCAL_SUPABASE_URL!,
      process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const adminSignIn = await admin.auth.signInWithPassword({
      email: LOCAL_CI_USERS.admin.email,
      password: LOCAL_CI_PASSWORD,
    });
    expect(adminSignIn.error).toBeNull();

    const { data: nursingDocs } = await db
      .from("provider_documents")
      .select("id, type")
      .eq("provider_id", providerId)
      .in("type", ["nursing_syndicate_card", "nursing_qualification"]);
    expect(nursingDocs?.length).toBe(2);

    for (const doc of nursingDocs ?? []) {
      const { error: reviewErr } = await admin.rpc("admin_review_provider_document", {
        p_document_id: doc.id,
        p_status: "approved",
        p_reason: null,
      });
      expect(reviewErr).toBeNull();
    }

    await expect
      .poll(async () => {
        const { data } = await db
          .from("provider_documents")
          .select("status")
          .eq("provider_id", providerId)
          .in("type", [...nurseTypes]);
        return data?.length === 2 && data.every((row) => row.status === "approved");
      })
      .toBe(true);

    const { data: psRow } = await db
      .from("provider_services")
      .select("id, status")
      .eq("provider_id", providerId)
      .eq("service_id", elderService!.id)
      .single();
    expect(psRow?.id).toBeTruthy();

    const { error: approveErr } = await admin.rpc("admin_set_provider_service_status", {
      p_id: psRow!.id,
      p_status: "approved",
      p_reason: null,
    });
    expect(approveErr).toBeNull();

    const { data: afterRow } = await db
      .from("provider_services")
      .select("status")
      .eq("id", psRow!.id)
      .single();
    expect(afterRow?.status).toBe("approved");
  });
});
