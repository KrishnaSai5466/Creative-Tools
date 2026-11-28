import { initializeCanvas, type PixelData } from "ag-psd";

let psdsInitialized = false;
export function initAgPsdWorker(): void {
  if (psdsInitialized) return;
  psdsInitialized = true;
  initializeCanvas(
    (width, height) => new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement,
    undefined,
    (width, height) => new ImageData(width, height)
  );
}

/**
 * Convert ag-psd PixelData (8-bit, 16-bit, or float32 RGBA) into a standard DOM ImageData.
 */
export function pixelDataToImageData(img: PixelData): ImageData {
  const clamped = new Uint8ClampedArray(img.width * img.height * 4);
  if (img.data instanceof Uint8ClampedArray || img.data instanceof Uint8Array) {
    clamped.set(img.data);
  } else if (img.data instanceof Uint16Array) {
    for (let i = 0; i < img.data.length; i++) {
      clamped[i] = img.data[i] >> 8;
    }
  } else {
    for (let i = 0; i < img.data.length; i++) {
      clamped[i] = Math.max(0, Math.min(255, Math.round(img.data[i] * 255)));
    }
  }
  return new ImageData(clamped, img.width, img.height);
}
