import type { PDFPageProxy } from "pdfjs-dist";
import type { T } from "./i18n";

/** Phones refuse canvases much bigger than this. */
const MAX_PIXELS = 16_000_000;
const MAX_PAGES = 50;
type Box = { x0: number; y0: number; x1: number; y1: number };

/** Opens a PDF in the browser and gives back each page as a JPEG, one at a time. */
export async function readPdf(bytes: ArrayBuffer, name: string, t: T) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const { OPS, Util } = pdfjs;
  // pdf.js takes over the buffer it is given, so it gets a copy.
  const task = pdfjs.getDocument({ data: bytes.slice(0), wasmUrl: "/pdfjs/" });
  const pdf = await task.promise.catch((e: Error) => {
    throw new Error(e.name === "PasswordException" ? t("{file} is locked with a password. Save a copy without one and try again.", { file: name }) : t("{file} couldn’t be opened as a PDF.", { file: name }));
  });
  if (pdf.numPages > MAX_PAGES) {
    await task.destroy();
    throw new Error(t("{file} has {n} pages. The limit is {max}, so split it first.", { file: name, n: pdf.numPages, max: MAX_PAGES }));
  }

  /** Where the images sit, and whether the page holds anything else worth keeping. */
  async function look(page: PDFPageProxy) {
    const { fnArray, argsArray } = await page.getOperatorList();
    const stack: number[][] = [];
    const images: { box: Box; perPoint: number }[] = [];
    let ctm = [1, 0, 0, 1, 0, 0], text = false;
    fnArray.forEach((fn, i) => {
      const args = argsArray[i];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
      else if (fn === OPS.transform) ctm = Util.transform(ctm, args);
      else if (fn === OPS.showText || fn === OPS.paintFormXObjectBegin) text = true;
      else if (fn === OPS.paintImageXObject) {
        const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]], ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
        images.push({ box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, perPoint: Number(args[1]) / Math.max(1, Math.hypot(ctm[0], ctm[1])) });
      }
    });
    return { images, text };
  }

  async function picture(n: number): Promise<Blob> {
    const page = await pdf.getPage(n);
    const { images, text } = await look(page);
    const base = page.getViewport({ scale: 1 });
    // A page that is only a scan is cut to the scan, so the blank paper around it goes.
    const only = images.length === 1 && !text ? images[0].box : null;
    const [ax, ay, bx, by] = only ? [...base.convertToViewportPoint(only.x0, only.y0), ...base.convertToViewportPoint(only.x1, only.y1)] : [0, 0, base.width, base.height];
    const left = Math.max(0, Math.min(ax, bx)), top = Math.max(0, Math.min(ay, by));
    const width = Math.min(base.width, Math.max(ax, bx)) - left, height = Math.min(base.height, Math.max(ay, by)) - top;
    // Match the scan's own detail where the phone can manage it, and never go below about 200 dots an inch.
    const scale = Math.min(Math.max(2.8, ...images.map((i) => i.perPoint)), Math.sqrt(MAX_PIXELS / (width * height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(width * scale);
    canvas.height = Math.floor(height * scale);
    try {
      await page.render({ canvas, viewport: page.getViewport({ scale, offsetX: -left * scale, offsetY: -top * scale }), background: "#fff" }).promise;
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
      if (!blob) throw new Error(t("Page {n} of {file} couldn’t be turned into a picture.", { n, file: name }));
      return blob;
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  }
  return { pages: pdf.numPages, picture, close: () => task.destroy() };
}
