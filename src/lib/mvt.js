/**
 * Just enough of a reader for Mapbox vector tiles: protocol buffers holding
 * layers of features, whose shapes are drawn by a pen that only moves relatively.
 */
const text = new TextDecoder();

function* fields(bytes) {
  let i = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    for (;;) {
      const c = bytes[i++];
      value += (c & 127) * scale;
      if (c < 128) return value;
      scale *= 128;
    }
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (i < bytes.length) {
    const key = varint();
    const field = Math.floor(key / 8);
    switch (key & 7) {
      case 0: yield [field, varint()]; break;
      case 1: yield [field, view.getFloat64(i, true)]; i += 8; break;
      case 2: { const n = varint(); yield [field, bytes.subarray(i, i + n)]; i += n; break; }
      case 5: yield [field, view.getFloat32(i, true)]; i += 4; break;
      default: throw new Error('not a vector tile');
    }
  }
}

function varints(bytes) {
  const out = [];
  let value = 0;
  let scale = 1;
  for (const c of bytes) {
    value += (c & 127) * scale;
    if (c < 128) { out.push(value); value = 0; scale = 1; } else scale *= 128;
  }
  return out;
}

/** Lines or rings, each a flat list x, y, x, y ... in the tile's own units */
function paths(commands) {
  const all = [];
  let path = null;
  let x = 0;
  let y = 0;
  const signed = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
  for (let i = 0; i < commands.length;) {
    const command = commands[i] & 7;
    const count = commands[i++] >> 3;
    if (command === 7) continue; // close: rings are understood to be
    for (let n = 0; n < count; n++) {
      x += signed(commands[i++]);
      y += signed(commands[i++]);
      if (command === 1) { path = []; all.push(path); }
      path.push(x, y);
    }
  }
  return all;
}

/** The features of one layer: { id, tags, kind (1 points, 2 lines, 3 areas), paths } */
export function readLayer(tile, wanted) {
  for (const [field, layer] of fields(tile)) {
    if (field !== 3) continue;
    const keys = [];
    const values = [];
    const features = [];
    let name = '';
    let extent = 4096;
    for (const [f, v] of fields(layer)) {
      if (f === 1) name = text.decode(v);
      else if (f === 2) features.push(v);
      else if (f === 3) keys.push(text.decode(v));
      else if (f === 4) for (const [kind, value] of fields(v)) values.push(kind === 1 ? text.decode(value) : value);
      else if (f === 5) extent = v;
    }
    if (name !== wanted) continue;
    return {
      extent,
      features: features.map((bytes) => {
        const feature = { id: 0, kind: 0, tags: {}, paths: [] };
        for (const [f, v] of fields(bytes)) {
          if (f === 1) feature.id = v;
          else if (f === 2) {
            const pairs = varints(v);
            for (let i = 0; i < pairs.length; i += 2) feature.tags[keys[pairs[i]]] = values[pairs[i + 1]];
          } else if (f === 3) feature.kind = v;
          else if (f === 4) feature.paths = paths(varints(v));
        }
        return feature;
      }),
    };
  }
  return { extent: 4096, features: [] };
}

/** Fetch a tile. There is none where there is nothing: that's not an error. */
export async function loadVectors(url) {
  const response = await fetch(url);
  if (response.status === 404) return new Uint8Array(0);
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return new Uint8Array(await response.arrayBuffer());
}
