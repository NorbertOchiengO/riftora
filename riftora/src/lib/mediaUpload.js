import { supabase, SUPABASE_URL } from "./supabase.js";

export const MEDIA_BUCKET = "experience-media";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_EDGE = 1800;

export const publicUrl = (path) => `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${path}`;

/** Plain-language reason a file can't be used, or null. */
export function checkFile(file) {
  if (!file) return "Choose an image first.";
  if (!ALLOWED_TYPES.includes(file.type)) return "Use a JPG, PNG or WebP image.";
  if (file.size > 25 * 1024 * 1024) return "That file is too large. Pick one under 25 MB.";
  return null;
}

/** Downscale (long edge 1800px) and re-encode as WebP so uploads stay small. */
export async function optimiseImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((res) => canvas.toBlob(res, "image/webp", 0.85));
    if (blob && blob.size < file.size) return { blob, type: "image/webp", width: w, height: h };
    return { blob: file, type: file.type, width: w, height: h };
  } catch {
    return { blob: file, type: file.type, width: null, height: null };
  }
}

const ext = (t) => (t === "image/png" ? "png" : t === "image/jpeg" ? "jpg" : "webp");

/**
 * Upload to Supabase Storage. Progress is reported coarsely (the JS client has
 * no byte-level progress): 10% prepared, 30% uploading, 100% done.
 */
async function uploadTo(folder, entityId, file, onProgress) {
  const bad = checkFile(file);
  if (bad) return { error: bad };
  onProgress(10);
  const { blob, type } = await optimiseImage(file);
  if (blob.size > MAX_UPLOAD_BYTES) return { error: "That image is still over 5 MB after optimising. Try a smaller one." };
  const rand = crypto.randomUUID().slice(0, 8);
  const path = `${folder}/${entityId}/${Date.now()}-${rand}.${ext(type)}`;
  onProgress(30);
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, blob, { contentType: type, cacheControl: "31536000", upsert: false });
  if (error) return { error: "The upload failed. Check your permission and connection, then try again." };
  onProgress(100);
  return { path, url: publicUrl(path) };
}

export const uploadExperienceImage = (experienceId, file, onProgress = () => {}) => uploadTo("experiences", experienceId, file, onProgress);
export const uploadProductImage = (productId, file, onProgress = () => {}) => uploadTo("products", productId, file, onProgress);

export async function removeMedia(path) {
  if (!path?.startsWith("experiences/") && !path?.startsWith("products/")) return { error: null };
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  return { error: error ? "The file couldn't be removed from storage." : null };
}

/** Storage path for a public URL of ours, or null for external URLs. */
export function pathFromUrl(url) {
  const marker = `/storage/v1/object/public/${MEDIA_BUCKET}/`;
  const i = typeof url === "string" ? url.indexOf(marker) : -1;
  return i === -1 ? null : url.slice(i + marker.length);
}
