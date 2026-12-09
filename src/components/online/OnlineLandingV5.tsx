import { useTranslation } from "react-i18next";
import { Check, Video } from "lucide-react";
import { ICON_STROKE } from "@/lib/icons/constants";

/**
 * Small real v5 UI fragments for the online landing "how it works" steps.
 * Built in HTML from the app's own components; they carry no names, prices or
 * counts, only neutral bars, so nothing here can be mistaken for real data.
 */

const bar = "block h-2.5 rounded-full bg-[var(--site-mock-muted)]";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none w-full select-none rounded-[1rem] bg-[var(--site-soft)] p-3"
    >
      {children}
    </div>
  );
}

/** Step 1: a tutor row card with its request button. */
export function TutorRowFragment() {
  const { t } = useTranslation();
  return (
    <Frame>
      <div className="flex items-center gap-3 rounded-[1rem] bg-white p-3 shadow-[var(--site-card-shadow)]">
        <span className="h-11 w-11 shrink-0 rounded-full bg-[var(--site-pink-tint)]" />
        <span className="min-w-0 flex-1 space-y-2">
          <span className={`${bar} w-3/4`} />
          <span className={`${bar} w-1/2`} />
        </span>
        <span className="shrink-0 rounded-full bg-[var(--site-pink)] px-3 py-1.5 text-pro-12 font-bold text-white">
          {t("onlineWeb.home.mockRequest")}
        </span>
      </div>
    </Frame>
  );
}

/** Step 1 alternative: date and time grid with a light-pink selected cell. */
export function DateTimeGridFragment() {
  const { t } = useTranslation();
  const selected = 4;
  return (
    <Frame>
      <div className="space-y-3 rounded-[1rem] bg-white p-3 shadow-[var(--site-card-shadow)]">
        <p className="text-pro-13 font-bold text-[var(--site-ink)]">
          {t("onlineWeb.home.mockPickTime")}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <span
              key={i}
              className={`grid h-9 place-items-center rounded-xl ${
                i === selected
                  ? "border-2 border-[var(--site-pink)] bg-[var(--site-pink-tint)] text-[var(--site-pink-dark)]"
                  : "border border-[var(--site-line)] bg-[var(--site-soft)]"
              }`}
            >
              {i === selected ? (
                <Check className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden="true" />
              ) : (
                <span className="block h-2 w-8 rounded-full bg-[var(--site-mock-muted)]" />
              )}
            </span>
          ))}
        </div>
      </div>
    </Frame>
  );
}

/** Step 2 and 3: confirmation timeline. */
export function ConfirmationTimelineFragment() {
  const { t } = useTranslation();
  const rows = [
    { key: "mockSent", done: true },
    { key: "mockAccepted", done: true },
    { key: "mockPaid", done: true },
  ] as const;
  return (
    <Frame>
      <ol className="space-y-0 rounded-[1rem] bg-white p-3 shadow-[var(--site-card-shadow)]">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-stretch gap-3">
            <span className="flex flex-col items-center">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--site-pink)] text-white">
                <Check className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden="true" />
              </span>
              {i < rows.length - 1 ? <span className="w-0.5 flex-1 bg-[var(--site-line)]" /> : null}
            </span>
            <span className="pb-3 text-pro-13 font-bold text-[var(--site-ink)]">
              {t(`onlineWeb.home.${r.key}`)}
            </span>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

/** Step 3: join button fragment. */
export function JoinFragment() {
  const { t } = useTranslation();
  return (
    <Frame>
      <div className="flex items-center gap-3 rounded-[1rem] bg-white p-3 shadow-[var(--site-card-shadow)]">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[var(--site-pink-tint)] text-[var(--site-pink)]">
          <Video className="h-5 w-5" strokeWidth={ICON_STROKE} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 space-y-2">
          <span className={`${bar} w-2/3`} />
          <span className={`${bar} w-1/3`} />
        </span>
        <span className="shrink-0 rounded-full bg-[var(--site-pink)] px-3 py-1.5 text-pro-12 font-bold text-white">
          {t("onlineWeb.home.mockJoin")}
        </span>
      </div>
    </Frame>
  );
}
