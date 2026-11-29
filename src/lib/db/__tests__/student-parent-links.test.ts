import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsAnon,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { grantAdminOnlyRole } from "./migration-replay.harness";

const STUDENT_ID = "00000000-0000-0000-0000-00000000c101";
const PARENT_ID = "00000000-0000-0000-0000-00000000c102";
const STRANGER_ID = "00000000-0000-0000-0000-00000000c103";
const ADMIN_ID = "00000000-0000-0000-0000-00000000c021";

let db: PGlite;

async function seedMinorStudentAndParent() {
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${STUDENT_ID}', '{"signup_role":"customer"}'::jsonb),
      ('${PARENT_ID}', '{"signup_role":"customer"}'::jsonb),
      ('${STRANGER_ID}', '{"signup_role":"customer"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${STUDENT_ID}', 'customer'),
      ('${PARENT_ID}', 'customer'),
      ('${STRANGER_ID}', 'customer')
    ON CONFLICT DO NOTHING;
    UPDATE public.profiles SET
      phone = '201011111111',
      date_of_birth = (CURRENT_DATE - interval '15 years')::date,
      full_name = 'Student Minor'
    WHERE id = '${STUDENT_ID}';
    UPDATE public.profiles SET
      phone = '201022222222',
      date_of_birth = (CURRENT_DATE - interval '40 years')::date,
      full_name = 'Parent Adult'
    WHERE id = '${PARENT_ID}';
    UPDATE public.profiles SET phone = '201033333333' WHERE id = '${STRANGER_ID}';
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${ADMIN_ID}', '{"signup_role":"customer"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN_ID}', 'customer')
    ON CONFLICT DO NOTHING;
  `);
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedMinorStudentAndParent();
  await grantAdminOnlyRole(db, ADMIN_ID);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("student_parent_links", () => {
  it("register_parent_guardian_contact creates notified row for unknown parent phone", async () => {
    const result = await tryAsUser(
      db,
      STUDENT_ID,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01099998888", "guardian@example.com"],
    );
    expect(result.error).toBeUndefined();
    const payload = result.rows?.[0]?.payload as Record<string, unknown>;
    // Same answer whether or not the phone is on Famy (no membership lookup).
    expect(Object.keys(payload ?? {})).toEqual(["link_id"]);
    const row = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links WHERE id = $1`,
      [payload.link_id],
    );
    expect(row[0]?.status).toBe("notified");
  });

  it("register_parent_guardian_contact refuses to replace a linked parent; only the parent removes it (#616, #636)", async () => {
    const linkedStudent = "00000000-0000-0000-0000-00000000c106";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${linkedStudent}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${linkedStudent}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET
        phone = '201066666666',
        date_of_birth = (CURRENT_DATE - interval '16 years')::date,
        full_name = 'Linked Replacer'
      WHERE id = '${linkedStudent}';
    `);
    const first = await tryAsUser(
      db,
      linkedStudent,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "first.parent@example.com"],
    );
    expect(first.error).toBeUndefined();
    const firstLinkId = (first.rows?.[0]?.payload as { link_id: string }).link_id;
    const firstRow = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links WHERE id = $1`,
      [firstLinkId],
    );
    expect(firstRow[0]?.status).toBe("linked");
    // #654: the lock starts once the parent taps «تمام».
    const firstAck = await tryAsUser(db, PARENT_ID, `SELECT public.parent_acknowledge_student_link($1::uuid)`, [
      firstLinkId,
    ]);
    expect(firstAck.error).toBeUndefined();

    // #616: the student can't silently rewrite a linked parent.
    const second = await tryAsUser(
      db,
      linkedStudent,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01099998888", "new.parent@example.com"],
    );
    expect(second.error).toMatch(/parent_link_locked/);
    const viaUpdate = await tryAsUser(
      db,
      linkedStudent,
      `SELECT public.update_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "student.own@example.com"],
    );
    expect(viaUpdate.error).toMatch(/parent_link_locked/);
    const stillLinked = await queryRows<{ status: string; parent_email: string }>(
      db,
      `SELECT status, parent_email FROM public.student_parent_links WHERE id = $1`,
      [firstLinkId],
    );
    expect(stillLinked[0]).toEqual({ status: "linked", parent_email: "first.parent@example.com" });

    // #636: the student can't remove the linked parent either.
    const revoke = await tryAsUser(db, linkedStudent, `SELECT public.revoke_parent_link($1::uuid)`, [
      firstLinkId,
    ]);
    expect(revoke.error).toMatch(/parent_link_locked/);
    const lockedRow = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links WHERE id = $1`,
      [firstLinkId],
    );
    expect(lockedRow[0]?.status).toBe("linked");

    // The parent removes it in the app; then the student can list someone else.
    const parentRevoke = await tryAsUser(db, PARENT_ID, `SELECT public.revoke_parent_link($1::uuid)`, [
      firstLinkId,
    ]);
    expect(parentRevoke.error).toBeUndefined();
    const third = await tryAsUser(
      db,
      linkedStudent,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01099998888", "new.parent@example.com"],
    );
    expect(third.error).toBeUndefined();

    const revokedRow = await queryRows<{ revoked_by: string | null }>(
      db,
      `SELECT revoked_by FROM public.student_parent_links
       WHERE student_id = $1 AND status = 'revoked' ORDER BY requested_at LIMIT 1`,
      [linkedStudent],
    );
    expect(revokedRow[0]?.revoked_by).toBe("parent");

    const active = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links
       WHERE student_id = $1 AND status IN ('notified', 'linked', 'flagged_not_my_child')`,
      [linkedStudent],
    );
    expect(active).toHaveLength(1);
    expect(active[0]?.status).toBe("notified");
  });

  it("#616: a student can't flag their linked parent with an email they control", async () => {
    const attacker = "00000000-0000-0000-0000-00000000c120";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${attacker}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${attacker}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET
        phone = '201055550120',
        date_of_birth = (CURRENT_DATE - interval '15 years')::date,
        full_name = 'Sneaky Student'
      WHERE id = '${attacker}';
    `);
    // The student lists the real parent's phone with the student's own email.
    const reg = await tryAsUser(
      db,
      attacker,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "student.inbox@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const linkId = (reg.rows?.[0]?.payload as { link_id: string }).link_id;
    const row = await queryRows<{ status: string; flag_token: string }>(
      db,
      `SELECT status, flag_token::text FROM public.student_parent_links WHERE id = $1`,
      [linkId],
    );
    expect(row[0]?.status).toBe("linked");
    // #654: the lock starts once the parent taps «تمام».
    const ack = await tryAsUser(db, PARENT_ID, `SELECT public.parent_acknowledge_student_link($1::uuid)`, [
      linkId,
    ]);
    expect(ack.error).toBeUndefined();

    // Re-saving the same phone with another email is refused.
    const resave = await tryAsUser(
      db,
      attacker,
      `SELECT public.update_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "student.other@example.com"],
    );
    expect(resave.error).toMatch(/parent_link_locked/);

    // #636: nor can the student drop the parent and start over with their own email.
    const dropFirst = await tryAsUser(db, attacker, `SELECT public.revoke_parent_link($1::uuid)`, [
      linkId,
    ]);
    expect(dropFirst.error).toMatch(/parent_link_locked/);

    // No guardian email (and so no token) goes out for a linked parent.
    const claim = await tryAsUser(
      db,
      attacker,
      `SELECT public.claim_parent_guardian_email_send($1::uuid) AS c`,
      [linkId],
    );
    expect(claim.error).toBeUndefined();
    const c = claim.rows?.[0]?.c as Record<string, unknown>;
    expect(c.skipped).toBe("linked");
    expect(c).not.toHaveProperty("send_id");
    expect(c).not.toHaveProperty("parent_email");
    const sends = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.parent_guardian_email_sends WHERE link_id = $1`,
      [linkId],
    );
    expect(sends[0]?.n).toBe("0");

    // Even with a token and a recorded send, a linked link can't be flagged by token.
    await db.exec(`
      INSERT INTO public.parent_guardian_email_sends (student_id, parent_email, link_id)
      VALUES ('${attacker}', 'student.inbox@example.com', '${linkId}');
    `);
    const byToken = await tryAsAnon(
      db,
      `SELECT public.flag_parent_link_by_token('${row[0]!.flag_token}'::uuid)`,
    );
    expect(byToken.ok).toBe(false);
    const after = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links WHERE id = $1`,
      [linkId],
    );
    expect(after[0]?.status).toBe("linked");

    // The real parent still decides in the app.
    const parentFlag = await tryAsUser(
      db,
      PARENT_ID,
      `SELECT public.parent_flag_not_my_child($1::uuid) AS r`,
      [linkId],
    );
    expect(parentFlag.error).toBeUndefined();
    const flagged = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links WHERE id = $1`,
      [linkId],
    );
    expect(flagged[0]?.status).toBe("flagged_not_my_child");

    // Keep the per-phone daily limit free for the tests below.
    await db.exec(`
      DELETE FROM public.parent_guardian_email_sends WHERE student_id = '${attacker}';
      DELETE FROM public.student_parent_links WHERE student_id = '${attacker}';
    `);
  });

  it("register_parent_guardian_contact auto-links when parent exists on Famy", async () => {
    const orphan = "00000000-0000-0000-0000-00000000c199";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${orphan}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${orphan}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '14 years')::date WHERE id = '${orphan}';
    `);
    const result = await tryAsUser(
      db,
      orphan,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "parent.adult@example.com"],
    );
    expect(result.error).toBeUndefined();
    const payload = result.rows?.[0]?.payload as Record<string, unknown>;
    expect(Object.keys(payload ?? {})).toEqual(["link_id"]);
    const row = await queryRows<{ status: string; parent_id: string | null }>(
      db,
      `SELECT status, parent_id FROM public.student_parent_links WHERE id = $1`,
      [payload.link_id],
    );
    expect(row[0]?.status).toBe("linked");
    expect(row[0]?.parent_id).toBe(PARENT_ID);

    // Until the parent taps «تمام», the student only sees "notified" and no parent id.
    const studentView = await tryAsUser(
      db,
      orphan,
      `SELECT public.student_parent_link_status() AS s`,
    );
    const s = studentView.rows?.[0]?.s as { status?: string; parent_id?: string | null };
    expect(s?.status).toBe("notified");
    expect(s?.parent_id ?? null).toBeNull();
    const direct = await tryAsUser(
      db,
      orphan,
      `SELECT count(*)::text AS c FROM public.student_parent_links`,
    );
    expect(direct.rows?.[0]?.c).toBe("0");
  });

  it("create_booking succeeds for minor without prior parent link", async () => {
    const anotherStudent = "00000000-0000-0000-0000-00000000c104";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${anotherStudent}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${anotherStudent}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET
        date_of_birth = (CURRENT_DATE - interval '16 years')::date
      WHERE id = '${anotherStudent}';
    `);
    const service = await queryRows<{ id: string }>(
      db,
      "SELECT id FROM public.services WHERE slug = 'hourly-babysitting' LIMIT 1",
    );
    const booking = await tryAsUser(
      db,
      anotherStudent,
      `SELECT public.create_booking(
        $1::uuid, $2::uuid, NULL,
        now() + interval '5 days', now() + interval '5 days' + interval '1 hour',
        $3::uuid, NULL, NULL, NULL, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, 'online'
      )`,
      [IDS.provider, service[0]!.id, randomUUID()],
    );
    expect(booking.error ?? "").not.toMatch(/STUDENT_PARENT_LINK/);
  });

  it("revoke_parent_link rejects unrelated user", async () => {
    const linkRows = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.student_parent_links WHERE status = 'notified' LIMIT 1`,
    );
    const linkId = linkRows[0]?.id;
    expect(linkId).toBeTruthy();
    const revoked = await tryAsUser(db, STRANGER_ID, `SELECT public.revoke_parent_link($1::uuid)`, [
      linkId,
    ]);
    expect(revoked.error).toMatch(/authorized|Not authorized/i);
  });

  it("RLS hides links from unrelated users", async () => {
    const rows = await tryAsUser(
      db,
      STRANGER_ID,
      `SELECT count(*)::text AS c FROM public.student_parent_links`,
    );
    expect(rows.error).toBeUndefined();
    expect(rows.rows?.[0]?.c).toBe("0");
  });

  it("flag_parent_link_by_token flags the link without auth", async () => {
    const flagStudent = "00000000-0000-0000-0000-00000000c106";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${flagStudent}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${flagStudent}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '14 years')::date WHERE id = '${flagStudent}';
    `);
    const reg = await tryAsUser(
      db,
      flagStudent,
      `SELECT public.register_parent_guardian_contact($1, $2)`,
      ["01088887777", "flag.parent@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const link = await queryRows<{ flag_token: string }>(
      db,
      `SELECT flag_token FROM public.student_parent_links WHERE student_id = $1 ORDER BY requested_at DESC LIMIT 1`,
      [flagStudent],
    );
    const token = link[0]?.flag_token;
    expect(token).toBeTruthy();
    // #597: the token works only once the parent was actually emailed.
    const tooEarly = await tryAsAnon(
      db,
      `SELECT public.flag_parent_link_by_token('${token}'::uuid)`,
    );
    expect(tooEarly.ok).toBe(false);
    await db.exec(`
      INSERT INTO public.parent_guardian_email_sends (student_id, parent_email, link_id)
      SELECT student_id, parent_email, id FROM public.student_parent_links WHERE flag_token = '${token}';
    `);
    await db.exec("SET LOCAL ROLE anon");
    await db.query(`SELECT public.flag_parent_link_by_token($1::uuid)`, [token]);
    const row = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.student_parent_links WHERE flag_token = $1`,
      [token],
    );
    expect(row[0]?.status).toBe("flagged_not_my_child");
  });

  it("admin_list_student_links returns json array for admin", async () => {
    const listed = await tryAsUser(
      db,
      ADMIN_ID,
      `SELECT jsonb_array_length(public.admin_list_student_links(NULL, NULL)) AS n`,
    );
    expect(listed.error).toBeUndefined();
    expect(Number(listed.rows?.[0]?.n)).toBeGreaterThan(0);
  });

  it("admin_parent_linked_students lists children for parent profile", async () => {
    const rows = await tryAsUser(
      db,
      ADMIN_ID,
      `SELECT jsonb_array_length(public.admin_parent_linked_students($1::uuid)) AS n`,
      [PARENT_ID],
    );
    expect(rows.error).toBeUndefined();
    expect(Number(rows.rows?.[0]?.n)).toBeGreaterThan(0);
  });

  it("admin_student_parent_flag_count is admin only", async () => {
    const denied = await tryAsUser(
      db,
      STRANGER_ID,
      `SELECT public.admin_student_parent_flag_count() AS n`,
    );
    expect(denied.error).toMatch(/Admin access required/);
  });

  it("admin_student_parent_flag_count counts flagged links", async () => {
    const count = await tryAsUser(
      db,
      ADMIN_ID,
      `SELECT public.admin_student_parent_flag_count() AS n`,
    );
    expect(count.error).toBeUndefined();
    expect(Number(count.rows?.[0]?.n)).toBeGreaterThan(0);
  });

  it("admin_revoke_student_link requires reason, audits, and notifies", async () => {
    const revokeStudent = "00000000-0000-0000-0000-00000000c107";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${revokeStudent}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${revokeStudent}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET
        date_of_birth = (CURRENT_DATE - interval '16 years')::date
      WHERE id = '${revokeStudent}';
    `);
    const reg = await tryAsUser(
      db,
      revokeStudent,
      `SELECT public.register_parent_guardian_contact($1, $2)`,
      ["01022222222", "revoke.test@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const linkRows = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.student_parent_links
       WHERE student_id = $1 AND status = 'linked' ORDER BY requested_at DESC LIMIT 1`,
      [revokeStudent],
    );
    const linkId = linkRows[0]?.id;
    expect(linkId).toBeTruthy();

    const revoked = await tryAsUser(
      db,
      ADMIN_ID,
      `SELECT public.admin_revoke_student_link($1::uuid, $2) AS payload`,
      [linkId, "Support unlink after complaint"],
    );
    expect(revoked.error).toBeUndefined();
    expect((revoked.rows?.[0]?.payload as { status?: string })?.status).toBe("revoked");

    const audits = await queryRows<{ reason: string | null }>(
      db,
      `SELECT reason FROM public.audit_logs
       WHERE entity = 'student_parent_links' AND entity_id = $1 AND action = 'UPDATE'
       ORDER BY created_at DESC LIMIT 1`,
      [linkId],
    );
    expect(audits[0]?.reason).toBe("Support unlink after complaint");

    const studentNotice = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.notifications
       WHERE user_id = $1 AND type = 'student_parent_link_revoked'`,
      [revokeStudent],
    );
    const parentNotice = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.notifications
       WHERE user_id = $1 AND type = 'student_parent_link_revoked'`,
      [PARENT_ID],
    );
    expect(Number(studentNotice[0]?.n)).toBeGreaterThan(0);
    expect(Number(parentNotice[0]?.n)).toBeGreaterThan(0);
  });

  it("rejects admin_revoke without reason", async () => {
    const linkRows = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.student_parent_links WHERE status = 'notified' LIMIT 1`,
    );
    const linkId = linkRows[0]?.id;
    expect(linkId).toBeTruthy();
    const revoked = await tryAsUser(
      db,
      ADMIN_ID,
      `SELECT public.admin_revoke_student_link($1::uuid, $2)`,
      [linkId, "   "],
    );
    expect(revoked.error).toMatch(/reason/i);
  });

  it("limits a student to 3 guardian contacts a day", async () => {
    const busy = "00000000-0000-0000-0000-00000000c111";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${busy}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${busy}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '15 years')::date WHERE id = '${busy}';
    `);
    for (const phone of ["01011110001", "01011110002", "01011110003"]) {
      const ok = await tryAsUser(
        db,
        busy,
        `SELECT public.register_parent_guardian_contact($1, $2)`,
        [phone, "limit.parent@example.com"],
      );
      expect(ok.error).toBeUndefined();
    }
    const fourth = await tryAsUser(
      db,
      busy,
      `SELECT public.register_parent_guardian_contact($1, $2)`,
      ["01011110004", "limit.parent@example.com"],
    );
    expect(fourth.error).toMatch(/parent_link_rate_limited/);
  });

  it("limits how many students can list the same phone in a day", async () => {
    const target = "201055550000";
    const others = [STUDENT_ID, STRANGER_ID, ADMIN_ID, PARENT_ID, IDS.customer];
    await seedLifecycleBooking(db);
    for (const other of others) {
      await db.query(
        `INSERT INTO public.student_parent_links (student_id, requested_parent_phone, parent_email, status)
         VALUES ($1, $2, 'x@example.com', 'revoked')`,
        [other, target],
      );
    }
    const prober = "00000000-0000-0000-0000-00000000c112";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${prober}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${prober}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '13 years')::date WHERE id = '${prober}';
    `);
    const probe = await tryAsUser(
      db,
      prober,
      `SELECT public.register_parent_guardian_contact($1, $2)`,
      ["01055550000", "probe@example.com"],
    );
    expect(probe.error).toMatch(/parent_link_rate_limited/);
  });

  it("a failed email send is released and can be retried", async () => {
    const mailer = "00000000-0000-0000-0000-00000000c113";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${mailer}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${mailer}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '16 years')::date WHERE id = '${mailer}';
    `);
    const reg = await tryAsUser(
      db,
      mailer,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01077770000", "mail.parent@example.com"],
    );
    const linkId = (reg.rows?.[0]?.payload as { link_id: string }).link_id;
    const claim = await tryAsUser(
      db,
      mailer,
      `SELECT public.claim_parent_guardian_email_send($1::uuid) AS c`,
      [linkId],
    );
    const c = claim.rows?.[0]?.c as { deduplicated: boolean; send_id: string };
    expect(c.deduplicated).toBe(false);
    expect(c.send_id).toBeTruthy();
    // #597: the student never gets the parent's «ده مش ابني» token.
    expect(c).not.toHaveProperty("flag_token");
    const dedup = await tryAsUser(
      db,
      mailer,
      `SELECT public.claim_parent_guardian_email_send($1::uuid) AS c`,
      [linkId],
    );
    expect(dedup.rows?.[0]?.c).not.toHaveProperty("flag_token");

    // Students cannot release their own sends (that would bypass the limits).
    const selfRelease = await tryAsUser(
      db,
      mailer,
      `SELECT public.release_parent_guardian_email_claim($1::uuid)`,
      [c.send_id],
    );
    expect(selfRelease.error).toMatch(/permission denied/i);

    // The server releases it (service role) when the provider refused the email.
    await db.query(`SELECT public.release_parent_guardian_email_claim($1::uuid)`, [c.send_id]);
    const retry = await tryAsUser(
      db,
      mailer,
      `SELECT public.claim_parent_guardian_email_send($1::uuid) AS c`,
      [linkId],
    );
    expect((retry.rows?.[0]?.c as { deduplicated: boolean }).deduplicated).toBe(false);
  });

  it("parent sees the student's online lessons only after «تمام», with limited fields", async () => {
    const learner = IDS.customer;
    const { bookingId } = await seedLifecycleBooking(db);
    await db.query(
      `UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '15 years')::date WHERE id = $1`,
      [learner],
    );
    // Fixture only: turn the seeded booking into an online lesson (the mode is locked by a trigger).
    await db.exec("SET session_replication_role = replica");
    await db.query(`UPDATE public.bookings SET service_mode = 'online' WHERE id = $1`, [bookingId]);
    await db.exec("SET session_replication_role = DEFAULT");
    const reg = await tryAsUser(
      db,
      learner,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "lessons.parent@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const linkId = (reg.rows?.[0]?.payload as { link_id: string }).link_id;

    const before = await tryAsUser(
      db,
      PARENT_ID,
      `SELECT count(*)::text AS n FROM public.parent_student_lessons($1::uuid)`,
      [learner],
    );
    expect(before.rows?.[0]?.n).toBe("0");

    const ack = await tryAsUser(
      db,
      PARENT_ID,
      `SELECT public.parent_acknowledge_student_link($1::uuid)`,
      [linkId],
    );
    expect(ack.error).toBeUndefined();

    const after = await tryAsUser(
      db,
      PARENT_ID,
      `SELECT * FROM public.parent_student_lessons($1::uuid)`,
      [learner],
    );
    expect(after.rows).toHaveLength(1);
    expect(Object.keys(after.rows![0]!).sort()).toEqual(
      [
        "booking_id",
        "end_at",
        "price_total",
        "start_at",
        "status",
        "subject_code",
        "tutor_name",
      ].sort(),
    );
  });

  it("#636: a student can't revoke a linked parent; the parent or an admin can", async () => {
    const remover = "00000000-0000-0000-0000-00000000c115";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${remover}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${remover}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '17 years')::date WHERE id = '${remover}';
    `);
    const reg = await tryAsUser(
      db,
      remover,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "remove.parent@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const linkId = (reg.rows?.[0]?.payload as { link_id: string }).link_id;
    const status = async () =>
      (
        await queryRows<{ status: string; revoked_by: string | null }>(
          db,
          `SELECT status, revoked_by FROM public.student_parent_links WHERE id = $1`,
          [linkId],
        )
      )[0];
    expect((await status())?.status).toBe("linked");
    // #654: the lock starts once the parent taps «تمام».
    const ack = await tryAsUser(db, PARENT_ID, `SELECT public.parent_acknowledge_student_link($1::uuid)`, [
      linkId,
    ]);
    expect(ack.error).toBeUndefined();

    // The student's revoke is refused and changes nothing; the parent isn't told anything.
    const byStudent = await tryAsUser(db, remover, `SELECT public.revoke_parent_link($1::uuid)`, [
      linkId,
    ]);
    expect(byStudent.error).toMatch(/parent_link_locked/);
    expect(await status()).toEqual({ status: "linked", revoked_by: null });
    const notice = await queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.notifications
       WHERE user_id = $1 AND type = 'student_parent_link_removed' AND payload->>'link_id' = $2`,
      [PARENT_ID, linkId],
    );
    expect(notice[0]?.n).toBe("0");

    // No other student path drops or replaces the linked parent either.
    const replace = await tryAsUser(
      db,
      remover,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01099990115", "other.parent@example.com"],
    );
    expect(replace.error).toMatch(/parent_link_locked/);
    const update = await tryAsUser(
      db,
      remover,
      `SELECT public.update_parent_guardian_contact($1, $2) AS payload`,
      ["01022222222", "student.inbox115@example.com"],
    );
    expect(update.error).toMatch(/parent_link_locked/);
    const reRequest = await tryAsUser(
      db,
      remover,
      `SELECT public.claim_parent_guardian_email_send($1::uuid) AS c`,
      [linkId],
    );
    expect(JSON.stringify(reRequest.rows?.[0]?.c ?? reRequest.error ?? "")).not.toMatch(/flag_token/);
    expect(await status()).toEqual({ status: "linked", revoked_by: null });

    // An admin can remove it (with a reason).
    const byAdmin = await tryAsUser(
      db,
      ADMIN_ID,
      `SELECT public.admin_revoke_student_link($1::uuid, $2)`,
      [linkId, "Parent asked by phone"],
    );
    expect(byAdmin.error).toBeUndefined();
    expect(await status()).toEqual({ status: "revoked", revoked_by: "admin" });
  });

  it("#636: a student can still withdraw a request the parent hasn't answered on Famy", async () => {
    const withdrawer = "00000000-0000-0000-0000-00000000c116";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${withdrawer}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES ('${withdrawer}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '14 years')::date WHERE id = '${withdrawer}';
    `);
    const reg = await tryAsUser(
      db,
      withdrawer,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01077770116", "not.on.famy@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const linkId = (reg.rows?.[0]?.payload as { link_id: string }).link_id;
    const revoked = await tryAsUser(db, withdrawer, `SELECT public.revoke_parent_link($1::uuid)`, [
      linkId,
    ]);
    expect(revoked.error).toBeUndefined();
    const row = await queryRows<{ status: string; revoked_by: string | null }>(
      db,
      `SELECT status, revoked_by FROM public.student_parent_links WHERE id = $1`,
      [linkId],
    );
    expect(row[0]).toEqual({ status: "revoked", revoked_by: "student" });
  });
  it("#654: before the parent acknowledges, the student can fix a mistyped number", async () => {
    const student = "00000000-0000-0000-0000-00000000c117";
    const wrongAdult = "00000000-0000-0000-0000-00000000c118";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${student}'), ('${wrongAdult}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES
        ('${student}', 'customer'), ('${wrongAdult}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '15 years')::date WHERE id = '${student}';
      UPDATE public.profiles SET
        phone = '201044440118', phone_verified = true,
        date_of_birth = (CURRENT_DATE - interval '35 years')::date
      WHERE id = '${wrongAdult}';
    `);
    const linkStatus = async () =>
      (await tryAsUser(db, student, `SELECT public.student_parent_link_status() AS s`)).rows?.[0]?.s as {
        link_id: string;
        status: string;
        parent_id: string | null;
      };
    const removedNotices = async () =>
      Number(
        (
          await queryRows<{ n: string }>(
            db,
            `SELECT count(*)::text AS n FROM public.notifications
              WHERE user_id = $1 AND type = 'student_parent_link_removed'`,
            [wrongAdult],
          )
        )[0]?.n,
      );

    // The typo happens to be another adult's Famy number: linked, not acknowledged.
    const typo = await tryAsUser(
      db,
      student,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01044440118", "my.parent@example.com"],
    );
    expect(typo.error).toBeUndefined();
    const typoId = (typo.rows?.[0]?.payload as { link_id: string }).link_id;
    const typoRow = await queryRows<{ status: string; decided_at: string | null }>(
      db,
      `SELECT status, decided_at::text FROM public.student_parent_links WHERE id = $1`,
      [typoId],
    );
    expect(typoRow[0]).toEqual({ status: "linked", decided_at: null });
    // The student sees the same «اتبعت» as for a number that isn't on Famy.
    expect(await linkStatus()).toMatchObject({ link_id: typoId, status: "notified", parent_id: null });

    // Changing the number works, exactly as for a 'notified' request.
    const fixed = await tryAsUser(
      db,
      student,
      `SELECT public.update_parent_guardian_contact($1, $2) AS payload`,
      ["01077770117", "my.parent@example.com"],
    );
    expect(fixed.error).toBeUndefined();
    const fixedId = (fixed.rows?.[0]?.payload as { link_id: string }).link_id;
    const old = await queryRows<{ status: string; revoked_by: string | null }>(
      db,
      `SELECT status, revoked_by FROM public.student_parent_links WHERE id = $1`,
      [typoId],
    );
    expect(old[0]).toEqual({ status: "revoked", revoked_by: "student" });
    expect(await linkStatus()).toMatchObject({ link_id: fixedId, status: "notified" });
    // The person behind the mistyped number is told they were removed.
    expect(await removedNotices()).toBe(1);

    // Same for removing it: an unacknowledged link can be withdrawn.
    const again = await tryAsUser(
      db,
      student,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01044440118", "my.parent@example.com"],
    );
    expect(again.error).toBeUndefined();
    const againId = (again.rows?.[0]?.payload as { link_id: string }).link_id;
    const withdrawn = await tryAsUser(db, student, `SELECT public.revoke_parent_link($1::uuid)`, [againId]);
    expect(withdrawn.error).toBeUndefined();
    const againRow = await queryRows<{ status: string; revoked_by: string | null }>(
      db,
      `SELECT status, revoked_by FROM public.student_parent_links WHERE id = $1`,
      [againId],
    );
    expect(againRow[0]).toEqual({ status: "revoked", revoked_by: "student" });
    expect(await removedNotices()).toBe(2);
  });

  it("#654: once the parent acknowledges, the link is locked for the student", async () => {
    const student = "00000000-0000-0000-0000-00000000c119";
    const parent = "00000000-0000-0000-0000-00000000c11a";
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${student}'), ('${parent}') ON CONFLICT DO NOTHING;
      INSERT INTO public.user_roles (user_id, role) VALUES
        ('${student}', 'customer'), ('${parent}', 'customer') ON CONFLICT DO NOTHING;
      UPDATE public.profiles SET date_of_birth = (CURRENT_DATE - interval '13 years')::date WHERE id = '${student}';
      UPDATE public.profiles SET
        phone = '201044440119', phone_verified = true,
        date_of_birth = (CURRENT_DATE - interval '45 years')::date
      WHERE id = '${parent}';
    `);
    const reg = await tryAsUser(
      db,
      student,
      `SELECT public.register_parent_guardian_contact($1, $2) AS payload`,
      ["01044440119", "real.parent@example.com"],
    );
    expect(reg.error).toBeUndefined();
    const linkId = (reg.rows?.[0]?.payload as { link_id: string }).link_id;
    const ack = await tryAsUser(db, parent, `SELECT public.parent_acknowledge_student_link($1::uuid)`, [linkId]);
    expect(ack.error).toBeUndefined();
    // Now the student sees the parent, so the lock tells them nothing new.
    const seen = await tryAsUser(db, student, `SELECT public.student_parent_link_status() AS s`);
    expect(seen.rows?.[0]?.s).toMatchObject({ link_id: linkId, status: "linked", parent_id: parent });

    const change = await tryAsUser(
      db,
      student,
      `SELECT public.update_parent_guardian_contact($1, $2) AS payload`,
      ["01077770119", "someone.else@example.com"],
    );
    expect(change.error).toMatch(/parent_link_locked/);
    const remove = await tryAsUser(db, student, `SELECT public.revoke_parent_link($1::uuid)`, [linkId]);
    expect(remove.error).toMatch(/parent_link_locked/);
    const row = await queryRows<{ status: string; revoked_by: string | null }>(
      db,
      `SELECT status, revoked_by FROM public.student_parent_links WHERE id = $1`,
      [linkId],
    );
    expect(row[0]).toEqual({ status: "linked", revoked_by: null });
  });
});
