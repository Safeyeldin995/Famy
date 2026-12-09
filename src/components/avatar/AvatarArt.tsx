import { AVATAR_ART, AVATAR_ART_PALETTE, AVATAR_ART_VIEWBOX } from "@/lib/avatar/avatarArt";
import type { AvatarArtKind } from "@/lib/avatar/avatarStyle";

/**
 * Illustrated avatar (man, woman with a head covering, or the neutral silhouette).
 * Fills its box; the parent decides the shape (rounded-full for a circle).
 * Decorative by default: the label belongs to the parent avatar.
 */
export function AvatarArt({
  kind,
  className = "h-full w-full",
  title,
}: {
  kind: AvatarArtKind;
  className?: string;
  /** Accessible name; omit when the art is decorative. */
  title?: string;
}) {
  const spec = AVATAR_ART[kind];
  return (
    <svg
      viewBox={AVATAR_ART_VIEWBOX}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      xmlns="http://www.w3.org/2000/svg"
      data-avatar-art={kind}
    >
      <rect width="64" height="64" fill={AVATAR_ART_PALETTE[spec.background]} />
      {spec.layers.map((layer, index) => (
        <path
          key={index}
          d={layer.d}
          fill={layer.fill ? AVATAR_ART_PALETTE[layer.fill] : "none"}
          stroke={layer.stroke ? AVATAR_ART_PALETTE[layer.stroke] : undefined}
          strokeWidth={layer.strokeWidth}
          strokeLinecap={layer.stroke ? "round" : undefined}
          opacity={layer.opacity}
        />
      ))}
    </svg>
  );
}
