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

/**
 * Find the nearest stationary spacecraft (speed === 0 or vx/vy === 0) and attach the tether to it.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null }} tether
 * @param {Array<{ id?: string, x: number, y: number, speed?: number, vx?: number, vy?: number }>} spacecraft
 * @returns {{ attached: boolean, target: { id?: string, x: number, y: number } | null, distance: number | null, angle: number }}
 */
export function attachTetherToStationary(tether, spacecraft) {
  const stationary = spacecraft.filter((craft) => {
    if (typeof craft.speed === 'number') return craft.speed === 0;
    if (typeof craft.vx === 'number' || typeof craft.vy === 'number') {
      return (craft.vx ?? 0) === 0 && (craft.vy ?? 0) === 0;
    }
    return false;
  });

  const nearest = findNearestSpacecraft(tether, stationary);
  if (!nearest) {
    tether.attachedTo = null;
    return { attached: false, target: null, distance: null, angle: tether.angle };
  }

  tether.angle = nearest.angle;
  tether.length = nearest.distance;
  tether.attachedTo = nearest.craft.id ?? 'STATIONARY';

  return {
    attached: true,
    target: nearest.craft,
    distance: nearest.distance,
    angle: nearest.angle,
  };
}

/**
 * Reel in the tether to pull its anchor/tip toward the attached spacecraft.
 * @param {{ x: number, y: number, angle: number, length: number, reelSpeed?: number, minLength?: number }} tether
 * @param {{ x: number, y: number }} target
 * @param {number} dt Delta time in seconds
 * @returns {{ reached: boolean, remainingDistance: number, length: number }}
 */
export function reelInTether(tether, target, dt = 1 / 60) {
  const dx = target.x - tether.x;
  const dy = target.y - tether.y;
  const distance = Math.hypot(dx, dy);
  const reelSpeed = tether.reelSpeed ?? 120;
  const minLength = tether.minLength ?? 0;

  if (distance <= minLength) {
    tether.length = Math.max(0, distance);
    return { reached: true, remainingDistance: distance, length: tether.length };
  }

  const angle = Math.atan2(dy, dx);
  const step = Math.min(distance - minLength, reelSpeed * dt);

  tether.angle = angle;
  tether.x += Math.cos(angle) * step;
  tether.y += Math.sin(angle) * step;
  tether.length = Math.max(minLength, distance - step);

  const remainingDistance = Math.hypot(target.x - tether.x, target.y - tether.y);
  return {
    reached: remainingDistance <= minLength + 0.001,
    remainingDistance,
    length: tether.length,
  };
}

/**
 * Release the attached tether and guide the craft to land safely on a landing pad.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, landingSpeed?: number }} tether
 * @param {{ x: number, y: number }} landingPad
 * @param {number} dt Delta time in seconds
 * @returns {{ released: boolean, landed: boolean, remainingDistance: number, speed: number }}
 */
export function releaseAndLand(tether, landingPad, dt = 1 / 60) {
  tether.attachedTo = null;
  tether.length = 0;

  const dx = landingPad.x - tether.x;
  const dy = landingPad.y - tether.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= 0.5) {
    tether.x = landingPad.x;
    tether.y = landingPad.y;
    return { released: true, landed: true, remainingDistance: 0, speed: 0 };
  }

  const maxSpeed = tether.landingSpeed ?? 80;
  // Soften approach speed when close to the pad
  const speed = Math.min(maxSpeed, Math.max(12, distance * 1.5));
  const step = Math.min(distance, speed * dt);
  const angle = Math.atan2(dy, dx);

  tether.angle = angle;
  tether.x += Math.cos(angle) * step;
  tether.y += Math.sin(angle) * step;

  const remainingDistance = Math.hypot(landingPad.x - tether.x, landingPad.y - tether.y);
  const landed = remainingDistance <= 0.5;
  if (landed) {
    tether.x = landingPad.x;
    tether.y = landingPad.y;
  }

  return {
    released: true,
    landed,
    remainingDistance: landed ? 0 : remainingDistance,
    speed: landed ? 0 : speed,
  };
}

/**
 * Cross from one stationary spacecraft to another, attaching upon arrival.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, crossSpeed?: number }} tether
 * @param {{ id?: string, x: number, y: number }} spacecraftA
 * @param {{ id?: string, x: number, y: number }} spacecraftB
 * @param {number} dt Delta time in seconds
 * @returns {{ crossed: boolean, attachedTo: string | null, remainingDistance: number, angle: number }}
 */
export function crossBetweenStationary(tether, spacecraftA, spacecraftB, dt = 1 / 60) {
  const dx = spacecraftB.x - tether.x;
  const dy = spacecraftB.y - tether.y;
  const distance = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const crossSpeed = tether.crossSpeed ?? 140;

  if (distance <= 0.5) {
    tether.x = spacecraftB.x;
    tether.y = spacecraftB.y;
    tether.angle = angle;
    tether.length = 0;
    tether.attachedTo = spacecraftB.id ?? 'SPACECRAFT_B';
    return {
      crossed: true,
      attachedTo: tether.attachedTo,
      remainingDistance: 0,
      angle,
    };
  }

  // Release from spacecraftA while crossing toward spacecraftB
  tether.attachedTo = null;
  const step = Math.min(distance, crossSpeed * dt);
  tether.angle = angle;
  tether.x += Math.cos(angle) * step;
  tether.y += Math.sin(angle) * step;
  tether.length = Math.max(0, distance - step);

  const remainingDistance = Math.hypot(spacecraftB.x - tether.x, spacecraftB.y - tether.y);
  const crossed = remainingDistance <= 0.5;
  if (crossed) {
    tether.x = spacecraftB.x;
    tether.y = spacecraftB.y;
    tether.length = 0;
    tether.attachedTo = spacecraftB.id ?? 'SPACECRAFT_B';
  }

  return {
    crossed,
    attachedTo: tether.attachedTo,
    remainingDistance: crossed ? 0 : remainingDistance,
    angle,
  };
}

/**
 * Adjust tether length to control movement along the current tether angle relative to an anchor.
 * @param {{ x: number, y: number, angle: number, length: number, minLength?: number, maxLength?: number, adjustSpeed?: number }} tether
 * @param {number} targetLength
 * @param {{ x: number, y: number }} anchor
 * @param {number} dt Delta time in seconds
 * @returns {{ length: number, x: number, y: number, atTarget: boolean }}
 */
export function adjustTetherLength(tether, targetLength, anchor, dt = 1 / 60) {
  const minLength = tether.minLength ?? 20;
  const maxLength = tether.maxLength ?? 300;
  const adjustSpeed = tether.adjustSpeed ?? 100;

  const clampedTarget = Math.min(maxLength, Math.max(minLength, targetLength));
  const diff = clampedTarget - tether.length;
  const step = Math.sign(diff) * Math.min(Math.abs(diff), adjustSpeed * dt);

  tether.length += step;
  tether.x = anchor.x + Math.cos(tether.angle) * tether.length;
  tether.y = anchor.y + Math.sin(tether.angle) * tether.length;

  return {
    length: tether.length,
    x: tether.x,
    y: tether.y,
    atTarget: Math.abs(clampedTarget - tether.length) <= 0.001,
  };
}

/**
 * Swing around a pivot spacecraft using angular momentum.
 * @param {{ x: number, y: number, angle: number, length: number, angularVelocity?: number, vx?: number, vy?: number, damping?: number }} tether
 * @param {{ x: number, y: number }} pivotCraft
 * @param {number} dt Delta time in seconds
 * @returns {{ angle: number, x: number, y: number, angularVelocity: number, vx: number, vy: number }}
 */
export function swingAroundSpacecraft(tether, pivotCraft, dt = 1 / 60) {
  const radius = Math.max(1, tether.length);
  const damping = tether.damping ?? 1;

  if (typeof tether.angularVelocity !== 'number') {
    const vx = tether.vx ?? 0;
    const vy = tether.vy ?? 0;
    // Project linear velocity onto the tangent vector (-sin(angle), cos(angle))
    const tangentialSpeed = -Math.sin(tether.angle) * vx + Math.cos(tether.angle) * vy;
    tether.angularVelocity = tangentialSpeed / radius || 1.5;
  }

  tether.angularVelocity *= damping;
  tether.angle = normalizeAngle(tether.angle + tether.angularVelocity * dt);

  tether.x = pivotCraft.x + Math.cos(tether.angle) * radius;
  tether.y = pivotCraft.y + Math.sin(tether.angle) * radius;

  const tangentialSpeed = tether.angularVelocity * radius;
  tether.vx = -Math.sin(tether.angle) * tangentialSpeed;
  tether.vy = Math.cos(tether.angle) * tangentialSpeed;

  return {
    angle: tether.angle,
    x: tether.x,
    y: tether.y,
    angularVelocity: tether.angularVelocity,
    vx: tether.vx,
    vy: tether.vy,
  };
}

/**
 * Find the nearest slowly moving spacecraft (0 < speed <= maxSpeed) and attach the tether to it.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null }} tether
 * @param {Array<{ id?: string, x: number, y: number, speed?: number, vx?: number, vy?: number }>} spacecraft
 * @param {number} maxSpeed Maximum speed threshold to qualify as slowly moving
 * @returns {{ attached: boolean, target: { id?: string, x: number, y: number } | null, distance: number | null, angle: number, speed: number | null }}
 */
export function attachToSlowMovingSpacecraft(tether, spacecraft, maxSpeed = 50) {
  const getSpeed = (craft) => {
    if (typeof craft.speed === 'number') return Math.abs(craft.speed);
    if (typeof craft.vx === 'number' || typeof craft.vy === 'number') {
      return Math.hypot(craft.vx ?? 0, craft.vy ?? 0);
    }
    return 0;
  };

  const slowMoving = spacecraft.filter((craft) => {
    const s = getSpeed(craft);
    return s > 0 && s <= maxSpeed;
  });

  const nearest = findNearestSpacecraft(tether, slowMoving);
  if (!nearest) {
    tether.attachedTo = null;
    return { attached: false, target: null, distance: null, angle: tether.angle, speed: null };
  }

  tether.angle = nearest.angle;
  tether.length = nearest.distance;
  tether.attachedTo = nearest.craft.id ?? 'SLOW_MOVING';

  return {
    attached: true,
    target: nearest.craft,
    distance: nearest.distance,
    angle: nearest.angle,
    speed: getSpeed(nearest.craft),
  };
}

/**
 * Traverse toward a destination while steering around floating debris.
 * @param {{ x: number, y: number, angle: number, traverseSpeed?: number }} tether
 * @param {{ x: number, y: number }} destination
 * @param {Array<{ x: number, y: number, radius?: number }>} debris
 * @param {number} dt Delta time in seconds
 * @returns {{ arrived: boolean, remainingDistance: number, avoidedCount: number, x: number, y: number, angle: number }}
 */
export function traverseAvoidingDebris(tether, destination, debris = [], dt = 1 / 60) {
  const dx = destination.x - tether.x;
  const dy = destination.y - tether.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= 1) {
    tether.x = destination.x;
    tether.y = destination.y;
    return { arrived: true, remainingDistance: 0, avoidedCount: 0, x: tether.x, y: tether.y, angle: tether.angle };
  }

  let steerX = dx / distance;
  let steerY = dy / distance;
  let avoidedCount = 0;

  for (const item of debris) {
    const ox = tether.x - item.x;
    const oy = tether.y - item.y;
    const distToDebris = Math.hypot(ox, oy);
    const safeRadius = (item.radius ?? 16) + 28;

    if (distToDebris > 0 && distToDebris < safeRadius) {
      const strength = (safeRadius - distToDebris) / safeRadius;
      steerX += (ox / distToDebris) * strength * 2.2;
      steerY += (oy / distToDebris) * strength * 2.2;
      avoidedCount++;
    }
  }

  const steerMag = Math.hypot(steerX, steerY) || 1;
  const dirX = steerX / steerMag;
  const dirY = steerY / steerMag;

  const speed = tether.traverseSpeed ?? 130;
  const step = Math.min(distance, speed * dt);

  tether.angle = Math.atan2(dirY, dirX);
  tether.x += dirX * step;
  tether.y += dirY * step;

  const remainingDistance = Math.hypot(destination.x - tether.x, destination.y - tether.y);
  const arrived = remainingDistance <= 1;
  if (arrived) {
    tether.x = destination.x;
    tether.y = destination.y;
  }

  return {
    arrived,
    remainingDistance: arrived ? 0 : remainingDistance,
    avoidedCount,
    x: tether.x,
    y: tether.y,
    angle: tether.angle,
  };
}

/**
 * Cross a sequence of three spacecraft using the tether.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, crossIndex?: number, crossSpeed?: number }} tether
 * @param {Array<{ id?: string, x: number, y: number }>} spacecraftList Array of 3 spacecraft to cross in order
 * @param {number} dt Delta time in seconds
 * @returns {{ completed: boolean, currentIndex: number, attachedTo: string | null, remainingDistance: number }}
 */
export function crossThreeSpacecraft(tether, spacecraftList, dt = 1 / 60) {
  if (!Array.isArray(spacecraftList) || spacecraftList.length < 3) {
    return { completed: false, currentIndex: tether.crossIndex ?? 0, attachedTo: tether.attachedTo ?? null, remainingDistance: Infinity };
  }

  const index = tether.crossIndex ?? 0;
  if (index >= 2) {
    const finalCraft = spacecraftList[2];
    const dist = Math.hypot(finalCraft.x - tether.x, finalCraft.y - tether.y);
    if (dist <= 0.5) {
      return {
        completed: true,
        currentIndex: 2,
        attachedTo: tether.attachedTo ?? finalCraft.id ?? 'SPACECRAFT_3',
        remainingDistance: 0,
      };
    }
  }

  const fromCraft = spacecraftList[index];
  const toCraft = spacecraftList[Math.min(index + 1, 2)];
  const result = crossBetweenStationary(tether, fromCraft, toCraft, dt);

  if (result.crossed && index < 2) {
    tether.crossIndex = index + 1;
  }

  const completed = (tether.crossIndex ?? index) >= 2 && result.crossed;
  return {
    completed,
    currentIndex: tether.crossIndex ?? index,
    attachedTo: result.attachedTo,
    remainingDistance: result.remainingDistance,
  };
}

/**
 * Use the tether to cross a wide gap between two distant spacecraft.
 * Extends the tether across the gap to anchor on farCraft, then pulls across.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, gapAnchored?: boolean, gapMaxLength?: number, extendSpeed?: number, crossSpeed?: number }} tether
 * @param {{ id?: string, x: number, y: number }} startCraft
 * @param {{ id?: string, x: number, y: number }} farCraft
 * @param {number} dt Delta time in seconds
 * @returns {{ crossed: boolean, phase: 'extending' | 'crossing' | 'arrived', remainingDistance: number, length: number }}
 */
export function crossWideGap(tether, startCraft, farCraft, dt = 1 / 60) {
  const dx = farCraft.x - tether.x;
  const dy = farCraft.y - tether.y;
  const distance = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const maxGap = tether.gapMaxLength ?? 800;

  tether.angle = angle;

  if (distance <= 0.5) {
    tether.x = farCraft.x;
    tether.y = farCraft.y;
    tether.length = 0;
    tether.gapAnchored = false;
    tether.attachedTo = farCraft.id ?? 'FAR_CRAFT';
    return { crossed: true, phase: 'arrived', remainingDistance: 0, length: 0 };
  }

  // Phase 1: Extend tether across the wide gap to reach farCraft
  if (!tether.gapAnchored) {
    const extendSpeed = tether.extendSpeed ?? 260;
    const targetLength = Math.min(distance, maxGap);
    tether.length = Math.min(targetLength, tether.length + extendSpeed * dt);

    if (tether.length >= distance - 0.5) {
      tether.gapAnchored = true;
      tether.attachedTo = farCraft.id ?? 'FAR_CRAFT';
    } else {
      return {
        crossed: false,
        phase: 'extending',
        remainingDistance: distance,
        length: tether.length,
      };
    }
  }

  // Phase 2: Pull across the anchored tether
  const crossSpeed = tether.crossSpeed ?? 160;
  const step = Math.min(distance, crossSpeed * dt);
  tether.x += Math.cos(angle) * step;
  tether.y += Math.sin(angle) * step;
  tether.length = Math.max(0, distance - step);

  const remainingDistance = Math.hypot(farCraft.x - tether.x, farCraft.y - tether.y);
  const arrived = remainingDistance <= 0.5;
  if (arrived) {
    tether.x = farCraft.x;
    tether.y = farCraft.y;
    tether.length = 0;
    tether.gapAnchored = false;
  }

  return {
    crossed: arrived,
    phase: arrived ? 'arrived' : 'crossing',
    remainingDistance: arrived ? 0 : remainingDistance,
    length: tether.length,
  };
}

/**
 * Navigate between a list of moving spacecraft using predictive lead interception.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, navIndex?: number, navigateSpeed?: number }} tether
 * @param {Array<{ id?: string, x: number, y: number, vx?: number, vy?: number }>} spacecraftList
 * @param {number} dt Delta time in seconds
 * @returns {{ completed: boolean, currentIndex: number, targetId: string | null, remainingDistance: number, x: number, y: number, angle: number }}
 */
export function navigateBetweenMovingSpacecraft(tether, spacecraftList, dt = 1 / 60) {
  if (!Array.isArray(spacecraftList) || spacecraftList.length === 0) {
    return {
      completed: false,
      currentIndex: tether.navIndex ?? 0,
      targetId: null,
      remainingDistance: Infinity,
      x: tether.x,
      y: tether.y,
      angle: tether.angle,
    };
  }

  const index = Math.min(tether.navIndex ?? 0, spacecraftList.length - 1);
  const target = spacecraftList[index];
  const speed = tether.navigateSpeed ?? 165;

  const rawDist = Math.hypot(target.x - tether.x, target.y - tether.y);
  const leadTime = Math.min(0.4, rawDist / Math.max(speed, 1));
  const aimX = target.x + (target.vx ?? 0) * leadTime;
  const aimY = target.y + (target.vy ?? 0) * leadTime;

  const dx = aimX - tether.x;
  const dy = aimY - tether.y;
  const aimDist = Math.hypot(dx, dy) || 1;
  const angle = Math.atan2(dy, dx);
  const step = Math.min(rawDist, speed * dt);

  tether.angle = angle;
  tether.x += (dx / aimDist) * step;
  tether.y += (dy / aimDist) * step;

  const remainingDistance = Math.hypot(target.x - tether.x, target.y - tether.y);
  const reachedTarget = remainingDistance <= 2;

  if (reachedTarget) {
    tether.x = target.x;
    tether.y = target.y;
    tether.attachedTo = target.id ?? `CRAFT_${index + 1}`;
    if (index < spacecraftList.length - 1) {
      tether.navIndex = index + 1;
    }
  } else {
    tether.attachedTo = null;
  }

  const completed = reachedTarget && index === spacecraftList.length - 1;
  return {
    completed,
    currentIndex: tether.navIndex ?? index,
    targetId: target.id ?? `CRAFT_${index + 1}`,
    remainingDistance: reachedTarget ? 0 : remainingDistance,
    x: tether.x,
    y: tether.y,
    angle: tether.angle,
  };
}

/**
 * Reach a spacecraft when the tether has a limited maximum range.
 * Approaches until within maxRange, then extends the tether to attach.
 * @param {{ x: number, y: number, angle: number, length: number, maxLength?: number, attachedTo?: string | null, approachSpeed?: number, extendSpeed?: number }} tether
 * @param {{ id?: string, x: number, y: number }} target
 * @param {number} dt Delta time in seconds
 * @returns {{ reached: boolean, inRange: boolean, distance: number, maxRange: number, length: number, attachedTo: string | null }}
 */
export function reachWithLimitedRange(tether, target, dt = 1 / 60) {
  const maxRange = tether.maxLength ?? 200;
  const dx = target.x - tether.x;
  const dy = target.y - tether.y;
  const distance = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);

  tether.angle = angle;

  if (distance > maxRange) {
    const approachSpeed = tether.approachSpeed ?? 90;
    const step = Math.min(distance - maxRange, approachSpeed * dt);
    tether.x += Math.cos(angle) * step;
    tether.y += Math.sin(angle) * step;
    tether.length = 0;
    tether.attachedTo = null;

    const newDist = Math.hypot(target.x - tether.x, target.y - tether.y);
    return {
      reached: false,
      inRange: newDist <= maxRange,
      distance: newDist,
      maxRange,
      length: tether.length,
      attachedTo: null,
    };
  }

  const extendSpeed = tether.extendSpeed ?? 220;
  tether.length = Math.min(distance, tether.length + extendSpeed * dt);
  const reached = tether.length >= distance - 0.5;
  if (reached) {
    tether.length = distance;
    tether.attachedTo = target.id ?? 'TARGET';
  }

  return {
    reached,
    inRange: true,
    distance,
    maxRange,
    length: tether.length,
    attachedTo: tether.attachedTo ?? null,
  };
}

/**
 * Traverse toward a destination while predicting and evading fast-moving space debris.
 * @param {{ x: number, y: number, angle: number, traverseSpeed?: number }} tether
 * @param {{ x: number, y: number }} destination
 * @param {Array<{ x: number, y: number, vx?: number, vy?: number, radius?: number }>} debris
 * @param {number} dt Delta time in seconds
 * @returns {{ arrived: boolean, remainingDistance: number, evadedCount: number, x: number, y: number, angle: number }}
 */
export function avoidFastMovingDebris(tether, destination, debris = [], dt = 1 / 60) {
  const dx = destination.x - tether.x;
  const dy = destination.y - tether.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= 1) {
    tether.x = destination.x;
    tether.y = destination.y;
    return { arrived: true, remainingDistance: 0, evadedCount: 0, x: tether.x, y: tether.y, angle: tether.angle };
  }

  let steerX = dx / distance;
  let steerY = dy / distance;
  let evadedCount = 0;
  const lookahead = 0.6;

  for (const item of debris) {
    const vx = item.vx ?? 0;
    const vy = item.vy ?? 0;
    const predX = item.x + vx * lookahead;
    const predY = item.y + vy * lookahead;

    const ox = tether.x - predX;
    const oy = tether.y - predY;
    const predDist = Math.hypot(ox, oy);
    const safeRadius = (item.radius ?? 16) + 40;

    if (predDist > 0 && predDist < safeRadius) {
      const urgency = (safeRadius - predDist) / safeRadius;
      // Steer away from predicted debris position
      steerX += (ox / predDist) * urgency * 3.0;
      steerY += (oy / predDist) * urgency * 3.0;
      evadedCount++;
    }
  }

  const steerMag = Math.hypot(steerX, steerY) || 1;
  const dirX = steerX / steerMag;
  const dirY = steerY / steerMag;

  const speed = tether.traverseSpeed ?? 140;
  const step = Math.min(distance, speed * dt);

  tether.angle = Math.atan2(dirY, dirX);
  tether.x += dirX * step;
  tether.y += dirY * step;

  const remainingDistance = Math.hypot(destination.x - tether.x, destination.y - tether.y);
  const arrived = remainingDistance <= 1;
  if (arrived) {
    tether.x = destination.x;
    tether.y = destination.y;
  }

  return {
    arrived,
    remainingDistance: arrived ? 0 : remainingDistance,
    evadedCount,
    x: tether.x,
    y: tether.y,
    angle: tether.angle,
  };
}

/**
 * Release the tether at the optimal moment when tangential velocity aligns with the target.
 * @param {{ x: number, y: number, vx?: number, vy?: number, length: number, attachedTo?: string | null }} tether
 * @param {{ x: number, y: number }} target
 * @param {number} angleTolerance Maximum alignment error in radians to trigger release
 * @returns {{ released: boolean, alignmentError: number, vx: number, vy: number, targetAngle: number }}
 */
export function releaseAtOptimalMoment(tether, target, angleTolerance = 0.15) {
  const vx = tether.vx ?? 0;
  const vy = tether.vy ?? 0;
  const targetAngle = Math.atan2(target.y - tether.y, target.x - tether.x);

  const speed = Math.hypot(vx, vy);
  if (speed === 0) {
    return { released: false, alignmentError: Infinity, vx, vy, targetAngle };
  }

  const velocityAngle = Math.atan2(vy, vx);
  const alignmentError = Math.abs(normalizeAngle(targetAngle - velocityAngle));
  const released = alignmentError <= angleTolerance;

  if (released) {
    tether.attachedTo = null;
    tether.length = 0;
  }

  return {
    released,
    alignmentError,
    vx,
    vy,
    targetAngle,
  };
}

/**
 * Switch tether anchor mid-flight while preserving linear/angular momentum.
 * @param {{ x: number, y: number, angle: number, length: number, vx?: number, vy?: number, angularVelocity?: number, maxLength?: number, attachedTo?: string | null }} tether
 * @param {{ id?: string, x: number, y: number }} newAnchor
 * @param {number} maxSwitchRange Maximum range to latch onto the new anchor
 * @returns {{ switched: boolean, previousAnchor: string | null, newAnchorId: string | null, distance: number, angle: number, angularVelocity: number }}
 */
export function switchAnchorMidFlight(tether, newAnchor, maxSwitchRange = tether.maxLength ?? 260) {
  const previousAnchor = tether.attachedTo ?? null;
  const dx = tether.x - newAnchor.x;
  const dy = tether.y - newAnchor.y;
  const distance = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);

  if (distance > maxSwitchRange) {
    return {
      switched: false,
      previousAnchor,
      newAnchorId: null,
      distance,
      angle: tether.angle,
      angularVelocity: tether.angularVelocity ?? 0,
    };
  }

  const vx = tether.vx ?? 0;
  const vy = tether.vy ?? 0;
  const radius = Math.max(1, distance);
  const tangentialSpeed = -Math.sin(angle) * vx + Math.cos(angle) * vy;

  tether.angle = angle;
  tether.length = distance;
  tether.attachedTo = newAnchor.id ?? 'NEW_ANCHOR';
  tether.angularVelocity = tangentialSpeed / radius;

  return {
    switched: true,
    previousAnchor,
    newAnchorId: tether.attachedTo,
    distance,
    angle,
    angularVelocity: tether.angularVelocity,
  };
}

/**
 * Control angular swing around a moving spacecraft.
 * @param {{ x: number, y: number, angle: number, length: number, angularVelocity?: number, vx?: number, vy?: number, swingControlAccel?: number }} tether
 * @param {{ x: number, y: number, vx?: number, vy?: number }} movingCraft
 * @param {number} targetAngularSpeed Desired angular velocity in rad/s
 * @param {number} dt Delta time in seconds
 * @returns {{ angle: number, x: number, y: number, angularVelocity: number, vx: number, vy: number }}
 */
export function controlSwingAroundMovingCraft(tether, movingCraft, targetAngularSpeed = 2.0, dt = 1 / 60) {
  const radius = Math.max(1, tether.length);
  const accel = tether.swingControlAccel ?? 4.0;
  const currentOmega = tether.angularVelocity ?? 0;

  const diff = targetAngularSpeed - currentOmega;
  const step = Math.sign(diff) * Math.min(Math.abs(diff), accel * dt);
  tether.angularVelocity = currentOmega + step;

  tether.angle = normalizeAngle(tether.angle + tether.angularVelocity * dt);
  tether.x = movingCraft.x + Math.cos(tether.angle) * radius;
  tether.y = movingCraft.y + Math.sin(tether.angle) * radius;

  const tangentialSpeed = tether.angularVelocity * radius;
  tether.vx = (movingCraft.vx ?? 0) - Math.sin(tether.angle) * tangentialSpeed;
  tether.vy = (movingCraft.vy ?? 0) + Math.cos(tether.angle) * tangentialSpeed;

  return {
    angle: tether.angle,
    x: tether.x,
    y: tether.y,
    angularVelocity: tether.angularVelocity,
    vx: tether.vx,
    vy: tether.vy,
  };
}

/**
 * Navigate through a dense debris field by evaluating candidate steering angles for maximum clearance.
 * @param {{ x: number, y: number, angle: number, traverseSpeed?: number }} tether
 * @param {{ x: number, y: number }} destination
 * @param {Array<{ x: number, y: number, vx?: number, vy?: number, radius?: number }>} debris
 * @param {number} dt Delta time in seconds
 * @returns {{ arrived: boolean, remainingDistance: number, clearance: number, nearbyDebris: number, x: number, y: number, angle: number }}
 */
export function traverseDenseDebrisField(tether, destination, debris = [], dt = 1 / 60) {
  const dx = destination.x - tether.x;
  const dy = destination.y - tether.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= 1) {
    tether.x = destination.x;
    tether.y = destination.y;
    return { arrived: true, remainingDistance: 0, clearance: Infinity, nearbyDebris: 0, x: tether.x, y: tether.y, angle: tether.angle };
  }

  const goalAngle = Math.atan2(dy, dx);
  const candidateOffsets = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.5, -1.5];
  const probeDist = 45;
  const baseSpeed = tether.traverseSpeed ?? 120;

  let bestAngle = goalAngle;
  let bestScore = -Infinity;
  let bestClearance = Infinity;

  for (const offset of candidateOffsets) {
    const angle = normalizeAngle(goalAngle + offset);
    const probeX = tether.x + Math.cos(angle) * probeDist;
    const probeY = tether.y + Math.sin(angle) * probeDist;

    let minClearance = Infinity;
    for (const item of debris) {
      const ix = item.x + (item.vx ?? 0) * 0.3;
      const iy = item.y + (item.vy ?? 0) * 0.3;
      const c = Math.hypot(probeX - ix, probeY - iy) - (item.radius ?? 14);
      if (c < minClearance) minClearance = c;
    }

    const goalAlignment = Math.cos(offset);
    const clearanceScore = Math.min(minClearance, 80) / 80;
    const score = goalAlignment * 1.2 + clearanceScore * 2.0;

    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
      bestClearance = minClearance;
    }
  }

  const nearbyDebris = debris.filter((d) => Math.hypot(d.x - tether.x, d.y - tether.y) < 90).length;
  const speedScale = bestClearance < 25 ? 0.55 : 1.0;
  const step = Math.min(distance, baseSpeed * speedScale * dt);

  tether.angle = bestAngle;
  tether.x += Math.cos(bestAngle) * step;
  tether.y += Math.sin(bestAngle) * step;

  const remainingDistance = Math.hypot(destination.x - tether.x, destination.y - tether.y);
  const arrived = remainingDistance <= 1;
  if (arrived) {
    tether.x = destination.x;
    tether.y = destination.y;
  }

  return {
    arrived,
    remainingDistance: arrived ? 0 : remainingDistance,
    clearance: bestClearance,
    nearbyDebris,
    x: tether.x,
    y: tether.y,
    angle: tether.angle,
  };
}

/**
 * Chase and reach a spacecraft that is moving away from the tether.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, chaseSpeed?: number, extendSpeed?: number, maxLength?: number }} tether
 * @param {{ id?: string, x: number, y: number, vx?: number, vy?: number }} target
 * @param {number} dt Delta time in seconds
 * @returns {{ reached: boolean, closingSpeed: number, distance: number, length: number, attachedTo: string | null }}
 */
export function reachRecedingSpacecraft(tether, target, dt = 1 / 60) {
  const dx = target.x - tether.x;
  const dy = target.y - tether.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= 1) {
    tether.x = target.x;
    tether.y = target.y;
    tether.length = 0;
    tether.attachedTo = target.id ?? 'RECEDING_CRAFT';
    return { reached: true, closingSpeed: 0, distance: 0, length: 0, attachedTo: tether.attachedTo };
  }

  const dirX = dx / distance;
  const dirY = dy / distance;
  const targetAwaySpeed = (target.vx ?? 0) * dirX + (target.vy ?? 0) * dirY;
  const chaseSpeed = Math.max(tether.chaseSpeed ?? 180, targetAwaySpeed + 60);

  const step = Math.min(distance, chaseSpeed * dt);
  tether.angle = Math.atan2(dirY, dirX);
  tether.x += dirX * step;
  tether.y += dirY * step;

  const extendSpeed = tether.extendSpeed ?? 240;
  const maxLength = tether.maxLength ?? 260;
  const newDist = Math.hypot(target.x - tether.x, target.y - tether.y);
  tether.length = Math.min(maxLength, newDist, tether.length + extendSpeed * dt);

  const reached = newDist <= Math.max(1, tether.length);
  if (reached) {
    tether.attachedTo = target.id ?? 'RECEDING_CRAFT';
  }

  return {
    reached,
    closingSpeed: chaseSpeed - targetAwaySpeed,
    distance: newDist,
    length: tether.length,
    attachedTo: reached ? tether.attachedTo : null,
  };
}

/**
 * Complete a final crossing across five spacecraft using all tether skills, then release and land safely.
 * @param {{ x: number, y: number, angle: number, length: number, attachedTo?: string | null, finalIndex?: number, finalStage?: 'crossing' | 'landing' | 'completed' }} tether
 * @param {Array<{ id?: string, x: number, y: number, vx?: number, vy?: number }>} spacecraftList Array of 5 spacecraft
 * @param {Array<{ x: number, y: number, vx?: number, vy?: number, radius?: number }>} debris
 * @param {{ x: number, y: number }} landingPad
 * @param {number} dt Delta time in seconds
 * @returns {{ completed: boolean, stage: 'crossing' | 'landing' | 'completed', currentCraftIndex: number, attachedTo: string | null, remainingDistance: number }}
 */
export function completeFinalFiveCrossing(tether, spacecraftList, debris = [], landingPad = { x: 0, y: 0 }, dt = 1 / 60) {
  if (!Array.isArray(spacecraftList) || spacecraftList.length < 5) {
    return {
      completed: false,
      stage: tether.finalStage ?? 'crossing',
      currentCraftIndex: tether.finalIndex ?? 0,
      attachedTo: tether.attachedTo ?? null,
      remainingDistance: Infinity,
    };
  }

  const stage = tether.finalStage ?? 'crossing';
  if (stage === 'completed') {
    return {
      completed: true,
      stage: 'completed',
      currentCraftIndex: 4,
      attachedTo: null,
      remainingDistance: 0,
    };
  }

  if (stage === 'landing') {
    const landResult = releaseAndLand(tether, landingPad, dt);
    if (landResult.landed) {
      tether.finalStage = 'completed';
    }
    return {
      completed: landResult.landed,
      stage: tether.finalStage ?? 'landing',
      currentCraftIndex: 4,
      attachedTo: null,
      remainingDistance: landResult.remainingDistance,
    };
  }

  const index = Math.min(tether.finalIndex ?? 0, 4);
  const target = spacecraftList[index];
  const hasNearbyDebris = debris.some((d) => Math.hypot(d.x - tether.x, d.y - tether.y) < 100);

  let remainingDistance;
  let arrived = false;

  if (hasNearbyDebris) {
    const evade = avoidFastMovingDebris(tether, target, debris, dt);
    remainingDistance = evade.remainingDistance;
    arrived = evade.arrived;
  } else {
    const isMoving = (target.vx ?? 0) !== 0 || (target.vy ?? 0) !== 0;
    if (isMoving) {
      const nav = navigateBetweenMovingSpacecraft(tether, [target], dt);
      remainingDistance = nav.remainingDistance;
      arrived = remainingDistance <= 2;
    } else {
      const cross = crossBetweenStationary(tether, target, target, dt);
      remainingDistance = cross.remainingDistance;
      arrived = cross.crossed;
    }
  }

  if (arrived) {
    tether.attachedTo = target.id ?? `CRAFT_${index + 1}`;
    if (index < 4) {
      tether.finalIndex = index + 1;
    } else {
      tether.finalStage = 'landing';
    }
  }

  return {
    completed: false,
    stage: tether.finalStage ?? 'crossing',
    currentCraftIndex: tether.finalIndex ?? index,
    attachedTo: tether.attachedTo ?? null,
    remainingDistance,
  };
}
