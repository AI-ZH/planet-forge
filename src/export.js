// Exports: a PNG straight from the framebuffer and a minimal, valid GLB
// written by hand (no three.js, no glTF library).

function pad4(n) {
  return (n + 3) & ~3;
}

export function exportGLB(planet, name = 'Planet') {
  const { positions, normals, colors, indices } = planet;

  const positionBytes = positions.byteLength;
  const normalBytes = normals.byteLength;
  const colorBytes = colors.byteLength;
  const indexBytes = indices.byteLength;

  let offset = 0;
  const positionOffset = offset; offset += positionBytes;
  const normalOffset = offset; offset += normalBytes;
  const colorOffset = offset; offset += colorBytes;
  const indexOffset = offset; offset += indexBytes;
  const binLength = pad4(offset);

  const bin = new ArrayBuffer(binLength);
  const u8 = new Uint8Array(bin);
  u8.set(new Uint8Array(positions.buffer, positions.byteOffset, positionBytes), positionOffset);
  u8.set(new Uint8Array(normals.buffer, normals.byteOffset, normalBytes), normalOffset);
  u8.set(new Uint8Array(colors.buffer, colors.byteOffset, colorBytes), colorOffset);
  u8.set(new Uint8Array(indices.buffer, indices.byteOffset, indexBytes), indexOffset);

  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }

  const json = {
    asset: { version: '2.0', generator: 'Planet Forge' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [
      {
        name,
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 },
            indices: 3,
            material: 0,
            mode: 4,
          },
        ],
      },
    ],
    materials: [
      {
        name: 'Surface',
        pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.0, roughnessFactor: 0.92 },
        doubleSided: false,
      },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: colors.length / 3, type: 'VEC3' },
      { bufferView: 3, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: positionOffset, byteLength: positionBytes, target: 34962 },
      { buffer: 0, byteOffset: normalOffset, byteLength: normalBytes, target: 34962 },
      { buffer: 0, byteOffset: colorOffset, byteLength: colorBytes, target: 34962 },
      { buffer: 0, byteOffset: indexOffset, byteLength: indexBytes, target: 34963 },
    ],
    buffers: [{ byteLength: binLength }],
  };

  const jsonText = JSON.stringify(json);
  const jsonBytes = new TextEncoder().encode(jsonText);
  const jsonPadded = pad4(jsonBytes.length);
  const total = 12 + 8 + jsonPadded + 8 + binLength;

  const glb = new ArrayBuffer(total);
  const view = new DataView(glb);
  const out = new Uint8Array(glb);

  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);

  view.setUint32(12, jsonPadded, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.fill(0x20, 20, 20 + jsonPadded); // pad with spaces
  out.set(jsonBytes, 20);

  const binChunkStart = 20 + jsonPadded;
  view.setUint32(binChunkStart, binLength, true);
  view.setUint32(binChunkStart + 4, 0x004e4942, true); // "BIN"
  out.set(new Uint8Array(bin), binChunkStart + 8);

  return new Blob([glb], { type: 'model/gltf-binary' });
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadDataURL(filename, dataURL) {
  const a = document.createElement('a');
  a.href = dataURL;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
