import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { OpsCard, opsDanger, opsPrimary } from "@/components/admin/ops/OpsKit";
import { QueryError } from "@/components/famio/QueryError";
import {
  useAdminProviderServiceRequest,
  useReviewProviderServiceRequest,
} from "@/lib/db/admin-service-request-queries";
import { useAdminEvidenceSignedUrl } from "@/lib/db/admin-queries";
import { formatEGP } from "@/lib/format/egp";
import { formatProviderPriceWithAmount } from "@/lib/pricing/providerPriceUnit";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import {
  providerServiceStatusI18nKey,
  type ProviderServiceRowStatus,
} from "@/lib/provider/providerServiceGroups";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { currentLang } from "@/lib/i18n";

export const Route = createFileRoute("/admin/service-request/$id")({
  component: AdminServiceRequestReview,
});

function ageGroupLabel(t: (key: string) => string, code: string) {
  const key = `babysittingBooking.ageGroups.${code}`;
  const label = t(key);
  return label === key ? code : label;
}

function capabilityStatusLabel(t: (key: string) => string, status: unknown) {
  const raw = String(status ?? "");
  if (!raw) return "—";
  return t(providerServiceStatusI18nKey(raw as ProviderServiceRowStatus));
}

export function capabilityLinePrice(price: unknown, lang: "ar" | "en"): string {
  if (price == null || price === "") return "—";
  const n = Number(price);
  if (!Number.isFinite(n)) return "—";
  return formatEGP(n, undefined, lang);
}

function AdminServiceRequestReview() {
  const { id } = Route.useParams();
  const { t } = useTranslation();
  const lang = currentLang() === "ar" ? "ar" : "en";
  const q = useAdminProviderServiceRequest(id);
  const review = useReviewProviderServiceRequest(id);
  const signUrl = useAdminEvidenceSignedUrl();
  const [reason, setReason] = useState("");
  const nav = useNavigate();
  const money = (n: number) => formatEGP(n, undefined, lang);

  if (q.isLoading) return <p className="px-4 py-5 text-sm sm:px-7">{t("common.loading")}</p>;
  if (q.isError)
    return (
      <InputErrorWrapper>
        <QueryError onRetry={() => q.refetch()} />
      </InputErrorWrapper>
    );

  const payload = q.data ?? {};
  const ps = payload.provider_service as {
    id: string;
    status: string;
    price_override?: number | null;
  };
  const provider = payload.provider as {
    profile?: { full_name?: string; phone?: string };
    max_children_per_booking?: number | null;
  };
  const service = payload.service as {
    slug?: string | null;
    name_en?: string;
    name_ar?: string;
    category_slug?: string;
    pricing_model?: string | null;
    duration_min?: number | null;
    fixed_start_time?: string | null;
    minimum_price?: number | null;
    maximum_price?: number | null;
  };
  const caps = (payload.teaching_capabilities as Array<Record<string, unknown>>) ?? [];
  const reqs = (payload.requirement_fulfillments as Array<Record<string, unknown>>) ?? [];
  const ageGroups = (payload.age_group_capabilities as Array<Record<string, unknown>>) ?? [];

  const serviceName =
    lang === "ar" ? (service.name_ar ?? service.name_en) : (service.name_en ?? service.name_ar);

  const openEvidence = async (path: string) => {
    try {
      const url = await signUrl.mutateAsync(path);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      toast.error(t("common.somethingWentWrong"));
    }
  };

  return (
    <AdminPage>
      <AdminBackLink to="/admin/service-requests" label={t("adminServiceRequest.listTitle")} />
      <AdminPageHeader title={t("adminServiceRequest.reviewTitle")} />
      <p className="text-sm font-semibold text-muted-foreground">{serviceName}</p>
      <p className="text-sm text-muted-foreground">{provider.profile?.full_name}</p>

      {!isTutoringCategorySlug(service.category_slug) && ps.price_override != null && (
        <OpsCard title={t("adminServiceRequest.price")}>
          <p className="text-sm font-bold tabular-nums">
            {formatProviderPriceWithAmount(t, ps.price_override, service, lang)}
          </p>
        </OpsCard>
      )}

      {service.category_slug === "babysitting" && (
        <OpsCard title={t("adminServiceRequest.babysitting")}>
          <p className="text-sm">
            {t("adminServiceRequest.maxChildren")}: {provider.max_children_per_booking ?? "—"}
          </p>
          <ul className="mt-2 list-disc ps-5 text-sm">
            {ageGroups.map((row) => (
              <li key={String(row.id ?? row.age_group_code)}>
                {ageGroupLabel(t, String(row.age_group_code ?? ""))}
              </li>
            ))}
          </ul>
        </OpsCard>
      )}

      {caps.length > 0 && (
        <OpsCard title={t("adminServiceRequest.teaching")}>
          <ul className="space-y-2 text-sm">
            {caps.map((cap) => (
              <li key={String(cap.id)} className="rounded-xl border border-border/60 p-3">
                <p>
                  {t("adminServiceRequest.capabilityLine", {
                    duration: cap.session_duration_min,
                    price: capabilityLinePrice(cap.session_price, lang),
                    status: capabilityStatusLabel(t, cap.status),
                  })}
                </p>
              </li>
            ))}
          </ul>
        </OpsCard>
      )}

      {reqs.length > 0 && (
        <OpsCard title={t("adminServiceRequest.requirements")}>
          <ul className="space-y-2 text-sm">
            {reqs.map((row, idx) => {
              const requirement = row.requirement as { name_en?: string; name_ar?: string };
              const fulfillment = row.fulfillment as {
                evidence_storage_path?: string | null;
              } | null;
              const label =
                lang === "ar"
                  ? (requirement?.name_ar ?? requirement?.name_en)
                  : (requirement?.name_en ?? requirement?.name_ar);
              return (
                <li key={idx} className="rounded-xl border border-border/60 p-3">
                  <p className="font-semibold">{label}</p>
                  {fulfillment?.evidence_storage_path && (
                    <button
                      type="button"
                      className="mt-1 text-xs font-bold text-brand-text"
                      onClick={() => openEvidence(fulfillment.evidence_storage_path!)}
                    >
                      {t("adminServiceRequest.viewEvidence")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </OpsCard>
      )}

      {ps.status === "pending" && (
        <OpsCard>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
            <button
              type="button"
              disabled={review.isPending}
              className={`${opsPrimary} w-full sm:w-auto`}
              onClick={() =>
                review.mutate(
                  { status: "approved" },
                  {
                    onSuccess: () => {
                      toast.success(t("adminServiceRequest.approved"));
                      void nav({ to: "/admin/service-requests" });
                    },
                    onError: () => toast.error(t("admin.provider.approveServiceError")),
                  },
                )
              }
            >
              {t("adminReview.approve")}
            </button>
            <div className="min-w-0 flex-1 space-y-2">
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("adminReview.rejectServicePlaceholder")}
                className="w-full rounded-xl border border-border p-3 text-sm"
              />
              <button
                type="button"
                disabled={!reason.trim() || review.isPending}
                className={`${opsDanger} w-full sm:w-auto`}
                onClick={() =>
                  review.mutate(
                    { status: "rejected", reason: reason.trim() },
                    {
                      onSuccess: () => {
                        toast.success(t("adminServiceRequest.rejected"));
                        void nav({ to: "/admin/service-requests" });
                      },
                      onError: () => toast.error(t("admin.provider.rejectServiceError")),
                    },
                  )
                }
              >
                {t("adminReview.reject")}
              </button>
            </div>
          </div>
        </OpsCard>
      )}
    </AdminPage>
  );
}

function InputErrorWrapper({ children }: { children: ReactNode }) {
  return <div className="px-4 py-5 sm:px-7">{children}</div>;
}
