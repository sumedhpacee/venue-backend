import { test, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getProfilePhotos,
  addProfilePhotos,
  deleteProfilePhoto,
  reorderProfilePhotos,
  getProfilePhotoUrl,
  updateProfilePhotoUrl,
  removeProfilePhotoUrl;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({
    getProfilePhotos,
    addProfilePhotos,
    deleteProfilePhoto,
    reorderProfilePhotos,
    getProfilePhotoUrl,
    updateProfilePhotoUrl,
    removeProfilePhotoUrl,
  } = await import("./profile.services.js"));
}

const testUserIds = [];
let userCounter = 0;

/** Creates a fresh test user and tracks it for cleanup. */
const makeUser = async () => {
  userCounter += 1;
  const hex = userCounter.toString(16).padStart(4, "0");
  const id = `ffff${hex}-ffff-${hex}-ffff-${hex}ffff${hex}`;
  testUserIds.push(id);
  await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-gallery-" + id}, 'Test User')`;
  return id;
};

after(async () => {
  if (!dbReachable || testUserIds.length === 0) return;
  await sql`DELETE FROM profile_photos WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${testUserIds}::uuid[])`;
});

test(
  "a user with no gallery photos gets an empty list",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const photos = await getProfilePhotos(userId);
    assert.deepEqual(photos, []);
  },
);

test(
  "adding one photo persists it at position 0",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/1.jpg", publicId: "pacee/gallery_photos/1" },
    ]);
    assert.equal(created.length, 1);
    assert.equal(created[0].position, 0);
    assert.equal(created[0].photoUrl, "https://cdn/1.jpg");
    assert.ok(created[0].id);
  },
);

test(
  "adding multiple photos in one call preserves submission order via deterministic positions",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/a.jpg", publicId: "pub-a" },
      { photoUrl: "https://cdn/b.jpg", publicId: "pub-b" },
      { photoUrl: "https://cdn/c.jpg", publicId: "pub-c" },
    ]);
    assert.deepEqual(
      created.map((p) => p.position),
      [0, 1, 2],
    );
    assert.deepEqual(
      created.map((p) => p.photoUrl),
      ["https://cdn/a.jpg", "https://cdn/b.jpg", "https://cdn/c.jpg"],
    );
  },
);

test(
  "a second addProfilePhotos call appends after the current maximum position (does not restart at 0)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/1.jpg", publicId: "pub-1" },
      { photoUrl: "https://cdn/2.jpg", publicId: "pub-2" },
    ]);
    const secondBatch = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/3.jpg", publicId: "pub-3" },
    ]);
    assert.equal(secondBatch[0].position, 2);
  },
);

test(
  "getProfilePhotos returns photos ordered by position ascending",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/x.jpg", publicId: "pub-x" },
      { photoUrl: "https://cdn/y.jpg", publicId: "pub-y" },
    ]);
    const photos = await getProfilePhotos(userId);
    assert.deepEqual(
      photos.map((p) => p.position),
      [0, 1],
    );
  },
);

test(
  "delete only works for the owner — another user's id doesn't match, ownership check fails safely",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const ownerId = await makeUser();
    const otherId = await makeUser();
    const [photo] = await addProfilePhotos(ownerId, [
      { photoUrl: "https://cdn/mine.jpg", publicId: "pub-mine" },
    ]);

    const resultForOther = await deleteProfilePhoto(otherId, photo.id);
    assert.equal(
      resultForOther,
      null,
      "a non-owner must not be able to delete another user's photo",
    );

    const stillThere = await getProfilePhotos(ownerId);
    assert.equal(stillThere.length, 1, "the photo must still exist");
  },
);

test(
  "delete removes the DB row and returns the stored public_id (for Cloudinary cleanup)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const [photo] = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/del.jpg", publicId: "pub-delete-me" },
    ]);

    const publicId = await deleteProfilePhoto(userId, photo.id);
    assert.equal(publicId, "pub-delete-me");

    const remaining = await getProfilePhotos(userId);
    assert.equal(remaining.length, 0);
  },
);

test(
  "reorder persists the new positions",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/1.jpg", publicId: "p1" },
      { photoUrl: "https://cdn/2.jpg", publicId: "p2" },
      { photoUrl: "https://cdn/3.jpg", publicId: "p3" },
    ]);
    const [id1, id2, id3] = created.map((p) => p.id);

    const reordered = await reorderProfilePhotos(userId, [id3, id1, id2]);
    assert.deepEqual(
      reordered.map((p) => p.id),
      [id3, id1, id2],
    );
    assert.deepEqual(
      reordered.map((p) => p.position),
      [0, 1, 2],
    );
  },
);

test(
  "reorder is idempotent — submitting the same order twice succeeds and yields the same result",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/1.jpg", publicId: "p1" },
      { photoUrl: "https://cdn/2.jpg", publicId: "p2" },
    ]);
    const order = [created[1].id, created[0].id];

    const first = await reorderProfilePhotos(userId, order);
    const second = await reorderProfilePhotos(userId, order);
    assert.deepEqual(
      first.map((p) => p.id),
      second.map((p) => p.id),
    );
  },
);

test(
  "reorder rejects a foreign photo id",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const otherId = await makeUser();
    const [mine] = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/mine.jpg", publicId: "pm" },
    ]);
    const [theirs] = await addProfilePhotos(otherId, [
      { photoUrl: "https://cdn/theirs.jpg", publicId: "pt" },
    ]);

    await assert.rejects(
      () => reorderProfilePhotos(userId, [mine.id, theirs.id]),
      (err) => {
        assert.equal(err.message, "FOREIGN_ID");
        return true;
      },
    );
  },
);

test(
  "reorder rejects an incomplete photo set",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/1.jpg", publicId: "p1" },
      { photoUrl: "https://cdn/2.jpg", publicId: "p2" },
    ]);

    await assert.rejects(
      () => reorderProfilePhotos(userId, [created[0].id]), // missing created[1]
      (err) => {
        assert.equal(err.message, "INCOMPLETE_SET");
        return true;
      },
    );
  },
);

test(
  "reorder rejects duplicate ids in the submitted order",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePhotos(userId, [
      { photoUrl: "https://cdn/1.jpg", publicId: "p1" },
      { photoUrl: "https://cdn/2.jpg", publicId: "p2" },
    ]);

    await assert.rejects(
      () => reorderProfilePhotos(userId, [created[0].id, created[0].id]),
      (err) => {
        assert.equal(err.message, "DUPLICATE_IDS");
        return true;
      },
    );
  },
);

test(
  "existing avatar functionality (profiles.photo_url) is unaffected by the gallery table/functions",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();

    assert.equal(await getProfilePhotoUrl(userId), null);

    await updateProfilePhotoUrl(userId, "https://cdn/avatar.jpg");
    assert.equal(await getProfilePhotoUrl(userId), "https://cdn/avatar.jpg");

    // Gallery activity on the same user must not touch the avatar column.
    await addProfilePhotos(userId, [{ photoUrl: "https://cdn/gallery1.jpg", publicId: "g1" }]);
    assert.equal(await getProfilePhotoUrl(userId), "https://cdn/avatar.jpg");

    const removed = await removeProfilePhotoUrl(userId);
    assert.equal(removed, "https://cdn/avatar.jpg");
    assert.equal(await getProfilePhotoUrl(userId), null);

    // And removing the avatar must not touch the gallery.
    const photos = await getProfilePhotos(userId);
    assert.equal(photos.length, 1);
  },
);
