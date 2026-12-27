import * as THREE from 'three';
import { T } from './tuning.js';

// Style shots: where the gun is held relative to the head and torso when the trigger is pulled.
// Body frame: the head's position and its facing flattened onto the ground (so looking up or down
// doesn't change it). A style shot adds T.style.gain to that gun's combo instead of 1; a hit while
// airborne multiplies the gain by T.style.airMult (stacks: a style shot in the air adds 4).
//   cross: shooting across your body (the gun's hand crossed past the middle to the other side)
//   back:  behind the back or over the shoulder (aiming backward, hand not out in front)
//   hip:   from the hip (gun held low and close to the body)
// Desktop has no tracked hands, so only the airborne bonus applies there.
const _head = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _rel = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function styleOf(player, hand, aimDir) {
  const S = T.style;
  const out = { gain: 1, kind: null, air: false };
  if (!S.enabled) return out;
  out.air = !!player.airborne && S.airMult > 1; // off by default: being in the air is its own reward
  if (player.inXR && hand.entry) out.kind = poseKind(player, hand, aimDir);
  out.gain = (out.kind ? S.gain : 1) * (out.air ? S.airMult : 1);
  return out;
}

// Exported for tests: classify a hand position (world) + aim direction given the head pose.
export function classify(head, facing, handPos, aimDir, side) {
  const S = T.style;
  _f.set(facing.x, 0, facing.z);
  if (_f.lengthSq() < 1e-6) _f.set(0, 0, -1);
  _f.normalize();
  _r.crossVectors(_f, UP); // body right
  _rel.subVectors(handPos, head);
  const lat = _rel.dot(_r), fwd = _rel.dot(_f), up = _rel.y;
  const aimBack = aimDir.x * _f.x + aimDir.z * _f.z; // < 0: aiming behind you
  if (aimBack < S.backDot && fwd < 0.15) return 'back';
  if ((side === 'right' && lat < -S.cross) || (side === 'left' && lat > S.cross)) return 'cross';
  if (up < -S.hipDrop && Math.hypot(lat, fwd) < S.hipNear && fwd > -0.15) return 'hip';
  return null;
}

function poseKind(player, hand, aimDir) {
  player.camera.getWorldPosition(_head);
  const facing = player.camera.getWorldDirection(new THREE.Vector3());
  return classify(_head, facing, hand.pos, aimDir, hand.name);
}
