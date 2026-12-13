import { onReady } from '../shared/ready.js';

onReady(() => {
  const section = document.querySelector('#active-users');
  const fieldWrap = section?.querySelector('.presence-field-wrap');
  const canvas = fieldWrap?.querySelector('[data-presence-field]');
  const countElement = document.querySelector('[data-presence-count]');
  const counterElement = document.querySelector('.presence-counter');
  const statusElement = counterElement?.querySelector('.presence-status');

  if (!fieldWrap || !canvas || !countElement || !counterElement || !statusElement) return;

  const numberFormat = new Intl.NumberFormat('tr-TR');
  let demoCount = 400000;
  const setCount = (value) => {
    if (typeof value !== 'number' && typeof value !== 'string') return;
    if (typeof value === 'string' && value.trim() === '') return;
    const count = Number(value);
    if (!Number.isSafeInteger(count) || count < 0) return;

    demoCount = null;
    const formattedCount = numberFormat.format(count);
    displayCount(formattedCount);
    countElement.style.setProperty('--presence-count-fit', `calc(min(39vw, 320px) / ${formattedCount.length * 0.60})`);
    counterElement.setAttribute('aria-label', 'MEBİ’de şu anda aktif kişi sayısı');
    statusElement.textContent = 'Aktif kişi sayısı';
  };

  const hash = (column, row, seed = 0) => {
    const value = Math.sin((column + 19.19) * 127.1 + (row + 3.71) * 311.7 + seed * 74.7) * 43758.5453;
    return value - Math.floor(value);
  };

  const smoothstep = (low, high, value) => {
    const progress = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return progress * progress * (3 - 2 * progress);
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function displayCount(text) {
    const previous = countElement.textContent;
    const direction = text > previous ? 1 : -1;
    if (countElement.children.length !== text.length) {
      countElement.replaceChildren(...Array.from(text, char => {
        const slot = document.createElement('span');
        slot.textContent = char;
        return slot;
      }));
    }
    countElement.setAttribute('aria-label', text);
    Array.from(countElement.children).forEach((slot, index) => {
      if (slot.textContent === text[index]) return;
      slot.textContent = text[index];
      slot.getAnimations().forEach(animation => animation.cancel());
      if (!reducedMotion.matches) {
        slot.animate([
          { transform: `translateY(${direction * 24}%)`, opacity: 0.4 },
          { transform: 'translateY(0)', opacity: 1 },
        ], { duration: 280, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
      }
    });
  }

  displayCount(countElement.textContent);
  window.mebiActiveUsers = Object.freeze({ setCount });

  const context = canvas.getContext('2d', { alpha: true });
  if (!context) return;

  const hasFinePointer = window.matchMedia('(any-hover: hover) and (any-pointer: fine)');
  const pointer = { x: 0, y: 0, active: false, strength: 0 };
  const fullTurn = Math.PI * 2;
  const orbitSpeed = fullTurn / (6 * 60 * 1000); // radians per visible millisecond
  let width = 0;
  let height = 0;
  let coreRadius = 0;
  let fieldRadius = 0;
  let surface = [];
  let scrollColor = 0;
  let animationFrame = 0;
  let lastFrameTime = 0;
  let isVisible = false;
  let elapsed = 0;
  let nextDemoUpdate = 3000;

  // Interpolate the colors once, so settling particles don't flicker between hues.
  function palette(stops) {
    return Array.from({ length: 64 }, (_, index) => {
      const position = index / 63 * (stops.length - 1);
      const start = Math.min(stops.length - 2, Math.floor(position));
      const rgb = stops[start].map((value, channel) =>
        Math.round(value + (stops[start + 1][channel] - value) * (position - start)));
      return `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
    });
  }

  const crestColors = palette([[10, 181, 222], [57, 107, 240], [121, 76, 233], [255, 118, 48], [255, 172, 6]]);
  const bodyColors = palette([[34, 94, 229], [67, 68, 211], [158, 66, 216], [238, 67, 72], [255, 95, 9]]);
  const mistColors = palette([[82, 116, 221], [107, 104, 216], [167, 98, 210], [216, 78, 120], [231, 69, 46]]);

  // A closed string of coupled springs drives the surface. Keep past positions
  // so the same disturbance can keep travelling outward after the rim settles.
  const sectors = 96;
  const rows = 48;
  const stepMs = 1000 / 60;
  const historyLength = rows * 2;
  const history = new Float32Array(sectors * historyLength);
  const velocity = new Float32Array(sectors);
  let head = 0;
  let remainder = 0;
  let circulation = 0;
  let orientation = 0;
  let previousDirection = 0;
  let activeUntil = 0;

  function disturb(x, y, strength) {
    activeUntil = Math.max(activeUntil, elapsed + (strength > 0.1 ? 2200 : 650));
    const dx = (x - width / 2) / coreRadius;
    const dy = (y - height * 0.52) / (height * 0.18);
    const distance = Math.hypot(dx, dy);
    const focus = smoothstep(0.08, 0.92, distance);
    const direction = distance < 0.08 ? previousDirection : Math.atan2(dy, dx);
    const turn = Math.sin(direction - previousDirection);
    previousDirection = direction;
    circulation = Math.tanh(circulation + strength * (turn * 0.8 + 0.18));
    const rotation = elapsed * orbitSpeed;
    for (let i = 0; i < sectors; i++) {
      const angle = surface[i].angle + rotation;
      const proximity = Math.exp(3.4 * (Math.cos(angle - direction) - 1));
      const force = (1 - focus) * 8 + focus * (2.5 + 11 * proximity);
      const texture = 1 + 0.33 * Math.cos(4 * angle + orientation)
        + 0.2 * Math.sin(3 * angle - direction + elapsed * 0.002);
      const impulse = strength * force * texture;
      velocity[i] += impulse / (1 + Math.abs(velocity[i]) * 0.11);
    }
  }

  function advanceSurface(delta) {
    remainder += delta;
    while (remainder >= stepMs) {
      const current = head * sectors;
      head = (head + 1) % historyLength;
      const next = head * sectors;
      for (let i = 0; i < sectors; i++) {
        const center = history[current + i];
        const left = history[current + (i + sectors - 1) % sectors];
        const right = history[current + (i + 1) % sectors];
        const tension = (left + right - 2 * center) * 1000;
        velocity[i] += (tension - 38 * center - 4.7 * velocity[i]) / 60;
        history[next + i] = center + velocity[i] / 60;
      }
      orientation += circulation * 0.035;
      circulation *= 0.987;
      remainder -= stepMs;
    }
  }

  function draw(time) {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const rotation = reducedMotion.matches ? 0 : time * orbitSpeed;
    const phase = reducedMotion.matches ? 0 : time * 0.001;
    const flow = phase * 0.1;
    const centerX = width / 2;
    const centerY = height * 0.555;
    const hoverRadius = Math.min(138, coreRadius * 0.75);

    for (const strip of surface) {
      const { index, angle, cells } = strip;
      // Orbit in the surface plane so the projected ellipse and its center stay fixed.
      const sin = Math.sin(angle + rotation);
      const cos = Math.cos(angle + rotation);
      const drift = Math.sin(3 * angle + flow * 0.28 + orientation);
      const swell = Math.cos(5 * angle - flow * 0.39 - orientation * 0.7);
      const fold = 0.55 * swell + 0.32 * drift + 0.13 * Math.sin(8 * angle + flow * 0.51);
      const near = smoothstep(0.25, 0.85, sin);
      const lightAngle = 2 * angle - flow * 0.53 + drift;
      const ambientHue = 8 + scrollColor * 10 + 6 * drift;
      const tilt = height * (1 - near * 0.36);
      const clearance = height * (0.105 + near * 0.55);
      const contour = 1 + 0.048 * drift + 0.026 * swell;
      for (const cell of cells) {
        const { row, radius, radiusY, crest, fade, dots } = cell;
        const sample = (head + historyLength - row * 2) % historyLength;
        const signal = history[sample * sectors + index];
        const lift = Math.abs(signal) < 0.001 ? 0 : Math.tanh(signal);
        const energy = Math.min(1, Math.abs(lift) * 1.45);
        const heat = smoothstep(0.035, 0.72, lift);
        const current = Math.sin(row * 0.29 + lightAngle);
        const spread = contour + 0.023 * current + lift * 0.053;
        const radialX = radius * cos;
        const radialY = radiusY * sin;
        const tangentX = -radius * sin;
        const tangentY = radiusY * cos;
        const x = centerX + radialX * spread * (1 + sin * 0.08);
        const y = centerY + radialY * spread;
        let hover = 0;
        if (pointer.strength > 0.01 && Math.abs(pointer.x - x) < hoverRadius) {
          const distance = Math.hypot(pointer.x - x, pointer.y - y);
          hover = pointer.strength * (1 - smoothstep(0, hoverRadius, distance));
        }
        const resting = (0.038 + 0.022 * fold) * crest + current * 0.014;
        const amplitude = resting + hover * 0.034 + lift * (0.26 + fold * 0.103);
        const limit = y - clearance;
        const elevation = limit * Math.tanh(tilt * amplitude / limit);
        const cool = ambientHue + hover * 23 + 4 * current;
        const hue = Math.round(Math.max(0, cool) * (1 - heat) + (63 - row * 0.32) * heat);
        const ambient = 0.16 + 0.09 * current + crest * (0.24 + 0.12 * swell);
        const opacity = fade * Math.min(1, ambient + energy * 0.82 + hover * 0.38);
        if (opacity < 0.025) continue;

        context.fillStyle = cell.colors[hue];
        context.globalAlpha = opacity * cell.brightness;
        for (const dot of dots) {
          const flutter = Math.sin(dot.phase + phase * dot.speed);
          const dx = radialX * dot.radial + tangentX * dot.offset;
          const dy = radialY * dot.radial + tangentY * dot.offset + dot.jitter;
          const dotX = x + dx + flutter * (0.8 + energy * 4.1);
          const dotY = y + dy - elevation * dot.level + flutter * (0.9 + energy * 3.8);
          const size = dot.size * (1 + energy * 0.35);
          context.fillRect(dotX, dotY, size, size * (1 + energy * 0.42));
        }

        // Concentrate fine highlights along the travelling crest, leaving the
        // resting field untouched. Reuse the cell's samples without allocating.
        if (heat > 0.01) {
          context.fillStyle = crestColors[hue];
          context.globalAlpha = opacity * heat;
          const peak = y - elevation;
          for (const dot of dots) {
            const dx = (radialX * dot.radial + tangentX * dot.offset) * 0.64;
            const dy = (radialY * dot.radial + tangentY * dot.offset + dot.jitter) * 0.66;
            const size = dot.size * 0.94;
            context.fillRect(x - dx, peak - dy + elevation * (1 - dot.level) * 0.45, size, size);
          }
        }
      }
    }
    context.globalAlpha = 1;
  }

  function createStrip(index) {
    const angle = index * fullTurn / sectors;
    const cells = [];
    const compact = width < 640;
    const rowStep = compact ? 2 : 1;
    for (let row = 0; row < rows; row += rowStep) {
      const distance = row / (rows - 1);
      const radius = coreRadius + (fieldRadius - coreRadius) * distance;
      const radiusY = height * (0.173 + distance * 0.149);
      const fade = 1 - smoothstep(0.68, 1, distance);
      const crest = Math.exp(-distance * distance * 56);
      const count = Math.round(3 + crest * 6);
      const seed = index * rows + row;
      const tone = hash(seed, 0, 8);
      const colors = tone > 0.66 ? crestColors : tone > 0.26 ? bodyColors : mistColors;
      const dots = [];
      for (let i = 0; i < count; i++) {
        const offset = (hash(seed, i) - 0.5) * fullTurn / sectors;
        const depth = hash(seed, i, 1);
        const level = 1 - depth ** 2.3;
        const scatter = (hash(seed, i, 2) - 0.5) * (0.14 + 0.21 * depth);
        const innerDrift = row < 4 && depth > 0.75 ? (compact ? 0.08 : 0.32) * hash(seed, i, 7) : 0;
        dots.push({
          radial: scatter - innerDrift,
          offset,
          jitter: (hash(seed, i, 3) - 0.5) * height * 0.038,
          level,
          phase: hash(seed, i, 4) * fullTurn,
          speed: 0.35 + hash(seed, i, 5) * 0.84,
          size: (0.88 + hash(seed, i, 6) * 1.13) * (0.8 + level * 0.28),
        });
      }
      cells.push({ row, radius, radiusY, fade, crest, dots, colors, brightness: 0.66 + tone * 0.32 });
    }
    return { index, angle, cells };
  }

  function resize() {
    const bounds = fieldWrap.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    if (width === bounds.width && height === bounds.height && canvas.width === Math.round(width * pixelRatio)) return;
    width = bounds.width;
    height = bounds.height;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    fieldRadius = Math.min(width * 0.475, 720);
    coreRadius = Math.min(width * 0.30, Math.max(155, width * 0.153), 244);
    surface = Array.from({ length: sectors }, (_, index) => createStrip(index));
    return true;
  }

  const stopAnimation = () => {
    if (animationFrame) window.cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  };

  const animate = (time) => {
    animationFrame = 0;
    if (!isVisible || document.hidden || reducedMotion.matches) return;
    const delta = Math.min(64, Math.max(0, time - lastFrameTime));
    // Use the display cadence during interaction, then halve the drawing work at rest.
    const fps = elapsed < activeUntil ? 60 : 30;
    if (time - lastFrameTime >= 1000 / fps - 1) {
      pointer.strength += (Number(pointer.active) - pointer.strength) * (1 - Math.exp(-delta / 220));
      elapsed += delta;
      advanceSurface(delta);
      if (demoCount !== null && elapsed >= nextDemoUpdate) {
        const change = 1 + Math.floor(Math.random() * 19);
        demoCount += Math.random() < 0.5 ? change : -change;
        displayCount(numberFormat.format(demoCount));
        nextDemoUpdate = elapsed + 3000;
      }
      draw(elapsed);
      lastFrameTime = time;
    }
    animationFrame = window.requestAnimationFrame(animate);
  };

  const updateScrollColor = () => {
    if (!isVisible || reducedMotion.matches) return;
    const { top, height: fieldHeight } = fieldWrap.getBoundingClientRect();
    const center = top + fieldHeight * 0.5;
    scrollColor = 1 - smoothstep(0, window.innerHeight, center);
  };

  const updateAnimation = () => {
    stopAnimation();
    if (!isVisible || document.hidden || reducedMotion.matches) {
      pointer.active = false;
      pointer.strength = 0;
      if (reducedMotion.matches) {
        scrollColor = 0;
        history.fill(0);
        velocity.fill(0);
        circulation = 0;
        orientation = 0;
        activeUntil = 0;
      }
    }
    if (!isVisible || document.hidden) return;
    // Defer building the particle grid until the section actually enters view.
    resize();
    updateScrollColor();
    lastFrameTime = performance.now();
    draw(elapsed);
    if (!reducedMotion.matches) {
      animationFrame = window.requestAnimationFrame(animate);
    }
  };

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      updateAnimation();
    }, { threshold: 0.01 });
    observer.observe(fieldWrap);
  } else {
    isVisible = true;
  }

  fieldWrap.addEventListener('click', (event) => {
    if (reducedMotion.matches || !coreRadius) return;
    const bounds = fieldWrap.getBoundingClientRect();
    disturb(event.clientX - bounds.left, event.clientY - bounds.top, 1);
  });

  fieldWrap.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !hasFinePointer.matches || reducedMotion.matches || !coreRadius) return;
    const bounds = fieldWrap.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (pointer.active) {
      const distance = Math.hypot(x - pointer.x, y - pointer.y);
      const dragging = (event.buttons & 1) !== 0;
      if (distance > 0) disturb(x, y, Math.min(distance / coreRadius, 0.25) * (dragging ? 1.35 : 0.11));
    }
    pointer.x = x;
    pointer.y = y;
    pointer.active = true;
  }, { passive: true });
  fieldWrap.addEventListener('pointerleave', () => {
    pointer.active = false;
  });
  window.addEventListener('scroll', updateScrollColor, { passive: true });
  window.addEventListener('resize', () => {
    if (isVisible && !document.hidden && resize()) draw(elapsed);
  }, { passive: true });
  document.addEventListener('visibilitychange', updateAnimation);
  reducedMotion.addEventListener?.('change', updateAnimation);

  updateAnimation();
});
