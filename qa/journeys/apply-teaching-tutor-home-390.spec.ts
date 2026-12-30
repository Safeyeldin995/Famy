/**
 * Tutor home at 390×844 after approval: subjects under review vs ready for bookings.
 */
import {
  test,
  expect,
  snap,
  db,
  openAs,
  openAsProvider,
  newProviderAccount,
  acceptAllItems,
  serviceBySlug,
  providerIdFor,
} from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

async function rpc(client: import("@supabase/supabase-js").SupabaseClient, fn: string, args: Record<string, unknown> = {}) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function uploadDocument(client: import("@supabase/supabase-js").SupabaseClient, type: string) {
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
  await rpc(c, "provider_save_onboarding_section", { p_section: "review", p_payload: { confirmed: true } });
  await rpc(c, "provider_submit_onboarding");

  await db
    .from("providers")
    .update({ onboarding_status: "APPROVED", is_verified: true })
    .eq("id", providerId);
  await db
    .from("provider_services")
    .update({ status: "approved" })
    .eq("provider_id", providerId)
    .eq("service_id", quran.id);
  const capReset = await db
    .from("provider_teaching_capabilities")
    .update({ status: "pending" })
    .eq("provider_id", providerId)
    .select("id");
  expect(capReset.error).toBeNull();
  expect(capReset.data?.length).toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const { data: ps } = await db
        .from("provider_services")
        .select("status")
        .eq("provider_id", providerId)
        .eq("service_id", quran.id)
        .single();
      const { data: caps } = await db
        .from("provider_teaching_capabilities")
        .select("status")
        .eq("provider_id", providerId);
      return (
        ps?.status === "approved" &&
        !!caps?.length &&
        caps.every((row) => row.status === "pending")
      );
    })
    .toBe(true);

  const providerSide = await openAsProvider(browser, account);
  await providerSide.page.goto("/pro", { waitUntil: "networkidle" });
  const pendingBanner = providerSide.page.getByTestId("tutor-teaching-data-banner");
  await expect(pendingBanner).toBeVisible({ timeout: 60_000 });
  await expect(pendingBanner).toContainText("المواد التي أرسلتها قيد مراجعة فريق فامي");
  await snap(providerSide.page, "apply-teaching-tutor-home-pending-review-390");
  await providerSide.context.close();

  const admin = await openAs(browser, "admin");
  await admin.page.goto(`/admin/provider/${providerId}`);
  await acceptAllItems(admin.page);
  await admin.page.getByRole("button", { name: "اعتماد الطلب" }).click();
  await admin.page.getByRole("dialog").getByRole("button", { name: "اعتماد الطلب" }).click();
  await expect(admin.page.getByText("تمت الموافقة على الطلب والخدمات ومجموعات المواد")).toBeVisible({
    timeout: 30_000,
  });
  await db.from("availability_rules").insert(
    Array.from({ length: 7 }, (_, weekday) => ({
      provider_id: providerId,
      weekday,
      start_time: "08:00",
      end_time: "20:00",
    })),
  );
  await admin.context.close();

  const providerReady = await openAsProvider(browser, account);
  await providerReady.page.goto("/pro");
  await expect(providerReady.page.getByTestId("tutor-teaching-data-banner")).toHaveCount(0, {
    timeout: 60_000,
  });
  await snap(providerReady.page, "apply-teaching-tutor-home-ready-390");
  await providerReady.context.close();
});