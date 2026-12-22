/**
 * Draws the moving light behind an image that is being created.
 *
 * WebGL, because one small fragment shader gives soft, organic movement for less work than stacked CSS blurs, which
 * repaint at full size in Safari. It draws at a fraction of the display size and the browser scales it up, which suits
 * soft shapes. Without WebGL, a few canvas gradients take its place. The picture depends only on the time and the
 * progress, so it can stop, resume or move to another place on the page without a visible jump.
 */
type Colour = readonly [number, number, number];
type Palette = readonly [base: Colour, first: Colour, second: Colour, third: Colour, warm: Colour, light: Colour];
type Paint = (seconds: number, progress: number, palette: Palette, light: boolean) => void;

const hex = (value: string): Colour => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as unknown as Colour;
const palette = (...colours: string[]) => colours.map(hex) as unknown as Palette;

/** The app's accent lights, each with close companions and one warmer light. */
const PALETTES: Record<string, { dark: Palette; light: Palette }> = {
  purple: { dark: palette('#0d0720', '#6a24dc', '#3430cf', '#3f7bf2', '#e0489c', '#e3c4ff'), light: palette('#f1eaff', '#b388ff', '#8f9bff', '#8cc6ff', '#ffa6dc', '#ffffff') },
  blue: { dark: palette('#050d24', '#2458e6', '#3a35c4', '#2fa0ee', '#7a5cf0', '#c4e2ff'), light: palette('#e8f1ff', '#86b2ff', '#a0a2ff', '#86dcff', '#c3b0ff', '#ffffff') },
  teal: { dark: palette('#03161a', '#0b8f80', '#12589a', '#25bfae', '#5fd27a', '#c0fff0'), light: palette('#e4f8f4', '#74d8c6', '#86bdf0', '#9defd2', '#d2f0a4', '#ffffff') },
  rose: { dark: palette('#1c0716', '#c22e6c', '#7028ae', '#ef6d8c', '#ff9a62', '#ffd2e0'), light: palette('#ffecf3', '#ff9dbf', '#cfa0f6', '#ffbfae', '#ffd49a', '#ffffff') },
  amber: { dark: palette('#1b0c06', '#b8630c', '#8b3040', '#e3a02f', '#e8553a', '#ffe7ba'), light: palette('#fff3e0', '#ffc470', '#f5a596', '#ffe08c', '#ffab8f', '#ffffff') },
};

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

const FRAGMENT = `
precision highp float;
uniform vec2 size; uniform float time, progress, day;
uniform vec3 base, first, second, third, warm, glow;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) {
  float sum = .5 * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p;
  sum += .25 * noise(p + 3.1); p = mat2(1.6, 1.2, -1.2, 1.6) * p;
  return (sum + .125 * noise(p + 7.7)) / .875;
}
/* One orbit of the Habibi mark: a thin tilted ellipse with light travelling around it. */
float orbit(vec2 p, float turn, float width, float radius, float speed) {
  float c = cos(turn), s = sin(turn);
  p = mat2(c, s, -s, c) * p; p.y *= width;
  float edge = abs(length(p) - radius);
  float along = .5 + .5 * cos(atan(p.y, p.x) - time * speed);
  return (exp(-edge * 90.) * .55 + exp(-edge * 13.) * .22) * (.12 + pow(along, 5.));
}
void main() {
  float shortest = min(size.x, size.y);
  vec2 p = (gl_FragCoord.xy - .5 * size) / shortest;
  float arrive = smoothstep(0., .09, progress);
  float compose = smoothstep(.06, .34, progress);
  float create = smoothstep(.26, .52, progress);
  float detail = smoothstep(.56, .78, progress);
  float finish = smoothstep(.82, .92, progress);

  /* Far clouds drift slower than near ones, which gives the depth. */
  float reach = mix(.5, 2.1, compose) * (1. - .28 * finish);
  vec2 far = p * 1.15 + vec2(time * .021, -time * .016);
  vec2 bend = vec2(clouds(far + 1.7), clouds(far + vec2(5.2, 9.3) - time * .024)) - .5;
  vec2 near = p * 1.35 + reach * bend + vec2(-time * .034, time * .027);
  vec2 fold = vec2(clouds(near + 4.4), clouds(near + vec2(8.3, 2.8) + time * .031)) - .5;
  float body = clouds(near * .9 + reach * 1.15 * fold);

  vec3 colour = base;
  float centre = exp(-dot(p, p) * mix(7., 1.5, compose));
  colour = mix(colour, first, centre * mix(.12, .5, arrive) + compose * smoothstep(.3, .66, body) * .72);
  colour = mix(colour, second, compose * smoothstep(-.06, .2, bend.x + .2 * p.y) * .9);
  colour = mix(colour, third, (.3 * compose + .66 * create) * smoothstep(-.02, .19, fold.y - .14 * p.x));
  colour = mix(colour, first, create * smoothstep(.02, .22, fold.x) * .6);
  /* Where warm and cool clouds meet, the light warms up. Dark valleys between them keep the depth. */
  colour = mix(colour, warm, create * smoothstep(.05, .24, bend.y + .1 * p.x - .06 * p.y) * mix(.62, .5, day));
  colour *= 1. - compose * (1. - day) * .42 * (1. - .5 * finish) * smoothstep(.54, .32, body);
  /* A soft lift where the clouds are thickest, as if lit from inside. */
  colour += colour * compose * (1. - day) * smoothstep(.46, .72, body) * (.2 + .26 * create);

  /* Folds of light, like silk seen from the side. */
  float crease = 1. - abs(2. * fract(body * 1.5 + bend.y * 1.2 + time * .012) - 1.);
  float silk = pow(crease, mix(9., 5., detail)) * smoothstep(.38, .7, body + .1 * p.y);
  colour = mix(colour, glow, silk * (.16 + .42 * create + .16 * detail) * compose);

  /* Finer texture arrives with the details stage. */
  float fine = clouds(near * 3.6 + 3. * fold - time * .03);
  colour *= 1. + detail * (1. - .5 * finish) * (fine - .5) * mix(.62, .16, day);
  colour = mix(colour, glow, detail * pow(smoothstep(.55, .86, fine), 2.) * .22);

  float orbits = orbit(p, -.86, 2.15, .37, .62) + orbit(p, .62, 1.75, .3, -.48) * .8;
  colour = mix(colour, glow, min(1., orbits * (.16 * compose + .74 * create) * (1. - .55 * finish)));

  /* The last stage calms down and light passes slowly across. */
  float across = dot(p, normalize(vec2(1., -.55))) + .14 * bend.x;
  float pass = (fract(time * .16) * 2.6 - 1.3 - across) * 3.6;
  float shimmer = exp(-pass * pass);
  colour = mix(colour, glow, finish * (shimmer * .3 + .1 * centre));

  float edge = smoothstep(.32, .95, length(p));
  colour *= 1. - edge * mix(.5, .05, day);
  colour += (hash(gl_FragCoord.xy + fract(time) * 61.) - .5) * mix(.03, .018, day);
  gl_FragColor = vec4(colour, 1.);
}`;

function webgl(canvas: HTMLCanvasElement): Paint | undefined {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const size = at('size'), time = at('time'), progress = at('progress'), day = at('day');
  const colours = ['base', 'first', 'second', 'third', 'warm', 'glow'].map(at);
  return (seconds, amount, shades, light) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(time, seconds);
    gl.uniform1f(progress, amount);
    gl.uniform1f(day, light ? 1 : 0);
    shades.forEach((colour, index) => gl.uniform3fv(colours[index], colour as unknown as number[]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

function gradients(canvas: HTMLCanvasElement): Paint | undefined {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return;
  const rgb = (colour: Colour, alpha: number) => `rgb(${colour.map((part) => Math.round(part * 255)).join(' ')} / ${alpha})`;
  return (seconds, amount, shades) => {
    const { width, height } = canvas;
    context.fillStyle = rgb(shades[0], 1);
    context.fillRect(0, 0, width, height);
    const strength = Math.min(1, .25 + amount * 1.6);
    [1, 2, 3, 1, 4, 5].forEach((colour, index) => {
      const angle = seconds * (.11 + index * .017) + index * 2.1;
      const x = width * (.5 + .36 * Math.cos(angle)), y = height * (.5 + .34 * Math.sin(angle * 1.13 + index));
      const radius = Math.max(width, height) * (colour === 5 ? .3 : .62);
      const cloud = context.createRadialGradient(x, y, 0, x, y, radius);
      cloud.addColorStop(0, rgb(shades[colour], (colour === 5 ? .3 : .75) * strength));
      cloud.addColorStop(1, rgb(shades[colour], 0));
      context.fillStyle = cloud;
      context.fillRect(0, 0, width, height);
    });
  };
}

/** Longest side in pixels and frames per second. A device that cannot keep up moves down the list. */
const QUALITY = [[360, 30], [240, 24], [160, 15]] as const;

export type ImageRenderer = { canvas: HTMLCanvasElement; frame: (now: number) => boolean; draw: (seconds: number, progress: number) => void };

function createRenderer(): ImageRenderer {
  let canvas = document.createElement('canvas');
  let paint = webgl(canvas);
  if (!paint) {
    // A canvas that has tried WebGL cannot switch to 2D.
    canvas = document.createElement('canvas');
    paint = gradients(canvas);
  }
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); paint = undefined; });
  canvas.addEventListener('webglcontextrestored', () => { paint = webgl(canvas); });
  let quality = 0, last = 0, lastTick = 0, late = 0;
  return {
    canvas,
    /** Whether it is time to draw again. Watches for skipped frames and lowers the quality if they keep happening. */
    frame(now) {
      const gap = now - lastTick;
      lastTick = now;
      late = gap > 60 && gap < 500 ? late + 1 : Math.max(0, late - .25);
      if (late > 12 && quality < QUALITY.length - 1) { quality++; late = 0; }
      if (now - last < 1000 / QUALITY[quality][1] - 4) return false;
      last = now;
      return true;
    },
    draw(seconds, progress) {
      const { clientWidth, clientHeight } = canvas;
      if (!paint || !clientWidth || !clientHeight) return;
      const scale = Math.min(1, QUALITY[quality][0] / Math.max(clientWidth, clientHeight));
      const width = Math.round(clientWidth * scale), height = Math.round(clientHeight * scale);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      const { accent, theme } = document.documentElement.dataset;
      const light = theme === 'light';
      paint(seconds, progress / 100, (PALETTES[accent ?? ''] ?? PALETTES.purple)[light ? 'light' : 'dark'], light);
    },
  };
}

/*
 * The finished image is a new message, so the canvas moves from the waiting reply to that message. Keeping the renderer
 * for a moment means that nothing is compiled again during the handover. After that its memory is freed.
 */
let spare: ImageRenderer | undefined;
let timer = 0;

export function takeRenderer() {
  clearTimeout(timer);
  const renderer = spare ?? createRenderer();
  spare = undefined;
  return renderer;
}

export function returnRenderer(renderer: ImageRenderer) {
  renderer.canvas.remove();
  if (spare) return dispose(renderer);
  spare = renderer;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (spare) dispose(spare);
    spare = undefined;
  }, 4000);
}

function dispose({ canvas }: ImageRenderer) {
  canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
}
