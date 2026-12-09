import type { AvatarArtKind } from "./avatarStyle";

/**
 * Flat illustrated avatars (man, woman with a head covering, neutral silhouette),
 * drawn on a 64x64 canvas in the style of `src/components/site/LandingSampleAvatars.tsx`.
 * One geometry for the website (`src/components/avatar/AvatarArt.tsx`) and the app
 * (`mobile/src/ui/AvatarArt.tsx`); each platform maps the colour names to its tokens.
 */
export const AVATAR_ART_VIEWBOX = "0 0 64 64";

export type AvatarArtColor =
  | "ink"
  | "neutralBg"
  | "neutralFigure"
  | "maleBg"
  | "maleSkin"
  | "maleSkinShade"
  | "maleHair"
  | "maleShirt"
  | "maleCollar"
  | "maleBlush"
  | "femaleBg"
  | "femaleSkin"
  | "femaleBlush"
  | "femaleClothes"
  | "femaleHijab"
  | "femaleHijabShade"
  | "femaleHijabFold";

/** Website colours. The app keeps the same values as tokens in `mobile/src/ui/theme.ts`. */
export const AVATAR_ART_PALETTE: Record<AvatarArtColor, string> = {
  ink: "#2B2330",
  neutralBg: "#ECE6EA",
  neutralFigure: "#BBAEB6",
  maleBg: "#DCE8FF",
  maleSkin: "#E8B48A",
  maleSkinShade: "#D49A70",
  maleHair: "#2A1D1F",
  maleShirt: "#3D6FD1",
  maleCollar: "#FFFFFF",
  maleBlush: "#E08A73",
  femaleBg: "#FFE3EF",
  femaleSkin: "#F2C4A0",
  femaleBlush: "#E98A8A",
  femaleClothes: "#F4A9C0",
  femaleHijab: "#EE8DB1",
  femaleHijabShade: "#E2729C",
  femaleHijabFold: "#CF5C87",
};

export type AvatarArtLayer = {
  d: string;
  fill?: AvatarArtColor;
  stroke?: AvatarArtColor;
  strokeWidth?: number;
  opacity?: number;
};

export type AvatarArtSpec = { background: AvatarArtColor; layers: AvatarArtLayer[] };

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
}

function faceSkin(skin: AvatarArtColor): AvatarArtLayer {
  return { d: ellipse(32, 29.5, 10.8, 12.8), fill: skin };
}

function faceFeatures(blush: AvatarArtColor): AvatarArtLayer[] {
  return [
    { d: ellipse(25.6, 31.5, 2.4, 1.7), fill: blush, opacity: 0.55 },
    { d: ellipse(38.4, 31.5, 2.4, 1.7), fill: blush, opacity: 0.55 },
    { d: ellipse(27.4, 28, 1.15, 1.5), fill: "ink" },
    { d: ellipse(36.6, 28, 1.15, 1.5), fill: "ink" },
    { d: "M28.6 33.2Q32 36.6 35.4 33.2", stroke: "ink", strokeWidth: 1.3 },
  ];
}

const SHOULDERS = "M8 64C8 54 16 49 25 47L39 47C48 49 56 54 56 64Z";

const MALE: AvatarArtSpec = {
  background: "maleBg",
  layers: [
    { d: SHOULDERS, fill: "maleShirt" },
    { d: "M27 38L27 48C29 51 35 51 37 48L37 38Z", fill: "maleSkinShade" },
    // Back of the hair, behind the face, so no gap shows at the temples.
    {
      d: "M20.6 29.5C19.2 16.6 24.8 10.8 32.6 10.8C40.6 10.8 45.2 16.6 43.4 29.5Z",
      fill: "maleHair",
    },
    { d: "M25 47.2L32 52.6L29.6 56L23.2 49.4Z", fill: "maleCollar" },
    { d: "M39 47.2L32 52.6L34.4 56L40.8 49.4Z", fill: "maleCollar" },
    { d: ellipse(21.4, 30, 2.1, 2.9), fill: "maleSkin" },
    { d: ellipse(42.6, 30, 2.1, 2.9), fill: "maleSkin" },
    faceSkin("maleSkin"),
    ...faceFeatures("maleBlush"),
    {
      d: "M20.8 28.5C19.4 17 24.8 10.8 32.6 10.8C40.6 10.8 45.2 16.6 43.3 28.5C42.5 24.2 41.2 21.4 38.8 19.6C34.6 21.6 27.4 21.8 23.6 19.9C22 22 21.2 24.8 20.8 28.5Z",
      fill: "maleHair",
    },
    { d: "M25.6 24.4Q27.3 23.5 29 24.2", stroke: "maleHair", strokeWidth: 1.2 },
    { d: "M35 24.2Q36.7 23.5 38.4 24.4", stroke: "maleHair", strokeWidth: 1.2 },
  ],
};

const FEMALE: AvatarArtSpec = {
  background: "femaleBg",
  layers: [
    { d: SHOULDERS, fill: "femaleClothes" },
    {
      d: "M32 8C21 8 15 16 15 27C15 34 16.5 39 14 45C11.5 51 11 57 11 64L53 64C53 57 52.5 51 50 45C47.5 39 49 34 49 27C49 16 43 8 32 8Z",
      fill: "femaleHijab",
    },
    faceSkin("femaleSkin"),
    {
      d: "M20.5 28C20.5 17 25 12.5 32 12.5C39 12.5 43.5 17 43.5 28C41.5 22.5 38 19.5 32 19.5C26 19.5 22.5 22.5 20.5 28Z",
      fill: "femaleHijab",
    },
    {
      d: "M21.3 29C21.5 38 26 42.4 32 42.4C38 42.4 42.5 38 42.7 29C46.5 37 50 48 51 64L13 64C14 48 17.5 37 21.3 29Z",
      fill: "femaleHijabShade",
    },
    { d: "M25 47C29 50 35 50 39 47", stroke: "femaleHijabFold", strokeWidth: 1 },
    ...faceFeatures("femaleBlush"),
  ],
};

const NEUTRAL: AvatarArtSpec = {
  background: "neutralBg",
  layers: [
    { d: "M10 64C10 51.5 19.5 44 32 44C44.5 44 54 51.5 54 64Z", fill: "neutralFigure" },
    { d: ellipse(32, 25.5, 10.5, 11.5), fill: "neutralFigure" },
  ],
};

export const AVATAR_ART: Record<AvatarArtKind, AvatarArtSpec> = {
  male: MALE,
  female: FEMALE,
  neutral: NEUTRAL,
};
