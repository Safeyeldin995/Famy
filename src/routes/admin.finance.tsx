import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import {
  AdminEmptyState,
  AdminFilterPills,
  AdminQueryError,
  AdminQueryState,
  AdminResponsiveTable,
  AdminStatusBadge,
} from "@/components/admin";
import { moneyCard, moneyPrimaryButton } from "@/components/admin/money/moneyUi";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useAdminFinanceProviders,
  useAdminFinanceSummary,
  useSettlementClosedPeriod,
  type AdminFinanceProviderRow,
} from "@/lib/db/admin-finance-queries";
import { useProviderSettlementSettingsAdmin } from "@/lib/db/settings-queries";
import {
  financeRangeForDays,
  financeRangeForPreset,
  type FinancePreset,
} from "@/lib/settlement/cairoSettlementWeek";
import { balanceSentence } from "@/lib/settlement/moneyText";
import { providerCashDebtNearLimit } from "@/lib/settlement/settlementPresentation";
import { formatEGP } from "@/lib/utils";
import { useLang } from "@/components/famio/LanguageToggle";
import { ProviderWalletPanel } from "@/components/provider/ProviderWalletPanel";
import { ProviderPayoutMethodsPanel } from "@/components/provider/ProviderPayoutMethodsPanel";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export const Route = createFileRoute("/admin/finance")({ component: AdminFinancePage });

const KNOWN_METHODS = ["cash", "gateway", "transfer"] as const;

function MoneyCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "brand" | "warn";
}) {
  const valueTone =
    tone === "brand" ? "text-brand-text" : tone === "warn" ? "text-destructive" : "text-foreground";
  return (
    <div className="flex flex-col gap-1 rounded-[18px] bg-surface p-4">
      <p className="text-sm font-bold text-muted-foreground">{label}</p>
      <p className={`text-xl font-extrabold tabular-nums ${valueTone}`}>{value}</p>
    </div>
  );
}

function rangeDate(iso: string, lang: string) {
  const ar = lang.startsWith("ar");
  const d = new Date(iso);
  const opts = { timeZone: "Africa/Cairo", numberingSystem: "latn" } as const;
  const locale = ar ? "ar-EG-u-nu-latn" : "en-GB";
  const day = new Intl.DateTimeFormat(locale, {
    ...opts,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(d);
  const time = new Intl.DateTimeFormat(locale, {
    ...opts,
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
  return `${day.replace("،", "")} ${ar ? "الساعة" : "at"} ${time}`;
}


function AdminFinancePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const periodQ = useSettlementClosedPeriod();
  const settingsQ = useProviderSettlementSettingsAdmin();
  const [preset, setPreset] = useState<FinancePreset>("thisWeek");
  const [anchor, setAnchor] = useState(() => new Date().toISOString());
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [accountRow, setAccountRow] = useState<AdminFinanceProviderRow | null>(null);

  const range = useMemo(() => {
    if (preset === "custom") return financeRangeForDays(fromDay, toDay);
    if (!periodQ.data) return null;
    return financeRangeForPreset(preset, periodQ.data, new Date(anchor));
  }, [preset, fromDay, toDay, periodQ.data, anchor]);

  const summaryQ = useAdminFinanceSummary(range?.from, range?.to);
  const providersQ = useAdminFinanceProviders();
  const limit = settingsQ.data?.cash_debt_limit;
  const warnPercent = settingsQ.data?.cash_debt_warn_percent ?? 80;

  const choosePreset = (next: FinancePreset) => {
    setPreset(next);
    setAnchor(new Date().toISOString());
  };

  const presets: { key: FinancePreset; label: string }[] = [
    { key: "thisWeek", label: t("admin.finance.periodThisWeek") },
    { key: "lastWeek", label: t("admin.finance.periodLastWeek") },
    { key: "thisMonth", label: t("admin.finance.periodThisMonth") },
    { key: "custom", label: t("admin.finance.periodCustom") },
  ];

  const rangeLabel = range
    ? t("admin.finance.rangeText", {
        from: rangeDate(range.from, lang),
        to:
          preset === "thisWeek" || preset === "thisMonth"
            ? t("admin.finance.now")
            : rangeDate(new Date(new Date(range.to).getTime() - 60_000).toISOString(), lang),
      })
    : null;

  const methodCards = (totals: Record<string, number>) => {
    const other = Object.entries(totals)
      .filter(([key]) => !(KNOWN_METHODS as readonly string[]).includes(key))
      .reduce((sum, [, amount]) => sum + amount, 0);
    const cards = KNOWN_METHODS.map((key) => ({
      key,
      amount: totals[key] ?? 0,
      label: t(
        key === "cash"
          ? "admin.finance.methodCash"
          : key === "gateway"
            ? "admin.finance.methodGateway"
            : "admin.finance.methodTransfer",
      ),
    }));
    if (other > 0) {
      cards.push({
        key: "other" as never,
        amount: other,
        label: t("admin.finance.methodOther"),
      });
    }
    return cards;
  };

  const rows = providersQ.data ?? [];

  const statusCell = (row: AdminFinanceProviderRow) => {
    if (row.at_limit) {
      return (
        <span data-testid="admin-cash-blocked">
          <AdminStatusBadge tone="problem">{t("admin.finance.statusBlocked")}</AdminStatusBadge>
        </span>
      );
    }
    if (limit != null && providerCashDebtNearLimit(row.net, limit, warnPercent)) {
      return <AdminStatusBadge tone="waiting">{t("admin.finance.statusNearLimit")}</AdminStatusBadge>;
    }
    return <AdminStatusBadge tone="neutral">{t("admin.finance.statusOk")}</AdminStatusBadge>;
  };

  // A tutor's account opens beside the list, with the record-transfer action
  // already on it (#776), so paying tutors never leaves this page.
  const rowActionLabel = (row: AdminFinanceProviderRow) =>
    row.net > 0
      ? t("admin.finance.recordPayout")
      : row.net < 0
        ? t("admin.finance.recordReceived")
        : t("admin.finance.openAccount");

  return (
    <div className="space-y-6 px-4 py-5 sm:px-7">
      <Sheet open={accountRow != null} onOpenChange={(o) => (!o ? setAccountRow(null) : null)}>
        <SheetContent
          side={lang === "ar" ? "left" : "right"}
          className="w-full overflow-y-auto sm:max-w-xl"
        >
          <SheetHeader className="text-start sm:text-start">
            <SheetTitle>{accountRow?.full_name ?? t("admin.finance.colProvider")}</SheetTitle>
            {accountRow ? (
              <Link
                to="/admin/provider/$id"
                params={{ id: accountRow.provider_id }}
                hash="provider-account"
                className="focus-ring text-sm font-bold text-brand-text"
              >
                {t("admin.finance.openProviderPage")}
              </Link>
            ) : null}
          </SheetHeader>
          {accountRow ? (
            <div className="mt-4 space-y-4">
              <ProviderPayoutMethodsPanel providerId={accountRow.provider_id} audience="admin" />
              <ProviderWalletPanel
                providerId={accountRow.provider_id}
                providerName={accountRow.full_name}
                audience="admin"
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <section className="space-y-3">
        <AdminFilterPills
          value={preset}
          options={presets.map((p) => ({ value: p.key, label: p.label }))}
          onChange={choosePreset}
        />
        {preset === "custom" ? (
          <div className="flex flex-wrap gap-3">
            <label className="block text-sm">
              <span className="font-semibold">{t("admin.finance.from")}</span>
              <input
                type="date"
                value={fromDay}
                onChange={(e) => setFromDay(e.target.value)}
                className="mt-1 block min-h-11 rounded-xl border border-border bg-background px-3"
              />
            </label>
            <label className="block text-sm">
              <span className="font-semibold">{t("admin.finance.to")}</span>
              <input
                type="date"
                value={toDay}
                onChange={(e) => setToDay(e.target.value)}
                className="mt-1 block min-h-11 rounded-xl border border-border bg-background px-3"
              />
            </label>
          </div>
        ) : null}
        {preset === "custom" && fromDay && toDay && !range ? (
          <p className="text-sm font-semibold text-destructive">
            {t("admin.finance.customInvalid")}
          </p>
        ) : null}
        {periodQ.isLoading && preset !== "custom" ? (
          <p className="text-sm text-muted-foreground">{t("adminOps.loading")}</p>
        ) : periodQ.isError && preset !== "custom" ? (
          <AdminQueryError
            message={t("admin.finance.loadError")}
            onRetry={() => periodQ.refetch()}
          />
        ) : null}
        {rangeLabel ? <p className="text-sm text-muted-foreground">{rangeLabel}</p> : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-[17px] font-bold">{t("admin.finance.paidTitle")}</h2>
        {!range ? null : (
          <AdminQueryState
            isLoading={summaryQ.isLoading}
            isError={summaryQ.isError}
            error={summaryQ.error}
            onRetry={() => summaryQ.refetch()}
            errorMessage={t("admin.finance.loadError")}
            skeletonCount={4}
          >
            {() => {
              const data = summaryQ.data;
              if (!data) return <AdminEmptyState title={t("admin.finance.emptySummary")} />;
              const cards = methodCards(data.totals_by_method);
              const total = Object.values(data.totals_by_method).reduce((a, b) => a + b, 0);
              return (
                <div className="space-y-3">
                  {total === 0 ? (
                    <p className={`text-sm text-muted-foreground ${moneyCard}`}>
                      {t("admin.finance.noPayments")}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    <MoneyCard
                      label={t("admin.finance.paidTotal")}
                      value={formatEGP(total)}
                      tone="brand"
                    />
                    {cards.map((c) => (
                      <MoneyCard
                        key={c.key}
                        label={c.label}
                        value={formatEGP(c.amount)}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    <MoneyCard
                      label={t("admin.finance.platformShare")}
                      value={formatEGP(data.platform_share)}
                      tone="brand"
                    />
                  </div>
                </div>
              );
            }}
          </AdminQueryState>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-[17px] font-bold">{t("admin.finance.accountsTitle")}</h2>
        {summaryQ.data ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <MoneyCard
              label={t("admin.finance.owedToProviders")}
              value={formatEGP(summaryQ.data.owed_to_providers)}
            />
            <MoneyCard
              label={t("admin.finance.owedByProviders")}
              value={formatEGP(summaryQ.data.owed_by_providers)}
              tone={summaryQ.data.owed_by_providers > 0 ? "warn" : "default"}
            />
          </div>
        ) : null}

        <h3 className="pt-2 text-[15px] font-bold">{t("admin.finance.providersTitle")}</h3>
        {providersQ.isError ? (
          <AdminQueryError
            message={t("admin.finance.loadError")}
            error={providersQ.error}
            onRetry={() => providersQ.refetch()}
          />
        ) : providersQ.isLoading ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : rows.length === 0 ? (
          <AdminEmptyState title={t("admin.finance.providersEmpty")} />
        ) : (
          <AdminResponsiveTable
            rows={rows}
            rowKey={(row) => row.provider_id}
            columns={[
              {
                key: "provider",
                primary: true,
                header: t("admin.finance.colProvider"),
                className: "min-w-32",
                cell: (row) => (
                  <Link
                    to="/admin/provider/$id"
                    params={{ id: row.provider_id }}
                    hash="provider-account"
                    className="focus-ring font-bold text-foreground hover:text-brand-text hover:underline"
                  >
                    {row.full_name ?? "—"}
                  </Link>
                ),
              },
              {
                key: "balance",
                header: t("admin.finance.colBalance"),
                cell: (row) => (
                  <span
                    className={`font-bold ${
                      row.net < 0
                        ? "text-destructive"
                        : row.net > 0
                          ? "text-success"
                          : "text-muted-foreground"
                    }`}
                  >
                    {balanceSentence(row.net, "admin", t, formatEGP)}
                  </span>
                ),
              },
              {
                key: "status",
                badge: true,
                header: t("admin.finance.colStatus"),
                cell: statusCell,
              },
            ]}
            actions={(row) => (
              <button type="button" onClick={() => setAccountRow(row)} className={moneyPrimaryButton}>
                {rowActionLabel(row)}
              </button>
            )}
          />
        )}
      </section>

    </div>
  );
}
