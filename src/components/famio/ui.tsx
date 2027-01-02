import { isOffline } from "@/lib/query/readPolicy";
import { Link, useRouterState } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import {
  Home,
  Calendar,
  MessageCircle,
  User,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  Check,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAvatarUrl } from "@/lib/db/queries";
import { AvatarArt } from "@/components/avatar/AvatarArt";
import { avatarArtKind } from "@/lib/avatar/avatarStyle";
import { useCancellationReasons, type CancellationReasonRow } from "@/lib/db/cancellation-queries";
import { currentLang } from "@/lib/i18n";
import { SupportTicketNumber } from "@/components/support/SupportTicketNumber";
import { BOOKING_TIMELINE_STEPS } from "@/lib/utils";
import { EMPTY_STATE_ICONS, type EmptyStateIconName } from "@/lib/icons/emptyStateIcons";
import { ICON_STROKE, ICON_STROKE_BOLD } from "@/lib/icons/constants";
import { v5SegmentedTab, v5SegmentedTrack } from "@/lib/web/v5Classes";
import { cancelBlockReason, type CancelFeeState } from "@/lib/booking/cancelConfirm";

/**
 * Single shared avatar renderer for the whole app (Issue #4 fix). Resolves
 * the private `avatars` bucket's signed URL via useAvatarUrl() — the bucket
 * stays private, this only makes the existing signing pattern (previously
 * only in pro.profile.tsx) consistent everywhere an avatar is shown, instead
 * of duplicating the same signing logic in seven different call sites.
 */
export function Avatar({
  src,
  alt = "",
  className = "",
  avatarStyle,
}: {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  /** `profiles.avatar_style` of the person shown; without a photo, picks the picture. */
  avatarStyle?: string | null;
}) {
  const q = useAvatarUrl(src);
  if (q.isLoading) return <div className={`animate-pulse bg-surface-2 ${className}`} />;
  if (!q.data) {
    return (
      <div className={`relative overflow-hidden bg-surface-2 ${className}`}>
        <AvatarArt
          kind={avatarArtKind(avatarStyle)}
          className="absolute inset-0 h-full w-full"
          title={alt || undefined}
        />
      </div>
    );
  }
  return <img src={q.data} alt={alt} className={`object-cover ${className}`} />;
}

export function PhoneFrame({
  children,
  bg = "bg-surface-2",
  className = "",
  wide = false,
}: {
  children: ReactNode;
  bg?: string;
  className?: string;
  /** Customer pages on a desktop screen: a 1120px (or 720px "narrow") column instead of the phone column. */
  wide?: boolean | "narrow";
}) {
  // "narrow": forms and single-record pages, a readable 720px column on desktop.
  const width =
    wide === "narrow"
      ? "phone-wide max-w-md lg:max-w-[720px] lg:px-6"
      : wide
        ? "phone-wide max-w-md lg:max-w-[1120px] lg:px-6"
        : "max-w-md";
  return (
    <div
      className={`mx-auto flex min-h-dvh w-full min-w-0 ${width} flex-col overflow-x-hidden ${bg} ${className}`}
    >
      {children}
    </div>
  );
}

export function AppShell({
  children,
  hideNav = false,
  bg = "bg-background",
}: {
  children: ReactNode;
  hideNav?: boolean;
  bg?: string;
}) {
  return (
    <PhoneFrame bg={bg} wide>
      <main className={`flex-1 ${hideNav ? "" : "pb-24"}`}>{children}</main>
      {!hideNav && <BottomNav />}
    </PhoneFrame>
  );
}

const tabs = [
  { to: "/home", labelKey: "nav.home", icon: Home },
  { to: "/bookings", labelKey: "nav.bookings", icon: Calendar },
  { to: "/messages", labelKey: "nav.messages", icon: MessageCircle },
  { to: "/profile", labelKey: "nav.profile", icon: User },
] as const;

export function BottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { t } = useTranslation();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40" aria-label={t("nav.primary")}>
      <div className="mx-auto max-w-md">
        <div className="safe-bottom mx-3 mb-3 rounded-[1.75rem] border border-border/50 bg-surface/85 shadow-float backdrop-blur-2xl">
          <ul className="grid grid-cols-4">
            {tabs.map((tab) => {
              const to = tab.to;
              const active = pathname === to || pathname.startsWith(to + "/");
              const Icon = tab.icon;
              const label = t(tab.labelKey);
              return (
                <li key={tab.to}>
                  <Link
                    to={to}
                    aria-label={label}
                    aria-current={active ? "page" : undefined}
                    className="focus-ring tap-scale flex min-h-11 flex-col items-center gap-1 px-2 pt-2.5 pb-2 rounded-[1.5rem]"
                  >
                    <span
                      className={`relative grid h-9 w-14 place-items-center rounded-full transition-all duration-200 ${
                        active ? "bg-brand/12 text-brand-text" : "text-muted-foreground"
                      }`}
                    >
                      <Icon className="h-5 w-5" strokeWidth={active ? 2.5 : 1.75} />
                    </span>
                    <span
                      className={`text-pro-12 font-extrabold tracking-wide ${
                        active ? "text-brand-text" : "text-muted-foreground"
                      }`}
                    >
                      {label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </nav>
  );
}

export function TopBar({
  title,
  back,
  right,
  transparent = false,
}: {
  title?: string;
  back?: { to: string } | (() => void);
  right?: ReactNode;
  transparent?: boolean;
}) {
  return (
    <div className={`safe-top sticky top-0 z-30 ${transparent ? "" : "glass-panel"}`}>
      <div className="flex items-center gap-3 px-4 py-3">
        {back && <BackButton back={back} />}
        {title && (
          <h1 className="flex-1 truncate text-xl font-extrabold tracking-tight text-foreground">
            {title}
          </h1>
        )}
        {!title && <div className="flex-1" />}
        {right}
      </div>
    </div>
  );
}

export function BackButton({ back }: { back: { to: string } | (() => void) }) {
  const { t } = useTranslation();
  const cls =
    "focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border/50 bg-surface text-foreground shadow-xs active:scale-95 transition-transform";
  if (typeof back === "function") {
    return (
      <button onClick={back} className={cls} aria-label={t("common.back")}>
        <ChevronLeft />
      </button>
    );
  }
  return (
    <Link to={back.to} className={cls} aria-label={t("common.back")}>
      <ChevronLeft />
    </Link>
  );
}

function ChevronLeft() {
  return (
    <svg
      className="rtl-flip"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = "button",
  disabled,
  variant = "coral",
  className = "",
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  variant?: "navy" | "coral" | "ghost" | "outline";
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  const styles =
    variant === "navy"
      ? "bg-ink text-ink-foreground shadow-sm hover:shadow-md active:bg-ink/90"
      : variant === "coral"
        ? "bg-brand text-brand-foreground shadow-[0_10px_26px_-12px_var(--brand)] hover:shadow-[0_14px_32px_-12px_var(--brand)] active:bg-[var(--site-pink-dark)]"
        : variant === "outline"
          ? "border-2 border-border/80 bg-surface text-foreground shadow-none hover:bg-surface-2"
          : "bg-transparent text-foreground hover:bg-surface-2";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={dataTestId}
      className={`focus-ring tap-scale inline-flex h-14 w-full items-center justify-center gap-2 rounded-full text-[15px] font-extrabold tracking-wide transition-all duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${styles} ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  type = "button",
  disabled,
  className = "",
  "aria-label": ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={`focus-ring tap-scale inline-flex h-12 min-h-12 items-center justify-center gap-2 rounded-full border border-border/60 bg-surface px-5 text-sm font-extrabold text-foreground shadow-none transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function Card({
  children,
  className = "",
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className={`rounded-[1.75rem] bg-surface-elevated border border-border/50 shadow-sm ${className}`}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

export function Chip({
  children,
  active,
  onClick,
  "data-testid": testId,
}: {
  children: ReactNode;
  active?: boolean;
  onClick?: () => void;
  "data-testid"?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      aria-pressed={active}
      className={`focus-ring shrink-0 rounded-full px-5 py-2.5 text-[13px] font-extrabold transition-all min-h-10 tap-scale ${
        active
          ? "border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] text-[var(--site-pink-dark)]"
          : "border border-[var(--site-line)] bg-[var(--site-soft)] text-[var(--site-text-2)] hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

export function StatusPill({
  children,
  tone = "brand",
}: {
  children: ReactNode;
  tone?: "brand" | "ink" | "success" | "warning" | "muted";
}) {
  const map = {
    brand: "bg-brand/10 text-brand-text",
    ink: "bg-ink/10 text-ink",
    success: "bg-success/10 text-success",
    warning: "bg-warning/10 text-warning-text",
    muted: "bg-muted text-muted-foreground",
  } as const;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1.5 text-pro-12 font-black uppercase tracking-widest ${map[tone]}`}
    >
      {children}
    </span>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: {
  options: { value: T; label: string; badgeCount?: number }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={`${v5SegmentedTrack} w-full min-w-0 ${className}`}>
      <div
        className="grid w-full min-w-0 flex-1 gap-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
            className={`focus-ring tap-scale flex min-h-10 items-center justify-center gap-2 px-3 transition-all ${v5SegmentedTab(value === option.value)}`}
          >
            <span>{option.label}</span>
            {option.badgeCount != null && option.badgeCount > 0 ? (
              <span className="rounded-full bg-brand px-2 py-0.5 text-pro-12 font-black text-brand-foreground">
                {option.badgeCount}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RoleSelectCard({
  label,
  active,
  onClick,
  icon: Icon,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  icon?: LucideIcon;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`focus-ring tap-scale relative flex min-h-[4.5rem] items-center gap-3 rounded-2xl border px-4 py-3.5 text-start transition-all ${
        active
          ? "border-brand bg-brand/[0.04] shadow-sm"
          : "border-border/70 bg-white shadow-xs hover:bg-surface-2"
      }`}
    >
      {Icon ? (
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
            active ? "bg-brand/10 text-brand-text" : "bg-surface-2 text-muted-foreground"
          }`}
        >
          <Icon className="h-5 w-5" strokeWidth={ICON_STROKE_BOLD} aria-hidden="true" />
        </span>
      ) : null}
      <span
        className={`min-w-0 flex-1 text-[13px] font-extrabold ${active ? "text-foreground" : "text-foreground/80"}`}
      >
        {label}
      </span>
      <span
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors"
        style={{
          borderColor: active ? "var(--color-brand)" : "var(--color-border)",
          backgroundColor: active ? "var(--color-brand)" : "transparent",
        }}
      >
        {active ? (
          <Check
            className="h-3.5 w-3.5 text-brand-foreground"
            strokeWidth={ICON_STROKE_BOLD}
            aria-hidden="true"
          />
        ) : null}
      </span>
    </button>
  );
}

export function Badge({
  children,
  tone = "navy",
}: {
  children: ReactNode;
  tone?: "navy" | "coral" | "mint" | "muted";
}) {
  const map = {
    navy: "bg-navy/10 text-navy",
    coral: "bg-coral/10 text-brand-text",
    mint: "bg-mint/20 text-foreground",
    muted: "bg-muted text-muted-foreground",
  } as const;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-pro-12 font-semibold ${map[tone]}`}
    >
      {children}
    </span>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between px-5">
      <h2 className="text-lg font-extrabold tracking-tight text-foreground">{title}</h2>
      {action}
    </div>
  );
}

/* ----------------------------- Trust & states ----------------------------- */

export function TrustChip({
  children,
  icon,
  tone = "default",
}: {
  children: ReactNode;
  icon?: ReactNode;
  tone?: "default" | "success";
}) {
  const cls =
    tone === "success"
      ? "bg-mint/25 text-foreground"
      : "bg-surface text-foreground border border-border";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-pro-12 font-semibold ${cls}`}
    >
      {icon ?? <ShieldCheck className="h-3 w-3 text-success" />}
      {children}
    </span>
  );
}

export function EmptyState({
  icon = "default",
  title,
  body,
  action,
}: {
  icon?: EmptyStateIconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  const Icon = EMPTY_STATE_ICONS[icon];
  return (
    <div className="py-12 text-center animate-rise">
      <div className="mx-auto grid h-20 w-20 place-items-center rounded-[1.75rem] bg-brand/8 text-brand-text">
        <Icon className="h-9 w-9" strokeWidth={ICON_STROKE} aria-hidden="true" />
      </div>
      <div className="mt-4 text-lg font-extrabold tracking-tight text-foreground">{title}</div>
      {body ? (
        <p className="mx-auto mt-1.5 max-w-xs text-sm font-medium text-muted-foreground">{body}</p>
      ) : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  body,
  onRetry,
}: {
  title?: string;
  body?: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  // A failed read on a phone without a connection: say so, whatever the page calls the error.
  const offline = Boolean(onRetry) && isOffline();
  return (
    <div className="py-16 px-6 text-center animate-rise" role="alert">
      <div className="mx-auto grid h-20 w-20 place-items-center rounded-[1.75rem] bg-brand/10 text-brand-text">
        <AlertCircle className="h-9 w-9" />
      </div>
      <div className="mt-5 text-lg font-extrabold tracking-tight">
        {offline ? t("common.offlineTitle") : (title ?? t("common.somethingWentWrong"))}
      </div>
      <p className="mx-auto mt-1 max-w-xs text-xs font-medium text-muted-foreground">
        {offline ? t("common.offlineBody") : (body ?? t("common.tryAgainSoon"))}
      </p>
      <div className="mt-5 flex justify-center gap-2">
        {onRetry && (
          <button
            onClick={onRetry}
            className="focus-ring tap-scale inline-flex items-center gap-1.5 rounded-full bg-brand px-5 py-3 text-sm font-extrabold text-brand-foreground"
          >
            <RefreshCw className="h-4 w-4" /> {t("common.retry")}
          </button>
        )}
        <Link
          to="/home"
          className="focus-ring tap-scale inline-flex items-center rounded-full border border-border bg-surface px-5 py-3 text-sm font-extrabold"
        >
          {t("common.backHome")}
        </Link>
      </div>
    </div>
  );
}

export function ProviderCardSkeleton() {
  return (
    <div className="rounded-3xl bg-surface p-4 shadow-soft" aria-hidden="true">
      <div className="flex items-center gap-3">
        <div className="skeleton h-16 w-16 rounded-2xl" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-3.5 w-2/3" />
          <div className="skeleton h-3 w-1/2" />
          <div className="flex gap-2 pt-1">
            <div className="skeleton h-4 w-14" />
            <div className="skeleton h-4 w-14" />
          </div>
        </div>
        <div className="space-y-2 text-end">
          <div className="skeleton ms-auto h-4 w-14" />
          <div className="skeleton ms-auto h-3 w-10" />
        </div>
      </div>
    </div>
  );
}

/* --------------------------- Booking lifecycle --------------------------- */

/**
 * Shared modal for any booking-lifecycle action that needs a confirmation
 * step, optionally with a required reason (decline/cancel/no-show/dispute).
 * Pass a distinct `key` at the call site when reusing one instance for
 * different action kinds so the textarea resets between them.
 */
export function ReasonDialog({
  open,
  title,
  body,
  reasonPlaceholder,
  confirmLabel,
  cancelLabel,
  confirmVariant = "coral",
  requireReason = true,
  pending = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body?: string;
  reasonPlaceholder?: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmVariant?: "coral" | "navy";
  requireReason?: boolean;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  if (!open) return null;
  const canConfirm = !requireReason || reason.trim().length > 0;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-6"
      onClick={onCancel}
    >
      <Card className="w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
        <div className="text-base font-extrabold">{title}</div>
        {body && <div className="mt-1 text-xs text-muted-foreground">{body}</div>}
        {requireReason && (
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={reasonPlaceholder}
            className="mt-3 w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 text-sm outline-none"
          />
        )}
        <div className="mt-4 flex gap-2">
          <button
            onClick={onCancel}
            disabled={pending}
            className="h-12 flex-1 rounded-full border border-border bg-surface text-sm font-extrabold disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            onClick={() => onConfirm(reason.trim())}
            disabled={pending || !canConfirm}
            className={`h-12 flex-1 rounded-full text-sm font-extrabold disabled:opacity-50 ${
              confirmVariant === "coral"
                ? "bg-brand text-brand-foreground"
                : "bg-ink text-ink-foreground"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </Card>
    </div>
  );
}

/**
 * Cancellation confirmation dialog — customer/provider pick from the
 * database-authoritative reason list (see cancel_booking() / Module 2), not
 * free text. The RPC re-validates reason/status/note server-side regardless
 * of what this form sends; this is UX, not the actual guard.
 */
export function CancelBookingDialog({
  open,
  actorType,
  bookingStatus,
  title,
  body,
  reasonLabel,
  notePlaceholder,
  confirmLabel,
  cancelLabel,
  pending = false,
  feeState,
  onRetryFee,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  actorType: "customer" | "provider" | "admin";
  bookingStatus: string | undefined;
  title: string;
  body?: string;
  reasonLabel: string;
  notePlaceholder: string;
  confirmLabel: string;
  cancelLabel: string;
  pending?: boolean;
  /**
   * Customer cancel only (#741, D1): while the fee is loading or failed to load,
   * «تأكيد» stays disabled. Omitted for provider/admin, where no fee is shown.
   */
  feeState?: CancelFeeState;
  onRetryFee?: () => void;
  onCancel: () => void;
  onConfirm: (reasonId: string, note: string) => void;
}) {
  const reasonsQ = useCancellationReasons(actorType);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  // «تأكيد» stays pressable: pressing it without a reason shows why instead of
  // doing nothing (a dimmed button gave no feedback and looked broken).
  const [tried, setTried] = useState(false);
  const { t } = useTranslation();
  const isAr = currentLang() === "ar";
  if (!open) return null;

  const reasons = (reasonsQ.data ?? []).filter(
    (r: CancellationReasonRow) =>
      !bookingStatus || r.applicable_statuses.includes(bookingStatus as any),
  );
  const selected = reasons.find((r) => r.id === reasonId);
  const block = cancelBlockReason({
    feeState: feeState ?? "free",
    reasonSelected: !!selected,
    requiresNote: !!selected?.requires_note,
    note,
  });
  const feeBlocked = block === "fee";
  const canConfirm = block === null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-6" onClick={onCancel}>
      <Card className="w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
        <div className="text-base font-extrabold">{title}</div>
        {body && <div className="mt-1 text-xs text-muted-foreground">{body}</div>}

        <label className="mt-3 block">
          <span className="text-xs font-semibold text-muted-foreground">{reasonLabel}</span>
          {reasonsQ.isLoading ? (
            <div className="mt-1 h-10 w-full animate-pulse rounded-2xl bg-surface-2" />
          ) : (
            <select
              value={reasonId}
              onChange={(e) => setReasonId(e.target.value)}
              aria-invalid={tried && !selected ? true : undefined}
              aria-describedby="cancel-booking-reason-hint"
              className="mt-1 h-11 w-full rounded-2xl border border-border bg-surface-2 px-3 text-sm outline-none"
            >
              <option value="" disabled>
                {t("pro.booking.chooseReason")}
              </option>
              {reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {isAr ? r.name_ar : r.name_en}
                </option>
              ))}
            </select>
          )}
        </label>

        {selected?.requires_note && (
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={notePlaceholder}
            className="mt-3 w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 text-sm outline-none"
          />
        )}

        {feeState === "loading" ? (
          <p
            data-testid="cancel-fee-loading"
            role="status"
            className="mt-3 animate-pulse text-xs text-muted-foreground"
          >
            {t("bookingDetail.cancelFeeLoading")}
          </p>
        ) : feeState === "error" ? (
          <div
            data-testid="cancel-fee-error"
            role="alert"
            className="mt-3 flex items-center justify-between gap-2 text-xs font-bold text-destructive"
          >
            <span>{t("bookingDetail.cancelFeeLoadFailed")}</span>
            {onRetryFee ? (
              <button
                type="button"
                onClick={onRetryFee}
                className="shrink-0 rounded-full border border-border px-3 py-1 text-xs font-extrabold text-foreground"
              >
                {t("common.retry")}
              </button>
            ) : null}
          </div>
        ) : null}
        {(block === "reason" || block === "note") && !pending ? (
          <p
            id="cancel-booking-reason-hint"
            role={tried ? "alert" : undefined}
            className={`mt-3 text-xs ${tried ? "font-bold text-destructive" : "text-muted-foreground"}`}
          >
            {t("pro.booking.chooseReason")}
          </p>
        ) : null}
        <div className="mt-4 flex gap-2">
          <button
            onClick={onCancel}
            disabled={pending}
            className="h-12 flex-1 rounded-full border border-border bg-surface text-sm font-extrabold disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!canConfirm) {
                setTried(true);
                return;
              }
              onConfirm(reasonId, note.trim());
            }}
            disabled={pending || feeBlocked}
            data-testid="cancel-booking-confirm"
            aria-describedby={
              (block === "reason" || block === "note") && !pending
                ? "cancel-booking-reason-hint"
                : undefined
            }
            className="h-12 flex-1 rounded-full bg-brand text-sm font-extrabold text-brand-foreground disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </Card>
    </div>
  );
}

/**
 * Shared dialog for the three Module 1 case-opening flows (support request,
 * dispute, no-show report) — same shell as ReasonDialog, with optional
 * category/subject/description fields and an optional evidence upload,
 * gated per-flow by the caller. Evidence is handed back as a raw File; the
 * caller uploads it (case-evidence bucket) before calling its RPC, so this
 * component stays storage-agnostic.
 */
export function CaseDialog({
  open,
  title,
  body,
  categoryOptions,
  categoryLabel,
  subjectLabel,
  subjectPlaceholder,
  reasonLabel,
  reasonPlaceholder,
  descriptionLabel,
  descriptionPlaceholder,
  showEvidence = false,
  evidenceLabel,
  confirmLabel,
  cancelLabel,
  pending = false,
  successTicketNumber = null,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body?: string;
  categoryOptions?: { value: string; label: string }[];
  categoryLabel?: string;
  subjectLabel?: string;
  subjectPlaceholder?: string;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  descriptionLabel?: string;
  descriptionPlaceholder?: string;
  showEvidence?: boolean;
  evidenceLabel?: string;
  confirmLabel: string;
  cancelLabel: string;
  pending?: boolean;
  /** After a support ticket is sent: show «رقم البلاغ» with copy instead of the form. */
  successTicketNumber?: string | null;
  onCancel: () => void;
  onConfirm: (payload: {
    category?: string;
    subject?: string;
    reason: string;
    description?: string;
    evidenceFile?: File;
  }) => void;
}) {
  const [category, setCategory] = useState(categoryOptions?.[0]?.value ?? "");
  const [subject, setSubject] = useState("");
  const [reason, setReason] = useState("");
  const [description, setDescription] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | undefined>(undefined);
  const [tried, setTried] = useState(false);
  const { t } = useTranslation();
  if (!open) return null;

  const requiresSubject = !!subjectLabel;
  const requiresReason = !!reasonLabel;
  const requiresDescription = !!descriptionLabel;
  const canConfirm =
    (!requiresReason || reason.trim().length > 0) &&
    (!requiresSubject || subject.trim().length > 0) &&
    (!requiresDescription || description.trim().length >= 10);
  // Same pattern as CancelBookingDialog: the button stays pressable and says what is missing.
  const missingHint =
    requiresSubject && !subject.trim()
      ? t("bookingDetail.subjectMissing")
      : requiresReason && !reason.trim()
        ? t("bookingDetail.reasonMissing")
        : requiresDescription && description.trim().length < 10
          ? t("helpC.reportMinLength")
          : null;

  if (successTicketNumber) {
    return (
      <div
        className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-6"
        onClick={onCancel}
      >
        <Card className="w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
          <div className="text-base font-extrabold">{title}</div>
          <div className="mt-3">
            <SupportTicketNumber ticketNumber={successTicketNumber} />
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="mt-4 h-12 w-full rounded-full border border-border bg-surface text-sm font-extrabold"
          >
            {t("helpC.reportClose")}
          </button>
        </Card>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-6" onClick={onCancel}>
      <Card
        className="max-h-[85vh] w-full max-w-sm overflow-y-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-base font-extrabold">{title}</div>
        {body && <div className="mt-1 text-xs text-muted-foreground">{body}</div>}

        {categoryOptions && (
          <label className="mt-3 block">
            <span className="text-xs font-semibold text-muted-foreground">{categoryLabel}</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 h-11 w-full rounded-2xl border border-border bg-surface-2 px-3 text-sm outline-none"
            >
              {categoryOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {requiresSubject && (
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={subjectPlaceholder}
            className="mt-3 h-11 w-full rounded-2xl border border-border bg-surface-2 px-3 text-sm outline-none"
          />
        )}

        {requiresReason && (
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={reasonPlaceholder}
            className="mt-3 w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 text-sm outline-none"
          />
        )}

        {requiresDescription && (
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={descriptionPlaceholder}
            className="mt-3 w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 text-sm outline-none"
          />
        )}

        {showEvidence && (
          <label className="mt-3 flex h-11 w-full cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-border bg-surface-2 text-xs font-semibold text-muted-foreground">
            {evidenceFile ? evidenceFile.name : evidenceLabel}
            <input
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => setEvidenceFile(e.target.files?.[0])}
            />
          </label>
        )}

        {missingHint && !pending ? (
          <p
            id="case-dialog-missing-hint"
            role={tried ? "alert" : undefined}
            className={`mt-3 text-xs ${tried ? "font-bold text-destructive" : "text-muted-foreground"}`}
          >
            {missingHint}
          </p>
        ) : null}
        <div className="mt-4 flex gap-2">
          <button
            onClick={onCancel}
            disabled={pending}
            className="h-12 flex-1 rounded-full border border-border bg-surface text-sm font-extrabold disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!canConfirm) {
                setTried(true);
                return;
              }
              onConfirm({
                category: categoryOptions ? category : undefined,
                subject: requiresSubject ? subject.trim() : undefined,
                reason: reason.trim(),
                description: requiresDescription ? description.trim() : undefined,
                evidenceFile,
              });
            }}
            disabled={pending}
            aria-describedby={missingHint && !pending ? "case-dialog-missing-hint" : undefined}
            className="h-12 flex-1 rounded-full bg-brand text-sm font-extrabold text-brand-foreground disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </Card>
    </div>
  );
}

function caseTone(status: string): "mint" | "coral" | "muted" {
  if (status === "resolved" || status === "closed") return "mint";
  if (status === "rejected") return "muted";
  return "coral";
}

/** Compact list of any support tickets / dispute / no-show report tied to a
 * booking — the "current case status" surface required by Module 1. Shared
 * by both customer and provider booking-detail screens. No dedicated
 * timeline table; created_at/resolved_at + admin notes on the case row
 * itself are the timeline. */
export function SupportCasesCard({
  tickets,
  dispute,
  noShowReport,
  t,
}: {
  tickets: { id: string; subject: string; status: string; resolution_notes: string | null }[];
  dispute?: { reason: string; status: string; admin_notes: string | null };
  noShowReport?: { reason: string; status: string; admin_notes: string | null };
  t: (key: string, opts?: any) => string;
}) {
  if (tickets.length === 0 && !dispute && !noShowReport) return null;
  return (
    <Card className="mt-4 space-y-3 p-4">
      <div className="text-pro-12 font-extrabold uppercase tracking-wider text-muted-foreground">
        {t("bookingDetail.yourCases")}
      </div>
      {tickets.map((tk) => (
        <div key={tk.id} className="rounded-xl bg-surface-2 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">{tk.subject}</span>
            <Badge tone={caseTone(tk.status)}>
              {t(`bookingDetail.caseStatus.${tk.status}`, { defaultValue: tk.status })}
            </Badge>
          </div>
          {tk.resolution_notes && (
            <p className="mt-1 text-muted-foreground">{tk.resolution_notes}</p>
          )}
        </div>
      ))}
      {dispute && (
        <div className="rounded-xl bg-surface-2 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">{t("bookingDetail.disputeCaseTitle")}</span>
            <Badge tone={caseTone(dispute.status)}>
              {t(`bookingDetail.caseStatus.${dispute.status}`, { defaultValue: dispute.status })}
            </Badge>
          </div>
          <p className="mt-1 text-muted-foreground">{dispute.reason}</p>
          {dispute.admin_notes && (
            <p className="mt-1 text-muted-foreground">{dispute.admin_notes}</p>
          )}
        </div>
      )}
      {noShowReport && (
        <div className="rounded-xl bg-surface-2 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">{t("bookingDetail.noShowCaseTitle")}</span>
            <Badge tone={caseTone(noShowReport.status)}>
              {t(`bookingDetail.caseStatus.${noShowReport.status}`, {
                defaultValue: noShowReport.status,
              })}
            </Badge>
          </div>
          <p className="mt-1 text-muted-foreground">{noShowReport.reason}</p>
          {noShowReport.admin_notes && (
            <p className="mt-1 text-muted-foreground">{noShowReport.admin_notes}</p>
          )}
        </div>
      )}
    </Card>
  );
}

/** Step tracker for the real booking_status lifecycle — no fabricated
 * per-step timestamps, just done/active/upcoming state derived from the
 * booking's current status. `labelFor` lets customer/provider screens pull
 * step labels from their own i18n namespace. */
export function BookingTimeline({
  status,
  labelFor,
}: {
  status: string;
  labelFor: (step: (typeof BOOKING_TIMELINE_STEPS)[number]) => string;
}) {
  const steps = BOOKING_TIMELINE_STEPS;
  const idx = steps.indexOf(status as (typeof steps)[number]);
  return (
    <ol className="relative">
      {steps.map((step, i) => {
        const done = idx >= 0 && i <= idx;
        const active = i === idx;
        return (
          <li key={step} className="flex gap-3 pb-4 last:pb-0">
            <div className="flex flex-col items-center">
              <span
                className={`grid h-6 w-6 place-items-center rounded-full ${
                  done ? "bg-brand text-brand-foreground" : "bg-muted text-muted-foreground"
                } ${active ? "ring-4 ring-brand/20" : ""}`}
              >
                {done ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                )}
              </span>
              {i < steps.length - 1 && (
                <span className={`mt-1 w-0.5 flex-1 ${done ? "bg-brand" : "bg-border"}`} />
              )}
            </div>
            <div className="pb-2 pt-0.5">
              <div className={`text-sm font-extrabold ${done ? "" : "text-muted-foreground"}`}>
                {labelFor(step)}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ProviderTileSkeleton() {
  return (
    <div
      className="w-44 shrink-0 overflow-hidden rounded-3xl bg-surface shadow-soft"
      aria-hidden="true"
    >
      <div className="skeleton h-40 w-full rounded-none" />
      <div className="space-y-2 p-3">
        <div className="skeleton h-3.5 w-3/4" />
        <div className="skeleton h-3 w-1/2" />
      </div>
    </div>
  );
}
