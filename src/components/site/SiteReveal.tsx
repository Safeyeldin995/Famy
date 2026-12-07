import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Optional scroll-triggered motion. Content is always visible (SSR, crawlers, no-JS).
 * Animation runs only when IntersectionObserver is available and motion is allowed.
 */
export function SiteReveal({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [motionClass, setMotionClass] = useState("");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setMotionClass(
            "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-700",
          );
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -5% 0px", threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={`${motionClass} ${className}`.trim()}>
      {children}
    </div>
  );
}
