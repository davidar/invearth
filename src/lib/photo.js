/** Pictures from the network, decoded aside from everything else. Errors carry the HTTP status. */
export async function loadBitmap(url, options = {}) {
  const response = await fetch(url);
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...options });
}

let ctx = null;
/** Its plain pixels: a bitmap takes the page several times as long to bring to the graphics card */
export function unpack(bitmap) {
  const { width, height } = bitmap;
  if (ctx?.canvas.width !== width) ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}
