/* ------------------------------------------------------------------
   WebGL1 预览器 · 程序化人形、蒙皮、骨骼、权重热图、转台
------------------------------------------------------------------ */
import {
  perspective, lookAt, multiply, translation, normalize, sub, add, scale
} from './mat4.js';
import { poseSkeleton, skinMesh, boneWorldPositions } from './skinning.js';
import { idlePose, testPose } from './animation.js';

const MESH_VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUV;
attribute vec3 aColor;
attribute float aRough;
attribute float aMetal;
uniform mat4 uView;
uniform mat4 uProj;
varying vec3 vN;
varying vec3 vColor;
varying vec2 vUV;
varying vec3 vWorld;
varying float vRough;
varying float vMetal;
void main() {
  vWorld = aPos;
  vN = aNormal;
  vColor = aColor;
  vUV = aUV;
  vRough = aRough;
  vMetal = aMetal;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`;

const MESH_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uUseTex;
uniform float uClayMode;
uniform vec3 uClay;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform vec3 uRimColor;
uniform vec3 uAmbient;
uniform vec3 uEye;
uniform float uOpacity;
uniform float uRimStrength;
varying vec3 vN;
varying vec3 vColor;
varying vec2 vUV;
varying vec3 vWorld;
varying float vRough;
varying float vMetal;
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uEye - vWorld);
  vec3 base = mix(vColor, uClay, uClayMode);
  if (uUseTex > 0.5) {
    // 贴图只调制明度与细节，色相沿用顶点色，避免 UV 跨岛串色
    vec3 tex = texture2D(uTex, vUV).rgb;
    float lum = dot(tex, vec3(0.299, 0.587, 0.114));
    base = vColor * (0.58 + 0.92 * lum);
  }
  float key = max(dot(N, uKeyDir), 0.0);
  float fill = max(dot(N, uFillDir), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  vec3 col = base * (uAmbient + hemi * 0.16 + key * uKeyColor + fill * uFillColor);
  vec3 H = normalize(uKeyDir + V);
  float spec = pow(max(dot(N, H), 0.0), mix(52.0, 8.0, vRough));
  col += uKeyColor * spec * (0.06 + vMetal * 0.55) * (1.0 - vRough);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6);
  col += uRimColor * rim * uRimStrength;
  col = col / (col + vec3(0.86)) * 1.52;
  gl_FragColor = vec4(col, uOpacity);
}`;

const LINE_VS = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aAlpha;
uniform mat4 uView;
uniform mat4 uProj;
varying vec3 vC;
varying float vA;
void main() {
  vC = aColor;
  vA = aAlpha;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`;

const LINE_FS = `
precision mediump float;
varying vec3 vC;
varying float vA;
void main() { gl_FragColor = vec4(vC, vA); }`;

const POINT_VS = `
attribute vec3 aPos;
attribute vec3 aColor;
uniform mat4 uView;
uniform mat4 uProj;
uniform float uSize;
varying vec3 vC;
void main() {
  vC = aColor;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
  gl_PointSize = uSize;
}`;

const POINT_FS = `
precision mediump float;
varying vec3 vC;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  if (length(d) > 0.5) discard;
  gl_FragColor = vec4(vC, 0.95);
}`;

const SHADOW_VS = `
attribute vec2 aCorner;
uniform mat4 uView;
uniform mat4 uProj;
uniform vec3 uCenter;
uniform vec2 uRadii;
varying vec2 vC;
void main() {
  vC = aCorner;
  vec3 p = uCenter + vec3(aCorner.x * uRadii.x, 0.0, aCorner.y * uRadii.y);
  gl_Position = uProj * uView * vec4(p, 1.0);
}`;

const SHADOW_FS = `
precision mediump float;
varying vec2 vC;
uniform float uStrength;
void main() {
  float d = length(vC);
  float a = smoothstep(1.0, 0.05, d) * uStrength;
  gl_FragColor = vec4(0.06, 0.045, 0.03, a);
}`;

function compile(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('[viewer] shader', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function program(gl, vs, fs) {
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  if (!v || !f) return null;
  const p = gl.createProgram();
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.warn('[viewer] link', gl.getProgramInfoLog(p));
    return null;
  }
  return p;
}

const BONE_COLORS = [
  ['#c96a45'], ['#d8a05a'], ['#9fb07a'], ['#7fa3a8'], ['#9a8fbe'], ['#c98a86'], ['#8aa37d']
];

function boneColor(i) {
  const c = BONE_COLORS[i % BONE_COLORS.length][0];
  const n = parseInt(c.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', {
      alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: false
    }) || canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
    this.available = !!this.gl;
    this.mesh = null;
    this.skeleton = null;
    this.textureCanvas = null;
    this.texture = null;
    this.mode = 'blockout';
    this.background = 'paper';
    this.overlay = { wire: false, bones: false, weights: false, turntable: false };
    this.camera = { yaw: 0.42, pitch: 0.1, zoom: 1 };
    this.pose = null;
    // 下游动画线注入自己的采样器；为空时沿用角色线的待机片段
    this.poseProvider = null;
    this.playing = false;
    this.idleTime = 0;
    this.visible = true;
    this.dirty = true;
    this.raf = 0;
    this.lastTs = 0;
    this.fps = 0;
    this._frames = 0;
    this._fpsTs = 0;
    this.onAction = () => {};
    this._posArray = null;
    this._norArray = null;
    this._dragging = false;
    this._lastPointer = null;
    this._needSkin = false;

    if (!this.available) return;
    this._initGL();
    this._bindEvents();
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  _initGL() {
    const gl = this.gl;
    this.progMesh = program(gl, MESH_VS, MESH_FS);
    this.progLine = program(gl, LINE_VS, LINE_FS);
    this.progPoint = program(gl, POINT_VS, POINT_FS);
    this.progShadow = program(gl, SHADOW_VS, SHADOW_FS);

    this.loc = {
      mesh: {
        pos: gl.getAttribLocation(this.progMesh, 'aPos'),
        normal: gl.getAttribLocation(this.progMesh, 'aNormal'),
        uv: gl.getAttribLocation(this.progMesh, 'aUV'),
        color: gl.getAttribLocation(this.progMesh, 'aColor'),
        rough: gl.getAttribLocation(this.progMesh, 'aRough'),
        metal: gl.getAttribLocation(this.progMesh, 'aMetal'),
        view: gl.getUniformLocation(this.progMesh, 'uView'),
        proj: gl.getUniformLocation(this.progMesh, 'uProj'),
        tex: gl.getUniformLocation(this.progMesh, 'uTex'),
        useTex: gl.getUniformLocation(this.progMesh, 'uUseTex'),
        clayMode: gl.getUniformLocation(this.progMesh, 'uClayMode'),
        clay: gl.getUniformLocation(this.progMesh, 'uClay'),
        keyDir: gl.getUniformLocation(this.progMesh, 'uKeyDir'),
        keyColor: gl.getUniformLocation(this.progMesh, 'uKeyColor'),
        fillDir: gl.getUniformLocation(this.progMesh, 'uFillDir'),
        fillColor: gl.getUniformLocation(this.progMesh, 'uFillColor'),
        rimColor: gl.getUniformLocation(this.progMesh, 'uRimColor'),
        ambient: gl.getUniformLocation(this.progMesh, 'uAmbient'),
        eye: gl.getUniformLocation(this.progMesh, 'uEye'),
        opacity: gl.getUniformLocation(this.progMesh, 'uOpacity'),
        rimStrength: gl.getUniformLocation(this.progMesh, 'uRimStrength')
      },
      line: {
        pos: gl.getAttribLocation(this.progLine, 'aPos'),
        color: gl.getAttribLocation(this.progLine, 'aColor'),
        alpha: gl.getAttribLocation(this.progLine, 'aAlpha'),
        view: gl.getUniformLocation(this.progLine, 'uView'),
        proj: gl.getUniformLocation(this.progLine, 'uProj')
      },
      point: {
        pos: gl.getAttribLocation(this.progPoint, 'aPos'),
        color: gl.getAttribLocation(this.progPoint, 'aColor'),
        view: gl.getUniformLocation(this.progPoint, 'uView'),
        proj: gl.getUniformLocation(this.progPoint, 'uProj'),
        size: gl.getUniformLocation(this.progPoint, 'uSize')
      },
      shadow: {
        corner: gl.getAttribLocation(this.progShadow, 'aCorner'),
        view: gl.getUniformLocation(this.progShadow, 'uView'),
        proj: gl.getUniformLocation(this.progShadow, 'uProj'),
        center: gl.getUniformLocation(this.progShadow, 'uCenter'),
        radii: gl.getUniformLocation(this.progShadow, 'uRadii'),
        strength: gl.getUniformLocation(this.progShadow, 'uStrength')
      }
    };

    this.buf = {
      pos: gl.createBuffer(),
      normal: gl.createBuffer(),
      uv: gl.createBuffer(),
      color: gl.createBuffer(),
      weightColor: gl.createBuffer(),
      rough: gl.createBuffer(),
      metal: gl.createBuffer(),
      index: gl.createBuffer(),
      edge: gl.createBuffer(),
      grid: gl.createBuffer(),
      rig: gl.createBuffer(),
      rigJoint: gl.createBuffer(),
      shadow: gl.createBuffer()
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.shadow);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);

    this._resize();
  }

  setMesh(mesh) {
    if (!this.available) return;
    const gl = this.gl;
    this.mesh = mesh;
    this._posArray = new Float32Array(mesh.positions);
    this._norArray = new Float32Array(mesh.normals);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.pos);
    gl.bufferData(gl.ARRAY_BUFFER, this._posArray, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.normal);
    gl.bufferData(gl.ARRAY_BUFFER, this._norArray, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.uv);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uvs, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.color);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.colors, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.rough);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.roughs, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.metal);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.metals, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buf.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    this._buildEdges(mesh);
    this._buildGrid(mesh.height);
    this.camera.zoom = 1;
    this.dirty = true;
  }

  clear() {
    this.mesh = null;
    this.skeleton = null;
    this.pose = null;
    this.playing = false;
    this.dirty = true;
    if (this.gl) {
      this.gl.clearColor(0, 0, 0, 0);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);
    }
  }

  setSkeleton(skeleton) {
    this.skeleton = skeleton;
    this.pose = null;
    if (!this.available) return;
    this._buildRigGeometry();
    this._buildWeightColors();
    this._updatePose(poseSkeleton(skeleton, { rot: {}, rootOffset: [0, 0, 0] }));
    this.dirty = true;
  }

  _buildEdges(mesh) {
    const set = new Set();
    const edges = [];
    const idx = mesh.indices;
    for (let i = 0; i < idx.length; i += 3) {
      if (i % 2 === 0) continue;
      const tri = [idx[i], idx[i + 1], idx[i + 2]];
      for (let k = 0; k < 3; k++) {
        const a = tri[k], b = tri[(k + 1) % 3];
        const key = a < b ? a * 100000 + b : b * 100000 + a;
        if (set.has(key)) continue;
        set.add(key);
        edges.push(a, b);
      }
    }
    const arr = new Uint16Array(edges);
    const gl = this.gl;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buf.edge);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    this.edgeCount = arr.length;
  }

  _buildGrid(height) {
    const extent = Math.max(1.7, height * 1.05);
    const step = 0.2;
    const verts = [];
    const dark = this.background !== 'paper';
    const color = dark ? [0.78, 0.73, 0.62] : [0.34, 0.28, 0.2];
    for (let x = -extent; x <= extent + 0.001; x += step) {
      const major = Math.abs(x) < 0.001;
      const alpha = major ? (dark ? 0.32 : 0.3) : (dark ? 0.11 : 0.13);
      verts.push(x, 0.002, -extent, color[0], color[1], color[2], alpha);
      verts.push(x, 0.002, extent, color[0], color[1], color[2], alpha);
    }
    for (let z = -extent; z <= extent + 0.001; z += step) {
      const major = Math.abs(z) < 0.001;
      const alpha = major ? (dark ? 0.32 : 0.3) : (dark ? 0.11 : 0.13);
      verts.push(-extent, 0.002, z, color[0], color[1], color[2], alpha);
      verts.push(extent, 0.002, z, color[0], color[1], color[2], alpha);
    }
    const arr = new Float32Array(verts);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.grid);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    this.gridVerts = arr.length / 7;
  }

  _buildRigGeometry() {
    if (!this.skeleton) return;
    const count = this.skeleton.bones.length;
    const arr = new Float32Array(count * 2 * 7);
    this.rigArray = arr;
    this.rigInfo = this.skeleton.bones.map((b, i) => ({
      name: b.name,
      offset: i * 14,
      color: boneColor(b.name.startsWith('root') || b.name.startsWith('pelvis') ? 0 : i),
      additional: !b.standard
    }));
    const joints = new Float32Array(count * 6);
    this.jointArray = joints;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.rig);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.rigJoint);
    gl.bufferData(gl.ARRAY_BUFFER, joints, gl.DYNAMIC_DRAW);
    this._updateRigPositions();
  }

  _updateRigPositions() {
    if (!this.skeleton || !this.world) return;
    const pos = boneWorldPositions(this.skeleton, this.world);
    this.rigInfo.forEach((info) => {
      const p = pos[info.name];
      if (!p) return;
      const a = info.offset;
      const c = info.additional ? [0.92, 0.76, 0.38] : info.color;
      this.rigArray[a] = p.head[0]; this.rigArray[a + 1] = p.head[1]; this.rigArray[a + 2] = p.head[2];
      this.rigArray[a + 3] = c[0]; this.rigArray[a + 4] = c[1]; this.rigArray[a + 5] = c[2];
      this.rigArray[a + 6] = info.additional ? 0.85 : 0.7;
      this.rigArray[a + 7] = p.tail[0]; this.rigArray[a + 8] = p.tail[1]; this.rigArray[a + 9] = p.tail[2];
      this.rigArray[a + 10] = c[0]; this.rigArray[a + 11] = c[1]; this.rigArray[a + 12] = c[2];
      this.rigArray[a + 13] = info.additional ? 0.85 : 0.95;
    });
    this.rigInfo.forEach((info, i) => {
      const p = pos[info.name];
      if (!p) return;
      const c = info.additional ? [0.95, 0.8, 0.45] : [0.95, 0.55, 0.36];
      this.jointArray[i * 6] = p.head[0];
      this.jointArray[i * 6 + 1] = p.head[1];
      this.jointArray[i * 6 + 2] = p.head[2];
      this.jointArray[i * 6 + 3] = c[0];
      this.jointArray[i * 6 + 4] = c[1];
      this.jointArray[i * 6 + 5] = c[2];
    });
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.rig);
    gl.bufferData(gl.ARRAY_BUFFER, this.rigArray, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.rigJoint);
    gl.bufferData(gl.ARRAY_BUFFER, this.jointArray, gl.DYNAMIC_DRAW);
    this.jointCount = this.rigInfo.length;
  }

  _buildWeightColors() {
    if (!this.mesh || !this.mesh.skinIdx) return;
    const n = this.mesh.vertexCount;
    const arr = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) {
      const i0 = this.mesh.skinIdx[v * 4];
      const i1 = this.mesh.skinIdx[v * 4 + 1];
      const w0 = this.mesh.skinW[v * 4] || 1;
      const w1 = this.mesh.skinW[v * 4 + 1] || 0;
      const c0 = boneColor(i0);
      const c1 = boneColor(i1);
      const t = w1 / (w0 + w1 || 1);
      arr[v * 3] = c0[0] + (c1[0] - c0[0]) * t;
      arr[v * 3 + 1] = c0[1] + (c1[1] - c0[1]) * t;
      arr[v * 3 + 2] = c0[2] + (c1[2] - c0[2]) * t;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.weightColor);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
  }

  setTexture(canvas) {
    if (!this.available || !canvas) return;
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.texture = tex;
    this.textureCanvas = canvas;
    this.dirty = true;
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'anim') this.playing = true;
    this.dirty = true;
  }

  setOverlay(next) {
    this.overlay = { ...this.overlay, ...next };
    this.dirty = true;
  }

  setBackground(bg) {
    if (this.background === bg) return;
    this.background = bg;
    if (this.available && this.mesh) this._buildGrid(this.mesh.height);
    this.dirty = true;
  }

  setPose(pose) {
    if (!this.skeleton) return;
    this.pose = pose;
    this._updatePose(poseSkeleton(this.skeleton, pose || {}));
    this.dirty = true;
  }

  applyTestPose(kind) {
    if (!this.skeleton) return;
    if (kind === 'a') {
      this.pose = null;
      this._updatePose(poseSkeleton(this.skeleton, { rot: {}, rootOffset: [0, 0, 0] }));
    } else {
      const pose = testPose(kind, this.skeleton);
      this.pose = pose;
      this._updatePose(poseSkeleton(this.skeleton, pose));
    }
    this.dirty = true;
  }

  playIdle(on) {
    this.playing = !!on;
    this.dirty = true;
  }

  _updatePose(world) {
    if (!this.skeleton) return;
    this.world = world;
    if (!this.available) return;
    if (this.mesh && this.mesh.skinIdx) {
      skinMesh(this.mesh, this.skeleton, world, this._posArray, this._norArray);
      this._uploadSkin();
      this._needSkin = false;
    }
    this._updateRigPositions();
  }

  _uploadSkin() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.pos);
    gl.bufferData(gl.ARRAY_BUFFER, this._posArray, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.normal);
    gl.bufferData(gl.ARRAY_BUFFER, this._norArray, gl.DYNAMIC_DRAW);
  }

  resetCamera() {
    this.camera = { yaw: 0.42, pitch: 0.1, zoom: 1 };
    this.dirty = true;
  }

  setVisible(visible) {
    this.visible = visible;
    if (!this.available) return;
    if (visible) {
      if (!this.raf) this.raf = requestAnimationFrame(this._loop);
      this.dirty = true;
    } else if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  _resize() {
    const canvas = this.canvas;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 720 ? 1.5 : 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      this.dirty = true;
    }
    this.aspect = rect.width / Math.max(1, rect.height);
  }

  _bindEvents() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.mesh) return;
      this._dragging = true;
      this._lastPointer = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
      canvas.focus({ preventScroll: true });
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._lastPointer[0];
      const dy = e.clientY - this._lastPointer[1];
      this._lastPointer = [e.clientX, e.clientY];
      this.camera.yaw -= dx * 0.0085;
      this.camera.pitch = Math.max(-0.3, Math.min(0.72, this.camera.pitch + dy * 0.006));
      this.dirty = true;
    });
    const up = (e) => {
      this._dragging = false;
      if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      if (!this.mesh) return;
      e.preventDefault();
      this.camera.zoom = Math.max(0.6, Math.min(2.2, this.camera.zoom * Math.exp(-e.deltaY * 0.0012)));
      this.dirty = true;
    }, { passive: false });
    canvas.addEventListener('dblclick', () => this.resetCamera());
    canvas.addEventListener('keydown', (e) => {
      if (e.key === 'r' || e.key === 'R') {
        this.resetCamera();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (this.mode === 'anim') {
          this.playing = !this.playing;
          this.onAction('toggle-play', this.playing);
        }
      }
    });
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.available = false;
    });
  }

  _loop(ts) {
    this.raf = requestAnimationFrame(this._loop);
    if (!this.visible || !this.available || !this.progMesh) return;
    const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 0;
    this.lastTs = ts;
    this._frames += 1;
    if (ts - this._fpsTs > 500) {
      this.fps = Math.round((this._frames * 1000) / (ts - this._fpsTs));
      this._frames = 0;
      this._fpsTs = ts;
    }
    this._resize();

    const animating = this.mode === 'anim' && this.playing && this.skeleton;
    if (animating) {
      this.idleTime += dt;
      const pose = this.poseProvider
        ? this.poseProvider(this.idleTime)
        : idlePose(this.idleTime, this.skeleton);
      if (pose) this._updatePose(poseSkeleton(this.skeleton, pose));
      this.dirty = true;
    }
    if (this.overlay.turntable && this.mesh) {
      this.camera.yaw += dt * 0.45;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this._draw();
    this.dirty = false;
  }

  _cameraMatrices() {
    const height = this.mesh ? this.mesh.height : 1.7;
    const target = [0, height * 0.53, 0];
    const radius = height * 2.15 / this.camera.zoom;
    const cp = Math.cos(this.camera.pitch);
    const eye = [
      target[0] + Math.sin(this.camera.yaw) * cp * radius,
      target[1] + Math.sin(this.camera.pitch) * radius,
      target[2] + Math.cos(this.camera.yaw) * cp * radius
    ];
    const view = lookAt(eye, target, [0, 1, 0]);
    const proj = perspective(32 * Math.PI / 180, this.aspect || 1, 0.05, 40);
    return { view, proj, eye, height };
  }

  _draw() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.mesh) return;

    const { view, proj, eye, height } = this._cameraMatrices();
    const dark = this.background !== 'paper';
    const mode = this.mode;
    const clayMode = mode === 'blockout' ? 1 : 0;
    const rig = mode === 'rig';
    const weights = this.overlay.weights && this.mesh.skinIdx;

    gl.useProgram(this.progMesh);
    const L = this.loc.mesh;
    gl.uniformMatrix4fv(L.view, false, view);
    gl.uniformMatrix4fv(L.proj, false, proj);
    gl.uniform1f(L.useTex, mode === 'material' || mode === 'anim' ? (this.texture ? 1 : 0) : 0);
    if (this.texture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(L.tex, 0);
    }
    gl.uniform1f(L.clayMode, clayMode);
    gl.uniform3f(L.clay, 0.72, 0.55, 0.44);
    gl.uniform3f(L.keyDir, ...normalize(dark ? [-0.45, 0.78, 0.62] : [-0.4, 0.86, 0.5]));
    gl.uniform3f(L.keyColor, ...(dark ? [1.0, 0.86, 0.68] : [1.0, 0.94, 0.82]));
    gl.uniform3f(L.fillDir, ...normalize([0.65, 0.3, 0.5]));
    gl.uniform3f(L.fillColor, ...(dark ? [0.3, 0.38, 0.46] : [0.34, 0.4, 0.48]));
    gl.uniform3f(L.rimColor, ...(dark ? [0.62, 0.72, 0.85] : [0.74, 0.64, 0.5]));
    gl.uniform3f(L.ambient, ...(dark ? [0.18, 0.16, 0.15] : [0.5, 0.47, 0.42]));
    gl.uniform3f(L.eye, ...eye);
    gl.uniform1f(L.opacity, rig ? 0.3 : 1);
    gl.uniform1f(L.rimStrength, dark ? 0.7 : 0.22);

    this._drawShadow(view, proj, height);

    // 地面网格
    this._drawLines(this.buf.grid, this.gridVerts, view, proj, gl.LINES);

    // 阴影与网格使用各自程序，网格需重新绑定自己的 program 与贴图
    gl.useProgram(this.progMesh);
    if (this.texture && (mode === 'material' || mode === 'anim')) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(L.tex, 0);
    }

    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.depthMask(!rig);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.pos);
    gl.enableVertexAttribArray(L.pos);
    gl.vertexAttribPointer(L.pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.normal);
    gl.enableVertexAttribArray(L.normal);
    gl.vertexAttribPointer(L.normal, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.uv);
    gl.enableVertexAttribArray(L.uv);
    gl.vertexAttribPointer(L.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, weights ? this.buf.weightColor : this.buf.color);
    gl.enableVertexAttribArray(L.color);
    gl.vertexAttribPointer(L.color, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.rough);
    gl.enableVertexAttribArray(L.rough);
    gl.vertexAttribPointer(L.rough, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.metal);
    gl.enableVertexAttribArray(L.metal);
    gl.vertexAttribPointer(L.metal, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buf.index);
    gl.drawElements(gl.TRIANGLES, this.mesh.indices.length, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);

    if (this.overlay.wire) {
      const wc = dark ? [0.95, 0.9, 0.78] : [0.2, 0.16, 0.1];
      this._drawLineBuffer(this.buf.pos, {
        view, proj, count: this.edgeCount, mode: gl.LINES,
        indexBuffer: this.buf.edge,
        flatColor: wc, alpha: dark ? 0.22 : 0.26
      });
    }

    if (this.overlay.bones && this.skeleton) {
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      this._drawLines(this.buf.rig, this.rigArray.length / 7, view, proj, gl.LINES);
      this._drawPoints(this.buf.rigJoint, this.jointCount, view, proj, 5.5);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }
  }

  _drawShadow(view, proj, height) {
    const gl = this.gl;
    gl.useProgram(this.progShadow);
    const S = this.loc.shadow;
    gl.uniformMatrix4fv(S.view, false, view);
    gl.uniformMatrix4fv(S.proj, false, proj);
    gl.uniform3f(S.center, 0, 0.004, 0.02);
    gl.uniform2f(S.radii, height * 0.34, height * 0.24);
    gl.uniform1f(S.strength, this.background === 'paper' ? 0.2 : 0.42);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.shadow);
    gl.enableVertexAttribArray(S.corner);
    gl.vertexAttribPointer(S.corner, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  _drawLines(buffer, vertexCount, view, proj, mode) {
    const gl = this.gl;
    gl.useProgram(this.progLine);
    const L = this.loc.line;
    gl.uniformMatrix4fv(L.view, false, view);
    gl.uniformMatrix4fv(L.proj, false, proj);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(L.pos);
    gl.vertexAttribPointer(L.pos, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.enableVertexAttribArray(L.color);
    gl.vertexAttribPointer(L.color, 3, gl.FLOAT, false, 7 * 4, 3 * 4);
    gl.enableVertexAttribArray(L.alpha);
    gl.vertexAttribPointer(L.alpha, 1, gl.FLOAT, false, 7 * 4, 6 * 4);
    gl.drawArrays(mode, 0, vertexCount);
  }

  _drawLineBuffer(buffer, { view, proj, count, mode, indexBuffer, flatColor, alpha }) {
    const gl = this.gl;
    gl.useProgram(this.progLine);
    const L = this.loc.line;
    gl.uniformMatrix4fv(L.view, false, view);
    gl.uniformMatrix4fv(L.proj, false, proj);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(L.pos);
    gl.vertexAttribPointer(L.pos, 3, gl.FLOAT, false, 0, 0);
    gl.disableVertexAttribArray(L.color);
    gl.disableVertexAttribArray(L.alpha);
    gl.vertexAttrib3f(L.color, flatColor[0], flatColor[1], flatColor[2]);
    gl.vertexAttrib1f(L.alpha, alpha);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.drawElements(mode, count, gl.UNSIGNED_SHORT, 0);
  }

  _drawPoints(buffer, count, view, proj, size) {
    const gl = this.gl;
    gl.useProgram(this.progPoint);
    const P = this.loc.point;
    gl.uniformMatrix4fv(P.view, false, view);
    gl.uniformMatrix4fv(P.proj, false, proj);
    gl.uniform1f(P.size, size * Math.min(2, window.devicePixelRatio || 1));
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(P.pos);
    gl.vertexAttribPointer(P.pos, 3, gl.FLOAT, false, 6 * 4, 0);
    gl.enableVertexAttribArray(P.color);
    gl.vertexAttribPointer(P.color, 3, gl.FLOAT, false, 6 * 4, 3 * 4);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.visible = false;
  }
}
