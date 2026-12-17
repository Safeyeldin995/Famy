import { useState } from "react";
import { PendingHomeView } from "../../ProviderPendingHome";

/** Test-only harness: a pending provider home with fixed sample data. */
export function PendingHomeFixture({ changesRequested = false }: { changesRequested?: boolean }) {
  const [submitted, setSubmitted] = useState(false);
  return (
    <PendingHomeView
      changes={
        changesRequested && !submitted
          ? {
              reason: "صورة الوجه الخلفي للبطاقة غير واضحة، ارفع صورة أوضح وراجع بياناتك",
              completion: { ok: true, complete: true, errors: {} },
              onSubmit: async () => {
                setSubmitted(true);
              },
            }
          : undefined
      }
      fullName="منى عادل"
      hoursHint="providerSetup.defaultHoursHint"
      data={{
        hours: true,
        photo: true,
        about: false,
        personal: false,
        reference: true,
        babysitting: false,
        needsBabysitting: true,
        needsElderCare: false,
        elderCare: false,
        subjects: false,
        needsSubjects: true,
      }}
    />
  );
}
