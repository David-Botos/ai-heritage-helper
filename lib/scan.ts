/** Small copies live in the "derivatives" bucket, at a path worked out from the original's. */
export const thumbPath = (objectPath: string) => `thumbs/${objectPath.replace(/\.\w+$/, "")}.jpg`;

/** A copy light enough to show on a person's page over a phone connection. */
export async function makeThumb(picture: ImageBitmap): Promise<Blob | null> {
  const scale = Math.min(1, 900 / picture.width, 1200 / picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const ink = canvas.getContext("2d");
  if (!ink) return null;
  ink.fillStyle = "#fff";
  ink.fillRect(0, 0, canvas.width, canvas.height);
  ink.imageSmoothingQuality = "high";
  ink.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.8));
}
