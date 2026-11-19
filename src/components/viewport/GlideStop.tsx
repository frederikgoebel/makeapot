import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector3 } from 'three';

/** Below this rotation per frame (radians) the glide after letting go is stopped ... */
export const STOP_ANGLE = 5e-4;
/** ... and below this panning per frame (mm). */
export const STOP_PAN = 0.05;

interface Glider {
  target: Vector3;
  enableDamping: boolean;
  update: () => boolean;
  addEventListener: (type: string, fn: () => void) => void;
  removeEventListener: (type: string, fn: () => void) => void;
}

/** Is this frame's camera movement a glide slow enough to stop? */
export function slowGlide(angle: number, pan: number): boolean {
  return (angle > 0 || pan > 0) && angle < STOP_ANGLE && pan < STOP_PAN;
}

/**
 * The orbit controls' glide after letting go slows down by the same factor every frame and only
 * creeps towards zero, so the view never stands still and the picture never refines. Once the
 * camera moves less than STOP_ANGLE / STOP_PAN in a frame (not while dragging), the glide is
 * stopped: one update with damping off, which moves the rest of the glide (a fraction of a
 * degree) at once and sets the speeds to 0. The controls' speeds are private; this is the only
 * way to stop them from outside. Mount after the controls (runs after their update).
 */
export function GlideStop() {
  const controls = useThree((s) => s.controls) as unknown as Glider | null;
  const camera = useThree((s) => s.camera);
  const last = useRef({ dir: new Vector3(), target: new Vector3(), has: false, dragging: false });

  useEffect(() => {
    if (!controls) return;
    const l = last.current;
    const start = () => (l.dragging = true);
    const end = () => (l.dragging = false);
    controls.addEventListener('start', start);
    controls.addEventListener('end', end);
    return () => {
      controls.removeEventListener('start', start);
      controls.removeEventListener('end', end);
    };
  }, [controls]);

  useFrame(() => {
    if (!controls?.enableDamping) return;
    const l = last.current;
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (l.has && !l.dragging) {
      const angle = dir.angleTo(l.dir);
      const pan = controls.target.distanceTo(l.target);
      if (slowGlide(angle, pan)) {
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = true;
        dir.copy(camera.position).sub(controls.target).normalize();
      }
    }
    l.dir.copy(dir);
    l.target.copy(controls.target);
    l.has = true;
  }, -1);
  return null;
}
