import Svg, { Path, Rect } from "react-native-svg";
import { AVATAR_ART, AVATAR_ART_VIEWBOX } from "@shared/avatar/avatarArt";
import type { AvatarArtKind } from "@shared/avatar/avatarStyle";
import { avatarArtColors } from "./theme";

/**
 * Illustrated avatar (man, woman with a head covering, or the neutral silhouette)
 * from the shared art in `@shared/avatar/avatarArt`. Fills a square of `size`;
 * the parent clips it (round avatars become a circle). Decorative: the parent
 * avatar carries the accessibility label.
 */
export function AvatarArt({ kind, size }: { kind: AvatarArtKind; size: number }) {
  const spec = AVATAR_ART[kind];
  return (
    <Svg
      width={size}
      height={size}
      viewBox={AVATAR_ART_VIEWBOX}
      preserveAspectRatio="xMidYMid slice"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID={`avatar-art-${kind}`}
    >
      <Rect width={64} height={64} fill={avatarArtColors[spec.background]} />
      {spec.layers.map((layer, index) => (
        <Path
          key={index}
          d={layer.d}
          fill={layer.fill ? avatarArtColors[layer.fill] : "none"}
          stroke={layer.stroke ? avatarArtColors[layer.stroke] : undefined}
          strokeWidth={layer.strokeWidth}
          strokeLinecap={layer.stroke ? "round" : undefined}
          opacity={layer.opacity}
        />
      ))}
    </Svg>
  );
}
