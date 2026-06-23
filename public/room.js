import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * createRoom(canvas) -> { setStage(stage) }
 *
 * Builds a small cozy room with four stations and a little 3D Claude who walks
 * between them on his own. app.js calls setStage() whenever Claude Code's hooks
 * report what the real Claude is doing.
 *
 *   stage     -> station        furniture
 *   ----------------------------------------------
 *   spawn     -> couch          (appears, sitting)
 *   thinking  -> couch          pondering
 *   research  -> computer       at the desk
 *   working   -> computer       at the desk
 *   printing  -> printer        watching pages come out
 *   coffee    -> coffee         by the machine
 *   idle      -> coffee         taking a break
 */

const CLAY = '#d97757';
const CLAY_DARK = '#c1623f';

const STATION_COLOR = {
  computer: 0x6cb6ff,
  couch: 0xc98bdb,
  printer: 0x76d39a,
  coffee: 0xe6b450,
};

const STAGE_TO_STATION = {
  spawn: 'couch',
  thinking: 'couch',
  research: 'computer',
  working: 'computer',
  printing: 'printer',
  coffee: 'coffee',
  idle: 'coffee',
};

export function createRoom(canvas) {
  // ---------- renderer / scene / camera ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#15110b');
  scene.fog = new THREE.Fog('#15110b', 20, 42);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(12, 9.5, 13);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.1, -0.5);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 8;
  controls.maxDistance = 32;
  controls.update();

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // ---------- lights ----------
  scene.add(new THREE.HemisphereLight(0xfff1dd, 0x2a2018, 0.55));
  const key = new THREE.DirectionalLight(0xffe9c8, 1.0);
  key.position.set(9, 15, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 60;
  key.shadow.camera.left = -16;
  key.shadow.camera.right = 16;
  key.shadow.camera.top = 16;
  key.shadow.camera.bottom = -16;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x88aaff, 0.18);
  fill.position.set(-8, 6, -6);
  scene.add(fill);

  // ---------- material/mesh helpers ----------
  const mat = (color, opts = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.04, ...opts });

  function box(w, h, d, color, opts) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
  function cyl(rt, rb, h, color, opts) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 20), mat(color, opts));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  const ROOM = 9; // half-extent

  // ---------- floor + rug + walls ----------
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM * 2, ROOM * 2),
    mat(0x2c2419, { roughness: 0.95 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(4.4, 48),
    mat(0x7a463a, { roughness: 1 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.01, 0.5);
  rug.receiveShadow = true;
  scene.add(rug);
  const rugRing = new THREE.Mesh(
    new THREE.RingGeometry(3.7, 4.1, 48),
    new THREE.MeshStandardMaterial({ color: 0x9a5a48, roughness: 1, side: THREE.DoubleSide })
  );
  rugRing.rotation.x = -Math.PI / 2;
  rugRing.position.set(0, 0.012, 0.5);
  scene.add(rugRing);

  const wallMat = mat(0x352d22, { roughness: 1 });
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM * 2, 9), wallMat);
  backWall.position.set(0, 4.5, -ROOM);
  backWall.receiveShadow = true;
  scene.add(backWall);
  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM * 2, 9), wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-ROOM, 4.5, 0);
  leftWall.receiveShadow = true;
  scene.add(leftWall);

  // a warm "window" on the back wall
  const window1 = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 2.4),
    new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffc070, emissiveIntensity: 0.9, roughness: 1 })
  );
  window1.position.set(4.5, 5.2, -ROOM + 0.05);
  scene.add(window1);
  const winGlow = new THREE.PointLight(0xffcf9a, 0.5, 18);
  winGlow.position.set(4.5, 5, -7);
  scene.add(winGlow);

  // ============================================================
  // STATIONS
  // ============================================================
  const stations = {};

  const yawTo = (sx, sz, lx, lz) => Math.atan2(lx - sx, lz - sz);

  // ----- computer desk (back wall, left of center) -----
  {
    const g = new THREE.Group();
    g.position.set(-3.6, 0, -ROOM + 1.2);
    const top = box(2.6, 0.12, 1.1, 0x6b4a33);
    top.position.y = 1.05;
    g.add(top);
    for (const sx of [-1.15, 1.15]) {
      const leg = box(0.12, 1.05, 1.0, 0x4d3522);
      leg.position.set(sx, 0.52, 0);
      g.add(leg);
    }
    // monitor (screen faces +z toward Claude)
    const stand = box(0.12, 0.5, 0.12, 0x222);
    stand.position.set(0, 1.35, -0.25);
    g.add(stand);
    const screen = box(1.5, 0.92, 0.08, 0x111418);
    screen.position.set(0, 1.85, -0.2);
    g.add(screen);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.36, 0.78),
      new THREE.MeshStandardMaterial({ color: 0x0d2a4a, emissive: 0x2f7fd6, emissiveIntensity: 0.9, roughness: 1 })
    );
    glow.position.set(0, 1.85, -0.155);
    g.add(glow);
    const screenLight = new THREE.PointLight(0x3f8fe0, 0.5, 6);
    screenLight.position.set(0, 1.85, 0.6);
    g.add(screenLight);
    const kbd = box(1.1, 0.05, 0.4, 0x2a2a2e);
    kbd.position.set(0, 1.14, 0.32);
    g.add(kbd);
    // chair
    const seat = box(0.7, 0.1, 0.7, 0x33312e);
    seat.position.set(0, 0.62, 1.5);
    g.add(seat);
    const chairBack = box(0.7, 0.7, 0.1, 0x33312e);
    chairBack.position.set(0, 1.0, 1.83);
    g.add(chairBack);
    scene.add(g);

    const sx = -3.6, sz = -ROOM + 1.2 + 1.5; // stand in front of monitor
    stations.computer = {
      stand: new THREE.Vector3(sx, 0, sz),
      standY: 0,
      yaw: yawTo(sx, sz, -3.6, -ROOM + 1.2),
      pose: 'type',
      glow: STATION_COLOR.computer,
    };
  }

  // ----- printer (back wall, right of center) -----
  {
    const g = new THREE.Group();
    g.position.set(4.6, 0, -ROOM + 1.0);
    const cabinet = box(1.3, 1.0, 1.0, 0x4a4036);
    cabinet.position.y = 0.5;
    g.add(cabinet);
    const body = box(1.1, 0.62, 0.85, 0xe7e3da);
    body.position.y = 1.32;
    g.add(body);
    const tray = box(1.0, 0.06, 0.4, 0xcfcabf);
    tray.position.set(0, 1.15, 0.45);
    g.add(tray);
    // a page sliding out (front, +z)
    const page = box(0.84, 0.02, 0.6, 0xffffff);
    page.position.set(0, 1.66, 0.32);
    g.add(page);
    g.userData.page = page;
    const blink = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0x76d39a, emissive: 0x39c172, emissiveIntensity: 1 })
    );
    blink.position.set(0.42, 1.45, 0.44);
    g.add(blink);
    g.userData.blink = blink;
    scene.add(g);

    const sx = 4.6, sz = -ROOM + 1.0 + 1.5;
    stations.printer = {
      stand: new THREE.Vector3(sx, 0, sz),
      standY: 0,
      yaw: yawTo(sx, sz, 4.6, -ROOM + 1.0),
      pose: 'watch',
      glow: STATION_COLOR.printer,
      group: g,
    };
  }

  // ----- couch (left wall, faces +x into room) -----
  {
    const g = new THREE.Group();
    g.position.set(-ROOM + 1.2, 0, 2.6);
    const base = box(1.4, 0.5, 3.0, 0x9a5a48);
    base.position.y = 0.45;
    g.add(base);
    const back = box(0.45, 0.95, 3.0, 0xa86552);
    back.position.set(-0.5, 0.95, 0);
    g.add(back);
    for (const sz of [-1.35, 1.35]) {
      const arm = box(0.5, 0.65, 0.45, 0xa86552);
      arm.position.set(0, 0.72, sz);
      g.add(arm);
    }
    for (const sz of [-0.7, 0.7]) {
      const cushion = box(1.2, 0.22, 1.2, 0xb3735f);
      cushion.position.set(0.05, 0.78, sz);
      g.add(cushion);
    }
    scene.add(g);

    // floor lamp next to couch
    const lamp = new THREE.Group();
    lamp.position.set(-ROOM + 0.9, 0, 0.4);
    const pole = cyl(0.04, 0.04, 2.2, 0x2a2a2a);
    pole.position.y = 1.1;
    lamp.add(pole);
    const shade = cyl(0.32, 0.42, 0.5, 0xffe6b8, { emissive: 0xffca7a, emissiveIntensity: 0.8 });
    shade.position.y = 2.25;
    lamp.add(shade);
    const lampLight = new THREE.PointLight(0xffcf95, 0.7, 12);
    lampLight.position.set(0, 2.2, 0);
    lamp.add(lampLight);
    scene.add(lamp);

    const sx = -ROOM + 1.2 + 0.55, sz = 2.6;
    stations.couch = {
      stand: new THREE.Vector3(sx, 0, sz),
      standY: 0.5, // sit up on the seat
      yaw: yawTo(sx, sz, 4, sz),
      pose: 'sit',
      glow: STATION_COLOR.couch,
    };
  }

  // ----- coffee machine (right side, faces +x toward counter) -----
  {
    const g = new THREE.Group();
    g.position.set(ROOM - 1.0, 0, 2.6);
    const counter = box(1.4, 1.0, 2.4, 0x4a4036);
    counter.position.y = 0.5;
    g.add(counter);
    const cTop = box(1.5, 0.1, 2.5, 0x5a4a3a);
    cTop.position.y = 1.05;
    g.add(cTop);
    const machine = box(0.7, 0.85, 0.6, 0x2b2b30);
    machine.position.set(0, 1.5, 0.2);
    g.add(machine);
    const mTop = box(0.7, 0.12, 0.6, 0x8a3a2a);
    mTop.position.set(0, 1.96, 0.2);
    g.add(mTop);
    const cup = cyl(0.12, 0.1, 0.16, 0xf2efe8);
    cup.position.set(-0.2, 1.18, 0.2);
    g.add(cup);
    // steam puffs
    const steam = [];
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })
      );
      puff.position.set(-0.2, 1.35 + i * 0.18, 0.2);
      g.add(puff);
      steam.push(puff);
    }
    g.userData.steam = steam;
    scene.add(g);

    // a leafy plant in the corner for vibe
    const plant = new THREE.Group();
    plant.position.set(ROOM - 0.8, 0, -1.6);
    const pot = cyl(0.32, 0.24, 0.5, 0xb5654a);
    pot.position.y = 0.25;
    plant.add(pot);
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 12), mat(0x4f7a45));
      leaf.scale.set(0.5, 1.3, 0.5);
      leaf.position.set((i - 2) * 0.16, 0.8 + Math.abs(i - 2) * -0.05 + 0.4, 0);
      leaf.rotation.z = (i - 2) * 0.3;
      leaf.castShadow = true;
      plant.add(leaf);
    }
    scene.add(plant);

    const sx = ROOM - 1.0 - 1.6, sz = 2.6;
    stations.coffee = {
      stand: new THREE.Vector3(sx, 0, sz),
      standY: 0,
      yaw: yawTo(sx, sz, ROOM, sz),
      pose: 'sip',
      glow: STATION_COLOR.coffee,
      group: g,
    };
  }

  // ---------- active-station glow ring ----------
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.82, 48),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  scene.add(ring);

  // ============================================================
  // CLAUDE — the little walking character (front faces +z)
  // ============================================================
  const claude = new THREE.Group();
  const bob = new THREE.Group(); // vertical bob + lean
  claude.add(bob);

  const bodyMat = mat(CLAY, { roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.5, 6, 16), bodyMat);
  body.position.y = 1.05;
  body.castShadow = true;
  bob.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 24), bodyMat);
  head.position.y = 1.72;
  head.castShadow = true;
  bob.add(head);

  const eyeMat = mat(0x241a12, { roughness: 0.4 });
  for (const ex of [-0.13, 0.13]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 14), eyeMat);
    eye.position.set(ex, 1.76, 0.3);
    bob.add(eye);
    const spark = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    spark.position.set(ex + 0.02, 1.79, 0.34);
    bob.add(spark);
  }
  // little smile
  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.08, 0.018, 8, 16, Math.PI),
    eyeMat
  );
  smile.position.set(0, 1.63, 0.31);
  smile.rotation.x = Math.PI;
  bob.add(smile);

  // limbs on pivots so we can swing them
  function limb(len, radius, color, opts) {
    const pivot = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len, 4, 10), mat(color, opts));
    m.position.y = -(len / 2 + radius);
    m.castShadow = true;
    pivot.add(m);
    return pivot;
  }

  const armL = limb(0.42, 0.1, CLAY_DARK);
  armL.position.set(-0.5, 1.32, 0);
  bob.add(armL);
  const armR = limb(0.42, 0.1, CLAY_DARK);
  armR.position.set(0.5, 1.32, 0);
  bob.add(armR);

  const legL = limb(0.28, 0.13, CLAY_DARK);
  legL.position.set(-0.2, 0.72, 0);
  bob.add(legL);
  const legR = limb(0.28, 0.13, CLAY_DARK);
  legR.position.set(0.2, 0.72, 0);
  bob.add(legR);

  scene.add(claude);

  // soft contact shadow that stays on the floor under Claude
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.6, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 })
  );
  blob.rotation.x = -Math.PI / 2;
  scene.add(blob);

  // a name tag floating above Claude
  const tag = makeTag('claude');
  tag.position.y = 2.5;
  bob.add(tag);

  // ---------- state ----------
  let station = stations.couch;
  claude.position.copy(station.stand);
  claude.position.y = station.standY;
  claude.rotation.y = station.yaw;

  // current joint values, damped toward "want" each frame
  const J = { rootY: station.standY, bodyY: 0, lean: 0, armL: 0, armR: 0, legL: 0, legR: 0, headX: 0, headY: 0 };

  function setStage(stage) {
    const name = STAGE_TO_STATION[stage] || 'couch';
    station = stations[name] || stations.couch;
    ring.material.color.setHex(station.glow);
  }
  // initialise ring
  ring.material.color.setHex(station.glow);

  // ---------- animation ----------
  const clock = new THREE.Clock();
  const tmp = new THREE.Vector3();
  const SPEED = 3.2;

  function damp(cur, want, lambda, dt) {
    return cur + (want - cur) * (1 - Math.exp(-lambda * dt));
  }
  function lerpAngle(a, b, t) {
    let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  function tick() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    // --- horizontal movement toward station.stand ---
    tmp.subVectors(station.stand, claude.position);
    tmp.y = 0;
    const dist = tmp.length();
    const moving = dist > 0.05;

    let wantYaw;
    if (moving) {
      const step = Math.min(SPEED * dt, dist);
      tmp.normalize();
      claude.position.x += tmp.x * step;
      claude.position.z += tmp.z * step;
      wantYaw = Math.atan2(tmp.x, tmp.z);
    } else {
      claude.position.x = station.stand.x;
      claude.position.z = station.stand.z;
      wantYaw = station.yaw;
    }
    claude.rotation.y = lerpAngle(claude.rotation.y, wantYaw, 1 - Math.pow(0.0015, dt));

    // --- desired joint pose ---
    const W = { rootY: 0, bodyY: 0, lean: 0, armL: 0, armR: 0, legL: 0, legR: 0, headX: 0, headY: 0 };
    if (moving) {
      const ph = t * 9;
      W.bodyY = Math.abs(Math.sin(ph)) * 0.07;
      W.lean = 0.06;
      W.legL = Math.sin(ph) * 0.5;
      W.legR = -Math.sin(ph) * 0.5;
      W.armL = -Math.sin(ph) * 0.45;
      W.armR = Math.sin(ph) * 0.45;
    } else {
      switch (station.pose) {
        case 'type': {
          W.lean = 0.22;
          const tw = Math.sin(t * 13) * 0.12;
          W.armL = -1.2 + tw;
          W.armR = -1.2 - tw;
          W.headX = 0.14;
          break;
        }
        case 'sit': {
          W.rootY = station.standY;
          W.lean = -0.07;
          W.legL = -1.05;
          W.legR = -1.05;
          W.armL = -0.25;
          W.armR = -0.25;
          W.headX = -0.02 + Math.sin(t * 1.4) * 0.03;
          break;
        }
        case 'sip': {
          W.lean = 0.04;
          W.armL = -0.18;
          W.armR = -2.35 + Math.sin(t * 2.2) * 0.12; // raise mug to face
          W.headX = 0.08;
          break;
        }
        case 'watch': {
          W.lean = 0.07;
          W.armL = -0.12;
          W.armR = -0.12;
          W.headX = 0.04 + Math.sin(t * 2.5) * 0.07;
          W.headY = Math.sin(t * 0.8) * 0.12;
          break;
        }
        default:
          break;
      }
    }

    // damp every joint toward its target
    const L = 12;
    J.rootY = damp(J.rootY, moving ? 0 : W.rootY, 8, dt);
    J.bodyY = damp(J.bodyY, W.bodyY, L, dt);
    J.lean = damp(J.lean, W.lean, L, dt);
    J.armL = damp(J.armL, W.armL, L, dt);
    J.armR = damp(J.armR, W.armR, L, dt);
    J.legL = damp(J.legL, W.legL, L, dt);
    J.legR = damp(J.legR, W.legR, L, dt);
    J.headX = damp(J.headX, W.headX, L, dt);
    J.headY = damp(J.headY, W.headY, L, dt);

    claude.position.y = J.rootY;
    bob.position.y = J.bodyY;
    bob.rotation.x = J.lean;
    armL.rotation.x = J.armL;
    armR.rotation.x = J.armR;
    legL.rotation.x = J.legL;
    legR.rotation.x = J.legR;
    head.rotation.x = J.headX;
    head.rotation.y = J.headY;

    // contact shadow follows him, fades while airborne
    blob.position.set(claude.position.x, 0.02, claude.position.z);
    blob.material.opacity = 0.28 - J.rootY * 0.2;

    // active-station ring pulse
    ring.position.x = station.stand.x;
    ring.position.z = station.stand.z;
    const pulse = 0.35 + Math.sin(t * 3) * 0.18;
    ring.material.opacity = moving ? pulse : pulse * 0.6;
    ring.scale.setScalar(1 + Math.sin(t * 3) * 0.05);

    // ambient prop life
    if (stations.printer.group) {
      stations.printer.group.userData.blink.material.emissiveIntensity = 0.4 + Math.abs(Math.sin(t * 4)) * 0.8;
      const pg = stations.printer.group.userData.page;
      pg.position.z = 0.32 + (Math.sin(t * 1.5) * 0.5 + 0.5) * 0.18; // page creeping out
    }
    if (stations.coffee.group) {
      stations.coffee.group.userData.steam.forEach((p, i) => {
        const u = (t * 0.5 + i / 3) % 1;
        p.position.y = 1.35 + u * 0.6;
        p.material.opacity = 0.35 * (1 - u);
        p.scale.setScalar(0.6 + u);
      });
    }

    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  return { setStage };
}

// ---------- floating name tag (canvas sprite) ----------
function makeTag(text) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 80;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(20,16,11,0.82)';
  roundRect(ctx, 28, 14, 200, 52, 16);
  ctx.fill();
  ctx.fillStyle = '#d97757';
  ctx.font = 'bold 30px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 41);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(1.6, 0.5, 1);
  return sprite;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
