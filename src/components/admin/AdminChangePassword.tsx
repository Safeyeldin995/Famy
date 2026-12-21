import { createClient } from "@supabase/supabase-js";
import { KeyRound, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { authEmailForPhone } from "@/lib/auth/authEmail";
import { EMAIL_PASSWORD_MIN_LENGTH, checkPassword } from "@/lib/auth/emailAuthCore";

/**
 * The email that password sign-in uses for this account. Phone logins are
 * off: phone accounts sign in with their alias email, the same way
 * OtpService.signInWithPassword does. The account email comes first.
 */
export function reauthEmailFor(user: { email?: string | null; phone?: string | null }): string | null {
  const email = user.email?.trim();
  if (email) return email;
  const phone = user.phone?.trim();
  return phone ? authEmailForPhone(phone) : null;
}

/**
 * Checks the current password on a separate in-memory client, so the admin's
 * stored aal2 (MFA) session is not replaced. The extra session that the check
 * creates is then signed out (scope "local" ends only that session).
 */
async function currentPasswordIsCorrect(password: string): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  const email = data.user ? reauthEmailFor(data.user) : null;
  if (!email) return false;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !key) return false;
  const check = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      // Own key and in-memory storage: no clash with the main client's storage
      // ("Multiple GoTrueClient instances" warning).
      storageKey: "famy-admin-password-check",
      storage: memoryStorage(),
    },
  });
  const res = await check.auth.signInWithPassword({ email, password });
  if (res.error || !res.data.session) return false;
  await check.auth.signOut({ scope: "local" }).catch(() => {});
  return true;
}

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

export function AdminChangePasswordButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="focus-ring inline-flex h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        aria-label={t("adminPassword.open")}
      >
        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden xl:inline">{t("adminPassword.open")}</span>
      </button>
      {open ? <AdminChangePasswordDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AdminChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tooShort = next.length > 0 && !checkPassword(next).ok;
  const mismatch = confirm.length > 0 && confirm !== next;
  const sameAsOld = next.length > 0 && next === current;
  const valid =
    current.length > 0 &&
    checkPassword(next).ok &&
    confirm === next &&
    !sameAsOld;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await currentPasswordIsCorrect(current))) {
        setError(t("adminPassword.wrongCurrent"));
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({
        password: next,
        current_password: current,
      });
      if (updateError) {
        setError(
          /weak|short|characters/i.test(updateError.message ?? "")
            ? t("adminPassword.weak", { min: EMAIL_PASSWORD_MIN_LENGTH })
            : t("adminPassword.failed"),
        );
        return;
      }
      toast.success(t("adminPassword.done"));
      onClose();
    } catch {
      setError(t("adminPassword.failed"));
    } finally {
      setBusy(false);
    }
  };

  const field =
    "mt-1 h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm focus:border-brand focus:outline-none";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-password-title"
    >
      <div className="w-full max-w-md rounded-t-2xl bg-surface p-4 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2">
          <h2 id="admin-password-title" className="text-base font-extrabold">
            {t("adminPassword.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="focus-ring grid h-11 w-11 place-items-center rounded-lg"
            aria-label={t("common.cancel")}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="block text-sm font-semibold">
            {t("adminPassword.current")}
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={field}
            />
          </label>
          <label className="block text-sm font-semibold">
            {t("adminPassword.new")}
            <input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={field}
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {t("adminPassword.rule", { min: EMAIL_PASSWORD_MIN_LENGTH })}
            </span>
          </label>
          <label className="block text-sm font-semibold">
            {t("adminPassword.confirm")}
            <input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={field}
            />
          </label>
          {tooShort ? (
            <p className="text-xs text-brand-text">
              {t("adminPassword.weak", { min: EMAIL_PASSWORD_MIN_LENGTH })}
            </p>
          ) : null}
          {mismatch ? <p className="text-xs text-brand-text">{t("adminPassword.mismatch")}</p> : null}
          {sameAsOld ? <p className="text-xs text-brand-text">{t("adminPassword.same")}</p> : null}
          {error ? (
            <p className="text-xs font-semibold text-brand-text" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={!valid || busy}
              className="focus-ring h-11 flex-1 rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-50"
            >
              {busy ? t("common.loading") : t("adminPassword.save")}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="focus-ring h-11 rounded-xl border border-border px-4 text-sm font-bold"
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
