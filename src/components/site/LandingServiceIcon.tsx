import { Baby, BookOpen, GraduationCap, HeartHandshake, Languages, Music } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { LANDING_SERVICE_ACCENTS } from "@/components/site/landingServiceColors";
import type { HomeDoorId } from "@/lib/catalog/homeCategories";

export const LANDING_SERVICE_ICONS: Record<HomeDoorId, LucideIcon> = {
  babysitting: Baby,
  quran: BookOpen,
  "elderly-care": HeartHandshake,
  languages: Languages,
  music: Music,
  tutoring: GraduationCap,
};

/** v5 service icon tile: 52px white tile, radius 16, icon in the service accent colour. */
export function LandingServiceIcon({
  id,
  className = "",
}: {
  id: HomeDoorId;
  className?: string;
}) {
  const Icon = LANDING_SERVICE_ICONS[id];
  return (
    <div
      className={`relative z-[1] grid h-[3.25rem] w-[3.25rem] shrink-0 place-items-center rounded-2xl bg-white shadow-[var(--site-card-shadow)] ${className}`}
      style={{ color: LANDING_SERVICE_ACCENTS[id] }}
      aria-hidden="true"
    >
      <Icon className="h-6 w-6" strokeWidth={2.25} />
    </div>
  );
}

/** Clipped decorative white-35% circle; parent must be relative + overflow-hidden. */
export function LandingServiceDecor() {
  return (
    <div
      className="pointer-events-none absolute -bottom-[2.125rem] -start-[1.625rem] h-[6.875rem] w-[6.875rem] rounded-full bg-white/35"
      aria-hidden="true"
    />
  );
}
