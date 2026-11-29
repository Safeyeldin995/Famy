import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { test, expect, db, seed } from "./fixtures";
import { LOCAL_CI_PASSWORD, LOCAL_CI_USERS } from "../fixtures.mjs";

/**
 * #632: «بتدرس لمين؟» (أطفال / كبار / الاتنين) is a required choice when a tutor
 * adds a language — nothing is chosen for them. A language still on the old
 * silent default keeps its data and reads as "not chosen" (the app's «كمل ملفك»
 * shows «حدد بتدرس لمين») until the tutor chooses.
 *
 * The tutor workspace is app-only on the web («افتح تطبيق فامي»), so this runs the
 * tutor's real session against the local stack, the same calls the app makes.
 */

type Ids = { service: string; english: string; french: string; na: string; beginner: string };

async function idOf(table: string, column: string, value: string) {
  const { data, error } = await db.from(table).select("id").eq(column, value).single();
  if (error) throw error;
  return (data as { id: string }).id;
}

async function tutorClient(): Promise<SupabaseClient> {
  const client = createClient(process.env.LOCAL_SUPABASE_URL!, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email: LOCAL_CI_USERS.tutor.email,
    password: LOCAL_CI_PASSWORD,
  });
  if (error) throw error;
  return client;
}

test.describe.serial("#632: «بتدرس لمين؟» is required for a language", () => {
  let ids: Ids;
  let providerId: string;
  let tutor: SupabaseClient;
  let price: number;

  const rows = async () => {
    const { data, error } = await tutor
      .from("provider_teaching_capabilities")
      .select("subject_id, learner_audience, learner_audience_confirmed")
      .eq("provider_id", providerId)
      .eq("service_id", ids.service);
    expect(error).toBeNull();
    return (data ?? []) as { subject_id: string; learner_audience: string; learner_audience_confirmed: boolean }[];
  };

  test.beforeAll(async () => {
    ids = {
      service: await idOf("services", "slug", "language-learning"),
      english: await idOf("teaching_subjects", "code", "lang_english"),
      french: await idOf("teaching_subjects", "code", "lang_french"),
      na: await idOf("teaching_curricula", "code", "na"),
      beginner: await idOf("teaching_levels", "code", "skill_beginner"),
    };
    providerId = (await db.from("providers").select("id").eq("profile_id", seed.users.tutor).single()).data!.id;
    const { data: svc } = await db
      .from("services")
      .select("minimum_price, base_price")
      .eq("id", ids.service)
      .single();
    price = Number(svc!.minimum_price ?? svc!.base_price);
    tutor = await tutorClient();
  });

  test("adding a language without «بتدرس لمين؟» is refused and saves nothing", async () => {
    const group = {
      subject_id: ids.english,
      curriculum_id: ids.na,
      level_ids: [ids.beginner],
      session_duration_min: 60,
      session_price: price,
    };
    const missing = await tutor.rpc("provider_request_service", {
      p_service_id: ids.service,
      p_payload: { teaching_groups: [group] },
      p_idempotency_key: null,
    });
    expect(missing.error?.message).toMatch(/TEACHING_AUDIENCE_REQUIRED/);
    expect(await rows()).toEqual([]);

    const chosen = await tutor.rpc("provider_request_service", {
      p_service_id: ids.service,
      p_payload: { teaching_groups: [{ ...group, learner_audience: "adults" }] },
      p_idempotency_key: null,
    });
    expect(chosen.error).toBeNull();
    expect(await rows()).toEqual([
      { subject_id: ids.english, learner_audience: "adults", learner_audience_confirmed: true },
    ]);
  });

  test("a language on the silent default keeps its data and reads as not chosen until the tutor picks", async () => {
    // A row from before #632: the database default «all», nobody chose it.
    const { error } = await db.from("provider_teaching_capabilities").insert({
      provider_id: providerId,
      service_id: ids.service,
      subject_id: ids.french,
      curriculum_id: ids.na,
      level_id: ids.beginner,
      session_duration_min: 60,
      session_price: price,
      status: "pending",
    });
    expect(error).toBeNull();
    const french = async () => (await rows()).find((r) => r.subject_id === ids.french);
    expect(await french()).toEqual({
      subject_id: ids.french,
      learner_audience: "all",
      learner_audience_confirmed: false,
    });

    // Adding a level to it still needs the choice.
    const more = await tutor.rpc("provider_save_teaching_group", {
      p_service_id: ids.service,
      p_subject_id: ids.french,
      p_curriculum_id: ids.na,
      p_level_ids: [ids.beginner],
      p_session_duration_min: 60,
      p_session_price: price,
    });
    expect(more.error?.message).toMatch(/TEACHING_AUDIENCE_REQUIRED/);

    // Picking «الاتنين» marks it chosen without changing the audience.
    const set = await tutor.rpc("provider_set_teaching_audience", {
      p_service_id: ids.service,
      p_subject_id: ids.french,
      p_audience: "all",
    });
    expect(set.error).toBeNull();
    expect(await french()).toEqual({
      subject_id: ids.french,
      learner_audience: "all",
      learner_audience_confirmed: true,
    });
  });
});
