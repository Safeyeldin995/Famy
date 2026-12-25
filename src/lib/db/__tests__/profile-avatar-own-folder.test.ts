import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createProviderLifecycleDb,
  queryRows,
  tryAsUser,
} from "./provider-lifecycle.harness";
import { grantAdminOnlyRole } from "./migration-replay.harness";

const USER = "00000000-0000-0000-0000-0000000e0001";
const OTHER = "00000000-0000-0000-0000-0000000e0002";
const ADMIN = "00000000-0000-0000-0000-0000000e0003";
const OAUTH = "00000000-0000-0000-0000-0000000e0004";
const PHOTO_URL = "https://lh3.googleusercontent.com/a/photo";

let db: PGlite;

const save = (value: string | null, id: string = USER, as: string = USER) =>
  tryAsUser(
    db,
    as,
    "UPDATE public.profiles SET avatar_url = $1 WHERE id = $2 RETURNING avatar_url",
    [value, id],
  );

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  await db.exec("BEGIN");
  await db.exec(`INSERT INTO auth.users (id) VALUES ('${USER}'), ('${OTHER}'), ('${ADMIN}')`);
  await grantAdminOnlyRole(db, ADMIN);
}, 180_000);

beforeEach(async () => {
  await db.exec("SAVEPOINT one_case");
});
afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT one_case; RELEASE SAVEPOINT one_case");
});
afterAll(async () => {
  await db?.exec("ROLLBACK");
  await db?.close();
});

describe("profiles.avatar_url", () => {
  it.each([`${USER}/avatar-1.jpg`, `${USER}/avatar-0b6c.png`, null])("saves %s", async (value) => {
    expect(await save(value)).toEqual({ ok: true, rows: [{ avatar_url: value }] });
  });

  it.each([
    `${OTHER}/avatar-1.jpg`,
    `${USER}`,
    `${USER}/`,
    `${USER}-x/avatar.jpg`,
    `${USER}/../${OTHER}/avatar-1.jpg`,
    `${USER}//avatar.jpg`,
    `${USER}/./avatar.jpg`,
    `/${USER}/avatar.jpg`,
    "avatar.jpg",
    "",
    PHOTO_URL,
  ])("refuses %s", async (value) => {
    expect((await save(value)).error).toMatch(/PROFILE_PHOTO_OUTSIDE_FOLDER/);
  });

  it("an admin change follows the folder of the profile, too", async () => {
    expect((await save(`${ADMIN}/avatar.jpg`, OTHER, ADMIN)).error).toMatch(
      /PROFILE_PHOTO_OUTSIDE_FOLDER/,
    );
    expect((await save(`${OTHER}/avatar.jpg`, OTHER, ADMIN)).ok).toBe(true);
  });

  it("applies when the person creates their own row", async () => {
    await db.exec(`DELETE FROM public.profiles WHERE id = '${USER}'`);
    const insert = (value: string) =>
      tryAsUser(db, USER, "INSERT INTO public.profiles (id, avatar_url) VALUES ($1, $2)", [
        USER,
        value,
      ]);
    expect((await insert(`${OTHER}/avatar.jpg`)).error).toMatch(/PROFILE_PHOTO_OUTSIDE_FOLDER/);
    expect(await insert(`${USER}/avatar.jpg`)).toMatchObject({ ok: true });
  });

  it("an existing value stays and does not stop other edits", async () => {
    await db.exec(`UPDATE public.profiles SET avatar_url = '${PHOTO_URL}' WHERE id = '${USER}'`);
    const r = await tryAsUser(
      db,
      USER,
      "UPDATE public.profiles SET full_name = 'New name', avatar_url = avatar_url WHERE id = $1 RETURNING full_name, avatar_url",
      [USER],
    );
    expect(r.rows).toEqual([{ full_name: "New name", avatar_url: PHOTO_URL }]);
    expect((await save(null)).ok).toBe(true);
  });

  it("the service role and social sign-up keep working", async () => {
    await asServiceRole(db, () =>
      db.query("UPDATE public.profiles SET avatar_url = $1 WHERE id = $2", [PHOTO_URL, USER]),
    );
    await db.query("INSERT INTO auth.users (id, raw_user_meta_data) VALUES ($1, $2)", [
      OAUTH,
      { name: "Person", picture: PHOTO_URL },
    ]);
    expect(
      await queryRows(db, "SELECT avatar_url FROM public.profiles WHERE id = ANY($1::uuid[])", [
        [USER, OAUTH],
      ]),
    ).toEqual([{ avatar_url: PHOTO_URL }, { avatar_url: PHOTO_URL }]);
  });
});
