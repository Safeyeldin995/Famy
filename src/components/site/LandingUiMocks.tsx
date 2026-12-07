/** HTML/CSS UI fragments for the marketing landing (grey bars only — no fake names/prices). */

function Bar({ className = "" }: { className?: string }) {
  return <div className={`rounded-full bg-[#D8D0D4] ${className}`} aria-hidden="true" />;
}

export function MockProviderCard({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-2xl border border-[#EADFE4] bg-white p-4 ${className}`}
      aria-hidden="true"
      data-testid="landing-mock-provider"
    >
      <div className="flex gap-3">
        <div className="h-12 w-12 shrink-0 rounded-full bg-[#E8E0E4]" />
        <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
          <Bar className="h-2.5 w-24" />
          <Bar className="h-2 w-16 opacity-70" />
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Bar className="h-2 w-full max-w-[5rem]" />
        <Bar className="h-2 w-12 opacity-60" />
      </div>
    </div>
  );
}

export function MockTimeSlots({ className = "" }: { className?: string }) {
  return (
    <div className={`grid grid-cols-3 gap-2 ${className}`} aria-hidden="true" data-testid="landing-mock-slots">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div
          key={i}
          className={`h-9 rounded-xl border ${i === 1 ? "border-[#F10E72] bg-[#FFE3EF]" : "border-[#EADFE4] bg-white"}`}
        />
      ))}
    </div>
  );
}

export function MockBookingSummary({ className = "" }: { className?: string }) {
  return (
    <div
      className={`space-y-3 rounded-2xl border border-[#EADFE4] bg-white p-4 ${className}`}
      aria-hidden="true"
      data-testid="landing-mock-summary"
    >
      <Bar className="h-2.5 w-32" />
      <Bar className="h-2 w-full" />
      <Bar className="h-2 w-[80%]" />
      <div className="mt-2 h-10 rounded-full bg-[#F10E72]/20" />
    </div>
  );
}

export function MockStatusTracker({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-1 ${className}`} aria-hidden="true" data-testid="landing-mock-status">
      <div className="h-3 w-3 rounded-full bg-[#F10E72]" />
      <div className="h-0.5 w-8 rounded bg-[#EADFE4]" />
      <div className="h-3 w-3 rounded-full border-2 border-[#F10E72] bg-white" />
      <div className="h-0.5 w-8 rounded bg-[#EADFE4]" />
      <div className="h-3 w-3 rounded-full border-2 border-[#EADFE4] bg-white" />
    </div>
  );
}

export function MockHeroBookingScreen({ className = "" }: { className?: string }) {
  return (
    <div
      className={`overflow-hidden rounded-[1.75rem] border border-[#EADFE4] bg-white p-4 ${className}`}
      aria-hidden="true"
      data-testid="landing-mock-hero-phone"
    >
      <Bar className="mx-auto mb-4 h-2 w-16" />
      <MockProviderCard />
      <MockTimeSlots className="mt-4" />
      <MockBookingSummary className="mt-4" />
    </div>
  );
}