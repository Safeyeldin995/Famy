import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { IDS, queryRows, seedLifecycleBooking } from "./booking-lifecycle.harness";

/** Mirrors Production expectations in 20261228170000_finish_pre_complete_deletion_cleanup.sql */
export const CLEANUP_EXPECTED = {
  accounts: 12,
  notificationsDelete: 57,
  providerReferencesDelete: 3,
  onboardingDetailsClear: 2,
  profilesDobClear: 1,
  auditInScope: 183,
  auditChange: 57,
  auditByEntity: {
    providers: 45,
    provider_education: 1,
    provider_certificates: 1,
    provider_work_experience: 1,
    bookings: 3,
    booking_cancellations: 3,
    reviews: 3,
  },
} as const;

export const DELETED_BEFORE_CUTOFF = "2026-12-23 12:00:00+00";
export const DELETED_AFTER_CUTOFF = "2026-12-25 12:00:00+00";

const MARKER = "SCRUB-MARKER";

/** Twelve accounts deleted before complete_account_deletion, plus control accounts. */
export const U = {
  deleted: Array.from(
    { length: 12 },
    (_, i) => `00000000-0000-0000-0000-0000000d${String(i + 1).padStart(4, "0")}`,
  ),
  providers: Array.from(
    { length: 5 },
    (_, i) => `00000000-0000-0000-0000-0000000e${String(i + 1).padStart(4, "0")}`,
  ),
  active: "00000000-0000-0000-0000-0000000f0001",
  deletedLate: "00000000-0000-0000-0000-0000000f0002",
} as const;

function sqlJson(obj: Record<string, unknown>): string {
  return `'${JSON.stringify(obj).replace(/'/g, "''")}'::jsonb`;
}

export async function seedPreCompleteDeletionCleanupFixture(
  db: PGlite,
  opts?: { extraNotification?: boolean },
): Promise<{ moneyAuditId: string; paymentId: string; moneyPaymentSnapshot: string }> {
  const userInserts = U.deleted
    .map((id) => `('${id}', '{"full_name":"deleted"}')`)
    .concat([
      `('${U.active}', '{"full_name":"active"}')`,
      `('${U.deletedLate}', '{"full_name":"late"}')`,
    ])
    .join(",\n");

  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ${userInserts}
    ON CONFLICT (id) DO NOTHING;

    UPDATE public.profiles SET deleted_at = timestamptz '${DELETED_BEFORE_CUTOFF}', full_name = 'Deleted user'
    WHERE id = ANY(ARRAY[${U.deleted.map((id) => `'${id}'`).join(",")}]::uuid[]);

    UPDATE public.profiles SET deleted_at = NULL, full_name = 'Active user' WHERE id = '${U.active}';
    UPDATE public.profiles SET deleted_at = timestamptz '${DELETED_AFTER_CUTOFF}', full_name = 'Late deleted'
    WHERE id = '${U.deletedLate}';

    UPDATE public.profiles SET date_of_birth = DATE '1995-06-01'
    WHERE id = '${U.deleted[0]}';
  `);

  const providerProfileRows = U.providers
    .map((provId, i) => `('${provId}', '${U.deleted[i]}', 120, false, true, '', '', 'DRAFT')`)
    .join(",\n");

  await db.exec(`
    INSERT INTO public.providers (
      id, profile_id, hourly_rate, is_active, vacation_mode, bio_en, bio_ar, onboarding_status
    ) VALUES ${providerProfileRows}
    ON CONFLICT (id) DO NOTHING;

    DELETE FROM public.user_roles ur
    WHERE ur.user_id IN (${U.deleted
      .slice(0, U.providers.length)
      .map((id) => `'${id}'`)
      .join(",")});

    INSERT INTO public.user_roles (user_id, role)
    SELECT p.profile_id, 'provider'::public.app_role
    FROM public.providers p
    WHERE p.id = ANY(ARRAY[${U.providers.map((id) => `'${id}'`).join(",")}]::uuid[])
    ON CONFLICT DO NOTHING;

    INSERT INTO public.provider_onboarding_details (
      provider_id, date_of_birth, gender, governorate, area, full_address, previous_work
    ) VALUES
      ('${U.providers[0]}', DATE '1990-01-01', 'female', 'Cairo', 'Nasr City', '${MARKER}-addr-1', '${MARKER}-work-1'),
      ('${U.providers[1]}', DATE '1991-02-02', 'male', 'Giza', 'Dokki', '${MARKER}-addr-2', '${MARKER}-work-2')
    ON CONFLICT (provider_id) DO UPDATE SET
      date_of_birth = EXCLUDED.date_of_birth,
      gender = EXCLUDED.gender,
      governorate = EXCLUDED.governorate,
      area = EXCLUDED.area,
      full_address = EXCLUDED.full_address,
      previous_work = EXCLUDED.previous_work;

    INSERT INTO public.provider_references (provider_id, full_name, relationship, phone, sort_order) VALUES
      ('${U.providers[0]}', '${MARKER}-ref-1', 'friend', '201000000001', 1),
      ('${U.providers[1]}', '${MARKER}-ref-2', 'colleague', '201000000002', 1),
      ('${U.providers[2]}', '${MARKER}-ref-3', 'manager', '201000000003', 1);
  `);

  const notificationCount =
    CLEANUP_EXPECTED.notificationsDelete + (opts?.extraNotification ? 1 : 0);
  const notifValues: string[] = [];
  for (let i = 0; i < notificationCount; i += 1) {
    const userId = U.deleted[i % U.deleted.length]!;
    notifValues.push(
      `(gen_random_uuid(), '${userId}', 'in_app', 'test', 'title', 'body ${i}', '{}'::jsonb)`,
    );
  }
  await db.exec(
    `INSERT INTO public.notifications (id, user_id, channel, type, title, body, payload) VALUES ${notifValues.join(",\n")}`,
  );

  const auditValues: string[] = [];
  const pushAudit = (
    entity: string,
    entityId: string,
    actorId: string,
    fields: {
      old_values?: Record<string, unknown>;
      new_values?: Record<string, unknown>;
      diff?: Record<string, unknown>;
      reason?: string | null;
      action?: string;
    },
  ) => {
    const oldV = sqlJson(fields.old_values ?? {});
    const newV = sqlJson(fields.new_values ?? {});
    const diffV = sqlJson(fields.diff ?? {});
    const reason = fields.reason === undefined ? "NULL" : `'${fields.reason}'`;
    const action = fields.action ?? "UPDATE";
    auditValues.push(
      `(gen_random_uuid(), '${actorId}', '${action}', '${entity}', '${entityId}', ${oldV}, ${newV}, ${diffV}, ${reason})`,
    );
  };

  const providerAuditSeeds = CLEANUP_EXPECTED.auditByEntity.providers - U.providers.length;
  for (let i = 0; i < providerAuditSeeds; i += 1) {
    const prov = U.providers[i % U.providers.length]!;
    const actor = U.deleted[i % U.deleted.length]!;
    pushAudit("providers", prov, actor, {
      reason: `${MARKER}-reason-${i}`,
      old_values: { bio_en: `${MARKER}-bio-${i}`, city: "Cairo" },
      new_values: { bio_ar: `${MARKER}-bio-ar-${i}`, governorate: "Cairo" },
      diff: { years_experience: 3, review_reason_public: `${MARKER}-pub-${i}` },
    });
  }

  pushAudit("provider_education", U.providers[0]!, U.deleted[0]!, {
    old_values: { institution: `${MARKER}-uni`, degree: "BA" },
    new_values: { field_of_study: "CS", start_year: 2010, end_year: 2014 },
    diff: { institution: `${MARKER}-uni` },
  });

  pushAudit("provider_certificates", U.providers[0]!, U.deleted[0]!, {
    new_values: {
      title: `${MARKER}-cert`,
      issuer: "Issuer",
      issued_year: 2020,
      file_path: "path/cert.pdf",
    },
  });

  pushAudit("provider_work_experience", U.providers[0]!, U.deleted[0]!, {
    diff: {
      place: `${MARKER}-place`,
      role_title: "Teacher",
      start_year: 2015,
      end_year: 2018,
    },
  });

  for (let i = 0; i < CLEANUP_EXPECTED.auditByEntity.bookings; i += 1) {
    const actor = U.deleted[i % U.deleted.length]!;
    pushAudit("bookings", randomUUID(), actor, {
      old_values: { notes: `${MARKER}-note-${i}` },
      new_values: { cancellation_reason: `${MARKER}-cancel-${i}` },
    });
  }

  for (let i = 0; i < CLEANUP_EXPECTED.auditByEntity.booking_cancellations; i += 1) {
    const actor = U.deleted[i % U.deleted.length]!;
    pushAudit("booking_cancellations", randomUUID(), actor, {
      new_values: { note: `${MARKER}-cancel-note-${i}` },
    });
  }

  for (let i = 0; i < CLEANUP_EXPECTED.auditByEntity.reviews; i += 1) {
    const actor = U.deleted[i % U.deleted.length]!;
    pushAudit("reviews", randomUUID(), actor, {
      old_values: { comment: `${MARKER}-review-${i}` },
    });
  }

  const cleanInScope = CLEANUP_EXPECTED.auditInScope - CLEANUP_EXPECTED.auditChange - 1;
  for (let i = 0; i < cleanInScope; i += 1) {
    const actor = U.deleted[i % U.deleted.length]!;
    pushAudit("profiles", actor, actor, {
      action: "UPDATE",
      old_values: { locale: "en" },
      new_values: { locale: "ar" },
      diff: { locale: "ar" },
    });
  }

  pushAudit("profiles", U.active, U.active, {
    old_values: { comment: `${MARKER}-active-should-stay` },
    new_values: { comment: `${MARKER}-active-should-stay` },
  });

  pushAudit("profiles", U.deletedLate, U.deletedLate, {
    old_values: { comment: `${MARKER}-late-should-stay` },
    new_values: { comment: `${MARKER}-late-should-stay` },
  });

  const { bookingId } = await seedLifecycleBooking(db, { customerId: IDS.customer });
  const bookingTotal = (
    await queryRows<{ price_total: string }>(
      db,
      `SELECT price_total::text FROM public.bookings WHERE id = $1`,
      [bookingId],
    )
  )[0]?.price_total;
  if (!bookingTotal) throw new Error("booking total missing");

  const methodId = (
    await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.payment_methods WHERE code = 'cash_on_delivery' LIMIT 1`,
    )
  )[0]?.id;
  if (!methodId) throw new Error("cash_on_delivery payment method missing");

  const paymentId = randomUUID();
  await db.exec(`
    INSERT INTO public.payments (
      id, booking_id, customer_id, amount, currency, status, payment_method_id
    ) VALUES (
      '${paymentId}',
      '${bookingId}',
      '${IDS.customer}',
      ${bookingTotal},
      'EGP',
      'pending',
      '${methodId}'
    );
  `);

  const moneyAuditId = randomUUID();
  const moneyPayload = {
    old_values: { amount: 100, status: "pending", ledger_ref: `${MARKER}-KEEP-MONEY` },
    new_values: { amount: 100, status: "pending", ledger_ref: `${MARKER}-KEEP-MONEY` },
    diff: { ledger_ref: `${MARKER}-KEEP-MONEY` },
    reason: `${MARKER}-KEEP-MONEY`,
  };
  auditValues.push(
    `( '${moneyAuditId}', '${U.deleted[0]}', 'UPDATE', 'payments', '${paymentId}', ${sqlJson(moneyPayload.old_values)}, ${sqlJson(moneyPayload.new_values)}, ${sqlJson(moneyPayload.diff)}, '${moneyPayload.reason}')`,
  );

  await db.exec(`
    INSERT INTO public.audit_logs (
      id, actor_id, action, entity, entity_id, old_values, new_values, diff, reason
    ) VALUES
    ${auditValues.join(",\n")}
  `);

  const moneyPaymentSnapshot = JSON.stringify(
    (
      await queryRows<Record<string, unknown>>(
        db,
        `SELECT to_jsonb(p) AS j FROM public.payments p WHERE id = $1`,
        [paymentId],
      )
    )[0]?.j ?? {},
  );

  return { moneyAuditId, paymentId, moneyPaymentSnapshot };
}

export async function auditLogsContainMarker(db: PGlite, marker = MARKER): Promise<number> {
  const rows = await queryRows<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM public.audit_logs
      WHERE strpos(coalesce(old_values::text, ''), $1) > 0
         OR strpos(coalesce(new_values::text, ''), $1) > 0
         OR strpos(coalesce(diff::text, ''), $1) > 0
         OR strpos(coalesce(reason, ''), $1) > 0`,
    [marker],
  );
  return rows[0]?.n ?? 0;
}

/** SCRUB-MARKER in audit rows that must be removed (excludes intentional KEEP-MONEY fixtures). */
export async function auditLogsContainScrubPii(db: PGlite, marker = MARKER): Promise<number> {
  const rows = await queryRows<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM public.audit_logs
      WHERE (
        strpos(coalesce(old_values::text, ''), $1) > 0
        OR strpos(coalesce(new_values::text, ''), $1) > 0
        OR strpos(coalesce(diff::text, ''), $1) > 0
        OR strpos(coalesce(reason, ''), $1) > 0
      )
      AND strpos(coalesce(reason, ''), $2) = 0
      AND strpos(coalesce(old_values::text, ''), $2) = 0
      AND strpos(coalesce(new_values::text, ''), $2) = 0
      AND strpos(coalesce(diff::text, ''), $2) = 0`,
    [marker, `${marker}-KEEP-MONEY`],
  );
  return rows[0]?.n ?? 0;
}
