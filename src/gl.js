// Minimal WebGL2 helpers: programs with cached uniform/attribute lookups and
// VAO-backed meshes. No frameworks, no build step.

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  gl.getExtension('EXT_color_buffer_float');
  return gl;
}

function compile(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Shader compile error: ' + log);
  }
  return sh;
}

export class Program {
  constructor(gl, vsSource, fsSource) {
    this.gl = gl;
    const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = p;
    this.uniforms = new Map();
    this.attribs = new Map();
  }

  use() {
    this.gl.useProgram(this.program);
    return this;
  }

  u(name) {
    if (!this.uniforms.has(name)) {
      this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.uniforms.get(name);
  }

  a(name) {
    if (!this.attribs.has(name)) {
      this.attribs.set(name, this.gl.getAttribLocation(this.program, name));
    }
    return this.attribs.get(name);
  }
}

export class Mesh {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {{positions:Float32Array, indices:Uint32Array, attribs:Object<string,{data:Float32Array,size:number}>}} spec
   */
  constructor(gl, spec) {
    this.gl = gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, spec.positions, gl.STATIC_DRAW);

    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, spec.indices, gl.STATIC_DRAW);

    this.vao = vao;
    this.positionBuffer = positionBuffer;
    this.indexBuffer = indexBuffer;
    this.buffers = [];
    this.extras = spec.attribs || {};
    this.count = spec.indices.length;
    this.attributes = new Map();
    this.attributes.set('aPos', { buffer: positionBuffer, size: 3 });
  }

  // Attributes are bound lazily: the same mesh is used by several programs, so
  // we bind the buffer to whatever location the current program reports.
  bind(program) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    const posLoc = program.a('aPos');
    if (posLoc >= 0) {
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
    }
    for (const [name, spec] of Object.entries(this.extras)) {
      const loc = program.a(name);
      if (loc < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, spec.buffer);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, spec.size, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
  }

  draw(program) {
    const gl = this.gl;
    this.bind(program);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.positionBuffer);
    gl.deleteBuffer(this.indexBuffer);
    for (const spec of Object.values(this.extras)) gl.deleteBuffer(spec.buffer);
  }
}

export function floatBuffer(gl, data) {
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return b;
}
