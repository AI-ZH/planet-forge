// Icosphere: an icosahedron subdivided on the unit sphere.
// Shared vertices are deduplicated with a midpoint cache, so level 6 gives
// 40 962 vertices instead of the 245 760 a naive subdivision would produce.

const T = (1 + Math.sqrt(5)) / 2;

const BASE_VERTS = [
  [-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0],
  [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T],
  [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1],
];

const BASE_FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

export function icosphere(level = 6) {
  const verts = [];
  for (const v of BASE_VERTS) {
    const l = Math.hypot(v[0], v[1], v[2]);
    verts.push([v[0] / l, v[1] / l, v[2] / l]);
  }
  let faces = BASE_FACES.map((f) => f.slice());

  for (let s = 0; s < level; s++) {
    const cache = new Map();
    const next = [];
    const midpoint = (a, b) => {
      const key = a < b ? a * 100000 + b : b * 100000 + a;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const va = verts[a];
      const vb = verts[b];
      let mx = va[0] + vb[0], my = va[1] + vb[1], mz = va[2] + vb[2];
      const l = Math.hypot(mx, my, mz);
      mx /= l; my /= l; mz /= l;
      verts.push([mx, my, mz]);
      const idx = verts.length - 1;
      cache.set(key, idx);
      return idx;
    };
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }

  const positions = new Float32Array(verts.length * 3);
  for (let i = 0; i < verts.length; i++) {
    positions[i * 3] = verts[i][0];
    positions[i * 3 + 1] = verts[i][1];
    positions[i * 3 + 2] = verts[i][2];
  }
  const indices = new Uint32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i++) {
    indices[i * 3] = faces[i][0];
    indices[i * 3 + 1] = faces[i][1];
    indices[i * 3 + 2] = faces[i][2];
  }
  return { positions, indices, vertexCount: verts.length, faceCount: faces.length };
}

// Lat/long sphere for the ocean / cloud shells (cheap, and UV-free shading
// only needs positions and normals).
export function uvSphere(segments = 96, rings = 64, radius = 1) {
  const positions = new Float32Array((segments + 1) * (rings + 1) * 3);
  let p = 0;
  for (let y = 0; y <= rings; y++) {
    const v = y / rings;
    const phi = v * Math.PI;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const theta = u * Math.PI * 2;
      positions[p++] = radius * Math.sin(phi) * Math.cos(theta);
      positions[p++] = radius * Math.cos(phi);
      positions[p++] = radius * Math.sin(phi) * Math.sin(theta);
    }
  }
  const indices = new Uint32Array(segments * rings * 6);
  let k = 0;
  for (let y = 0; y < rings; y++) {
    for (let x = 0; x < segments; x++) {
      const a = y * (segments + 1) + x;
      const b = a + segments + 1;
      indices[k++] = a; indices[k++] = b; indices[k++] = a + 1;
      indices[k++] = b; indices[k++] = b + 1; indices[k++] = a + 1;
    }
  }
  return { positions, indices };
}
