/**
 * Tutor home at 390×844 after approval: subjects under review vs ready for bookings.
 */
import {
  test,
  expect,
  snap,
  db,
  openAsProvider,
  newProviderAccount,
  authenticatedClient,
  serviceBySlug,
  providerIdFor,
  JPEG,
} from "./fixtures";
import { decidePendingItems } from "./admin-helpers";

test.use({ viewport: { width: 390, height: 844 } });

async function rpc(
  client: import("@supabase/supabase-js").SupabaseClient,
  fn: string,
  args: Record<string, unknown> = {},
) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function uploadDocument(
  client: import("@supabase/supabase-js").SupabaseClient,
  type: string,
) {
  const prepared = (await rpc(client, "provider_prepare_document_upload", {
    p_type: type,
    p_content_type: "image/jpeg",
    p_size_bytes: 512,
  })) as { path: string };
  await rpc(client, "provider_finalize_document_upload", { p_path: prepared.path, p_type: type });
}

async function quranTeachingIds(serviceId: string) {
  const { data: link, error } = await db
    .from("teaching_subject_services")
    .select("subject_id")
    .eq("service_id", serviceId)
    .limit(1)
    .single();
  if (error) throw error;
  const { data: level, error: lErr } = await db
    .from("service_teaching_levels")
    .select("level_id")
    .eq("service_id", serviceId)
    .limit(1)
    .single();
  if (lErr) throw lErr;
  const { data: curriculum, error: cErr } = await db
    .from("teaching_curricula")
    .select("id")
    .eq("code", "na")
    .single();
  if (cErr) throw cErr;
  return {
    subjectId: link.subject_id as string,
    curriculumId: curriculum.id as string,
    levelId: level.level_id as string,
  };
}

/** Fully approved tutor, then fresh pending teaching rows via reject + provider re-save. */
async function seedApprovedTutorWithPendingTeaching(
  providerId: string,
  c: import("@supabase/supabase-js").SupabaseClient,
  quranId: string,
  teaching: { subjectId: string; curriculumId: string; levelId: string },
) {
  await decidePendingItems(providerId);
  const { data: reviewRow } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", providerId)
    .single();
  const reviewStatus = reviewRow?.onboarding_status;
  if (reviewStatus === "SUBMITTED" || reviewStatus === "UNDER_REVIEW") {
    const { error: approveErr } = await authenticatedClient("admin").rpc(
      "admin_approve_provider_application_all",
      { p_provider_id: providerId },
    );
    if (approveErr)
      throw new Error(`admin_approve_provider_application_all: ${approveErr.message}`);
  } else if (reviewStatus !== "APPROVED") {
    throw new Error(`unexpected onboarding status before approve: ${reviewStatus}`);
  }

  const admin = authenticatedClient("admin");
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await admin.rpc(fn as never, args as never);
    if (error) throw new Error(`${fn}: ${error.message}`);
  };
  const approvedCaps = (
    await db
      .from("provider_teaching_capabilities")
      .select("id, service_id, subject_id, curriculum_id, session_duration_min, session_price")
      .eq("provider_id", providerId)
      .eq("service_id", quranId)
      .eq("status", "approved")
  ).data;
  const byGroup = new Map<string, string[]>();
  for (const row of approvedCaps ?? []) {
    const key = [
      row.service_id,
      row.subject_id,
      row.curriculum_id,
      row.session_duration_min,
      row.session_price,
    ].join("|");
    byGroup.set(key, [...(byGroup.get(key) ?? []), row.id]);
  }
  for (const ids of byGroup.values()) {
    await call("admin_review_teaching_group", {
      p_ids: ids,
      p_status: "rejected",
      p_review_note: "إعادة إرسال للاختبار",
    });
  }

  await rpc(c, "provider_save_teaching_group", {
    p_service_id: quranId,
    p_subject_id: teaching.subjectId,
    p_curriculum_id: teaching.curriculumId,
    p_level_ids: [teaching.levelId],
    p_session_duration_min: 60,
    p_session_price: 400,
  });
}

test("tutor home banners after approval at 390px", async ({ browser }) => {
  test.setTimeout(240_000);
  const account = await newProviderAccount("tutor-home-390");
  const c = account.client;
  const quran = await serviceBySlug("quran-lessons");
  const teaching = await quranTeachingIds(quran.id);

  await rpc(c, "provider_start_onboarding");
  const providerId = await providerIdFor(account.userId);
  await rpc(c, "provider_save_onboarding_section", {
    p_section: "personal",
    p_payload: { legal_name: account.fullName, date_of_birth: "1990-05-01" },
  });
  await rpc(c, "set_my_governorate", { p_governorate: "cairo" });
  await rpc(c, "provider_update_offering_mode", { p_offering_mode: "online" });
  await rpc(c, "provider_save_onboarding_section", {
    p_section: "services",
    p_payload: { service_ids: [quran.id] },
  });
  await rpc(c, "provider_save_teaching_group", {
    p_service_id: quran.id,
    p_subject_id: teaching.subjectId,
    p_curriculum_id: teaching.curriculumId,
    p_level_ids: [teaching.levelId],
    p_session_duration_min: 60,
    p_session_price: 400,
  });
  for (const type of ["id_card_front", "id_card_back", "profile_photo"]) {
    await uploadDocument(c, type);
  }
  const avatarPath = `${account.userId}/avatar.jpg`;
  const uploaded = await c.storage
    .from("avatars")
    .upload(avatarPath, JPEG, { contentType: "image/jpeg", upsert: false });
  if (uploaded.error) throw uploaded.error;
  const avatar = await db
    .from("profiles")
    .update({ avatar_url: avatarPath })
    .eq("id", account.userId);
  if (avatar.error) throw avatar.error;
  await rpc(c, "provider_save_onboarding_section", {
    p_section: "review",
    p_payload: { confirmed: true },
  });
  const submittable = (await rpc(c, "provider_onboarding_submittable", {
    p_provider_id: providerId,
  })) as {
    complete?: boolean;
    missing?: unknown;
  };
  if (!submittable.complete) {
    throw new Error(`application not submittable: ${JSON.stringify(submittable)}`);
  }
  const submitted = (await rpc(c, "provider_submit_onboarding")) as {
    ok?: boolean;
    already_submitted?: boolean;
  };
  if (submitted.ok === false) {
    throw new Error(`provider_submit_onboarding refused: ${JSON.stringify(submitted)}`);
  }

  await seedApprovedTutorWithPendingTeaching(providerId, c, quran.id, teaching);
  const { data: provider } = await db
    .from("providers")
    .select("onboarding_status")
    .eq("id", providerId)
    .single();
  expect(provider?.onboarding_status).toBe("APPROVED");
  const { data: caps } = await db
    .from("provider_teaching_capabilities")
    .select("status")
    .eq("provider_id", providerId);
  expect(caps?.length).toBeGreaterThan(0);
  expect(caps!.every((row) => row.status === "pending")).toBe(true);

  const providerSide = await openAsProvider(browser, account);
  await providerSide.page.goto("/pro", { waitUntil: "networkidle" });
  const pendingBanner = providerSide.page.getByTestId("tutor-teaching-data-banner");
  await expect(pendingBanner).toBeVisible({ timeout: 60_000 });
  await expect(pendingBanner).toContainText("المواد التي أرسلتها قيد مراجعة فريق فامي");
  await snap(providerSide.page, "apply-teaching-tutor-home-pending-review-390");
  await providerSide.context.close();

  await decidePendingItems(providerId);
  await db.from("availability_rules").insert(
    Array.from({ length: 7 }, (_, weekday) => ({
      provider_id: providerId,
      weekday,
      start_time: "08:00",
      end_time: "20:00",
    })),
  );

  const providerReady = await openAsProvider(browser, account);
  await providerReady.page.goto("/pro");
  await expect(providerReady.page.getByTestId("tutor-teaching-data-banner")).toHaveCount(0, {
    timeout: 60_000,
  });
  await snap(providerReady.page, "apply-teaching-tutor-home-ready-390");
  await providerReady.context.close();
});
