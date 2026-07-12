import cloudinary from "../config/cloudinary.js";

/**
 * Upload an image buffer to Cloudinary; resolves the secure URL.
 * @param {Buffer} buffer
 * @param {string} folder - Cloudinary folder, e.g. "pacee/venues"
 * @returns {Promise<string>} secure_url
 */
export const uploadBufferToCloudinary = (buffer, folder) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "image" },
      (err, result) => (err ? reject(err) : resolve(result?.secure_url)),
    );
    stream.end(buffer);
  });

/**
 * Extract the Cloudinary public_id from a secure URL (everything after
 * /upload/v{version}/ up to the extension), or null if it doesn't match.
 */
export const cloudinaryPublicId = (url) => {
  const m = String(url).match(/\/upload\/v\d+\/(.+)\.[^.]+$/);
  return m ? m[1] : null;
};

/**
 * Best-effort deletion of Cloudinary assets by their secure URLs. Never throws —
 * used to clean up orphaned/removed uploads without failing the request.
 */
export const destroyCloudinaryUrls = async (urls) => {
  await Promise.all(
    (urls || []).map(async (url) => {
      const publicId = cloudinaryPublicId(url);
      if (!publicId) return;
      try {
        await cloudinary.uploader.destroy(publicId);
      } catch {
        // best-effort cleanup; ignore failures
      }
    }),
  );
};
