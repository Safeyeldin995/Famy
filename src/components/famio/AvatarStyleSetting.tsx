import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AvatarArt } from "@/components/avatar/AvatarArt";
import {
  AVATAR_STYLES,
  avatarInitial,
  normalizeAvatarStyle,
  type AvatarStyle,
} from "@/lib/avatar/avatarStyle";
import { useUpdateAvatarStyle } from "@/lib/db/avatar-style-queries";
import { v5Card, v5Selection } from "@/lib/web/v5Classes";

/**
 * «صورة الحساب»: the picture shown when the user has no photo. Saves at once
 * (optimistic) and confirms with a toast. A photo, when there is one, is shown first.
 */
export function AvatarStyleSetting({
  value,
  name,
  hasPhoto,
  className = "",
}: {
  /** Current `profiles.avatar_style`. */
  value: string | null | undefined;
  /** The user's name, for the first-letter preview. */
  name: string;
  hasPhoto: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const save = useUpdateAvatarStyle();
  const selected = normalizeAvatarStyle(value);
  const letter = avatarInitial(name) || avatarInitial(t("profile.famioUser"));

  const choose = (style: AvatarStyle) => {
    if (style === selected || save.isPending) return;
    save.mutate(style, {
      onSuccess: () => toast.success(t("avatarStyle.saved")),
      onError: () => toast.error(t("avatarStyle.saveFailed")),
    });
  };

  return (
    <section className={`p-4 ${v5Card} ${className}`} aria-labelledby="avatar-style-title">
      <h2 id="avatar-style-title" className="text-pro-16 font-extrabold text-foreground">
        {t("avatarStyle.title")}
      </h2>
      <p className="mt-1 text-pro-13 font-semibold text-muted-foreground">
        {t("avatarStyle.hint")}
      </p>
      <div
        role="radiogroup"
        aria-labelledby="avatar-style-title"
        className="mt-3 grid grid-cols-3 gap-2"
      >
        {AVATAR_STYLES.map((style) => {
          const active = style === selected;
          return (
            <button
              key={style}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`avatar-style-${style}`}
              onClick={() => choose(style)}
              className={`focus-ring flex min-h-11 flex-col items-center gap-2 rounded-2xl px-2 py-3 text-pro-14 ${v5Selection(active)}`}
            >
              <span
                className="relative grid h-14 w-14 place-items-center overflow-hidden rounded-full bg-brand/10 text-pro-20 font-extrabold text-brand"
                aria-hidden="true"
              >
                {style === "initial" ? (
                  letter
                ) : (
                  <AvatarArt kind={style} className="absolute inset-0 h-full w-full" />
                )}
              </span>
              <span>{t(`avatarStyle.${style}`)}</span>
            </button>
          );
        })}
      </div>
      {hasPhoto ? (
        <p
          className="mt-3 text-pro-13 font-semibold text-muted-foreground"
          data-testid="avatar-style-photo-note"
        >
          {t("avatarStyle.photoFirst")}
        </p>
      ) : null}
    </section>
  );
}
