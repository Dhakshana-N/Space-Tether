/**
 * Normalize an angle in radians to the range [-Math.PI, Math.PI].
 * @param {number} angle
 * @returns {number}
 */
export function normalizeAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * Find the nearest spacecraft to an origin point in 2D space.
 * @param {{ x: number, y: number }} origin
 * @param {Array<{ id?: string, x: number, y: number }>} spacecraft
 * @returns {{ craft: { id?: string, x: number, y: number }, distance: number, angle: number } | null}
 */
export function findNearestSpacecraft(origin, spacecraft) {
  let nearest = null;
  let minDistance = Infinity;

  for (const craft of spacecraft) {
    const dx = craft.x - origin.x;
    const dy = craft.y - origin.y;
    const distance = Math.hypot(dx, dy);

    if (distance < minDistance) {
      minDistance = distance;
      nearest = {
        craft,
        distance,
        angle: Math.atan2(dy, dx),
      };
    }
  }

  return nearest;
}

/**
 * Smoothly aim a tether toward the nearest spacecraft.
 * @param {{ x: number, y: number, angle: number, length: number, turnSpeed?: number, minLength?: number, maxLength?: number }} tether
 * @param {Array<{ id?: string, x: number, y: number }>} spacecraft
 * @param {number} dt Delta time in seconds
 * @returns {{ target: { id?: string, x: number, y: number } | null, distance: number | null, angle: number, locked: boolean }}
 */
export function aimTetherAtNearest(tether, spacecraft, dt = 1 / 60) {
  const nearest = findNearestSpacecraft(tether, spacecraft);
  if (!nearest) {
    return { target: null, distance: null, angle: tether.angle, locked: false };
  }

  const turnSpeed = tether.turnSpeed ?? 5.5;
  const minLength = tether.minLength ?? 70;
  const maxLength = tether.maxLength ?? 260;

  const diff = normalizeAngle(nearest.angle - tether.angle);
  const step = Math.sign(diff) * Math.min(Math.abs(diff), turnSpeed * dt);
  tether.angle = normalizeAngle(tether.angle + step);

  const desiredLength = Math.min(maxLength, Math.max(minLength, nearest.distance - 22));
  tether.length += (desiredLength - tether.length) * Math.min(1, dt * 6);

  return {
    target: nearest.craft,
    distance: nearest.distance,
    angle: nearest.angle,
    locked: Math.abs(diff) < 0.06,
  };
}
