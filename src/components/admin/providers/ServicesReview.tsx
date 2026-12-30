import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  useAdminUpdateProviderServicePreparationNotes,
  useSetProviderServiceStatus,
} from "@/lib/db/admin-queries";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { normalizePreparationNotes } from "@/lib/provider/preparationNotes";
import { formatProviderPriceWithAmount } from "@/lib/pricing/providerPriceUnit";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { currentLang } from "@/lib/i18n";
import { ReviewCard, ReviewItem, type ItemDecision } from "./ReviewItem";

export function serviceDecision(status: string | null | undefined): ItemDecision {
  if (status === "approved") return "approved";
  return status === "rejected" ? "rejected" : "pending";
}

/** Lifecycle states the provider set after approval (provider_services_status_check). */
const INACTIVE_SERVICE_STATUSES = new Set(["paused", "removed"]);

/** A paused or removed service is not part of the application decision. */
export function isInactiveServiceStatus(status: string | null | undefined): boolean {
  return INACTIVE_SERVICE_STATUSES.has(status ?? "");
}

/**
 * The provider services the admin decides on: paused and removed services keep
 * their stored status and never gate approval (approve-all only updates pending ones).
 */
export function reviewableServices<T extends { status?: string | null }>(rows: T[]): T[] {
  return rows.filter((row) => !isInactiveServiceStatus(row.status));
}

export function serviceName(service: any): string {
  const lang = currentLang() === "ar" ? "ar" : "en";
  return (
    (lang === "ar" ? service?.name_ar || service?.name_en : service?.name_en || service?.name_ar) ??
    ""
  );
}

export function ServicesReview({ provider, canReview }: { provider: any; canReview: boolean }) {
  const { t } = useTranslation();
  const review = useSetProviderServiceStatus();
  const updatePreparationNotes = useAdminUpdateProviderServicePreparationNotes();
  const [preparationDrafts, setPreparationDrafts] = useState<Record<string, string>>({});
  const services = provider.services ?? [];
  if (services.length === 0) return null;
  return (
    <ReviewCard id="admin-provider-services" title={t("adminReview.appliedServices")}>
      <ul className="divide-y divide-border/60">
        {services.map((row: any) => {
          const service = row.service;
          const tutoring = isTutoringCategorySlug(service?.category?.slug);
          // The provider's own price, as the server checks it (provider_onboarding_requirements):
          // price_override, or the online override for online work. providers.hourly_rate is
          // only a placeholder and is never shown. Services with provider_pricing_allowed = false
          // are priced by Famy; on Production babysitting and elder care are provider-priced.
          const famyPriced = service?.provider_pricing_allowed === false;
          const own =
            provider.offering_mode === "online"
              ? (row.online_price_override ?? row.price_override)
              : row.price_override;
          const amount = own == null ? null : Number(own);
          const priceLabel = tutoring
            ? t("adminReview.tutoringPriceBySubject")
            : famyPriced
              ? t("proHome.famyPriceNote")
              : amount == null || !(amount > 0)
                ? t("adminReview.priceNotSet")
                : formatProviderPriceWithAmount(
                    t,
                    amount,
                    service,
                    currentLang() === "ar" ? "ar" : "en",
                  );
          const draft = preparationDrafts[row.id] ?? row.preparation_notes ?? "";
          const dirty =
            (normalizePreparationNotes(draft) ?? "") !==
            (normalizePreparationNotes(row.preparation_notes ?? "") ?? "");
          return (
            <ReviewItem
              key={row.id}
              id={row.id}
              title={serviceName(service)}
              meta={`${priceLabel} · ${String(
                t("admin.provider.serviceStatus." + row.status, t("adminOps.unknown")),
              )}`}
              reason={row.rejection_reason}
              decision={serviceDecision(row.status)}
              canDecide={canReview || row.status === "pending"}
              busy={review.isPending}
              onAccept={() =>
                review.mutate(
                  { providerServiceId: row.id, status: "approved" },
                  {
                    onError: (error) =>
                      toast.error(
                        adminErrorText(t, error, t("admin.provider.approveServiceError")),
                        { duration: 10000 },
                      ),
                  },
                )
              }
              onReject={(reason, done) =>
                review.mutate(
                  { providerServiceId: row.id, status: "rejected", reason },
                  {
                    onSuccess: done,
                    onError: (error) =>
                      toast.error(adminErrorText(t, error, t("admin.provider.rejectServiceError")), {
                        duration: 10000,
                      }),
                  },
                )
              }
            >
              <details className="mt-1">
                <summary className="min-h-11 cursor-pointer py-3 text-[13px] font-semibold text-muted-foreground">
                  {t("pro.profile.preparationNotesLabel")}
                </summary>
                <textarea
                  id={"service-preparation-" + row.id}
                  aria-label={t("pro.profile.preparationNotesLabel")}
                  rows={2}
                  value={draft}
                  onChange={(event) =>
                    setPreparationDrafts((drafts) => ({ ...drafts, [row.id]: event.target.value }))
                  }
                  className="w-full rounded-xl border border-border bg-surface p-3 text-[15px]"
                />
                {dirty ? (
                  <button
                    type="button"
                    disabled={updatePreparationNotes.isPending}
                    onClick={() =>
                      updatePreparationNotes.mutate(
                        { providerServiceId: row.id, notes: normalizePreparationNotes(draft) },
                        {
                          onSuccess: () => {
                            toast.success(t("pro.profile.preparationNotesSaved"));
                            setPreparationDrafts((drafts) => {
                              const next = { ...drafts };
                              delete next[row.id];
                              return next;
                            });
                          },
                          onError: (error) =>
                            toast.error(adminErrorText(t, error, t("common.somethingWentWrong"))),
                        },
                      )
                    }
                    className="focus-ring min-h-11 rounded-xl bg-foreground px-4 text-[13px] font-bold text-background disabled:opacity-50"
                  >
                    {t("common.save")}
                  </button>
                ) : null}
              </details>
            </ReviewItem>
          );
        })}
      </ul>
    </ReviewCard>
  );
}
