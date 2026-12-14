// Tiny matrix / vector helpers. Matrices are column-major Float32Array(16),
// which is what WebGL expects.

export const V3 = {
  sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; },
  add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
  scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; },
  dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },
  cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  },
  length(a) { return Math.hypot(a[0], a[1], a[2]); },
  normalize(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};

export function mat4() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function perspective(fovyRad, aspect, near, far) {
  const f = 1 / Math.tan(fovyRad / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

export function lookAt(eye, center, up) {
  const z = V3.normalize(V3.sub(eye, center));
  const x = V3.normalize(V3.cross(up, z));
  const y = V3.cross(z, x);
  const m = new Float32Array(16);
  m[0] = x[0]; m[1] = y[0]; m[2] = z[0]; m[3] = 0;
  m[4] = x[1]; m[5] = y[1]; m[6] = z[1]; m[7] = 0;
  m[8] = x[2]; m[9] = y[2]; m[10] = z[2]; m[11] = 0;
  m[12] = -V3.dot(x, eye);
  m[13] = -V3.dot(y, eye);
  m[14] = -V3.dot(z, eye);
  m[15] = 1;
  return m;
}

export function multiply(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export function rotationY(angle) {
  const m = mat4();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  m[0] = c; m[2] = -s;
  m[8] = s; m[10] = c;
  return m;
}

export function rotationZ(angle) {
  const m = mat4();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  m[0] = c; m[1] = s;
  m[4] = -s; m[5] = c;
  return m;
}

export function rotationX(angle) {
  const m = mat4();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  m[5] = c; m[6] = s;
  m[9] = -s; m[10] = c;
  return m;
}

// 3x3 normal matrix (inverse transpose of the upper-left 3x3 of a rotation+scale).
export function normalMatrix(m) {
  const a = m[0], b = m[1], c = m[2];
  const d = m[4], e = m[5], f = m[6];
  const g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  let det = a * A + b * B + c * C;
  det = det === 0 ? 1 : 1 / det;
  const o = new Float32Array(9);
  o[0] = A * det; o[1] = (c * h - b * i) * det; o[2] = (b * f - c * e) * det;
  o[3] = B * det; o[4] = (a * i - c * g) * det; o[5] = (c * d - a * f) * det;
  o[6] = C * det; o[7] = (b * g - a * h) * det; o[8] = (a * e - b * d) * det;
  return o;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};
