import { useState } from "react";
import { AvatarArt } from "@/components/avatar/AvatarArt";
import { avatarFallback } from "@/lib/avatar/avatarStyle";
import { useAvatarUrl } from "@/lib/db/queries";

/**
 * Photo first; without one, the user's chosen picture (`profiles.avatar_style`):
 * an illustrated man or woman, the first letter, or (not chosen) a neutral silhouette.
 */
export function ProfileAvatar({
  src,
  preview,
  name,
  avatarStyle,
  className,
  decorative = true,
}: {
  src?: string | null;
  preview?: string | null;
  name: string;
  /** `profiles.avatar_style` of the person shown (male, female, initial or null). */
  avatarStyle?: string | null;
  className?: string;
  /** Set false only when the name is not already present beside the avatar. */
  decorative?: boolean;
}) {
  const signed = useAvatarUrl(src);
  const url = preview || signed.data;
  const [failedUrl, setFailedUrl] = useState<string>();
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const hasImage = !!url && url !== failedUrl;
  const imageLoaded = hasImage && loadedUrl === url;
  const fallback = avatarFallback(avatarStyle, name);
  return (
    <span aria-hidden={decorative || undefined} className={className ? `relative inline-grid shrink-0 place-items-center overflow-hidden bg-brand/10 font-extrabold text-brand ${className}` : "relative apply-avatar apply-profile-avatar"}>
      {!imageLoaded && (fallback.kind === "initial" ? (
        <span role={hasImage ? undefined : "img"} aria-label={hasImage ? undefined : name} aria-hidden={hasImage || undefined}>
          {fallback.letter}
        </span>
      ) : (
        <AvatarArt kind={fallback.art} className="absolute inset-0 h-full w-full" title={hasImage ? undefined : name} />
      ))}
      {hasImage && (
        <img ref={(image) => { if (image?.complete && image.naturalWidth > 0) setLoadedUrl(url); }} className="absolute inset-0 h-full w-full bg-white object-cover" style={{ opacity: imageLoaded ? 1 : 0 }} src={url} alt={decorative ? "" : name} aria-hidden={decorative || undefined} onLoad={() => setLoadedUrl(url)} onError={() => setFailedUrl(url)} />
      )}
    </span>
  );
}
