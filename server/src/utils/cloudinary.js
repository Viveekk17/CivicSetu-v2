const cloudinary = require('cloudinary').v2;
const fs = require('fs').promises;

const isConfigured = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (isConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
} else {
  console.warn('⚠️  Cloudinary not configured — images will be served from server/uploads.');
}

/**
 * Upload one local file to Cloudinary, then delete the local copy.
 * Throws if Cloudinary is not configured or the upload fails, so the caller
 * can fall back to the local /uploads URL.
 */
const uploadToCloudinary = async (localFilePath, folder = 'ecotrace') => {
  if (!isConfigured) throw new Error('Cloudinary not configured');

  const result = await cloudinary.uploader.upload(localFilePath, {
    folder,
    resource_type: 'image',
    transformation: [{ quality: 'auto' }, { fetch_format: 'auto' }],
  });

  await fs.unlink(localFilePath).catch(() => {});
  return result.secure_url;
};

/** Upload several files in parallel. */
const uploadMultipleToCloudinary = (localFilePaths, folder = 'ecotrace') =>
  Promise.all(localFilePaths.map((p) => uploadToCloudinary(p, folder)));

module.exports = { uploadToCloudinary, uploadMultipleToCloudinary, cloudinary };
