/**
 * device.js — browser features used by the upload and report pages:
 * location (Geolocation API), camera (getUserMedia), and image helpers.
 */
import { $, icon, openModal, closeModal, refreshIcons, toast } from './ui.js';

/* ---------------- Location ---------------- */

/** Current position as { lat, lng, accuracy }. Rejects with a readable message. */
export function getLocation() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation is not supported by this browser'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => {
        const messages = { 1: 'Location permission denied', 2: 'Location information unavailable', 3: 'Location request timed out' };
        reject(new Error(messages[err.code] || 'Unable to get location'));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  });
}

/** Turn coordinates into "Road, Suburb, City, State" using OpenStreetMap Nominatim. */
export async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
    if (!res.ok) throw new Error('Geocoding failed');
    const data = await res.json();
    const a = data.address || {};
    const parts = [
      a.building || a.road || a.neighbourhood || a.residential || a.hamlet,
      a.suburb || a.village || a.town,
      a.city || a.city_district || a.district || a.county || a.state_district,
      a.state,
    ].filter(Boolean);
    return [...new Set(parts)].join(', ') || data.display_name;
  } catch {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

/* ---------------- Images ---------------- */

/** MD5 of a file (spark-md5 from CDN) — used to detect re-used photos. */
export function hashFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const spark = new window.SparkMD5.ArrayBuffer();
      spark.append(reader.result);
      resolve(spark.end());
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

/** Load a File/Blob into an <img>. */
function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(blob);
  });
}

/**
 * Shrink an image so its longest side is at most maxSize px and return
 * a JPEG data URL. Used for drafts, which live in localStorage (~5 MB limit).
 */
export async function shrinkToDataURL(file, maxSize = 1280, quality = 0.8) {
  const img = await loadImage(file);
  const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(img.src);
  return canvas.toDataURL('image/jpeg', quality);
}

/** data:image/jpeg;base64,... → File */
export async function dataURLToFile(dataUrl, name = 'photo.jpg') {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

/* ---------------- Camera ---------------- */

/**
 * Open a modal with the live camera. Resolves with { file, preview }
 * when the user captures, or null if they close the modal.
 */
export function capturePhoto(title = 'Take Photo') {
  return new Promise((resolve) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Camera not available on this device', 'error');
      resolve(null);
      return;
    }

    let stream = null;
    let done = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());

    const modal = openModal(`
      <h3 class="section-title mb-md">${title}</h3>
      <div class="camera-box">
        <video id="camera-video" autoplay playsinline muted></video>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn btn-primary" id="camera-capture" disabled>${icon('camera')} Capture Photo</button>
      </div>`, {
      size: 'lg',
      onClose: () => { stop(); if (!done) resolve(null); },
    });

    const video = $('#camera-video', modal);
    const captureBtn = $('#camera-capture', modal);
    refreshIcons();

    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s;
        video.srcObject = s;
        video.onloadedmetadata = () => { captureBtn.disabled = false; };
      })
      .catch(() => {
        toast('Unable to access camera. Please check permissions.', 'error');
        closeModal();
      });

    captureBtn.addEventListener('click', () => {
      // Draw the current video frame onto a canvas, then save it as a JPEG file
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      canvas.toBlob((blob) => {
        done = true;
        const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
        resolve({ file, preview: URL.createObjectURL(blob) });
        closeModal();
      }, 'image/jpeg', 0.9);
    });
  });
}
