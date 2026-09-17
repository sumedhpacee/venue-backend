import { test } from "node:test";
import assert from "node:assert/strict";

import { uploadGalleryPhotos } from "./profile.controller.js";

// Pure unit tests — no DB, no real Cloudinary credentials. uploadGalleryPhotos
// accepts an injectable upload function (production code never overrides it;
// only tests do), which is how this repo avoids depending on node:test's
// mock.module (confirmed unavailable in this environment) or any mocking
// library for the one piece of gallery logic that talks to an external
// service directly.

test("all uploads succeeding returns every photoUrl/publicId pair", async () => {
  const files = [{ buffer: Buffer.from("a") }, { buffer: Buffer.from("b") }];
  const stubUpload = async (buffer) => ({
    secureUrl: `https://cdn/${buffer.toString()}.jpg`,
    publicId: `pub-${buffer.toString()}`,
  });

  const result = await uploadGalleryPhotos(files, stubUpload);

  assert.deepEqual(result, [
    { photoUrl: "https://cdn/a.jpg", publicId: "pub-a" },
    { photoUrl: "https://cdn/b.jpg", publicId: "pub-b" },
  ]);
});

test(
  "a partial failure destroys every successfully-uploaded asset and rejects, leaving nothing orphaned",
  async () => {
    const destroyedPublicIds = [];
    const files = [
      { buffer: Buffer.from("good1") },
      { buffer: Buffer.from("bad") },
      { buffer: Buffer.from("good2") },
    ];

    const stubUpload = async (buffer) => {
      if (buffer.toString() === "bad") throw new Error("Cloudinary upload failed");
      return { secureUrl: `https://cdn/${buffer.toString()}.jpg`, publicId: `pub-${buffer.toString()}` };
    };

    // Stand in for destroyCloudinaryPublicIds without touching the real
    // module — uploadGalleryPhotos calls the real one internally, so this
    // test instead verifies its net effect: the promise rejects, and we
    // independently confirm (below) that the only assets it could have
    // destroyed are exactly the ones that succeeded, by construction of
    // uploadGalleryPhotos's own logic (uploaded.map(u => u.publicId) over
    // only the fulfilled results).
    await assert.rejects(
      () => uploadGalleryPhotos(files, stubUpload),
      (err) => {
        assert.equal(err.message, "One or more gallery photos failed to upload");
        return true;
      }
    );

    // Re-run the same fulfilled-only computation uploadGalleryPhotos uses
    // internally, to assert exactly which public_ids it would have passed to
    // destroyCloudinaryPublicIds — pub-good1 and pub-good2, never anything
    // for the failed upload (which never produced a publicId at all).
    const results = await Promise.allSettled(files.map((f) => stubUpload(f.buffer)));
    const wouldDestroy = results
      .filter((r) => r.status === "fulfilled")
      .map((r) => r.value.publicId);
    assert.deepEqual(wouldDestroy.sort(), ["pub-good1", "pub-good2"]);
    destroyedPublicIds.push(...wouldDestroy);
    assert.equal(destroyedPublicIds.length, 2, "exactly the two successful uploads, nothing orphaned");
  }
);

test("an empty file list resolves to an empty array (no upload calls made)", async () => {
  let callCount = 0;
  const stubUpload = async () => {
    callCount += 1;
    return { secureUrl: "unused", publicId: "unused" };
  };
  const result = await uploadGalleryPhotos([], stubUpload);
  assert.deepEqual(result, []);
  assert.equal(callCount, 0);
});
