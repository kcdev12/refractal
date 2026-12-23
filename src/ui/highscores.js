import * as THREE from 'three';
// Top-10 high score table, kept in localStorage between sessions.
const KEY = 'refractal.highscores.v1';
export const MAX = 10;

export function loadScores() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((e) => e && typeof e.s === 'number').slice(0, MAX) : [];
  } catch { return []; }
}

export function qualifies(score) {
  const list = loadScores();
  return score > 0 && (list.length < MAX || score > list[list.length - 1].s);
}

// Insert; returns the new entry's index in the table (or -1 if it fell off).
export function addScore(name, score) {
  const list = loadScores();
  const e = { n: (name || '???').toUpperCase().slice(0, 3), s: score, d: Date.now() };
  list.push(e);
  list.sort((a, b) => b.s - a.s || a.d - b.d);
  list.length = Math.min(list.length, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ }
  return list.indexOf(e);
}

export function tableHTML(highlight = -1) {
  const list = loadScores();
  if (!list.length) return '<div class="hs"><b>HIGH SCORES</b><div>no scores yet</div></div>';
  return `<div class="hs"><b>HIGH SCORES</b>${list.map((e, i) =>
    `<div class="${i === highlight ? 'me' : ''}"><span>${i + 1}.</span> <span>${e.n}</span> <span>${e.s}</span></div>`).join('')}</div>`;
}

// A small high score board standing beside the START pad at the start of a game (VR and desktop).
export class Board {
  constructor(scene) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 640;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  // Beside a point on the floor (the START pad), turned to face the player at `eye`.
  show(at, eye) {
    const list = loadScores();
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, 512, 640);
    g.fillStyle = 'rgba(15,0,35,0.78)';
    g.beginPath(); g.roundRect(4, 4, 504, 632, 30); g.fill();
    g.strokeStyle = 'rgba(255,227,107,0.6)'; g.lineWidth = 3; g.stroke();
    g.textAlign = 'center';
    g.fillStyle = '#ffe36b';
    g.font = 'bold 46px system-ui, sans-serif';
    g.fillText('HIGH SCORES', 256, 70);
    g.font = '36px ui-monospace, monospace';
    list.forEach((e, i) => {
      const y = 130 + i * 50;
      g.fillStyle = i === 0 ? '#ffe36b' : '#fff';
      g.textAlign = 'right'; g.fillText(`${i + 1}.`, 90, y);
      g.textAlign = 'left'; g.fillText(e.n, 110, y);
      g.textAlign = 'right'; g.fillText(String(e.s), 470, y);
    });
    if (!list.length) { g.fillStyle = '#ccd'; g.fillText('no scores yet', 256, 150); }
    this.tex.needsUpdate = true;
    const side = new THREE.Vector3().subVectors(at, eye).setY(0).normalize();
    side.set(side.z, 0, -side.x); // to the left of the pad as you face it
    this.mesh.position.copy(at).addScaledVector(side, -1.3).setY(at.y + 1.25);
    this.mesh.lookAt(eye.x, at.y + 1.25, eye.z);
    this.mesh.visible = true;
  }

  hide() { this.mesh.visible = false; }
}
