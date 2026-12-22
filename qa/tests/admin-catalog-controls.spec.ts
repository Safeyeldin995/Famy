import { test, expect, type Page } from "@playwright/test";
import path from "path";
import { supabaseAdmin } from "../admin-client.mjs";
import { readRegistry, registerE2eRunResource } from "../registry.mjs";
import { captureErrors } from "./helpers";
import {
  assertSafeGlobalMutationTarget,
  registerRestoration,
  restoreRestoration,
} from "../restoration-registry.mjs";
import { authenticatedClient } from "../authenticated-client.mjs";
import { completeProviderOnboarding } from "./onboarding-fixtures.mjs";
import { resetRegistryProviderToDraft } from "./registry-fixtures.mjs";

test.use({ storageState: path.resolve(process.cwd(), "qa/.auth/admin.json") });

async function assertClean(
  page: Page,
  readErrors: ReturnType<typeof captureErrors>["readErrors"],
) {
  await page.waitForLoadState("networkidle");
  const errors = readErrors();
  expect(errors.console).toEqual([]);
  expect(errors.network.filter((entry) => !entry.includes("favicon"))).toEqual(
    [],
  );
}

function cleanupError(label: string, error: unknown) {
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String(error.message)
      : String(error);
  return new Error(`${label}: ${message}`, {
    cause: error,
  });
}

async function collectCleanupError(
  errors: Error[],
  label: string,
  task: () => Promise<{ error?: unknown } | void>,
) {
  try {
    const result = await task();
    if (result?.error) {
      errors.push(cleanupError(label, result.error));
    }
  } catch (error) {
    errors.push(cleanupError(label, error));
  }
}

function throwAfterCleanup(
  testError: unknown,
  cleanupErrors: Error[],
  cleanupMessage: string,
) {
  if (testError && cleanupErrors.length > 0) {
    const originalError =
      testError instanceof Error ? testError : new Error(String(testError));
    throw new AggregateError(
      [originalError, ...cleanupErrors],
      `${cleanupMessage} The test also failed.`,
    );
  }
  if (cleanupErrors.length > 0) {
    throw new AggregateError(cleanupErrors, cleanupMessage);
  }
  if (testError) {
    throw testError;
  }
}

async function createPaymentMethod(page: Page, code: string, name: string) {
  await page.getByRole("button", { name: /^new method$/i }).click();
  await page.getByLabel(/^code$/i).fill(code);
  await page.getByLabel(/^english name$/i).fill(name);
  await page.getByLabel(/^arabic name$/i).fill(`QA_ ${name} ar`);
  const submit = page.getByRole("button", { name: /^create method$/i });
  await expect(submit).toBeEnabled();
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes("/rest/v1/payment_methods") &&
        response.request().method() === "POST",
    ),
    submit.click(),
  ]);
  await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();
}

test("payment method edit, activation, default, and ordering persist", async ({
  page,
}, testInfo) => {
  test.slow();
  assertSafeGlobalMutationTarget(testInfo.project.use.baseURL);
  const { readErrors } = captureErrors(page);
  const suffix = Date.now();
  const codeA = `qa_pm_a_${suffix}`;
  const codeB = `qa_pm_b_${suffix}`;
  const nameA = `QA_ payment A ${suffix}`;
  const nameB = `QA_ payment B ${suffix}`;
  const { data: originalDefaults, error: defaultsError } = await supabaseAdmin
    .from("payment_methods")
    .select("id,is_default")
    .order("id");
  expect(defaultsError).toBeNull();
  expect(
    originalDefaults,
    "payment default state must be snapshotted before mutation",
  ).toBeTruthy();
  const restorationId = `payment-defaults-${suffix}`;
  registerRestoration({
    id: restorationId,
    type: "payment_defaults",
    rows: originalDefaults,
  });
  let createdIds: string[] = [];

  try {
    await page.goto("/admin/payment-methods");
    await createPaymentMethod(page, codeA, nameA);
    await createPaymentMethod(page, codeB, nameB);

    let rowA = page.getByRole("row").filter({ hasText: codeA });
    let rowB = page.getByRole("row").filter({ hasText: codeB });
    await rowA.getByRole("button", { name: /^edit$/i }).click();
    rowA = page
      .locator(`input[value="${codeA}"]`)
      .locator("xpath=ancestor::section[1]");
    await rowA.getByLabel(/^english name$/i).fill(`${nameA} edited`);
    await rowA.getByRole("button", { name: /^save$/i }).click();
    await expect(page.getByRole("row").filter({ hasText: `${nameA} edited` })).toBeVisible();

    rowB = page.getByRole("row").filter({ hasText: codeB });
    await rowB.getByRole("button", { name: /set default/i }).click();
    const defaultDialog = page.getByRole("dialog");
    await defaultDialog.getByRole("button", { name: /set default/i }).click();
    await expect(rowB).toContainText(/default/i);

    const moveUp = rowB.getByRole("button", { name: /move up/i });
    await expect(moveUp).toBeEnabled();
    await moveUp.click();
    await expect(moveUp).toBeEnabled();

    rowA = page.getByRole("row").filter({ hasText: codeA });
    await rowA.getByRole("button", { name: /^deactivate$/i }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^deactivate$/i })
      .click();
    await expect(rowA).toContainText(/inactive/i);
    await rowA.getByRole("button", { name: /^activate$/i }).click();

    await page.waitForLoadState("networkidle");
    await page.reload();
    const { data: stored } = await supabaseAdmin
      .from("payment_methods")
      .select("id,code,name_en,is_active,is_default,display_order")
      .in("code", [codeA, codeB])
      .order("display_order");
    const storedA = stored!.find((method) => method.code === codeA)!;
    const storedB = stored!.find((method) => method.code === codeB)!;
    createdIds = [storedA.id, storedB.id];
    expect(storedA).toMatchObject({
      name_en: `${nameA} edited`,
      is_active: true,
    });
    expect(storedB.is_default).toBe(true);
    expect(storedB.display_order).toBeLessThan(storedA.display_order);
    const beforeFailedSwap = stored!.map(({ id, display_order }) => ({
      id,
      display_order,
    }));
    const { error: forcedFailure } = await authenticatedClient("admin").rpc(
      "admin_swap_payment_method_order",
      {
        p_first_id: storedA.id,
        p_second_id: "00000000-0000-0000-0000-000000000000",
      },
    );
    expect(forcedFailure, "a missing swap target must fail").toBeTruthy();
    const { data: afterFailedSwap } = await supabaseAdmin
      .from("payment_methods")
      .select("id,display_order")
      .in("id", [storedA.id, storedB.id])
      .order("display_order");
    expect(afterFailedSwap).toEqual(beforeFailedSwap);
    const { error: customerDenied } = await authenticatedClient("customer").rpc(
      "admin_swap_payment_method_order",
      {
        p_first_id: storedA.id,
        p_second_id: storedB.id,
      },
    );
    expect(customerDenied?.code).toBe("42501");
    const { data: afterDeniedSwap } = await supabaseAdmin
      .from("payment_methods")
      .select("id,display_order")
      .in("id", [storedA.id, storedB.id])
      .order("display_order");
    expect(afterDeniedSwap).toEqual(beforeFailedSwap);
    const { count: auditCount } = await supabaseAdmin
      .from("audit_logs")
      .select("id", { head: true, count: "exact" })
      .eq("entity", "payment_methods")
      .in("entity_id", [storedA.id, storedB.id]);
    expect(auditCount).toBeGreaterThanOrEqual(7);
    await assertClean(page, readErrors);
  } finally {
    await restoreRestoration(restorationId);
    if (createdIds.length)
      await supabaseAdmin.from("payment_methods").delete().in("id", createdIds);
    else
      await supabaseAdmin
        .from("payment_methods")
        .delete()
        .in("code", [codeA, codeB]);
    const { data: restoredDefaults } = await supabaseAdmin
      .from("payment_methods")
      .select("id")
      .eq("is_default", true)
      .order("id");
    expect(restoredDefaults?.map((row) => row.id)).toEqual(
      originalDefaults!.filter((row) => row.is_default).map((row) => row.id),
    );
  }
});

test("service pricing, activation, and requirement controls persist", async ({
  page,
}) => {
  test.slow();
  const { readErrors } = captureErrors(page);
  const suffix = Date.now();
  const slug = `qa-admin-service-${suffix}`;
  const serviceName = `QA_ admin service ${suffix}`;
  const requirementName = `QA_ requirement ${suffix}`;
  const secondRequirementName = `QA_ requirement second ${suffix}`;
  let serviceId: string | undefined;
  let testError: unknown;

  try {
    await page.goto("/admin/services");
    const newService = page.getByRole("button", { name: /^new service$/i });
    await expect(newService).toBeEnabled({ timeout: 20_000 });
    await newService.click();
    const createForm = page.getByRole("dialog");
    await createForm.getByLabel(/^english name$/i).fill(serviceName);
    await createForm.getByLabel(/^arabic name$/i).fill("QA_ service ar");
    await createForm.getByLabel(/^slug$/i).fill(slug);
    await createForm.getByLabel(/base price/i).fill("120");
    await createForm.getByLabel(/duration/i).fill("45");
    const createServiceButton = createForm.getByRole("button", {
      name: /^create service$/i,
    });
    const [createServiceResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/rest/v1/services") &&
          response.request().method() === "POST",
      ),
      createServiceButton.click(),
    ]);
    const createServiceBody = await createServiceResponse.text();
    expect(createServiceResponse.ok(), createServiceBody).toBe(true);
    const createdService = JSON.parse(createServiceBody);
    serviceId = createdService.id;
    expect(createdService).toMatchObject({ slug, name_en: serviceName });
    registerE2eRunResource("serviceIds", serviceId!);

    const { data: persistedService, error: persistedServiceError } =
      await supabaseAdmin
        .from("services")
        .select("id,slug,name_en,is_active")
        .eq("id", serviceId!)
        .single();
    expect(persistedServiceError).toBeNull();
    expect(persistedService).toMatchObject({
      id: serviceId,
      slug,
      name_en: serviceName,
      is_active: true,
    });

    let serviceCard = page
      .getByRole("row")
      .filter({ hasText: serviceName })
      .first();
    await expect(serviceCard).toContainText(serviceName);
    await serviceCard
      .getByRole("button", { name: /^edit$/i })
      .first()
      .click();
    serviceCard = page.getByRole("dialog");
    await serviceCard.getByLabel(/minimum price/i).fill("100");
    await serviceCard.getByLabel(/maximum price/i).fill("250");
    await serviceCard.getByLabel(/max.*extras/i).fill("50");
    await serviceCard
      .getByRole("button", { name: /^save$/i })
      .first()
      .click();
    await page
      .getByRole("row")
      .filter({ hasText: serviceName })
      .getByRole("button", { name: /^details/i })
      .click();
    serviceCard = page.getByRole("dialog");

    await serviceCard.getByRole("button", { name: /add requirement/i }).click();
    await serviceCard.getByPlaceholder(/code/i).fill(`qa_req_${suffix}`);
    await serviceCard.getByPlaceholder(/^english name$/i).fill(requirementName);
    await serviceCard
      .getByPlaceholder(/^arabic name$/i)
      .fill("QA_ requirement ar");
    await serviceCard.getByRole("button", { name: /^add$/i }).click();
    await expect(serviceCard.getByText(requirementName)).toBeVisible();

    const { data: service } = await supabaseAdmin
      .from("services")
      .select("*")
      .eq("id", serviceId!)
      .single();
    const { data: firstRequirement } = await supabaseAdmin
      .from("service_requirements")
      .select("*")
      .eq("service_id", service!.id)
      .eq("name_en", requirementName)
      .single();
    const { data: secondRequirement } = await supabaseAdmin
      .from("service_requirements")
      .insert({
        service_id: service!.id,
        code: `qa_req_second_${suffix}`,
        name_en: secondRequirementName,
        name_ar: "QA_ requirement second ar",
        requirement_type: "other",
        required_for_provider_approval: false,
        required_during_booking: false,
        fulfillment_mode: "provider",
        provider_extra_fee: 0,
        evidence_required: false,
        is_active: true,
        sort_order: firstRequirement!.sort_order + 1,
      })
      .select()
      .single();

    await page.reload();
    const serviceRow = page.getByRole("row").filter({ hasText: serviceName });
    await serviceRow.getByRole("button", { name: /^details/i }).click();
    serviceCard = page.getByRole("dialog");
    let requirementRow = serviceCard
      .getByRole("listitem")
      .filter({ hasText: requirementName });
    await requirementRow.getByRole("button", { name: /^edit$/i }).click();
    requirementRow = page
      .locator(`input[value="qa_req_${suffix}"]`)
      .locator("xpath=ancestor::li[1]");
    await requirementRow
      .getByPlaceholder(/^english name$/i)
      .fill(`${requirementName} edited`);
    await requirementRow.getByRole("button", { name: /^save$/i }).click();
    requirementRow = serviceCard
      .getByRole("listitem")
      .filter({
        has: page.getByText(`${requirementName} edited`, { exact: true }),
      })
      .last();
    await requirementRow.getByRole("button", { name: /^deactivate$/i }).click();
    await expect(requirementRow).toContainText(/inactive/i);
    await requirementRow.getByRole("button", { name: /move down/i }).click();

    await page.keyboard.press("Escape");
    await serviceRow.getByRole("button", { name: /^deactivate$/i }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^confirm$/i })
      .click();
    await expect(serviceRow).toContainText(/inactive/i);
    await serviceRow.getByRole("button", { name: /^activate$/i }).click();

    await page.waitForLoadState("networkidle");
    await page.reload();
    const { data: storedService } = await supabaseAdmin
      .from("services")
      .select("*")
      .eq("id", service!.id)
      .single();
    expect(storedService).toMatchObject({
      minimum_price: 100,
      maximum_price: 250,
      maximum_extras_total: 50,
      is_active: true,
    });
    const { data: storedRequirements } = await supabaseAdmin
      .from("service_requirements")
      .select("id,name_en,is_active,sort_order")
      .in("id", [firstRequirement!.id, secondRequirement!.id])
      .order("sort_order");
    expect(storedRequirements![0].id).toBe(secondRequirement!.id);
    expect(storedRequirements![1]).toMatchObject({
      id: firstRequirement!.id,
      name_en: `${requirementName} edited`,
      is_active: false,
    });
    const requirementOrder = storedRequirements!.map(({ id, sort_order }) => ({
      id,
      sort_order,
    }));
    const { error: failedRequirementSwap } = await authenticatedClient(
      "admin",
    ).rpc("admin_swap_service_requirement_order", {
      p_first_id: firstRequirement!.id,
      p_second_id: "00000000-0000-0000-0000-000000000000",
    });
    expect(
      failedRequirementSwap,
      "a missing requirement target must fail atomically",
    ).toBeTruthy();
    const { data: unchangedRequirements } = await supabaseAdmin
      .from("service_requirements")
      .select("id,sort_order")
      .in("id", [firstRequirement!.id, secondRequirement!.id])
      .order("sort_order");
    expect(unchangedRequirements).toEqual(requirementOrder);
    const { count: serviceAudits } = await supabaseAdmin
      .from("audit_logs")
      .select("id", { head: true, count: "exact" })
      .eq("entity", "services")
      .eq("entity_id", service!.id);
    expect(serviceAudits).toBeGreaterThanOrEqual(4);
    await assertClean(page, readErrors);
  } catch (error) {
    testError = error;
  } finally {
    const cleanupErrors: Error[] = [];
    if (serviceId) {
      await collectCleanupError(
        cleanupErrors,
        "delete service requirements",
        () =>
          supabaseAdmin
            .from("service_requirements")
            .delete()
            .eq("service_id", serviceId),
      );
      await collectCleanupError(cleanupErrors, "deactivate service", () =>
        supabaseAdmin
          .from("services")
          .update({ is_active: false })
          .eq("id", serviceId),
      );
      await collectCleanupError(cleanupErrors, "delete service", () =>
        supabaseAdmin.from("services").delete().eq("id", serviceId),
      );
    } else {
      await collectCleanupError(
        cleanupErrors,
        "deactivate service by slug",
        () =>
          supabaseAdmin
            .from("services")
            .update({ is_active: false })
            .eq("slug", slug),
      );
      await collectCleanupError(cleanupErrors, "delete service by slug", () =>
        supabaseAdmin.from("services").delete().eq("slug", slug),
      );
    }

    throwAfterCleanup(
      testError,
      cleanupErrors,
      "Admin service fixture cleanup failed.",
    );
  }
});

test("promo edit and activation persist without a silent scope write", async ({
  page,
}) => {
  const { readErrors } = captureErrors(page);
  const code = `QA_ADMIN_PROMO_${Date.now()}`;
  await page.goto("/admin/promo-codes");
  await page.getByRole("button", { name: /^new promo code$/i }).click();
  await page.getByLabel(/^code$/i).fill(code);
  await page
    .getByLabel(/discount \(egp\)|discount value|fixed amount/i)
    .first()
    .fill("15");
  await page.getByRole("button", { name: /^create promo code$/i }).click();
  let row = page.getByRole("row").filter({ hasText: code });
  await row.getByRole("button", { name: /^edit$/i }).click();
  row = page.locator(`input[value="${code}"]`).locator("xpath=ancestor::section[1]");
  const description = `QA_ promo edited ${Date.now()}`;
  await row.getByLabel(/english description/i).fill(description);
  await row.getByRole("button", { name: /^save$/i }).click();
  row = page.getByRole("row").filter({ hasText: code });
  await expect(row).toContainText(description);
  await row.getByRole("button", { name: /^deactivate$/i }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^deactivate$/i })
    .click();
  await expect(row).toContainText(/inactive/i);
  await row.getByRole("button", { name: /^activate$/i }).click();
  await page.waitForLoadState("networkidle");
  await page.reload();

  const { data: stored } = await supabaseAdmin
    .from("promo_codes")
    .select("*")
    .eq("code", code)
    .single();
  expect(stored).toMatchObject({
    description_en: description,
    is_active: true,
  });
  const { count } = await supabaseAdmin
    .from("audit_logs")
    .select("id", { head: true, count: "exact" })
    .eq("entity", "promo_codes")
    .eq("entity_id", stored!.id);
  expect(count).toBeGreaterThanOrEqual(4);
  await assertClean(page, readErrors);
  await supabaseAdmin.from("promo_codes").delete().eq("id", stored!.id);
});

test("zone edit, activation, and service/provider coverage persist", async ({
  page,
}) => {
  test.slow();
  const { readErrors } = captureErrors(page);
  const suffix = Date.now();
  const name = `QA_zone_controls_${suffix}`;
  let zoneId: string | undefined;
  let providerUserId: string | undefined;
  let testError: unknown;

  try {
    const { data: zone, error: zoneError } = await supabaseAdmin
      .from("zones")
      .insert({
        name_en: name,
        name_ar: "QA zone controls ar",
        boundary_type: "circle",
        center_lat: 30.05,
        center_lng: 31.0,
        radius_km: 2,
        travel_fee: 5,
        is_active: true,
      })
      .select()
      .single();
    expect(zoneError).toBeNull();
    expect(zone).toBeTruthy();
    zoneId = zone!.id;
    registerE2eRunResource("zoneIds", zoneId);

    const providerUser = readRegistry().users.find(
      (user) => user.key === "provider",
    );
    if (!providerUser?.userId) {
      throw new Error(
        "Registry provider user missing. Run Playwright global setup first.",
      );
    }
    providerUserId = providerUser.userId;

    const { data: service } = await supabaseAdmin
      .from("services")
      .select("id,name_en")
      .eq("is_active", true)
      .limit(1)
      .single();
    await completeProviderOnboarding(providerUserId);
    const { data: provider } = await supabaseAdmin
      .from("providers")
      .select("id,is_verified,is_active,onboarding_status")
      .eq("profile_id", providerUser!.userId)
      .single();
    expect(provider?.onboarding_status).toBe("APPROVED");

    await page.goto("/admin/zones");
    let row = page.getByRole("row").filter({ hasText: name });
    await row.getByRole("button", { name: /^edit$/i }).click();
    row = page
      .locator(`input[value="${name}"]`)
      .locator("xpath=ancestor::section[1]");
    await row.getByLabel(/travel fee/i).fill("17");
    await row.getByRole("button", { name: /^save$/i }).click();
    row = page.getByRole("row").filter({ hasText: name });
    await row.getByRole("button", { name: /^deactivate$/i }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^confirm$/i })
      .click();
    await expect(row).toContainText(/inactive/i);
    await row.getByRole("button", { name: /^activate$/i }).click();
    await row.getByRole("button", { name: /^coverage$/i }).click();
    const coverage = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name, exact: true }) });
    const serviceCheckbox = coverage.getByLabel(service!.name_en);
    const providerCheckbox = coverage.getByLabel("QA_provider_e2e");
    await expect(serviceCheckbox).toBeEnabled();
    await serviceCheckbox.click();
    await expect(serviceCheckbox).toBeChecked();
    await expect(providerCheckbox).toBeEnabled();
    const [providerCoverageResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/rest/v1/zone_providers") &&
          response.request().method() === "POST",
      ),
      providerCheckbox.click(),
    ]);
    expect(
      providerCoverageResponse.ok(),
      `provider coverage failed: ${providerCoverageResponse.status()} ${await providerCoverageResponse.text()}`,
    ).toBe(true);
    await expect(providerCheckbox).toBeChecked();
    await page.waitForLoadState("networkidle");
    await page.reload();

    const { data: stored } = await supabaseAdmin
      .from("zones")
      .select("travel_fee,is_active")
      .eq("id", zone!.id)
      .single();
    expect(stored).toMatchObject({ travel_fee: 17, is_active: true });
    const { count: serviceCoverage } = await supabaseAdmin
      .from("zone_services")
      .select("zone_id", { count: "exact", head: true })
      .eq("zone_id", zone!.id)
      .eq("service_id", service!.id);
    const { count: providerCoverage } = await supabaseAdmin
      .from("zone_providers")
      .select("zone_id", { count: "exact", head: true })
      .eq("zone_id", zone!.id)
      .eq("provider_id", provider!.id);
    expect(serviceCoverage).toBe(1);
    expect(providerCoverage).toBe(1);
    const { count: audits } = await supabaseAdmin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("entity", "zones")
      .eq("entity_id", zone!.id);
    expect(audits).toBeGreaterThanOrEqual(3);
    await assertClean(page, readErrors);
  } catch (error) {
    testError = error;
  } finally {
    const cleanupErrors: Error[] = [];
    if (zoneId) {
      await collectCleanupError(
        cleanupErrors,
        "delete zone service coverage",
        () =>
          supabaseAdmin.from("zone_services").delete().eq("zone_id", zoneId),
      );
      await collectCleanupError(
        cleanupErrors,
        "delete zone provider coverage",
        () =>
          supabaseAdmin.from("zone_providers").delete().eq("zone_id", zoneId),
      );
      await collectCleanupError(cleanupErrors, "deactivate zone", () =>
        supabaseAdmin
          .from("zones")
          .update({ is_active: false })
          .eq("id", zoneId),
      );
      await collectCleanupError(cleanupErrors, "delete zone", () =>
        supabaseAdmin.from("zones").delete().eq("id", zoneId),
      );
    }

    if (providerUserId) {
      await collectCleanupError(
        cleanupErrors,
        "restore registry provider",
        async () => {
          await resetRegistryProviderToDraft(providerUserId);
        },
      );
    }

    throwAfterCleanup(
      testError,
      cleanupErrors,
      "Admin zone fixture cleanup failed.",
    );
  }
});
