// Neon Rush 3D: a three-lane endless runner.
//
// World layout: the ball never moves forward. It stays at z = 3 and only
// slides between lanes on x. The road, scenery and obstacles move toward the
// camera (+z) instead, and are recycled or removed once they pass behind it.
// One world unit is one "metre" of the distance score.
//
// All YouTube Playables calls go through ./platform; this file never touches
// the SDK, localStorage or page visibility directly.

import * as THREE from 'three';
import * as platform from './platform';
// Shorthand for the fixed HUD/overlay elements declared in index.html.
const $ = (id: string) => document.getElementById(id)!;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090719);
// Fog matches the background so distant objects fade in instead of popping
// into view when they spawn or wrap around.
scene.fog = new THREE.FogExp2(0x090719, 0.019);
// The camera sits behind and above the ball, looking down the road.
// fitCamera() (below) adjusts FOV and distance for the screen's aspect ratio.
const camera = new THREE.PerspectiveCamera(
  64,
  innerWidth / innerHeight,
  0.1,
  180,
);
camera.position.set(0, 5.8, 10.8);
camera.lookAt(0, 0.2, -12);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
// Cap the pixel ratio: full density on high-DPI phones costs a lot of GPU
// time for little visible gain.
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.setSize(innerWidth, innerHeight);
$('game').appendChild(renderer.domElement);
// Lighting: a sky/ground hemisphere light for a cool-blue fill and a purple
// underside, plus one directional key light.
scene.add(new THREE.HemisphereLight(0xc1d8ff, 0x542080, 2.2));
const light = new THREE.DirectionalLight(0xffffff, 2.4);
light.position.set(3, 8, 4);
scene.add(light);
// Every material uses its own colour as the emissive colour, so objects glow
// in a neon style without a bloom post-processing pass. `e` sets how strongly.
const mat = (c: number, e = 0) =>
  new THREE.MeshStandardMaterial({
    color: c,
    emissive: c,
    emissiveIntensity: e,
    roughness: 0.35,
    metalness: 0.35,
  });
const roadMat = mat(0x16132d),
  cyan = mat(0x35fbe8, 1.8),
  pink = mat(0xff389b, 1.4),
  dark = mat(0x662144, 0.35),
  gold = mat(0xffd765, 1.5);
// Creates a mesh at a position. Used for everything; the game has no
// external models or textures.
function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  return o;
}
// The player: a glowing ball with a ring on the road beneath it.
const ball = mesh(
  new THREE.SphereGeometry(0.48, 32, 20),
  mat(0x59fff0, 0.8),
  0,
  0.53,
  3,
);
scene.add(ball);
const ring = mesh(
  new THREE.TorusGeometry(0.62, 0.035, 8, 48),
  cyan,
  0,
  0.05,
  3,
);
ring.rotation.x = Math.PI / 2;
scene.add(ring);
// Lane centres on the x axis: left, middle, right.
const lanes = [-2.15, 0, 2.15];
// The road is a treadmill of 12 segments, each 12 units long (144 total).
// When a segment passes behind the camera it jumps back to the far end.
const segments: THREE.Group[] = [];
const segLen = 12;
for (let i = 0; i < 12; i++) {
  const g = new THREE.Group();
  g.add(
    mesh(new THREE.BoxGeometry(6.7, 0.25, segLen - 0.12), roadMat, 0, -0.18),
  );
  // Pink edge lines.
  for (const x of [-3.35, 3.35])
    g.add(mesh(new THREE.BoxGeometry(0.07, 0.08, segLen - 0.1), pink, x, 0.02));
  // Dashed cyan lane dividers, halfway between the lane centres.
  for (const x of [-1.075, 1.075])
    for (let j = 0; j < 4; j++)
      g.add(
        mesh(
          new THREE.BoxGeometry(0.045, 0.035, 1.4),
          cyan,
          x,
          0.01,
          -4.5 + j * 3,
        ),
      );
  g.position.z = 9 - i * segLen;
  scene.add(g);
  segments.push(g);
}
// Static star field. It never moves, which gives a sense of a distant sky
// while the city scrolls past.
const stars = new Float32Array(650 * 3);
for (let i = 0; i < 650; i++) {
  stars[i * 3] = (Math.random() - 0.5) * 130;
  stars[i * 3 + 1] = Math.random() * 55 - 12;
  stars[i * 3 + 2] = -Math.random() * 160 + 15;
}
const sg = new THREE.BufferGeometry();
sg.setAttribute('position', new THREE.BufferAttribute(stars, 3));
scene.add(
  new THREE.Points(
    sg,
    new THREE.PointsMaterial({
      color: 0x8d7fc7,
      size: 0.13,
      transparent: true,
      opacity: 0.8,
    }),
  ),
);
// City blocks on both sides of the road. They scroll with the road and wrap
// around every 145 units. Every fourth block gets a purple glow.
const skyline: THREE.Mesh[] = [];
for (let i = 0; i < 70; i++) {
  const h = 2 + Math.random() * 12;
  const b = mesh(
    new THREE.BoxGeometry(1 + Math.random() * 2, h, 2),
    i % 4 === 0 ? mat(0x48216c, 0.25) : roadMat,
    (i % 2 ? 1 : -1) * (7 + Math.random() * 18),
    h / 2 - 3,
    -Math.random() * 145,
  );
  scene.add(b);
  skyline.push(b);
}
// An obstacle or collectible on the road. `hit` makes sure each item is
// counted only once, even if it overlaps the ball for several frames.
type Item = {
  obj: THREE.Group;
  lane: number;
  kind: 'barrier' | 'gem';
  hit: boolean;
};
const items: Item[] = [];
// Short-lived debris cubes for crashes and pickups.
let particles: { o: THREE.Mesh; v: THREE.Vector3; life: number }[] = [];
// Places one barrier or crystal in a lane at depth z.
function spawn(lane: number, z: number, kind: Item['kind']) {
  const obj = new THREE.Group();
  if (kind === 'barrier') {
    obj.add(mesh(new THREE.BoxGeometry(1.65, 1.2, 0.65), dark, 0, 0.6));
    obj.add(mesh(new THREE.BoxGeometry(1.76, 0.12, 0.72), pink, 0, 1.2));
    obj.add(mesh(new THREE.BoxGeometry(1.76, 0.09, 0.72), pink, 0, 0.12));
  } else {
    obj.add(mesh(new THREE.OctahedronGeometry(0.36), gold, 0, 0.7));
  }
  obj.position.set(lanes[lane], 0, z);
  scene.add(obj);
  items.push({ obj, lane, kind, hit: false });
}
// Game state.
//   state   : menu -> playing -> over (-> playing), with playing <-> paused.
//   lane    : the lane the player is steering to (0..2); the ball eases there.
//   dist    : distance travelled this run, which is the score.
//   spawnAt : distance left until the next row of items is spawned.
//   speed   : current scroll speed in units per second.
//   muted   : true when the host (YouTube) has audio off.
//   halted  : true while the host has suspended the game (see onSystemPause).
//   ready   : false until the save has loaded; the game cannot start before.
let state: 'menu' | 'playing' | 'paused' | 'over' = 'menu',
  lane = 1,
  dist = 0,
  gems = 0,
  spawnAt = 0,
  speed = 14,
  best = 0,
  muted = !platform.isAudioEnabled(),
  halted = false,
  ready = false;
$('best').textContent = String(best);
// Created on the first start, because browsers only allow audio after a user
// gesture.
let audio: AudioContext | undefined;
// Plays a short synthesized blip: a triangle wave whose pitch and volume both
// fall over `d` seconds. All sound is generated, so there are no audio files.
function beep(f: number, d = 0.1) {
  if (muted || !audio) return;
  const o = audio.createOscillator(),
    g = audio.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(f, audio.currentTime);
  o.frequency.exponentialRampToValueAtTime(f * 0.65, audio.currentTime + d);
  g.gain.setValueAtTime(0.075, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + d);
  o.connect(g);
  g.connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + d);
}
// Throws `n` small cubes outward from (x, z) as a particle effect.
function burst(x: number, z: number, m: THREE.Material, n = 12) {
  for (let i = 0; i < n; i++) {
    const o = mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), m, x, 0.7, z);
    scene.add(o);
    particles.push({
      o,
      v: new THREE.Vector3(
        (Math.random() - 0.5) * 7,
        Math.random() * 5,
        (Math.random() - 0.5) * 6,
      ),
      life: 0.45 + Math.random() * 0.3,
    });
  }
}
// Removes all items and particles from the scene before a new run.
function clear() {
  for (const i of items) removeItem(i);
  items.length = 0;
  for (const p of particles) {
    scene.remove(p.o);
    p.o.geometry.dispose();
  }
  particles = [];
}
// Removes an item and frees its GPU geometry. Materials are shared, so they
// are kept.
function removeItem(i: Item) {
  scene.remove(i.obj);
  i.obj.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}
// Refreshes the on-screen distance, crystal count and best distance.
function hud() {
  $('score').textContent = String(Math.floor(dist)).padStart(4, '0');
  $('gems').textContent = '◆ ' + gems;
  $('best').textContent = String(best);
}
// Handles the main button: resumes a paused run, or starts a new run.
// Ignored until the save has loaded, and while the host has the game halted.
function start() {
  if (!ready || halted) return;
  if (state === 'paused') {
    state = 'playing';
    $('overlay').hidden = true;
    return;
  }
  clear();
  lane = 1;
  ball.position.x = 0;
  dist = 0;
  gems = 0;
  spawnAt = 0;
  speed = 14;
  state = 'playing';
  $('overlay').hidden = true;
  hud();
  try {
    audio ??= new AudioContext();
    if (!muted) void audio.resume();
  } catch {}
  // Fill the road ahead with rows 12 units apart, leaving the first 24 units
  // clear so the player has time to react. After that a new row is added at
  // the far end each time the world has moved 12 units.
  for (let z = -24; z >= -96; z -= 12) row(z);
  spawnAt = 12;
}
// Spawns one row of items. One random lane is always safe and holds a crystal.
// The lane after it always gets a barrier, so every row needs a decision; the
// third lane gets a barrier 68% of the time.
function row(z: number) {
  const safe = Math.floor(Math.random() * 3);
  for (let l = 0; l < 3; l++) {
    if (l !== safe && (Math.random() < 0.68 || l === (safe + 1) % 3))
      spawn(l, z, 'barrier');
  }
  spawn(safe, z, 'gem');
}
// Ends the run after a crash: effects, score, save and the game-over screen.
function end() {
  state = 'over';
  burst(ball.position.x, 3, pink, 25);
  beep(95, 0.35);
  $('flash').style.opacity = '.5';
  setTimeout(() => ($('flash').style.opacity = '0'), 110);
  const score = Math.floor(dist);
  // Save and report only a new best. The score sent to YouTube must always
  // match the best score in the save.
  if (score > best) {
    best = score;
    void platform.saveBest(best);
    platform.sendScore(best);
  }
  hud();
  $('title').innerHTML = 'RUN<br>OVER';
  $('message').textContent = `${score} m • ${gems} crystals • Best ${best} m`;
  $('start').textContent = 'RUN AGAIN →';
  $('overlay').hidden = false;
}
// Player pause (button or Escape). Only a running game can be paused.
function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  $('title').textContent = 'PAUSED';
  $('message').textContent = 'The city can wait.';
  $('start').textContent = 'RESUME →';
  $('overlay').hidden = false;
}
// Steers one lane left (d = -1) or right (d = 1).
function move(d: number) {
  if (state === 'playing' && !halted)
    lane = THREE.MathUtils.clamp(lane + d, 0, 2);
}
$('start').onclick = start;
$('pause').onclick = pause;
// Follow the host's audio setting. Suspending the AudioContext silences any
// sound that is still playing, not just new ones.
platform.onAudioEnabledChange((enabled) => {
  muted = !enabled;
  if (!audio) return;
  if (muted) void audio.suspend();
  else if (!halted) void audio.resume();
});
// Keyboard: arrows or A/D steer, Space starts, Escape toggles pause.
// Arrows and Space are prevented so they do not scroll the host page.
addEventListener('keydown', (e) => {
  // Playables forbids preventDefault() on Escape.
  if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  if (e.key === 'ArrowLeft' || e.key === 'a') move(-1);
  if (e.key === 'ArrowRight' || e.key === 'd') move(1);
  if (e.key === 'Escape') state === 'paused' ? start() : pause();
  if (e.key === ' ' && state !== 'playing') start();
});
// Touch and mouse: a horizontal swipe of more than 20 px steers in that
// direction; a shorter tap steers toward the side of the screen tapped.
let down = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  down = e.clientX;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', (e) => {
  const dx = e.clientX - down;
  move(Math.abs(dx) > 20 ? Math.sign(dx) : e.clientX < innerWidth / 2 ? -1 : 1);
});
// Host pause and resume (YouTube, or tab visibility in a normal browser).
// This is separate from the player's pause: Playables requires the game to stop
// all work while suspended, so the render loop is cancelled and audio is
// suspended. On resume the run stays on the pause screen until the player
// chooses to continue.
platform.onSystemPause(
  () => {
    if (halted) return;
    pause();
    halted = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    void audio?.suspend();
  },
  () => {
    if (!halted) return;
    halted = false;
    if (audio && !muted) void audio.resume();
    // Reset the clock so the time spent suspended is not one huge frame.
    last = performance.now();
    raf ||= requestAnimationFrame(frame);
  },
);
// Keep the whole road in view at every aspect ratio (9:32 up to 32:9), which
// Playables requires. Wide screens use the base FOV and show more scenery.
// Narrower screens widen the FOV up to MAX_FOV; beyond that (very tall phones)
// the camera moves back along its offset instead, which avoids fish-eye
// distortion.
const BASE_FOV = 64,
  MAX_FOV = 78,
  ROAD_HALF_WIDTH = 4, // road is 6.7 wide; leave a margin
  CAM_OFFSET = new THREE.Vector3(0, 5.8, 7.8), // camera relative to the ball
  FOCUS = new THREE.Vector3(0, 0.53, 3);
let camDist = 1;
function fitCamera() {
  const aspect = innerWidth / innerHeight;
  const dist = CAM_OFFSET.length();
  const deg = THREE.MathUtils.radToDeg;
  // Vertical FOV that shows the road width at the current distance.
  const needed = 2 * deg(Math.atan(ROAD_HALF_WIDTH / dist / aspect));
  camera.fov = THREE.MathUtils.clamp(needed, BASE_FOV, MAX_FOV);
  // If the FOV cap still is not enough (very tall screens), pull the camera back.
  const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * aspect;
  camDist = Math.max(1, ROAD_HALF_WIDTH / halfTan / dist);
  camera.position.y = FOCUS.y + CAM_OFFSET.y * camDist;
  camera.position.z = FOCUS.z + CAM_OFFSET.z * camDist;
  camera.aspect = aspect;
  camera.far = 180 * camDist;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
fitCamera();
addEventListener('resize', fitCamera);
// Main loop state: `last` is the previous frame time, `raf` the pending
// animation-frame id (0 when the loop is stopped).
let last = performance.now(),
  raf = 0,
  firstFrame = true;
// Runs once per display frame: updates the simulation, then renders.
function frame(now: number) {
  raf = 0;
  if (halted) return;
  // Clamp the time step to 50 ms. After a stall (a slow device or a busy tab)
  // a long step could move a barrier straight past the ball without a hit.
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const active = state === 'playing';
  if (active) {
    // Speed rises with distance, from 14 to its cap of 33 at about 760 m.
    speed = Math.min(33, 14 + dist * 0.025);
    dist += speed * dt;
    spawnAt -= speed * dt;
    if (spawnAt <= 0) {
      row(-96);
      spawnAt += 12;
    }
    // Ease the ball toward the target lane. The exponential factor makes the
    // easing the same at any frame rate.
    ball.position.x = THREE.MathUtils.lerp(
      ball.position.x,
      lanes[lane],
      1 - Math.exp(-15 * dt),
    );
    // Roll the ball: rotation angle = distance / radius.
    ball.rotation.x -= (speed * dt) / 0.48;
    ring.position.x = ball.position.x;
    for (const i of items) {
      const prev = i.obj.position.z;
      i.obj.position.z += speed * dt;
      if (i.kind === 'gem') i.obj.rotation.y += dt * 3;
      // Collision check. The item counts as reaching the ball if, during this
      // frame, it entered the band z = 2.3..3.7 around the ball (z = 3). Using
      // the previous position as well catches fast items that would otherwise
      // jump over the band in one frame. On x, the tolerance is a little
      // tighter than the true overlap to forgive near misses.
      if (
        !i.hit &&
        prev < 3.7 &&
        i.obj.position.z >= 2.3 &&
        Math.abs(i.obj.position.x - ball.position.x) <
          (i.kind === 'gem' ? 0.72 : 1.02)
      ) {
        i.hit = true;
        if (i.kind === 'barrier') {
          end();
          // The run is over; skip the rest of this frame's items.
          break;
        } else {
          gems++;
          burst(i.obj.position.x, 3, gold);
          beep(820);
          i.obj.visible = false;
        }
      }
    }
    // Drop items that have passed behind the camera.
    for (let j = items.length - 1; j >= 0; j--)
      if (items[j].obj.position.z > 15) {
        removeItem(items[j]);
        items.splice(j, 1);
      }
    hud();
  }
  // Scroll the road and city. On the menu they drift slowly as a backdrop;
  // they stand still while paused or after a crash.
  if (active || state === 'menu') {
    const v = active ? speed : 5;
    for (const s of segments) {
      s.position.z += v * dt;
      if (s.position.z > 21) s.position.z -= segments.length * segLen;
    }
    for (const b of skyline) {
      b.position.z += v * dt;
      if (b.position.z > 20) b.position.z -= 145;
    }
  }
  // Particles keep moving in every state, so the crash burst plays out on the
  // game-over screen. They fall under simple gravity.
  for (let j = particles.length - 1; j >= 0; j--) {
    const p = particles[j];
    p.life -= dt;
    p.o.position.addScaledVector(p.v, dt);
    p.v.y -= 8 * dt;
    if (p.life <= 0) {
      scene.remove(p.o);
      p.o.geometry.dispose();
      particles.splice(j, 1);
    }
  }
  // The camera follows the ball sideways only partly, which adds a little
  // parallax without making the view swing.
  camera.position.x += (ball.position.x * 0.23 - camera.position.x) * dt * 4;
  camera.lookAt(ball.position.x * 0.18, 0.2, -12);
  renderer.render(scene, camera);
  // After the first frame is on screen, tell the host, then load the save.
  if (firstFrame) {
    firstFrame = false;
    platform.firstFrameReady();
    void boot();
  }
  raf = requestAnimationFrame(frame);
}
raf = requestAnimationFrame(frame);

// Loads the saved best distance, then tells the host the game is interactive.
// gameReady() must come after firstFrameReady() and only once the menu works,
// which is why start() waits for `ready`.
async function boot() {
  const save = await platform.loadSave();
  best = Math.max(best, save.best);
  hud();
  ready = true;
  platform.gameReady();
}
// Report uncaught errors to YouTube's health monitoring (no-op in a browser).
addEventListener('error', () => platform.reportError());
