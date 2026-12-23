import { useEffect, useState, type ReactNode, type Ref } from "react";

/**
 * The scrolling list of messages in a chat. It takes keyboard focus, so arrow keys can
 * scroll it, and it reads new messages out. The history is already on screen when it
 * starts to announce (`ready`), so opening a chat does not read every old message.
 */
export function MessageLog({
  label,
  ready,
  scrollRef,
  className = "",
  children,
}: {
  label: string;
  ready: boolean;
  scrollRef?: Ref<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}) {
  const [announcing, setAnnouncing] = useState(false);
  useEffect(() => setAnnouncing(ready), [ready]);
  return (
    <div
      ref={scrollRef}
      role="log"
      aria-label={label}
      aria-live={announcing ? "polite" : "off"}
      tabIndex={0}
      className={`overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand ${className}`}
    >
      {children}
    </div>
  );
}
