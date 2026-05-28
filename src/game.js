import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const now = () => performance.now() / 1000;
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const ROOM_PREFIX = 'taiman3d-v2-';
const ROUND_SECONDS = 120;
const ARENA_HALF = 72;

const CHARACTERS = [
  {
    id: 'sora', name: 'ソラランサー', color: 0x2477ff, accent: 0xffffff, hp: 104, speed: 10.5, jump: 13,
    attack: { cd: 0.42, damage: 10, speed: 38, life: 1.65, radius: 1.15, gravity: 0, label: '直線ランス' },
    skill: { cd: 6.0, label: '空中ダイブ', tip: '跳び上がってから下方向へ突進。高低差があるほど強い。' }
  },
  {
    id: 'aka', name: 'アカホッパー', color: 0xff4b5f, accent: 0xffd467, hp: 96, speed: 11.8, jump: 15,
    attack: { cd: 0.55, damage: 14, speed: 26, life: 1.8, radius: 1.35, gravity: 10, label: '山なり火球' },
    skill: { cd: 7.0, label: '壁蹴りバースト', tip: '横へ大きく跳ねて、空中で撃つと弾道が急角度になる。' }
  },
  {
    id: 'shiro', name: 'シロピラー', color: 0xf6f9ff, accent: 0x4ca3ff, hp: 118, speed: 8.7, jump: 11,
    attack: { cd: 0.72, damage: 17, speed: 30, life: 1.7, radius: 1.5, gravity: 0, label: '重い白弾' },
    skill: { cd: 8.0, label: '柱生成', tip: '狙った位置に白い柱を出す。3Dの遮蔽物・高台として使える。' }
  },
  {
    id: 'ao', name: 'アオアーチャー', color: 0x00a8d8, accent: 0xd7f8ff, hp: 92, speed: 10.2, jump: 12.5,
    attack: { cd: 0.5, damage: 9, speed: 32, life: 2.1, radius: 1.0, gravity: 3, label: '曲射ブルー' },
    skill: { cd: 6.8, label: '重力カーブ', tip: '弾を横へ曲げる重力帯を置く。避け方が毎回変わる。' }
  },
  {
    id: 'prism', name: 'プリズムガード', color: 0xff8a5b, accent: 0x7c6bff, hp: 108, speed: 9.4, jump: 12,
    attack: { cd: 0.6, damage: 11, speed: 34, life: 1.9, radius: 1.2, gravity: 0, label: '反射キューブ' },
    skill: { cd: 9.0, label: 'プリズム盾', tip: '正面に斜め盾。弾を反らし、上からの攻撃には弱い。' }
  }
];

const dom = {
  canvas: $('game'), boot: $('boot'), hud: $('hud'), result: $('result'), tips: $('tips'), topTouch: $('topTouch'),
  characterSelect: $('characterSelect'), roomCode: $('roomCode'), startBtn: $('startBtn'), netStatus: $('netStatus'),
  myName: $('myName'), enemyName: $('enemyName'), myHp: $('myHp'), enemyHp: $('enemyHp'), timeLeft: $('timeLeft'), modeLabel: $('modeLabel'),
  moveStick: $('moveStick'), aimStick: $('aimStick'), attackBtn: $('attackBtn'), skillBtn: $('skillBtn'), dodgeBtn: $('dodgeBtn'), jumpBtn: $('jumpBtn'),
  resultTitle: $('resultTitle'), resultText: $('resultText'), againBtn: $('againBtn'), menuBtn: $('menuBtn')
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf8fbff);
scene.fog = new THREE.Fog(0xf8fbff, 75, 190);
const renderer = new THREE.WebGLRenderer({ canvas: dom.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 250);

const hemi = new THREE.HemisphereLight(0xffffff, 0xcfe8ff, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(-28, 48, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -88;
sun.shadow.camera.right = 88;
sun.shadow.camera.top = 88;
sun.shadow.camera.bottom = -88;
scene.add(sun);

const world = {
  solids: [], pads: [], portals: [], elevators: [], gravityZones: [], temporary: [], projectiles: [], particles: [],
  group: new THREE.Group(), floorY: 0
};
scene.add(world.group);

const input = {
  move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, yaw: 0, pitch: -0.18,
  attackHeld: false, skillHeld: false, topPointer: null, lastPointer: null
};

const net = {
  mode: 'bot', peer: null, myPeerId: '', isHost: false, roomId: '', conns: new Map(), lastSend: 0, connected: false
};

const game = {
  phase: 'menu', selected: 0, localId: `p${Math.random().toString(36).slice(2, 8)}`,
  player: null, rivals: new Map(), startAt: 0, elapsed: 0, winner: null, lastFrame: now(), accumulator: 0
};

function material(color, roughness = 0.72, metalness = 0.02) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeBox(name, pos, scale, color, solid = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(scale.x, scale.y, scale.z), material(color));
  mesh.name = name;
  mesh.position.copy(pos);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  world.group.add(mesh);
  if (solid) world.solids.push({ mesh, pos: mesh.position, half: new THREE.Vector3(scale.x / 2, scale.y / 2, scale.z / 2), top: pos.y + scale.y / 2 });
  return mesh;
}

function buildArena() {
  world.group.clear();
  world.solids.length = 0; world.pads.length = 0; world.portals.length = 0; world.elevators.length = 0;
  world.gravityZones.length = 0; world.temporary.length = 0; world.projectiles.length = 0; world.particles.length = 0;

  const floor = new THREE.Mesh(new THREE.BoxGeometry(160, 1, 160), material(0xf5faff));
  floor.position.y = -0.55;
  floor.receiveShadow = true;
  world.group.add(floor);

  const gridMat = new THREE.LineBasicMaterial({ color: 0xcfe5ff, transparent: true, opacity: 0.75 });
  const gridGeo = new THREE.BufferGeometry();
  const points = [];
  for (let i = -72; i <= 72; i += 8) {
    points.push(-72, 0.015, i, 72, 0.015, i, i, 0.016, -72, i, 0.016, 72);
  }
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  world.group.add(new THREE.LineSegments(gridGeo, gridMat));

  const wallColor = 0xffffff;
  makeBox('north-wall', new THREE.Vector3(0, 3, -76), new THREE.Vector3(160, 6, 3), wallColor);
  makeBox('south-wall', new THREE.Vector3(0, 3, 76), new THREE.Vector3(160, 6, 3), wallColor);
  makeBox('west-wall', new THREE.Vector3(-76, 3, 0), new THREE.Vector3(3, 6, 160), wallColor);
  makeBox('east-wall', new THREE.Vector3(76, 3, 0), new THREE.Vector3(3, 6, 160), wallColor);

  const blocks = [
    [-34, 2, -18, 10, 4, 20, 0xe8f3ff], [34, 2, 18, 10, 4, 20, 0xffeff1],
    [-18, 3, 36, 24, 6, 8, 0xffffff], [18, 3, -36, 24, 6, 8, 0xffffff],
    [0, 2.5, 0, 10, 5, 10, 0xf3f6ff], [-52, 2, 42, 10, 4, 16, 0xe8f3ff], [52, 2, -42, 10, 4, 16, 0xffeff1]
  ];
  blocks.forEach(b => makeBox('cover', new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]), b[6]));

  for (const [x, z, rot, color] of [[-28, -48, -0.42, 0xe7f7ff], [28, 48, -0.42, 0xfff1f1], [-48, 0, 0.42, 0xfafdff], [48, 0, 0.42, 0xfafdff]]) {
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(24, 2, 12), material(color));
    ramp.position.set(x, 1.2, z);
    ramp.rotation.z = rot;
    ramp.castShadow = ramp.receiveShadow = true;
    world.group.add(ramp);
    world.solids.push({ mesh: ramp, pos: ramp.position, half: new THREE.Vector3(12, 1, 6), top: 4, ramp: true, slope: rot });
  }

  const bridge = makeBox('sky-bridge', new THREE.Vector3(0, 9, 0), new THREE.Vector3(54, 2, 8), 0xffffff);
  bridge.material.color.set(0xf9fdff);
  makeBox('upper-blue', new THREE.Vector3(-42, 13, -8), new THREE.Vector3(22, 2, 18), 0xe0f3ff);
  makeBox('upper-red', new THREE.Vector3(42, 13, 8), new THREE.Vector3(22, 2, 18), 0xffeaee);

  for (const pad of [
    { p: [-58, 0.05, -58], c: 0x2477ff, type: 'jump' }, { p: [58, 0.05, 58], c: 0xff4b5f, type: 'jump' },
    { p: [-58, 0.05, 58], c: 0x00a8d8, type: 'speed' }, { p: [58, 0.05, -58], c: 0xffd467, type: 'speed' }
  ]) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 0.22, 32), material(pad.c));
    mesh.position.set(...pad.p); mesh.receiveShadow = true; world.group.add(mesh);
    world.pads.push({ mesh, type: pad.type, radius: 5.4, cooldown: 0 });
  }

  for (const [x, z, color, to] of [[0, -62, 0x2477ff, new THREE.Vector3(0, 1, 62)], [0, 62, 0xff4b5f, new THREE.Vector3(0, 1, -62)]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.28, 10, 48), material(color));
    ring.position.set(x, 2.1, z); ring.rotation.x = Math.PI / 2; world.group.add(ring);
    world.portals.push({ mesh: ring, to, radius: 5.5, cooldown: 0 });
  }

  for (const [x, z] of [[-18, 0], [18, 0]]) {
    const lift = makeBox('moving-lift', new THREE.Vector3(x, 2.1, z), new THREE.Vector3(13, 1.2, 13), 0xeaf6ff);
    const solid = world.solids[world.solids.length - 1];
    world.elevators.push({ mesh: lift, solid, baseY: 2.1, amp: 7, phase: x > 0 ? Math.PI : 0 });
  }
}

function createCharacterMesh(ch, isEnemy = false) {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.15, 2.1, 4, 10), material(ch.color));
  body.position.y = 2.25; body.castShadow = true; root.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.86, 18, 12), material(ch.accent));
  head.position.y = 4.15; head.castShadow = true; root.add(head);
  const aim = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.7, 12), material(isEnemy ? 0xff4b5f : 0x2477ff));
  aim.position.set(0, 3.05, -1.35); aim.rotation.x = -Math.PI / 2; root.add(aim);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.06, 8, 36), material(isEnemy ? 0xff4b5f : 0x2477ff));
  ring.position.y = 0.14; ring.rotation.x = Math.PI / 2; root.add(ring);
  return root;
}

function spawnPlayer(id, charIndex, isLocal, pos) {
  const ch = CHARACTERS[charIndex % CHARACTERS.length];
  const player = {
    id, charIndex, ch, name: isLocal ? ch.name : `RIVAL ${id.slice(-2)}`, isLocal,
    hp: ch.hp, maxHp: ch.hp, pos: pos.clone(), vel: new THREE.Vector3(), yaw: isLocal ? 0 : Math.PI, pitch: -0.1,
    radius: 1.25, grounded: false, invuln: 0, shield: 0, speedBoost: 0, dodgeCd: 0, jumpCd: 0, attackCd: 0, skillCd: 0,
    aiT: 0, aiDir: new THREE.Vector2(1, 0), score: 0, dead: false, mesh: createCharacterMesh(ch, !isLocal)
  };
  player.mesh.position.copy(player.pos);
  scene.add(player.mesh);
  return player;
}

function resetRound() {
  for (const r of game.rivals.values()) scene.remove(r.mesh);
  game.rivals.clear();
  world.projectiles.forEach(p => scene.remove(p.mesh));
  world.projectiles.length = 0;
  world.temporary.forEach(o => { scene.remove(o.mesh); const idx = world.solids.indexOf(o.solid); if (idx >= 0) world.solids.splice(idx, 1); });
  world.temporary.length = 0;
  if (game.player) scene.remove(game.player.mesh);
  game.player = spawnPlayer(game.localId, game.selected, true, new THREE.Vector3(-16, 1.1, 44));
  input.yaw = 0; input.pitch = -0.18;
  if (net.mode === 'bot') {
    const botIndex = (game.selected + 1 + Math.floor(Math.random() * 4)) % CHARACTERS.length;
    game.rivals.set('bot', spawnPlayer('bot', botIndex, false, new THREE.Vector3(16, 1.1, -44)));
  }
  game.startAt = now(); game.elapsed = 0; game.winner = null; game.phase = 'playing';
}

function selectMode(mode) {
  net.mode = mode;
  document.querySelectorAll('.mode-card').forEach(b => b.classList.toggle('selected', b.dataset.mode === mode));
  dom.netStatus.textContent = mode === 'bot' ? 'AI Bot対戦: オフラインで即開始できます。' : mode === 'pass' ? '合言葉対戦: 友達と同じ合言葉で入ってください。先に入った人がホストになります。' : 'オンライン自動対戦: 公開PeerJSブローカーで接続します。';
}

function renderCharacterSelect() {
  dom.characterSelect.innerHTML = '';
  CHARACTERS.forEach((ch, i) => {
    const btn = document.createElement('button');
    btn.className = `char${i === game.selected ? ' selected' : ''}`;
    btn.innerHTML = `<i style="background:linear-gradient(135deg,#${ch.color.toString(16).padStart(6,'0')},#${ch.accent.toString(16).padStart(6,'0')})"></i><b>${ch.name}</b><small>${ch.attack.label}<br>${ch.skill.label}</small>`;
    btn.addEventListener('click', () => { game.selected = i; renderCharacterSelect(); });
    dom.characterSelect.appendChild(btn);
  });
}

function showPlayUi(show) {
  [dom.hud, dom.topTouch, dom.moveStick, dom.aimStick, dom.attackBtn, dom.skillBtn, dom.dodgeBtn, dom.jumpBtn, dom.tips].forEach(el => el.classList.toggle('hidden', !show));
  dom.boot.classList.toggle('hidden', show);
  dom.result.classList.add('hidden');
}

async function startGame() {
  showPlayUi(true);
  dom.modeLabel.textContent = net.mode === 'bot' ? 'AI' : net.mode === 'pass' ? 'ROOM' : 'ONLINE';
  resetRound();
  dom.tips.textContent = `${game.player.ch.name}: ${game.player.ch.skill.tip}  上半分ドラッグでも右スティックでもエイムできます。`;
  if (net.mode !== 'bot') setupNetwork().catch(err => {
    console.warn(err);
    dom.tips.textContent = `オンライン接続に失敗しました。AI Botに切替えます: ${err.message || err}`;
    net.mode = 'bot'; resetRound();
  });
}

function stopNetwork() {
  for (const c of net.conns.values()) c.close();
  net.conns.clear();
  if (net.peer) net.peer.destroy();
  net.peer = null; net.connected = false; net.isHost = false;
}

function cleanRoomCode(text) {
  return (text || 'quick').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'quick';
}

function hashCode(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

async function setupNetwork() {
  stopNetwork();
  if (!window.Peer) throw new Error('PeerJSが読み込めません');
  const roomText = net.mode === 'pass' ? cleanRoomCode(dom.roomCode.value) : 'quick-public';
  net.roomId = `${ROOM_PREFIX}${hashCode(roomText)}`;
  dom.tips.textContent = `接続中: ${roomText}`;

  await new Promise((resolve, reject) => {
    let settled = false;
    const hostPeer = new window.Peer(net.roomId, { debug: 0 });
    hostPeer.on('open', (id) => {
      if (settled) return; settled = true;
      net.peer = hostPeer; net.myPeerId = id; net.isHost = true; net.connected = true;
      dom.tips.textContent = `ルーム作成: ${roomText} / 友達は同じ合言葉で参加できます。`;
      hostPeer.on('connection', registerConnection);
      resolve();
    });
    hostPeer.on('error', () => {
      if (settled) return; settled = true;
      hostPeer.destroy();
      const peer = new window.Peer(undefined, { debug: 0 });
      peer.on('open', (id) => {
        net.peer = peer; net.myPeerId = id; net.isHost = false;
        const conn = peer.connect(net.roomId, { reliable: false });
        registerConnection(conn);
        dom.tips.textContent = `ルーム参加中: ${roomText}`;
        resolve();
      });
      peer.on('error', (e) => { if (!net.peer) reject(e); });
    });
  });
}

function registerConnection(conn) {
  conn.on('open', () => {
    net.conns.set(conn.peer, conn); net.connected = true;
    sendNet({ type: 'hello', id: game.localId, charIndex: game.selected, state: packPlayer(game.player) }, conn);
    dom.tips.textContent = `オンライン接続成功: ${net.conns.size + 1}人 / 最大4人`;
  });
  conn.on('data', (msg) => handleNet(msg, conn));
  conn.on('close', () => {
    net.conns.delete(conn.peer);
    for (const [id, p] of game.rivals) if (p.peer === conn.peer) { scene.remove(p.mesh); game.rivals.delete(id); }
  });
}

function sendNet(msg, target = null) {
  if (target) { if (target.open) target.send(msg); return; }
  for (const c of net.conns.values()) if (c.open) c.send(msg);
}

function packPlayer(p) {
  return { id: p.id, charIndex: p.charIndex, hp: p.hp, p: [p.pos.x, p.pos.y, p.pos.z], v: [p.vel.x, p.vel.y, p.vel.z], yaw: p.yaw, pitch: p.pitch, dead: p.dead };
}

function applyRemoteState(s, peer = '') {
  if (!s || s.id === game.localId) return;
  let p = game.rivals.get(s.id);
  if (!p) {
    p = spawnPlayer(s.id, s.charIndex || 0, false, new THREE.Vector3(s.p?.[0] || 16, s.p?.[1] || 1.1, s.p?.[2] || -44));
    p.peer = peer;
    game.rivals.set(s.id, p);
  }
  p.hp = s.hp; p.dead = !!s.dead; p.yaw = s.yaw || 0; p.pitch = s.pitch || 0;
  p.pos.set(s.p[0], s.p[1], s.p[2]); p.vel.set(s.v[0], s.v[1], s.v[2]);
}

function handleNet(msg, conn) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'hello') {
    applyRemoteState(msg.state, conn.peer);
    sendNet({ type: 'hello', id: game.localId, charIndex: game.selected, state: packPlayer(game.player) }, conn);
    if (net.isHost) sendNet({ type: 'relay', from: msg.id, state: msg.state });
  }
  if (msg.type === 'state') {
    applyRemoteState(msg.state, conn.peer);
    if (net.isHost) sendNet({ type: 'relay', from: msg.state.id, state: msg.state });
  }
  if (msg.type === 'relay') applyRemoteState(msg.state, conn.peer);
  if (msg.type === 'projectile') spawnProjectileFromNet(msg.projectile);
  if (msg.type === 'damage' && msg.target === game.localId) damagePlayer(game.player, msg.amount, msg.source || 'remote');
  if (msg.type === 'temporary') spawnTemporaryFromNet(msg.obj);
}

function networkTick(t) {
  if (net.mode === 'bot' || !net.peer || t - net.lastSend < 0.05 || !game.player) return;
  net.lastSend = t;
  sendNet({ type: 'state', state: packPlayer(game.player) });
}

function spawnProjectile(owner, dir, opt = {}) {
  const ch = owner.ch;
  const attack = ch.attack;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(attack.radius, 12, 8), material(ch.color));
  mesh.position.copy(owner.pos).add(new THREE.Vector3(0, 3.0, 0)).addScaledVector(dir, 1.6);
  mesh.castShadow = true; scene.add(mesh);
  const projectile = {
    id: `${owner.id}-${Math.random().toString(36).slice(2)}`, ownerId: owner.id, mesh,
    pos: mesh.position, vel: dir.clone().multiplyScalar(opt.speed || attack.speed), damage: opt.damage || attack.damage,
    radius: opt.radius || attack.radius, life: opt.life || attack.life, gravity: opt.gravity ?? attack.gravity,
    curve: opt.curve || 0, born: now(), reflected: false
  };
  world.projectiles.push(projectile);
  if (net.mode !== 'bot' && owner.isLocal) {
    sendNet({ type: 'projectile', projectile: { id: projectile.id, ownerId: owner.id, charIndex: owner.charIndex, p: [projectile.pos.x, projectile.pos.y, projectile.pos.z], v: [projectile.vel.x, projectile.vel.y, projectile.vel.z], damage: projectile.damage, radius: projectile.radius, life: projectile.life, gravity: projectile.gravity, curve: projectile.curve } });
  }
  return projectile;
}

function spawnProjectileFromNet(data) {
  if (!data || data.ownerId === game.localId || world.projectiles.some(p => p.id === data.id)) return;
  const ch = CHARACTERS[data.charIndex || 0];
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(data.radius || 1, 12, 8), material(ch.color));
  mesh.position.set(...data.p); mesh.castShadow = true; scene.add(mesh);
  world.projectiles.push({ id: data.id, ownerId: data.ownerId, mesh, pos: mesh.position, vel: new THREE.Vector3(...data.v), damage: data.damage, radius: data.radius, life: data.life, gravity: data.gravity, curve: data.curve || 0, born: now(), reflected: false });
}

function aimDirection(p) {
  const yaw = p.isLocal ? input.yaw : p.yaw;
  const pitch = p.isLocal ? input.pitch : p.pitch;
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(-pitch), Math.cos(yaw) * Math.cos(pitch)).normalize();
}

function doAttack(p) {
  if (!p || p.attackCd > 0 || p.dead) return;
  p.attackCd = p.ch.attack.cd;
  const dir = aimDirection(p);
  if (p.ch.id === 'prism') {
    spawnProjectile(p, dir, { curve: 2.3, life: 2.2 });
  } else if (p.ch.id === 'ao') {
    spawnProjectile(p, dir, { curve: p.isLocal ? input.aim.x * 7 : 3 });
  } else {
    spawnProjectile(p, dir);
  }
}

function doSkill(p) {
  if (!p || p.skillCd > 0 || p.dead) return;
  p.skillCd = p.ch.skill.cd;
  const dir = aimDirection(p);
  if (p.ch.id === 'sora') {
    p.vel.y = Math.max(p.vel.y, 13);
    p.vel.addScaledVector(dir, 18);
    p.invuln = Math.max(p.invuln, 0.35);
    burst(p.pos, 0x2477ff, 18);
  } else if (p.ch.id === 'aka') {
    const side = new THREE.Vector3(Math.cos(p.yaw || input.yaw), 0, -Math.sin(p.yaw || input.yaw));
    p.vel.addScaledVector(side, 24).y = 12;
    p.invuln = Math.max(p.invuln, 0.28);
    burst(p.pos, 0xff4b5f, 16);
  } else if (p.ch.id === 'shiro') {
    const place = p.pos.clone().addScaledVector(dir.setY(0).normalize(), 10);
    place.x = clamp(place.x, -64, 64); place.z = clamp(place.z, -64, 64); place.y = 3;
    createTemporaryPillar(place, p.isLocal);
  } else if (p.ch.id === 'ao') {
    const zone = { pos: p.pos.clone().addScaledVector(dir.setY(0).normalize(), 12), radius: 9, life: 5.8, strength: 17, ownerId: p.id };
    createGravityZone(zone, p.isLocal);
  } else if (p.ch.id === 'prism') {
    p.shield = 4.2;
    createPrismShield(p, p.isLocal);
  }
}

function createTemporaryPillar(pos, broadcast) {
  const mesh = makeBox('skill-pillar', pos, new THREE.Vector3(5, 6, 5), 0xffffff);
  const solid = world.solids[world.solids.length - 1];
  world.temporary.push({ mesh, solid, life: 8 });
  if (broadcast && net.mode !== 'bot') sendNet({ type: 'temporary', obj: { kind: 'pillar', p: [pos.x, pos.y, pos.z] } });
}

function spawnTemporaryFromNet(obj) {
  if (obj?.kind === 'pillar') createTemporaryPillar(new THREE.Vector3(...obj.p), false);
  if (obj?.kind === 'gravity') createGravityZone({ pos: new THREE.Vector3(...obj.p), radius: obj.radius || 9, life: obj.life || 5.8, strength: obj.strength || 17, ownerId: obj.ownerId || 'remote' }, false);
}

function createGravityZone(zone, broadcast) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(zone.radius, 0.18, 8, 64), new THREE.MeshStandardMaterial({ color: 0x00a8d8, transparent: true, opacity: 0.72, roughness: 0.38 }));
  mesh.position.copy(zone.pos); mesh.position.y = 0.35; mesh.rotation.x = Math.PI / 2; scene.add(mesh);
  zone.mesh = mesh; world.gravityZones.push(zone);
  if (broadcast && net.mode !== 'bot') sendNet({ type: 'temporary', obj: { kind: 'gravity', p: [zone.pos.x, zone.pos.y, zone.pos.z], radius: zone.radius, life: zone.life, strength: zone.strength, ownerId: zone.ownerId } });
}

function createPrismShield(p) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.2, 0.3), new THREE.MeshStandardMaterial({ color: 0xb7d7ff, transparent: true, opacity: 0.58, roughness: 0.25 }));
  mesh.name = 'prism-shield'; mesh.castShadow = true; scene.add(mesh);
  world.temporary.push({ mesh, follow: p, life: 4.2, shield: true });
}

function doDodge(p) {
  if (!p || p.dodgeCd > 0 || p.dead) return;
  p.dodgeCd = 2.6;
  const moveDir = new THREE.Vector3(input.move.x, 0, input.move.y);
  if (moveDir.lengthSq() < 0.05) moveDir.set(Math.sin(input.yaw), 0, Math.cos(input.yaw));
  else moveDir.applyAxisAngle(new THREE.Vector3(0,1,0), input.yaw).normalize();
  p.vel.addScaledVector(moveDir, 23); p.invuln = 0.32;
  burst(p.pos, 0x75d66a, 10);
}

function doJump(p) {
  if (!p || p.jumpCd > 0 || p.dead) return;
  if (p.grounded || p.pos.y < 6) {
    p.vel.y = p.ch.jump; p.jumpCd = p.grounded ? 0.28 : 1.2; p.grounded = false;
  }
}

function burst(pos, color, count) {
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 4), material(color));
    mesh.position.copy(pos).add(new THREE.Vector3(0, 2, 0)); scene.add(mesh);
    world.particles.push({ mesh, life: 0.45 + Math.random() * 0.35, vel: new THREE.Vector3((Math.random()-0.5)*12, Math.random()*8, (Math.random()-0.5)*12) });
  }
}

function getTargetsFor(projectile) {
  const targets = [];
  if (game.player && projectile.ownerId !== game.player.id) targets.push(game.player);
  for (const p of game.rivals.values()) if (projectile.ownerId !== p.id) targets.push(p);
  return targets;
}

function damagePlayer(p, amount, source) {
  if (!p || p.dead || p.invuln > 0) return;
  const final = p.shield > 0 ? Math.ceil(amount * 0.45) : amount;
  p.hp = clamp(p.hp - final, 0, p.maxHp);
  p.invuln = 0.12;
  burst(p.pos, source === 'bot' ? 0xff4b5f : 0x2477ff, 8);
  if (p.hp <= 0) { p.dead = true; p.mesh.visible = false; finishRound(p.isLocal ? 'lose' : 'win'); }
}

function updateProjectiles(dt) {
  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const pr = world.projectiles[i];
    pr.life -= dt;
    for (const z of world.gravityZones) {
      const flat = tmpV.set(z.pos.x - pr.pos.x, 0, z.pos.z - pr.pos.z);
      const d = flat.length();
      if (d < z.radius && d > 0.1) pr.vel.addScaledVector(flat.normalize(), z.strength * dt);
    }
    if (pr.curve) pr.vel.applyAxisAngle(new THREE.Vector3(0, 1, 0), pr.curve * dt * 0.22);
    pr.vel.y -= pr.gravity * dt;
    pr.pos.addScaledVector(pr.vel, dt);
    pr.mesh.scale.setScalar(1 + Math.sin((now() - pr.born) * 22) * 0.06);

    let remove = pr.life <= 0 || pr.pos.y < -3 || Math.abs(pr.pos.x) > 82 || Math.abs(pr.pos.z) > 82;
    for (const solid of world.solids) {
      if (pointInBox(pr.pos, solid, pr.radius)) { remove = true; burst(pr.pos, 0xcfe5ff, 5); break; }
    }
    if (!remove) {
      for (const t of getTargetsFor(pr)) {
        if (!t.dead && t.pos.distanceTo(pr.pos) < pr.radius + t.radius + 1.0) {
          damagePlayer(t, pr.damage, pr.ownerId);
          if (net.mode !== 'bot' && t.isLocal === false && game.player?.isLocal) sendNet({ type: 'damage', target: t.id, amount: pr.damage, source: game.localId });
          remove = true; break;
        }
      }
    }
    if (remove) { scene.remove(pr.mesh); world.projectiles.splice(i, 1); }
  }
}

function pointInBox(p, solid, pad = 0) {
  return Math.abs(p.x - solid.pos.x) <= solid.half.x + pad && Math.abs(p.z - solid.pos.z) <= solid.half.z + pad && p.y >= solid.pos.y - solid.half.y - pad && p.y <= solid.pos.y + solid.half.y + pad;
}

function resolvePlayerPhysics(p, dt) {
  if (p.dead) return;
  p.vel.y -= 30 * dt;
  p.vel.multiplyScalar(1 - Math.min(dt * 1.5, 0.08));
  p.pos.addScaledVector(p.vel, dt);
  p.grounded = false;

  if (p.pos.y <= 1.1) { p.pos.y = 1.1; p.vel.y = Math.max(0, p.vel.y); p.grounded = true; }
  p.pos.x = clamp(p.pos.x, -ARENA_HALF, ARENA_HALF);
  p.pos.z = clamp(p.pos.z, -ARENA_HALF, ARENA_HALF);

  for (const solid of world.solids) {
    const dx = p.pos.x - solid.pos.x;
    const dz = p.pos.z - solid.pos.z;
    const overlapX = solid.half.x + p.radius - Math.abs(dx);
    const overlapZ = solid.half.z + p.radius - Math.abs(dz);
    const top = solid.pos.y + solid.half.y;
    const bottom = solid.pos.y - solid.half.y;
    const withinY = p.pos.y > bottom - 0.5 && p.pos.y < top + 2.2;
    if (overlapX > 0 && overlapZ > 0 && withinY) {
      if (p.vel.y <= 0 && p.pos.y > top - 0.2) { p.pos.y = top + 1.1; p.vel.y = 0; p.grounded = true; }
      else if (overlapX < overlapZ) p.pos.x += Math.sign(dx || 1) * overlapX;
      else p.pos.z += Math.sign(dz || 1) * overlapZ;
    }
  }

  for (const pad of world.pads) {
    pad.cooldown = Math.max(0, pad.cooldown - dt);
    if (pad.cooldown <= 0 && p.pos.distanceTo(pad.mesh.position) < pad.radius) {
      if (pad.type === 'jump') p.vel.y = 24;
      if (pad.type === 'speed') p.speedBoost = 2.5;
      pad.cooldown = 1.2; burst(p.pos, pad.type === 'jump' ? 0x2477ff : 0xffd467, 12);
    }
  }
  for (const portal of world.portals) {
    portal.cooldown = Math.max(0, portal.cooldown - dt);
    if (portal.cooldown <= 0 && p.pos.distanceTo(portal.mesh.position) < portal.radius) {
      p.pos.copy(portal.to); p.vel.z *= -0.5; portal.cooldown = 2; burst(p.pos, 0x7c6bff, 18);
    }
  }
}

function updatePlayer(p, dt) {
  if (!p) return;
  ['attackCd', 'skillCd', 'dodgeCd', 'jumpCd', 'invuln', 'shield', 'speedBoost'].forEach(k => p[k] = Math.max(0, p[k] - dt));
  if (p.isLocal && !p.dead) {
    p.yaw = input.yaw; p.pitch = input.pitch;
    const desired = new THREE.Vector3(input.move.x, 0, input.move.y);
    if (desired.lengthSq() > 0.01) {
      desired.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), input.yaw);
      const speed = p.ch.speed * (p.speedBoost > 0 ? 1.45 : 1);
      p.vel.x = lerp(p.vel.x, desired.x * speed, Math.min(1, dt * 10));
      p.vel.z = lerp(p.vel.z, desired.z * speed, Math.min(1, dt * 10));
    }
    if (input.attackHeld) doAttack(p);
    if (input.skillHeld) doSkill(p);
  }
  resolvePlayerPhysics(p, dt);
  p.mesh.position.copy(p.pos);
  p.mesh.rotation.y = p.yaw;
  p.mesh.visible = !p.dead;
}

function updateAi(bot, dt) {
  if (!bot || bot.dead || !game.player || game.player.dead) return;
  bot.aiT -= dt;
  const toMe = tmpV.subVectors(game.player.pos, bot.pos);
  const dist = toMe.length();
  bot.yaw = Math.atan2(toMe.x, toMe.z);
  bot.pitch = clamp(-Math.atan2((game.player.pos.y + 1.2) - (bot.pos.y + 2), Math.max(1, Math.hypot(toMe.x, toMe.z))), -0.72, 0.42);
  if (bot.aiT <= 0) {
    bot.aiT = 0.45 + Math.random() * 0.75;
    const angle = bot.yaw + (Math.random() > 0.5 ? Math.PI / 2 : -Math.PI / 2) + (Math.random() - 0.5) * 0.5;
    bot.aiDir.set(Math.sin(angle), Math.cos(angle));
    if (Math.random() < 0.25) doJump(bot);
    if (Math.random() < 0.18) doSkill(bot);
  }
  const rangeBias = dist > 24 ? 1 : dist < 11 ? -1 : 0.25;
  bot.vel.x = lerp(bot.vel.x, (bot.aiDir.x + Math.sin(bot.yaw) * rangeBias) * bot.ch.speed * 0.78, dt * 3.6);
  bot.vel.z = lerp(bot.vel.z, (bot.aiDir.y + Math.cos(bot.yaw) * rangeBias) * bot.ch.speed * 0.78, dt * 3.6);
  if (dist < 38 && Math.random() < dt * 1.65) doAttack(bot);
}

function updateWorld(dt, t) {
  for (const e of world.elevators) {
    const y = e.baseY + Math.sin(t * 0.85 + e.phase) * e.amp + e.amp;
    e.mesh.position.y = y; e.solid.pos.y = y; e.solid.top = y + e.solid.half.y;
  }
  for (let i = world.gravityZones.length - 1; i >= 0; i--) {
    const z = world.gravityZones[i]; z.life -= dt; z.mesh.rotation.z += dt * 2.5; z.mesh.material.opacity = clamp(z.life / 5, 0.15, 1);
    if (z.life <= 0) { scene.remove(z.mesh); world.gravityZones.splice(i, 1); }
  }
  for (let i = world.temporary.length - 1; i >= 0; i--) {
    const o = world.temporary[i]; o.life -= dt;
    if (o.follow) {
      const yaw = o.follow.yaw;
      o.mesh.position.copy(o.follow.pos).add(new THREE.Vector3(Math.sin(yaw) * 2.3, 2.7, Math.cos(yaw) * 2.3));
      o.mesh.rotation.y = yaw;
    }
    if (o.life <= 0) {
      scene.remove(o.mesh); if (o.solid) { const idx = world.solids.indexOf(o.solid); if (idx >= 0) world.solids.splice(idx, 1); }
      world.temporary.splice(i, 1);
    }
  }
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const p = world.particles[i]; p.life -= dt; p.vel.y -= 16 * dt; p.mesh.position.addScaledVector(p.vel, dt); p.mesh.scale.setScalar(Math.max(0.05, p.life * 1.7));
    if (p.life <= 0) { scene.remove(p.mesh); world.particles.splice(i, 1); }
  }
}

function updateCamera(dt) {
  if (!game.player) return;
  const p = game.player;
  const yaw = input.yaw;
  const back = new THREE.Vector3(-Math.sin(yaw) * 8, 5.8, -Math.cos(yaw) * 8);
  const side = new THREE.Vector3(Math.cos(yaw) * 2.2, 0, -Math.sin(yaw) * 2.2);
  const desired = p.pos.clone().add(back).add(side).add(new THREE.Vector3(0, clamp(-input.pitch * 8, -2, 5), 0));
  camera.position.lerp(desired, Math.min(1, dt * 9));
  const look = p.pos.clone().add(new THREE.Vector3(Math.sin(yaw) * 12, 3.1 + -input.pitch * 8, Math.cos(yaw) * 12));
  camera.lookAt(look);
}

function updateHud() {
  if (!game.player) return;
  const rival = [...game.rivals.values()].find(p => !p.dead) || [...game.rivals.values()][0];
  dom.myName.textContent = game.player.ch.name;
  dom.enemyName.textContent = rival ? rival.ch.name : 'WAITING';
  dom.myHp.max = game.player.maxHp; dom.myHp.value = Math.max(0, game.player.hp);
  dom.enemyHp.max = rival?.maxHp || 100; dom.enemyHp.value = Math.max(0, rival?.hp || 0);
  const remain = Math.max(0, ROUND_SECONDS - game.elapsed);
  dom.timeLeft.textContent = `${Math.floor(remain / 60)}:${String(Math.ceil(remain % 60)).padStart(2, '0')}`;
  dom.attackBtn.classList.toggle('cooling', game.player.attackCd > 0);
  dom.skillBtn.classList.toggle('cooling', game.player.skillCd > 0);
  dom.dodgeBtn.classList.toggle('cooling', game.player.dodgeCd > 0);
}

function finishRound(result) {
  if (game.winner) return;
  game.winner = result; game.phase = 'ended';
  dom.result.classList.remove('hidden');
  dom.resultTitle.textContent = result === 'win' ? 'WIN!' : result === 'lose' ? 'LOSE...' : 'DRAW';
  const rival = [...game.rivals.values()][0];
  dom.resultText.textContent = result === 'win' ? '3Dの高さ・遮蔽物・回避を使って勝利しました。もう一回いけます。' : result === 'lose' ? '次はジャンプ台、柱、空中回避で射線をずらそう。' : `時間切れ。HP差: ${Math.round(game.player.hp)} vs ${Math.round(rival?.hp || 0)}`;
}

function checkRoundEnd() {
  if (game.phase !== 'playing') return;
  game.elapsed = now() - game.startAt;
  const liveRivals = [...game.rivals.values()].filter(p => !p.dead);
  if (game.player.dead) finishRound('lose');
  else if (liveRivals.length === 0 && game.rivals.size > 0) finishRound('win');
  else if (game.elapsed >= ROUND_SECONDS) {
    const bestRivalHp = Math.max(0, ...[...game.rivals.values()].map(p => p.hp));
    finishRound(game.player.hp > bestRivalHp ? 'win' : game.player.hp < bestRivalHp ? 'lose' : 'draw');
  }
}

function loop() {
  const t = now();
  const dt = Math.min(0.033, t - game.lastFrame);
  game.lastFrame = t;
  requestAnimationFrame(loop);
  if (game.phase === 'playing' || game.phase === 'ended') {
    updateWorld(dt, t);
    updatePlayer(game.player, dt);
    for (const p of game.rivals.values()) { if (net.mode === 'bot' && p.id === 'bot') updateAi(p, dt); updatePlayer(p, dt); }
    updateProjectiles(dt);
    updateCamera(dt);
    networkTick(t);
    updateHud();
    checkRoundEnd();
  }
  renderer.render(scene, camera);
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}

function joystick(el, key, opts = {}) {
  const knob = el.querySelector('div');
  let active = null;
  const max = opts.max || 44;
  const center = () => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  el.addEventListener('pointerdown', (e) => { active = e.pointerId; el.setPointerCapture(active); move(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === active) move(e); });
  const end = () => { active = null; input[key].x = 0; input[key].y = 0; knob.style.transform = 'translate(0,0)'; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  function move(e) {
    const c = center(); const dx = clamp(e.clientX - c.x, -max, max); const dy = clamp(e.clientY - c.y, -max, max);
    const len = Math.hypot(dx, dy); const scale = len > max ? max / len : 1;
    input[key].x = (dx * scale) / max; input[key].y = -(dy * scale) / max;
    knob.style.transform = `translate(${dx * scale}px,${dy * scale}px)`;
    if (key === 'aim') { input.yaw -= input[key].x * 0.035; input.pitch = clamp(input.pitch + input[key].y * 0.018, -0.78, 0.42); }
  }
}

function setupInput() {
  joystick(dom.moveStick, 'move'); joystick(dom.aimStick, 'aim');
  dom.attackBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); input.attackHeld = true; doAttack(game.player); });
  dom.attackBtn.addEventListener('pointerup', () => { input.attackHeld = false; }); dom.attackBtn.addEventListener('pointercancel', () => { input.attackHeld = false; });
  dom.skillBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); input.skillHeld = true; doSkill(game.player); });
  dom.skillBtn.addEventListener('pointerup', () => { input.skillHeld = false; }); dom.skillBtn.addEventListener('pointercancel', () => { input.skillHeld = false; });
  dom.dodgeBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); doDodge(game.player); });
  dom.jumpBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); doJump(game.player); });
  window.addEventListener('pointerdown', (e) => {
    if (game.phase !== 'playing' || e.target.closest('button,.stick,.panel,input')) return;
    if (e.clientY < innerHeight * 0.55) { input.topPointer = e.pointerId; input.lastPointer = { x: e.clientX, y: e.clientY }; }
  });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== input.topPointer || !input.lastPointer) return;
    const dx = e.clientX - input.lastPointer.x; const dy = e.clientY - input.lastPointer.y;
    input.yaw -= dx * 0.0065; input.pitch = clamp(input.pitch - dy * 0.0045, -0.78, 0.42);
    input.lastPointer = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointerup', (e) => { if (e.pointerId === input.topPointer) { input.topPointer = null; input.lastPointer = null; } });
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'w') input.move.y = 1; if (k === 's') input.move.y = -1; if (k === 'a') input.move.x = -1; if (k === 'd') input.move.x = 1;
    if (k === ' ') doJump(game.player); if (k === 'shift') doDodge(game.player); if (k === 'e') doSkill(game.player); if (k === 'j') doAttack(game.player);
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if ((k === 'w' && input.move.y > 0) || (k === 's' && input.move.y < 0)) input.move.y = 0;
    if ((k === 'd' && input.move.x > 0) || (k === 'a' && input.move.x < 0)) input.move.x = 0;
  });
}

function initUi() {
  selectMode('bot'); renderCharacterSelect();
  document.querySelectorAll('.mode-card').forEach(btn => btn.addEventListener('click', () => selectMode(btn.dataset.mode)));
  dom.startBtn.addEventListener('click', startGame);
  dom.againBtn.addEventListener('click', () => { dom.result.classList.add('hidden'); resetRound(); });
  dom.menuBtn.addEventListener('click', () => { stopNetwork(); game.phase = 'menu'; showPlayUi(false); });
}

buildArena();
resize();
setupInput();
initUi();
window.addEventListener('resize', resize);
requestAnimationFrame(loop);
