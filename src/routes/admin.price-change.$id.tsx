import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { OpsCard, opsDanger, opsPrimary } from "@/components/admin/ops/OpsKit";
import { QueryError } from "@/components/famio/QueryError";
import {
  adminPriceChangeKindLabelAr,
  type AdminPriceChangeKind,
} from "@/lib/admin/priceChangeQueue";
import { useReviewProviderPriceChange } from "@/lib/db/admin-price-change-queries";
import { supabase } from "@/integrations/supabase/client";
import { currentLang } from "@/lib/i18n";
import { formatProviderPriceWithAmount } from "@/lib/pricing/providerPriceUnit";
import { PROVIDER_PRICE_SERVICE_EMBED } from "@/lib/db/providerPriceServiceSelect";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

type PriceChangeSearch = { kind?: AdminPriceChangeKind };

export const Route = createFileRoute("/admin/price-change/$id")({
  component: AdminPriceChangeReview,
  validateSearch: (search: Record<string, unknown>): PriceChangeSearch => ({
    kind: search.kind === "online" ? "online" : "in_person",
  }),
});

function AdminPriceChangeReview() {
  const { id } = Route.useParams();
  const { kind = "in_person" } = Route.useSearch();
  const { t } = useTranslation();
  const lang = currentLang() === "ar" ? "ar" : "en";
  const review = useReviewProviderPriceChange(id, kind);
  const [reason, setReason] = useState("");
  const nav = useNavigate();

  const q = useQuery({
    queryKey: ["admin", "price-change", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_services")
        .select(
          `id, price_override, pending_price_override, online_price_override, pending_online_price_override, price_change_requested_at, online_price_change_requested_at, provider:providers(profile:profiles(full_name, phone)), service:services(name_en, name_ar, minimum_price, maximum_price, ${PROVIDER_PRICE_SERVICE_EMBED})`,
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  if (q.isLoading) return <p className="px-4 py-5 text-sm sm:px-7">{t("common.loading")}</p>;
  if (q.isError)
    return (
      <InputErrorWrapper>
        <QueryError onRetry={() => q.refetch()} />
      </InputErrorWrapper>
    );

  const pending =
    kind === "online" ? q.data?.pending_online_price_override : q.data?.pending_price_override;
  if (!pending) {
    return (
      <AdminPage>
        <AdminBackLink to="/admin/price-change-requests" label={t("adminPriceChange.listTitle")} />
        <p className="text-sm text-muted-foreground">{t("adminPriceChange.notPending")}</p>
      </AdminPage>
    );
  }

  const live = kind === "online" ? q.data?.online_price_override : q.data?.price_override;
  const kindLabel =
    lang === "ar"
      ? adminPriceChangeKindLabelAr(kind)
      : kind === "online"
        ? t("adminPriceChange.kindOnline")
        : t("adminPriceChange.kindInPerson");
  const currentLabel =
    kind === "online" ? t("adminPriceChange.currentOnline") : t("adminPriceChange.current");
  const requestedLabel =
    kind === "online" ? t("adminPriceChange.requestedOnline") : t("adminPriceChange.requested");

  const service = q.data?.service as {
    name_en?: string;
    name_ar?: string;
    slug?: string | null;
    pricing_model?: string | null;
    duration_min?: number | null;
    fixed_start_time?: string | null;
  } | null;
  const profile = (q.data?.provider as { profile?: { full_name?: string; phone?: string } } | null)
    ?.profile;
  const serviceName =
    lang === "ar" ? (service?.name_ar ?? service?.name_en) : (service?.name_en ?? service?.name_ar);
  const money = (n: number | null | undefined) =>
    n == null
      ? "—"
      : formatProviderPriceWithAmount(t, Number(n), service ?? undefined, lang);

  return (
    <AdminPage>
      <AdminBackLink to="/admin/price-change-requests" label={t("adminPriceChange.listTitle")} />
      <AdminPageHeader title={t("adminPriceChange.reviewTitle")} />
      <p className="text-sm font-semibold text-muted-foreground">{kindLabel}</p>
      <p className="text-sm text-muted-foreground">{serviceName}</p>
      <p className="text-sm text-muted-foreground">{profile?.full_name}</p>

      <OpsCard title={t("adminPriceChange.comparison")}>
        <p className="text-sm">
          {currentLabel}: <span className="font-bold tabular-nums">{money(live)}</span>
        </p>
        <p className="text-sm">
          {requestedLabel}:{" "}
          <span className="font-bold tabular-nums text-brand-text">{money(pending)}</span>
        </p>
      </OpsCard>

      <OpsCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          <button
            type="button"
            disabled={review.isPending}
            className={`${opsPrimary} w-full sm:w-auto`}
            onClick={() =>
              review.mutate(
                { decision: "approved" },
                {
                  onSuccess: () => {
                    toast.success(t("adminPriceChange.approved"));
                    void nav({ to: "/admin/price-change-requests" });
                  },
                  onError: () => toast.error(t("common.somethingWentWrong")),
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
              placeholder={t("adminPriceChange.rejectPlaceholder")}
              className="w-full rounded-xl border border-border p-3 text-sm"
            />
            <button
              type="button"
              disabled={!reason.trim() || review.isPending}
              className={`${opsDanger} w-full sm:w-auto`}
              onClick={() =>
                review.mutate(
                  { decision: "rejected", reason: reason.trim() },
                  {
                    onSuccess: () => {
                      toast.success(t("adminPriceChange.rejected"));
                      void nav({ to: "/admin/price-change-requests" });
                    },
                    onError: () => toast.error(t("common.somethingWentWrong")),
                  },
                )
              }
            >
              {t("adminReview.reject")}
            </button>
          </div>
        </div>
      </OpsCard>
    </AdminPage>
  );
}

function InputErrorWrapper({ children }: { children: ReactNode }) {
  return <div className="px-4 py-5 sm:px-7">{children}</div>;
}
