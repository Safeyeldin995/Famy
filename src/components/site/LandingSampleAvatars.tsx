import { useId } from "react";

type AvatarProps = { background?: string; className?: string };

const INK = "#2b2330";

function AvatarFrame({
  background,
  className,
  children,
}: AvatarProps & { children: (clipId: string) => React.ReactNode }) {
  const clipId = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <circle cx="32" cy="32" r="32" fill={background ?? "#ffffff"} />
        {children(clipId)}
      </g>
    </svg>
  );
}

function Face({ skin, blush, cx = 32 }: { skin: string; blush: string; cx?: number }) {
  return (
    <g>
      <ellipse cx={cx - 6.4} cy="31.5" rx="2.4" ry="1.7" fill={blush} opacity="0.55" />
      <ellipse cx={cx + 6.4} cy="31.5" rx="2.4" ry="1.7" fill={blush} opacity="0.55" />
      <ellipse cx={cx - 4.6} cy="28" rx="1.15" ry="1.5" fill={INK} />
      <ellipse cx={cx + 4.6} cy="28" rx="1.15" ry="1.5" fill={INK} />
      <path
        d={`M${cx - 3.4} 33.2 Q${cx} 36.6 ${cx + 3.4} 33.2`}
        fill="none"
        stroke={INK}
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d={`M${cx} 29.5 q-0.9 2.2 0.2 2.6`}
        fill="none"
        stroke={skin}
        strokeWidth="0"
      />
    </g>
  );
}

/** امرأة بحجاب وردي ناعم. */
export function SampleAvatarPinkHijab({ background, className }: AvatarProps) {
  const skin = "#f2c4a0";
  return (
    <AvatarFrame background={background} className={className}>
      {() => (
        <g>
          {/* clothes */}
          <path d="M8 64 C8 54 16 49 25 47 L39 47 C48 49 56 54 56 64 Z" fill="#f4a9c0" />
          {/* hijab back drape */}
          <path
            d="M32 8 C21 8 15 16 15 27 C15 34 16.500 39 14 45 C11.500 51 11 57 11 64 L53 64 C53 57 52.500 51 50 45 C47.500 39 49 34 49 27 C49 16 43 8 32 8 Z"
            fill="#f7bfd0"
          />
          {/* face */}
          <ellipse cx="32" cy="29.500" rx="10.800" ry="12.800" fill={skin} />
          {/* hijab front framing the forehead */}
          <path
            d="M20.500 28 C20.500 17 25 12.500 32 12.500 C39 12.500 43.500 17 43.500 28 C41.500 22.500 38 19.500 32 19.500 C26 19.500 22.500 22.500 20.500 28 Z"
            fill="#f7bfd0"
          />
          {/* chin wrap */}
          <path
            d="M21.300 29 C21.500 38 26 42.400 32 42.400 C38 42.400 42.500 38 42.700 29 C46.500 37 50 48 51 64 L13 64 C14 48 17.500 37 21.300 29 Z"
            fill="#f19ab5"
          />
          <path
            d="M25 47 C29 50 35 50 39 47"
            fill="none"
            stroke="#e7849f"
            strokeWidth="1"
            strokeLinecap="round"
          />
          <Face skin={skin} blush="#e98a8a" />
        </g>
      )}
    </AvatarFrame>
  );
}

/** امرأة بشعر داكن بطول الكتف. */
export function SampleAvatarDarkHair({ background, className }: AvatarProps) {
  const skin = "#d9a074";
  const hair = "#2a1d1f";
  return (
    <AvatarFrame background={background} className={className}>
      {() => (
        <g>
          {/* back hair */}
          <path
            d="M32 8 C20 8 15 17 15 28 C15 38 14 44 12 50 C16 54 22 53 24 50 L40 50 C42 53 48 54 52 50 C50 44 49 38 49 28 C49 17 44 8 32 8 Z"
            fill={hair}
          />
          {/* clothes */}
          <path d="M8 64 C8 55 16 50 25 48.500 L39 48.500 C48 50 56 55 56 64 Z" fill="#ffd166" />
          {/* neck */}
          <path d="M27 38 L27 48 C29 51 35 51 37 48 L37 38 Z" fill="#c78d63" />
          <path d="M26 48.500 C28 52.500 36 52.500 38 48.500 C36 50 28 50 26 48.500 Z" fill="#f2b74d" />
          {/* face */}
          <ellipse cx="32" cy="29.500" rx="10.800" ry="12.800" fill={skin} />
          {/* hair top with side part */}
          <path
            d="M20.500 29 C19.500 17 25 11.500 33 11.500 C41 11.500 45.500 17 43.500 29 C42.500 24 40 20.500 36 18.500 C32 22 25 23.500 20.500 29 Z"
            fill={hair}
          />
          <Face skin={skin} blush="#d97a6a" />
        </g>
      )}
    </AvatarFrame>
  );
}

/** امرأة بحجاب تركوازي ونظارة. */
export function SampleAvatarTealHijabGlasses({ background, className }: AvatarProps) {
  const skin = "#e8b48a";
  return (
    <AvatarFrame background={background} className={className}>
      {() => (
        <g>
          {/* clothes */}
          <path d="M8 64 C8 54 16 49 25 47 L39 47 C48 49 56 54 56 64 Z" fill="#fff6e6" />
          {/* hijab back drape */}
          <path
            d="M32 8 C21 8 15 16 15 27 C15 34 16.500 39 14 45 C11.500 51 11 57 11 64 L53 64 C53 57 52.500 51 50 45 C47.500 39 49 34 49 27 C49 16 43 8 32 8 Z"
            fill="#16a39f"
          />
          {/* face */}
          <ellipse cx="32" cy="29.500" rx="10.800" ry="12.800" fill={skin} />
          {/* hijab front */}
          <path
            d="M20.500 28 C20.500 17 25 12.500 32 12.500 C39 12.500 43.500 17 43.500 28 C41.500 22.500 38 19.500 32 19.500 C26 19.500 22.500 22.500 20.500 28 Z"
            fill="#16a39f"
          />
          {/* chin wrap */}
          <path
            d="M21.300 29 C21.500 38 26 42.400 32 42.400 C38 42.400 42.500 38 42.700 29 C46.500 37 50 48 51 64 L13 64 C14 48 17.500 37 21.300 29 Z"
            fill="#0f857f"
          />
          <path
            d="M25 47 C29 50 35 50 39 47"
            fill="none"
            stroke="#0b6f6a"
            strokeWidth="1"
            strokeLinecap="round"
          />
          <Face skin={skin} blush="#e08a73" />
          {/* glasses */}
          <g fill="none" stroke="#3a2f45" strokeWidth="1.200">
            <circle cx="27.400" cy="28" r="3.900" />
            <circle cx="36.600" cy="28" r="3.900" />
            <path d="M31.300 28 Q32 27 32.700 28" strokeLinecap="round" />
          </g>
        </g>
      )}
    </AvatarFrame>
  );
}
