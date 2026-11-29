/** Flat mini-illustrations for category tiles — decorative, not line icons. */
export function CategoryIllustration({
  slug,
  className = "h-16 w-16",
}: {
  slug: string;
  className?: string;
}) {
  switch (slug) {
    case "home-cleaning":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <rect x="8" y="28" width="48" height="24" rx="6" fill="#D8E8FF" />
          <rect x="14" y="34" width="10" height="14" rx="2" fill="#6BA3FF" />
          <path d="M36 38h14v10H36z" fill="#FF8A65" />
          <circle cx="22" cy="20" r="8" fill="#FFD59A" />
          <rect x="18" y="24" width="28" height="6" rx="3" fill="#9ADBC5" />
        </svg>
      );
    case "babysitting":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <circle cx="32" cy="22" r="10" fill="#FFD59A" />
          <path d="M18 48c2-10 10-14 14-14s12 4 14 14" fill="#FFB4C4" />
          <circle cx="48" cy="40" r="8" fill="#D8E8FF" />
          <rect x="44" y="44" width="8" height="10" rx="2" fill="#6BA3FF" />
        </svg>
      );
    case "elderly-care":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <circle cx="24" cy="20" r="9" fill="#E8D4FF" />
          <path d="M12 48c2-8 8-12 12-12s10 4 12 12" fill="#B388FF" />
          <rect x="38" y="30" width="16" height="18" rx="4" fill="#FFD59A" />
          <path d="M42 36h8v6h-8z" fill="#FF8A65" />
        </svg>
      );
    case "cooking":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <ellipse cx="32" cy="40" rx="20" ry="10" fill="#FFE0B2" />
          <rect x="22" y="18" width="20" height="14" rx="4" fill="#FF8A65" />
          <path d="M26 14c0-4 4-6 6-6s6 2 6 6" stroke="#5D4037" strokeWidth="2" fill="none" />
          <circle cx="46" cy="36" r="4" fill="#9ADBC5" />
        </svg>
      );
    case "tutoring":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <rect x="14" y="16" width="36" height="28" rx="4" fill="#D8E8FF" />
          <rect x="20" y="22" width="24" height="4" rx="2" fill="#6BA3FF" />
          <rect x="20" y="30" width="18" height="4" rx="2" fill="#9ADBC5" />
          <circle cx="48" cy="46" r="6" fill="#FFD59A" />
        </svg>
      );
    case "quran":
    case "quran-lessons":
      // Closed mushaf resting on a wooden rehal (stand), nothing on top of it.
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FDEAF2" />
          <path
            d="M16 50l16-14 16 14"
            stroke="#A0673F"
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M16 36l16 6 16-6"
            stroke="#C08457"
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
          <rect x="19" y="20" width="26" height="17" rx="3" fill="#2F6B4F" />
          <rect
            x="21"
            y="22"
            width="22"
            height="13"
            rx="2"
            fill="none"
            stroke="#E6C77A"
            strokeWidth="1.5"
          />
          <circle cx="32" cy="28.5" r="3" fill="#E6C77A" />
        </svg>
      );
    case "music":
    case "music-lessons":
      // Oud with a music note.
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FDEAF2" />
          <rect
            x="34"
            y="17"
            width="5"
            height="20"
            rx="2"
            transform="rotate(35 36 27)"
            fill="#A0673F"
          />
          <ellipse cx="27" cy="40" rx="13" ry="12" fill="#D9A066" />
          <circle cx="27" cy="40" r="3.5" fill="#7A4A26" />
          <path d="M47 13v14" stroke="#E6287A" strokeWidth="3" strokeLinecap="round" />
          <circle cx="44" cy="28" r="4" fill="#E6287A" />
        </svg>
      );
    case "languages":
    case "language-learning":
      // Two speech bubbles for conversation practice.
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#FDEAF2" />
          <path
            d="M12 14h24a5 5 0 015 5v11a5 5 0 01-5 5H21l-7 6v-6h-2a5 5 0 01-5-5V19a5 5 0 015-5z"
            fill="#E6287A"
          />
          <path
            d="M28 28h22a5 5 0 015 5v10a5 5 0 01-5 5h-2v6l-7-6H28a5 5 0 01-5-5V33a5 5 0 015-5z"
            fill="#fff"
          />
          <circle cx="32" cy="38" r="2" fill="#E6287A" />
          <circle cx="39" cy="38" r="2" fill="#E6287A" />
          <circle cx="46" cy="38" r="2" fill="#E6287A" />
        </svg>
      );
    case "pet-care":
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <ellipse cx="32" cy="42" rx="18" ry="10" fill="#FFE0B2" />
          <circle cx="22" cy="24" r="5" fill="#8D6E63" />
          <circle cx="32" cy="18" r="5" fill="#8D6E63" />
          <circle cx="42" cy="24" r="5" fill="#8D6E63" />
          <circle cx="28" cy="30" r="3" fill="#FF8A65" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
          <rect x="12" y="20" width="40" height="32" rx="8" fill="#D8E8FF" />
          <path d="M20 32h24M20 40h16" stroke="#6BA3FF" strokeWidth="3" strokeLinecap="round" />
          <circle cx="32" cy="14" r="6" fill="#FFD59A" />
        </svg>
      );
  }
}
