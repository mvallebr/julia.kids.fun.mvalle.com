// Testes da geometria do Estúdio 3D.
//
// O que se testa aqui é o que o olho não pega: uma normal invertida deixa a
// face preta e parece "sombra", um sinal trocado na projeção põe a peça uma
// célula ao lado e parece "toque impreciso". Nenhum dos dois aparece como erro.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GRID, STUDIO_SHAPES, STUDIO_SIZES, STUDIO_COLORS,
  meshOf, project, rotate, rotateNormal, pickTarget, sceneProjection, clampPitch, DEFAULT_CAMERA,
  paintScene,
  emptyScene, stackTop, shapeHeight, layout,
  encodeScene, decodeScene, sceneIsEmpty,
} from '../src/games/studio3d-geometry.js';

const CAMERAS = [
  DEFAULT_CAMERA,
  { yaw: 0, pitch: 0.58 },
  { yaw: 1.9, pitch: 0.3 },
  { yaw: -2.4, pitch: 1.2 },
];

test('toda malha é uma superfície fechada com normais para fora', () => {
  // A soma vetorial das áreas de uma superfície fechada é zero. Se uma única
  // normal estiver invertida, a soma deixa de fechar e o teste acusa. É o
  // invariante que garante que nenhuma face vai apagar no descarte de trás.
  for (const shape of STUDIO_SHAPES) {
    const mesh = meshOf(shape);
    assert.ok(mesh.length >= 5, `${shape} tem faces demais de menos: ${mesh.length}`);

    let sx = 0; let sy = 0; let sz = 0;
    for (const part of mesh) {
      const points = part.points;
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        // Metade do produto vetorial de cada aresta; somado no polígono dá a
        // área vetorial da face.
        sx += (a[1] * b[2] - a[2] * b[1]) / 2;
        sy += (a[2] * b[0] - a[0] * b[2]) / 2;
        sz += (a[0] * b[1] - a[1] * b[0]) / 2;
      }
    }
    const magnitude = Math.hypot(sx, sy, sz);
    assert.ok(magnitude < 0.02, `${shape} não fecha: soma vetorial = ${magnitude}`);
  }
});

test('toda face tem normal unitária de verdade', () => {
  for (const shape of STUDIO_SHAPES) {
    for (const part of meshOf(shape)) {
      const len = Math.hypot(...part.normal);
      assert.ok(Math.abs(len - 1) < 1e-6, `${shape}: normal com comprimento ${len}`);
    }
  }
});

test('a esfera não perde o topo nem o fundo', () => {
  // O bug que este teste tranca: nos polos os quatro pontos coincidem aos
  // pares, o produto vetorial dá zero e a face era descartada - sobrava um
  // buraco no topo da esfera, visível só de cima.
  const mesh = meshOf('sphere');
  const height = shapeHeight('sphere', 1);
  const top = mesh.filter((part) => part.points.some((p) => Math.abs(p[1] - height) < 1e-6));
  const bottom = mesh.filter((part) => part.points.some((p) => Math.abs(p[1]) < 1e-6));
  assert.ok(top.length > 0, 'esfera sem faces no topo');
  assert.ok(bottom.length > 0, 'esfera sem faces no fundo');
});

test('o toque volta para a célula de onde veio, em qualquer ângulo', () => {
  // Ida e volta: projeta o centro da célula e pergunta qual célula é aquela.
  // Qualquer sinal trocado em qualquer uma das duas pontas aparece aqui.
  const half = GRID / 2;
  for (const camera of CAMERAS) {
    const scene = { ...emptyScene(), yaw: camera.yaw, pitch: camera.pitch };
    for (let x = 0; x < GRID; x += 1) {
      for (let z = 0; z < GRID; z += 1) {
        const world = [x - half + 0.5, 0, z - half + 0.5];
        const screen = sceneProjection(scene).project(world);
        const picked = pickTarget(scene, screen.x, screen.y);
        assert.ok(picked, `câmera ${JSON.stringify(camera)}: célula ${x},${z} não foi atingida`);
        assert.equal(picked.x, x, `câmera ${JSON.stringify(camera)}: coluna errada em ${x},${z}`);
        assert.equal(picked.z, z, `câmera ${JSON.stringify(camera)}: linha errada em ${x},${z}`);
      }
    }
  }
});

test('o toque acerta a peça alta, e não a célula atrás dela', () => {
  // O defeito que este teste tranca: resolvendo o toque no plano do chão,
  // tocar o topo de uma torre devolvia a célula ATRÁS da torre - e apagar uma
  // peça clicando nela não apagava nada.
  const scene = emptyScene();
  scene.stacks.push({ x: 3, z: 3, items: [
    { shape: 'cube', size: 1, color: 0 },
    { shape: 'cube', size: 1, color: 0 },
    { shape: 'cube', size: 1, color: 0 },
  ] });

  // Centro do corpo da peça do meio, em unidades de mundo.
  const height = shapeHeight('cube', 1);
  const screen = sceneProjection(scene).project([0, height * 1.5, 0]);
  const picked = pickTarget(scene, screen.x, screen.y);
  assert.ok(picked);
  assert.equal(picked.x, 3);
  assert.equal(picked.z, 3);
});

test('fora da grade o toque não devolve célula', () => {
  const scene = emptyScene();
  assert.equal(pickTarget(scene, -4000, 0), null);
  assert.equal(pickTarget(scene, 4000, 0), null);
  assert.equal(pickTarget(scene, 500, 4000), null);
  // O topo da tela é céu: acima da base não há célula para receber peça.
  assert.equal(pickTarget(scene, 500, -2000), null);
});

test('empilhar soma a altura exata de cada forma', () => {
  const scene = emptyScene();
  scene.stacks.push({
    x: 3,
    z: 3,
    items: [
      { shape: 'sphere', size: STUDIO_SIZES[0], color: 0 },
      { shape: 'sphere', size: STUDIO_SIZES[1], color: 0 },
      { shape: 'cone', size: STUDIO_SIZES[2], color: 6 },
    ],
  });

  const expected = shapeHeight('sphere', STUDIO_SIZES[0])
    + shapeHeight('sphere', STUDIO_SIZES[1])
    + shapeHeight('cone', STUDIO_SIZES[2]);
  assert.ok(Math.abs(stackTop(scene, 3, 3) - expected) < 1e-9);

  // Numa célula vazia a próxima peça encosta no chão.
  assert.equal(stackTop(scene, 0, 0), 0);
});

test('a peça de cima não invade a de baixo', () => {
  const scene = emptyScene();
  scene.stacks.push({
    x: 2,
    z: 2,
    items: [
      { shape: 'cube', size: 1, color: 0 },
      { shape: 'cube', size: 1, color: 0 },
    ],
  });

  const objects = layout(scene);
  assert.equal(objects.length, 2);
  const [lower, upper] = objects;
  // A base da de cima tem que ser exatamente o topo da de baixo. Um sinal
  // trocado aqui faria as peças se atravessarem e o desenho sairia sujo.
  assert.ok(Math.abs(upper.y - (lower.y + lower.height)) < 1e-9);
  assert.equal(lower.y, 0);
});

test('a cena guardada volta idêntica', () => {
  const scene = emptyScene();
  scene.yaw = 1.234;
  scene.pitch = 0.8;
  scene.stacks.push({ x: 1, z: 2, items: [
    { shape: 'cube', size: 1, color: 3 },
    { shape: 'sphere', size: 0.72, color: 5 },
  ] });
  scene.stacks.push({ x: 4, z: 5, items: [{ shape: 'cone', size: 0.5, color: 6 }] });

  const back = decodeScene(encodeScene(scene));
  assert.ok(back);
  assert.equal(back.stacks.length, 2);

  const first = back.stacks.find((s) => s.x === 1 && s.z === 2);
  assert.ok(first);
  assert.deepEqual(first.items.map((i) => i.shape), ['cube', 'sphere']);
  assert.deepEqual(first.items.map((i) => i.size), [1, 0.72]);
  assert.deepEqual(first.items.map((i) => i.color), [3, 5]);

  // O ângulo é arredondado a três casas, então a comparação é frouxa de
  // propósito: o que importa é a criança voltar vendo o mesmo ponto de vista.
  assert.ok(Math.abs(back.yaw - scene.yaw) < 0.01);
  assert.ok(Math.abs(back.pitch - scene.pitch) < 0.01);
});

test('cena corrompida não vira cena com buraco', () => {
  // Um arquivo com a ordem faltando no meio da pilha deixaria `undefined` e o
  // layout quebraria. O decodificador compacta em vez de confiar no disco.
  // Linha 3,3,0 = base; 3,3,2 = a terceira da pilha, com a segunda faltando.
  // O formato guarda ÍNDICES de forma e tamanho, não nomes.
  const text = '1|0.500|0.600|3,3,0,1,0,1|3,3,2,0,1,2';
  const back = decodeScene(text);
  assert.ok(back);
  const stack = back.stacks[0];
  assert.equal(stack.items.length, 2);
  assert.ok(stack.items.every((item) => item && item.shape));

  // Lixo puro não pode lançar: o gerenciador de armazenamento do navegador é
  // compartilhado, e uma entrada de outro app não pode derrubar a galeria.
  const garbage = ['', 'nada', '2|1|1|1,1,0,cube,0,0', '1|abc|def', null, undefined];
  for (const value of garbage) {
    assert.equal(decodeScene(value), null, `deveria recusar: ${String(value)}`);
  }
});

test('célula fora da grade é descartada na leitura', () => {
  const text = '1|0|0.600|99,99,0,1,0,1|3,3,0,1,0,1';
  const back = decodeScene(text);
  assert.ok(back);
  assert.equal(back.stacks.length, 1);
  assert.equal(back.stacks[0].x, 3);
});

test('cena vazia e cena com peça se distinguem', () => {
  assert.ok(sceneIsEmpty(emptyScene()));
  const scene = emptyScene();
  scene.stacks.push({ x: 3, z: 3, items: [{ shape: 'cube', size: 1, color: 0 }] });
  assert.equal(sceneIsEmpty(scene), false);
  assert.equal(sceneIsEmpty(null), true);
});

test('a inclinação para em pé e não passa do topo', () => {
  assert.ok(clampPitch(-5) > 0, 'inclinação não pode chegar a zero: some a base');
  assert.ok(clampPitch(9) < Math.PI / 2, 'inclinação não pode passar de 90 graus');
  assert.equal(clampPitch(0.5), 0.5);
});

test('girar em torno do eixo vertical preserva a altura', () => {
  const point = [0.3, 1.7, -0.4];
  for (const yaw of [0, 0.9, -2.2, 3.1]) {
    const rotated = rotate(point, { yaw, pitch: 0 });
    assert.ok(Math.abs(rotated[1] - point[1]) < 1e-9);
  }
});

test('a paleta e as formas têm tamanho fixo de arquivo', () => {
  // Os índices vão para o disco. Encolher qualquer uma destas listas
  // reinterpretaria as criações já salvas, sem aviso.
  assert.equal(STUDIO_SHAPES.length, 5);
  assert.deepEqual(STUDIO_SIZES, [1, 0.72, 0.5]);
  assert.equal(STUDIO_COLORS.length, 8);
  assert.ok(STUDIO_COLORS.every((c) => /^#[0-9a-f]{6}$/.test(c.hex)));
});

// Contexto de canvas falso: grava o que seria pintado. Sem isto, o desenho só
// seria verificável abrindo um navegador - e o defeito abaixo passou justamente
// por depender de alguém olhar.
function fakeContext() {
  const fills = [];
  let current = null;
  return {
    fills,
    clearRect() {}, save() {}, restore() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    fill() { fills.push(current); },
    stroke() {},
    set fillStyle(value) { current = value; },
    get fillStyle() { return current; },
    strokeStyle: '', lineWidth: 0,
  };
}

test('as faces de um cubo recebem tons diferentes', () => {
  // O defeito que este teste tranca: a profundidade e a normal usavam o mesmo
  // giro, e negar a profundidade virou o `z` da normal. A luz dava negativo em
  // TODAS as faces, tudo caía no ambiente puro e o modelo virava uma mancha
  // chapada - com a silhueta certa, então nada mais acusava.
  const scene = emptyScene();
  scene.stacks.push({ x: 3, z: 3, items: [{ shape: 'cube', size: 1, color: 1 }] });

  const ctx = fakeContext();
  paintScene(ctx, scene, { platform: false });

  const tons = new Set(ctx.fills);
  assert.ok(ctx.fills.length >= 3, `poucas faces desenhadas: ${ctx.fills.length}`);
  assert.ok(tons.size >= 2, `todas as faces com o mesmo tom: ${[...tons].join(' ')}`);
});

test('a normal girada mantém o comprimento e aponta para quem olha', () => {
  const camera = DEFAULT_CAMERA;
  for (const normal of [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0]]) {
    const turned = rotateNormal(normal, camera);
    assert.ok(Math.abs(Math.hypot(...turned) - 1) < 1e-9);
  }
  // O topo de um cubo, visto de cima, tem que estar do lado de quem olha.
  const top = rotateNormal([0, 1, 0], camera);
  assert.ok(top[2] > 0, 'a face de cima sumiu do lado visível');
});
