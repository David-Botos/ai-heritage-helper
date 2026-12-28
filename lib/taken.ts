/** The day a camera wrote into a JPEG, as 2025-06-14. For a photo of an old print it’s only the day of the copy, so someone has to say it’s right. */
export async function takenOn(file: Blob): Promise<string | null> {
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    for (let at = 2; v.getUint8(at) === 0xff && v.getUint8(at + 1) !== 0xda; at += 2 + v.getUint16(at + 2)) {
      if (v.getUint8(at + 1) !== 0xe1 || v.getUint32(at + 4) !== 0x45786966) continue; // “Exif”
      const tiff = at + 10, little = v.getUint16(tiff) === 0x4949, short = (o: number) => v.getUint16(tiff + o, little), long = (o: number) => v.getUint32(tiff + o, little);
      const entry = (ifd: number, tag: number) => { for (let i = 0, n = short(ifd); i < n; i++) if (short(ifd + 2 + i * 12) === tag) return long(ifd + 2 + i * 12 + 8); return null; };
      const exif = entry(long(4), 0x8769), when = exif === null ? null : entry(exif, 0x9003);
      if (when === null) return null;
      const [, y, m, d] = String.fromCharCode(...Array.from({ length: 10 }, (_, i) => v.getUint8(tiff + when + i))).match(/^(\d{4}):(\d{2}):(\d{2})$/) ?? [];
      return y && dayOf(`${y}-${m}-${d}`) ? `${y}-${m}-${d}` : null;
    }
  } catch {} // Cut short or damaged: the same as no date.
  return null;
}
/** Its parts, if it’s a real day that has been. */
export function dayOf(text: string | null | undefined) {
  const m = text?.match(/^(\d{4})-(\d{2})-(\d{2})$/), day = m && new Date(`${text}T00:00:00Z`);
  return m && day && !Number.isNaN(+day) && day.toISOString().startsWith(text!) && +m[1] > 1980 && +day < Date.now() + 864e5 ? { year: +m[1], month: +m[2], day: +m[3] } : null;
}
