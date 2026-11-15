// Estúdio 3D - a parte que toca no DOM.
//
// Toda a matemática vive em `studio3d-geometry.js`. Aqui só há gesto, botão e
// desenho. A divisão não é purismo: foi o que permitiu testar que o toque volta
// para a célula certa em qualquer ângulo, antes de existir uma tela para olhar.

import {
  STUDIO_SIZE, GRID, STUDIO_SHAPES, STUDIO_SIZES, STUDIO_COLORS,
  emptyScene, stackAt, stackTop, paintScene, pickTarget,
  encodeScene, decodeScene, clampPitch, sceneIsEmpty,
  DEFAULT_CAMERA, shapeHeight,
} from './studio3d-geometry.js';

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style') node.setAttribute('style', value);
    // `text` precisa virar CONTEÚDO. Sem este ramo ele cai no `setAttribute`
    // genérico e vira um atributo chamado "text" - o elemento fica vazio na
    // tela e nada reclama, porque um atributo a mais não é erro.
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

// Um arrasto vira giro, um toque vira colocação. A distância é em pixels
// LÓGICOS do palco (não do CSS), porque um palco reduzido no celular faria o
// mesmo dedo percorrer mais pixels de tela e disparar giro sem querer.
const TAP_SLOP = 9;

export function createStudio3d({ container, strings, onSave, initial = null }) {
  const t = (key) => strings?.[key] ?? key;

  let scene = (initial && decodeScene(initial)) || emptyScene();
  // A cor inicial NÃO é a neve (índice 0). Com sombreamento plano, branco
  // sobre fundo creme lê como pedra - a primeira coisa que a criança constrói
  // ficaria sem cor. Azul convida a continuar, e a neve está a um toque.
  let tool = { shape: STUDIO_SHAPES[0], color: 1, size: STUDIO_SIZES[0], erase: false };
  let hover = null;
  let dragging = false;
  let pressOrigin = null;
  let lastPoint = null;

  // Cada mutação guarda a cena anterior como texto. Desfazer é o botão que mais
  // salva uma criança de perder o boneco inteiro, e uma cena é ~1 KB.
  const history = [];
  const HISTORY_LIMIT = 40;

  const canvas = el('canvas', {
    class: 's3d-canvas',
    width: String(STUDIO_SIZE.w),
    height: String(STUDIO_SIZE.h),
    role: 'img',
    'aria-label': t('s3d.canvasLabel'),
  });
  const ctx = canvas.getContext('2d');

  function remember() {
    history.push(encodeScene(scene));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  /* ------------------------------------------------------------- desenho -- */

  function draw() {
    paintScene(ctx, scene, {
      highlight: hover ? { x: hover.x, z: hover.z, top: stackTop(scene, hover.x, hover.z) } : null,
      // Em modo borracha o alvo é a peça, não o chão: o realce some para não
      // prometer uma colocação que aquele toque não vai fazer.
      platform: true,
    });
  }

  // O ícone de cada forma é a própria forma desenhada pela mesma função do
  // palco. Desenhar um SVG à mão daria um ícone que pode não ser a peça - e já
  // foi assim que uma lição mostrou uma coruja e pedia outra.
  const ICON_VIEW = { w: 78, h: 78 };

  function paintIcon(target, shape) {
    const iconCtx = target.getContext('2d');
    paintScene(
      iconCtx,
      {
        yaw: -0.62,
        pitch: 0.5,
        stacks: [{ x: (GRID - 1) / 2, z: (GRID - 1) / 2, items: [{ shape, size: 1, color: tool.color }] }],
      },
      { view: ICON_VIEW, scale: 47, anchorY: 0.82, platform: false },
    );
  }

  /* --------------------------------------------------------------- barra -- */

  const shapeButtons = new Map();
  const shapeRow = el('div', { class: 's3d-row', role: 'group', 'aria-label': t('s3d.shapes') },
    STUDIO_SHAPES.map((shape) => {
      const icon = el('canvas', { width: String(ICON_VIEW.w), height: String(ICON_VIEW.h), 'aria-hidden': 'true' });
      const button = el('button', {
        class: 's3d-shape', type: 'button', 'aria-label': t(`s3d.shape.${shape}`), title: t(`s3d.shape.${shape}`),
        onclick: () => { tool.shape = shape; tool.erase = false; sync(); },
      }, [icon]);
      shapeButtons.set(shape, button);
      return button;
    }));

  const colorRow = el('div', { class: 's3d-row colors', role: 'group', 'aria-label': t('s3d.colors') },
    STUDIO_COLORS.map((color, index) => el('button', {
      class: 's3d-color', type: 'button',
      style: `--swatch:${color.hex}`,
      'aria-label': t(`s3d.color.${color.id}`),
      title: t(`s3d.color.${color.id}`),
      onclick: () => { tool.color = index; tool.erase = false; sync(); },
    })));

  const sizeRow = el('div', { class: 's3d-row', role: 'group', 'aria-label': t('s3d.sizes') },
    STUDIO_SIZES.map((size, index) => el('button', {
      class: 's3d-size', type: 'button',
      'aria-label': t(`s3d.size.${index}`),
      title: t(`s3d.size.${index}`),
      onclick: () => { tool.size = size; tool.erase = false; sync(); },
    }, [el('span', { class: `s3d-dot s3d-dot-${index}`, 'aria-hidden': 'true' })])));

  const eraseButton = el('button', {
    class: 's3d-btn', type: 'button',
    onclick: () => { tool.erase = !tool.erase; sync(); },
  }, [t('s3d.erase')]);

  const undoButton = el('button', {
    class: 's3d-btn', type: 'button',
    onclick: () => {
      const previous = history.pop();
      if (!previous) return;
      const back = decodeScene(previous);
      if (back) scene = back;
      sync();
    },
  }, [t('s3d.undo')]);

  const clearButton = el('button', {
    class: 's3d-btn', type: 'button',
    onclick: () => {
      if (sceneIsEmpty(scene)) return;
      remember();
      scene = { ...scene, stacks: [] };
      sync();
    },
  }, [t('s3d.clear')]);

  const resetButton = el('button', {
    class: 's3d-btn', type: 'button',
    onclick: () => {
      scene = { ...scene, yaw: DEFAULT_CAMERA.yaw, pitch: DEFAULT_CAMERA.pitch };
      sync();
    },
  }, [t('s3d.reset')]);

  const saveButton = el('button', {
    class: 's3d-btn primary', type: 'button',
    onclick: () => {
      if (sceneIsEmpty(scene)) return;
      onSave?.(encodeScene(scene), { pieces: scene.stacks.reduce((n, s) => n + s.items.length, 0) });
      flash(t('s3d.saved'));
    },
  }, [t('s3d.save')]);

  const status = el('p', { class: 's3d-status', role: 'status', 'aria-live': 'polite' });
  let statusTimer = null;
  function flash(message) {
    status.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { status.textContent = ''; }, 2200);
  }

  function sync() {
    for (const [shape, button] of shapeButtons) {
      button.classList.toggle('on', !tool.erase && tool.shape === shape);
      paintIcon(button.firstChild, shape);
    }
    [...colorRow.children].forEach((button, index) => {
      button.classList.toggle('on', !tool.erase && tool.color === index);
    });
    [...sizeRow.children].forEach((button, index) => {
      button.classList.toggle('on', !tool.erase && tool.size === STUDIO_SIZES[index]);
    });
    eraseButton.classList.toggle('on', tool.erase);
    undoButton.disabled = history.length === 0;
    clearButton.disabled = sceneIsEmpty(scene);
    saveButton.disabled = sceneIsEmpty(scene);
    draw();
  }

  /* --------------------------------------------------------------- gesto -- */

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    // O canvas é grande e o CSS encolhe: sem esta conversão o toque cairia na
    // célula errada em toda tela menor que o palco lógico.
    return {
      x: (event.clientX - rect.left) * (STUDIO_SIZE.w / rect.width),
      y: (event.clientY - rect.top) * (STUDIO_SIZE.h / rect.height),
    };
  }

  function place(cell) {
    const stack = stackAt(scene, cell.x, cell.z);
    if (tool.erase) {
      if (!stack) return;
      remember();
      stack.items.pop();
      if (!stack.items.length) scene.stacks = scene.stacks.filter((s) => s !== stack);
      sync();
      return;
    }
    remember();
    const item = { shape: tool.shape, size: tool.size, color: tool.color };
    if (stack) stack.items.push(item);
    else scene.stacks.push({ x: cell.x, z: cell.z, items: [item] });
    sync();
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    canvas.setPointerCapture?.(event.pointerId);
    pressOrigin = toLogical(event);
    lastPoint = pressOrigin;
    dragging = false;
  }

  function onPointerMove(event) {
    const point = toLogical(event);
    if (pressOrigin) {
      const dx = point.x - pressOrigin.x;
      const dy = point.y - pressOrigin.y;
      if (!dragging && Math.hypot(dx, dy) > TAP_SLOP) dragging = true;
      if (dragging) {
        // O giro acompanha o dedo: arrastar para o lado gira, arrastar para
        // cima inclina. O sinal do Y é invertido porque arrastar para cima
        // deve olhar o modelo por baixo, como num prato giratório.
        scene = {
          ...scene,
          yaw: scene.yaw + (point.x - lastPoint.x) * 0.011,
          pitch: clampPitch(scene.pitch - (point.y - lastPoint.y) * 0.009),
        };
        lastPoint = point;
        hover = null;
        draw();
        return;
      }
    }
    // Sem arrasto, o dedo só passeia: realçar a célula que vai receber a peça
    // é o que faz o toque parecer preciso em vez de aleatório.
    const cell = pickTarget(scene, point.x, point.y);
    const changed = (cell?.x ?? -1) !== (hover?.x ?? -1) || (cell?.z ?? -1) !== (hover?.z ?? -1);
    if (changed) {
      hover = cell;
      draw();
    }
  }

  function onPointerUp(event) {
    if (!pressOrigin) return;
    const point = toLogical(event);
    const wasDragging = dragging;
    pressOrigin = null;
    lastPoint = null;
    if (wasDragging) return;
    const cell = pickTarget(scene, point.x, point.y);
    if (cell) place(cell);
  }

  function onPointerLeave() {
    if (pressOrigin) return;
    if (hover) { hover = null; draw(); }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', () => { pressOrigin = null; lastPoint = null; });
  canvas.addEventListener('pointerleave', onPointerLeave);

  /* ---------------------------------------------------------------- monte -- */

  const stage = el('div', { class: 's3d-stage' }, [canvas]);
  const root = el('div', { class: 's3d-game' }, [
    stage,
    el('div', { class: 's3d-bar' }, [
      shapeRow,
      colorRow,
      // Tamanho em linha própria, e não ao lado da cor. Lado a lado, os três
      // botões de tamanho são lidos como mais três cores - foi o que o desenho
      // mostrou na primeira vez que abri o palco.
      el('div', { class: 's3d-row sizes' }, [
        el('span', { class: 's3d-label', text: t('s3d.sizes') }),
        sizeRow,
      ]),
      el('div', { class: 's3d-row' }, [eraseButton, undoButton, clearButton, resetButton, saveButton]),
      status,
    ]),
  ]);

  container.append(root);
  sync();

  return {
    destroy() {
      clearTimeout(statusTimer);
      root.remove();
    },
    getState() {
      return {
        pieces: scene.stacks.reduce((n, s) => n + s.items.length, 0),
        stacks: scene.stacks.length,
        yaw: scene.yaw,
        pitch: scene.pitch,
        tool: { ...tool },
        history: history.length,
      };
    },
    // Superfície de QA: um teste que só olha pixels não distingue "a peça foi
    // para a célula ao lado" de "a peça ficou baixa". Com a cena legível, a
    // asserção é sobre o modelo.
    getScene: () => scene,
  };
}
