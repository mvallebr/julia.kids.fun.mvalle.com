// Geometria do Estúdio 3D - sem dependência, sem three.js.
//
// O app inteiro é uma página estática com bundle commitado no repositório. Um
// renderizador de verdade custaria mais que o resto do app somado, e o que este
// estúdio precisa é pequeno: cinco formas convexas, encaixadas numa grade,
// vistas por uma câmera ortográfica que gira.
//
// A escolha que sustenta tudo: as formas são CONVEXAS e nunca se atravessam.
// O empilhamento é por célula, então uma forma só pode tocar a de baixo. Com
// isso, o algoritmo do pintor (desenhar do mais longe para o mais perto) acerta
// sem precisar de árvore BSP nem de teste de interseção.
//
// O que este arquivo NÃO faz: tocar no DOM, no canvas ou no tempo. Ele recebe
// um modelo e devolve triângulos. Por isso é testável fora do navegador.

/* --------------------------------------------------------------- tamanhos -- */

// O palco é lógico e fixo; o CSS escala. Um canvas que muda de tamanho real a
// cada layout obrigaria a reescalar a câmera, e aí a criança que gira o modelo
// veria o zoom mudar sozinho ao girar o tablet.
export const STUDIO_SIZE = { w: 1000, h: 760 };

// Grade ímpar para existir uma célula central. Com 7, a criança tem centro e
// borda, e o modelo nunca fica "meio torto para o lado".
export const GRID = 7;
const HALF_GRID = (GRID - 1) / 2;

// Três tamanhos, e não dois: o boneco de neve do tutorial é feito de três
// esferas de tamanhos diferentes na MESMA célula. Com dois tamanhos não dá para
// ensinar o que o tutorial ensina.
export const STUDIO_SIZES = [1, 0.72, 0.5];

export const STUDIO_SHAPES = ['sphere', 'cube', 'cylinder', 'cone', 'pyramid'];

// A paleta é de criança, não de design: nomes que ela reconhece e cores que
// distinguem bem à distância. O índice é o que vai para o disco, então a ordem
// aqui é formato de arquivo - não reordenar sem migrar.
export const STUDIO_COLORS = [
  { id: 'snow', hex: '#f7fbff' },
  { id: 'sky', hex: '#4fb8f0' },
  { id: 'sun', hex: '#ffd23f' },
  { id: 'grass', hex: '#5fc46a' },
  { id: 'coral', hex: '#ff6f91' },
  { id: 'grape', hex: '#9a6dd7' },
  { id: 'carrot', hex: '#ff8a3d' },
  { id: 'choco', hex: '#9b6b4a' },
];

// Altura de cada forma na unidade da célula, com tamanho 1. É a tabela que faz
// o empilhamento funcionar: cada forma sobe exatamente o próprio corpo, sem
// folga nem sobreposição. Um cubo de 0,92 empilhado num cubo de 0,92 encosta.
const SHAPE_HEIGHT = {
  sphere: 0.92,
  cube: 0.92,
  cylinder: 0.96,
  cone: 1.12,
  pyramid: 0.98,
};

export function shapeHeight(shape, size) {
  return (SHAPE_HEIGHT[shape] ?? 0.92) * size;
}

/* ------------------------------------------------------------------ malhas -- */

// Uma malha é uma lista de faces; cada face tem os pontos e a NORMAL já em
// espaço local. Guardar a normal evita recalculá-la a cada quadro - e como a
// forma é rígida, ela nunca muda.
//
// Os pontos obedecem à convenção: Y para cima, base em Y = 0, centrado em X e Z
// no zero. Isso é o que permite empilhar somando alturas sem nenhum ajuste.

const TAU = Math.PI * 2;

// A normal é ORIENTADA PARA FORA automaticamente, e isso não é preguiça.
//
// A ordem dos pontos de um anel depende da direção em que o anel foi gerado, e
// ela muda entre uma forma e outra (a lateral do cilindro sobe, a tampa desce).
// Acertar o sentido à mão em dezoito faces é o tipo de coisa que passa errado
// uma vez e depois some silenciosamente: a face fica preta ou some no descarte.
//
// Para uma forma CONVEXA, o teste é exato: se a normal aponta para o mesmo lado
// do vetor que vai do interior até a face, ela está para fora. Se aponta ao
// contrário, inverter a lista de pontos e a normal resolve.
function face(points, interior) {
  const normal = faceNormal(points);
  if (!normal) return null;
  const centroid = points.reduce(
    (acc, p) => [acc[0] + p[0] / points.length, acc[1] + p[1] / points.length, acc[2] + p[2] / points.length],
    [0, 0, 0],
  );
  const ox = centroid[0] - interior[0];
  const oy = centroid[1] - interior[1];
  const oz = centroid[2] - interior[2];
  if (normal[0] * ox + normal[1] * oy + normal[2] * oz < 0) {
    return { points: [...points].reverse(), normal: [-normal[0], -normal[1], -normal[2]] };
  }
  return { points, normal };
}

// Devolve null quando a face é degenerada. Nos polos da esfera os quatro pontos
// do quadrilátero coincidem aos pares e o produto vetorial dá zero; sem esta
// guarda, a normal vira [0,0,0] e a face é descartada pelo teste de trás - o
// que some com o topo da esfera e deixa um buraco.
function faceNormal(points) {
  const [a, b, c] = points;
  const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = b[2] - a[2];
  const vx = c[0] - a[0]; const vy = c[1] - a[1]; const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-9) return null;
  return [nx / len, ny / len, nz / len];
}

function ring(radius, y, segments, phase = 0) {
  const points = [];
  for (let i = 0; i < segments; i += 1) {
    const a = phase + (i / segments) * TAU;
    points.push([Math.cos(a) * radius, y, Math.sin(a) * radius]);
  }
  return points;
}

// Ponto interior usado para orientar as normais. Para formas de base larga
// (cone, pirâmide) o centro de gravidade fica baixo, então 0,25 da altura é
// seguro; para as de corpo cheio, a metade serve.
const MESH_BUILDERS = {
  cube() {
    const h = SHAPE_HEIGHT.cube;
    const r = 0.46;
    const inside = [0, h / 2, 0];
    const b = [[-r, 0, -r], [r, 0, -r], [r, 0, r], [-r, 0, r]];
    const t = [[-r, h, -r], [r, h, -r], [r, h, r], [-r, h, r]];
    const faces = [face(t, inside), face(b, inside)];
    for (let i = 0; i < 4; i += 1) {
      const j = (i + 1) % 4;
      faces.push(face([b[i], t[i], t[j], b[j]], inside));
    }
    return faces.filter(Boolean);
  },

  sphere() {
    // 16 meridianos por 8 paralelos. Com 10x5 a esfera saía com facetas
    // grandes o bastante para ler como pedra, e não como bola: no tamanho do
    // palco cada quadrilátero ocupava uns 40 px de tela. O custo é 128 faces
    // por esfera, e o palco só é redesenhado quando alguém toca nele.
    const h = SHAPE_HEIGHT.sphere;
    const radius = h / 2;
    const inside = [0, radius, 0];
    const lat = 8;
    const lon = 16;
    const grid = [];
    for (let i = 0; i <= lat; i += 1) {
      const phi = (i / lat) * Math.PI;
      const y = radius + Math.cos(phi) * radius;
      const rr = Math.sin(phi) * radius;
      const row = [];
      for (let j = 0; j < lon; j += 1) {
        const a = (j / lon) * TAU;
        row.push([Math.cos(a) * rr, y, Math.sin(a) * rr]);
      }
      grid.push(row);
    }
    const faces = [];
    for (let i = 0; i < lat; i += 1) {
      for (let j = 0; j < lon; j += 1) {
        const k = (j + 1) % lon;
        const a = grid[i][j]; const b = grid[i][k];
        const c = grid[i + 1][k]; const d = grid[i + 1][j];
        // Nos polos os quatro pontos coincidem aos pares. Emitir triângulo lá
        // não é otimização: é o que impede a face degenerada de sumir.
        if (i === 0) faces.push(face([a, c, d], inside));
        else if (i === lat - 1) faces.push(face([a, b, c], inside));
        else faces.push(face([a, b, c, d], inside));
      }
    }
    return faces.filter(Boolean);
  },

  cylinder() {
    const h = SHAPE_HEIGHT.cylinder;
    const r = 0.44;
    const inside = [0, h / 2, 0];
    const segments = 12;
    const top = ring(r, h, segments);
    const bottom = ring(r, 0, segments);
    const faces = [face(top, inside), face(bottom, inside)];
    for (let i = 0; i < segments; i += 1) {
      const j = (i + 1) % segments;
      faces.push(face([bottom[i], bottom[j], top[j], top[i]], inside));
    }
    return faces.filter(Boolean);
  },

  cone() {
    const h = SHAPE_HEIGHT.cone;
    const r = 0.46;
    const inside = [0, h * 0.25, 0];
    const segments = 12;
    const bottom = ring(r, 0, segments);
    const apex = [0, h, 0];
    const faces = [face(bottom, inside)];
    for (let i = 0; i < segments; i += 1) {
      const j = (i + 1) % segments;
      faces.push(face([bottom[i], bottom[j], apex], inside));
    }
    return faces.filter(Boolean);
  },

  pyramid() {
    const h = SHAPE_HEIGHT.pyramid;
    const r = 0.47;
    const inside = [0, h * 0.25, 0];
    // Base quadrada alinhada aos eixos: com fase zero os quatro cantos ficam
    // exatamente nas diagonais, e a pirâmide lê direita na grade.
    const base = [[-r, 0, -r], [r, 0, -r], [r, 0, r], [-r, 0, r]];
    const apex = [0, h, 0];
    const faces = [face(base, inside)];
    for (let i = 0; i < 4; i += 1) {
      const j = (i + 1) % 4;
      faces.push(face([base[i], base[j], apex], inside));
    }
    return faces.filter(Boolean);
  },
};

// As malhas são constantes, então são construídas uma vez e compartilhadas.
const MESH_CACHE = new Map();

export function meshOf(shape) {
  if (!MESH_CACHE.has(shape)) {
    const builder = MESH_BUILDERS[shape] || MESH_BUILDERS.cube;
    MESH_CACHE.set(shape, builder());
  }
  return MESH_CACHE.get(shape);
}

/* ------------------------------------------------------------------ câmera -- */

// Câmera ortográfica com dois ângulos. Ortográfica e não perspectiva porque
// perspectiva faz o objeto mudar de tamanho conforme a posição na tela, e a
// criança está montando em grade - ela precisa que duas células iguais pareçam
// iguais.
//
// `yaw` gira em torno do eixo vertical; `pitch` inclina de cima para baixo.
export const DEFAULT_CAMERA = { yaw: -0.62, pitch: 0.58 };

const PITCH_MIN = 0.12;
const PITCH_MAX = 1.34;

export function clampPitch(pitch) {
  return Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
}

// Espaço da câmera, sem convenção nenhuma: `z` cresce para PERTO.
//
// Existe separado porque posição e normal querem coisas diferentes do mesmo
// giro. A posição precisa de uma profundidade que cresça para LONGE (é o que o
// pintor ordena); a normal precisa da direção no espaço da câmera, com o sinal
// intacto, porque dela saem o descarte de face e a luz.
//
// Misturar as duas foi um defeito de verdade: ao negar a profundidade, o `z`
// da normal virou de cabeça para baixo e TODAS as faces caíram no ambiente
// puro. O modelo continuou com a silhueta certa e virou uma mancha chapada.
function viewSpace(point, camera) {
  const { yaw, pitch } = camera;
  const cy = Math.cos(yaw); const sy = Math.sin(yaw);
  const cp = Math.cos(pitch); const sp = Math.sin(pitch);
  const [x, y, z] = point;
  // Giro em torno de Y: leva o modelo para a frente da câmera.
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  // Inclinação em torno de X: levanta o olhar para ver o topo.
  return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
}

// Posições: `depth` cresce para LONGE do observador, e o pintor desenha o
// maior primeiro.
export function rotate(point, camera) {
  const [x, y, z] = viewSpace(point, camera);
  return [x, y, -z];
}

// Normais: direção no espaço da câmera, `z` positivo para o lado de quem olha.
export function rotateNormal(normal, camera) {
  return viewSpace(normal, camera);
}

// O ponto de referência vertical não é o meio: a base precisa de mais espaço
// embaixo que o céu em cima, porque as peças crescem para cima a partir dela.
const ANCHOR_Y = 0.5526;

// O 1,42 é a diagonal da célula - girando 45°, a grade ocupa mais largura do
// que os sete lados, e medir pelo lado cortaria os cantos ao girar.
const DIAGONAL = GRID * 1.42;

// Quanto de mundo cabe na tela.
//
// A largura sozinha não basta: uma torre de doze peças tem ~11 unidades de
// altura e saía pela borda de cima do palco - as peças existiam, contavam na
// receita e simplesmente não apareciam. Auto-ajustar a escala é o que faz a
// criança ver o que construiu sem precisar descobrir que pode girar.
//
// A conta tem dois limites, e ambos saem da geometria, não de tentativa:
//   - o topo: a altura do modelo vezes o cosseno da inclinação, mais a metade
//     de trás da base que a inclinação empurra para cima;
//   - o fundo: a metade da frente da base que a inclinação empurra para baixo,
//     que não pode passar da borda inferior.
export function fitScale(view, maxHeight = 0, camera = DEFAULT_CAMERA, margin = 24) {
  const widthFit = view.w / (DIAGONAL + 1);
  const anchorY = view.h * ANCHOR_Y;
  const sp = Math.sin(camera.pitch);
  const cp = Math.cos(camera.pitch);
  const halfBase = (DIAGONAL / 2) * sp;
  const bottomFit = (view.h - margin - anchorY) / Math.max(1e-6, halfBase);
  const topFit = (anchorY - margin) / Math.max(1e-6, maxHeight * cp + halfBase);
  return Math.min(widthFit, bottomFit, topFit);
}

// A projeção recebe o viewport porque a MESMA cena é desenhada no palco, no
// ícone de cada botão de forma e na miniatura da galeria. Três tamanhos, um
// código: se a miniatura tivesse a própria matemática, ela poderia divergir do
// jogo e mostrar um modelo diferente do que a criança construiu.
export function makeProjection(camera, view = STUDIO_SIZE, options = {}) {
  // Escala e âncora são ajustáveis porque o ícone de um botão mostra UMA peça
  // e precisa enquadrá-la, enquanto o palco enquadra a grade inteira.
  const scale = options.scale ?? fitScale(view, options.maxHeight ?? 0, camera);
  const anchorX = view.w / 2;
  const anchorY = view.h * (options.anchorY ?? ANCHOR_Y);
  // `center` desloca o mundo antes de girar, para a miniatura poder enquadrar
  // o modelo em vez da grade inteira.
  const center = options.center || [0, 0, 0];
  return {
    scale,
    view,
    project(point) {
      const [x, y, depth] = rotate(
        [point[0] - center[0], point[1] - center[1], point[2] - center[2]],
        camera,
      );
      return {
        x: anchorX + x * scale,
        // A tela cresce para BAIXO e o mundo para cima; o sinal é essa troca.
        y: anchorY - y * scale,
        depth,
      };
    },
  };
}

export function project(point, camera, view = STUDIO_SIZE) {
  return makeProjection(camera, view).project(point);
}

// A projeção de UMA cena: mesma escala no desenho e no toque.
//
// Ter duas contas parecidas foi o que quebrou o toque depois do auto-ajuste:
// o desenho recuava a câmera por causa da altura do modelo e o toque não
// recuava, então o que se via não era o que se tocava. Uma função só, e os
// dois lados não podem discordar.
export function sceneProjection(scene, view = STUDIO_SIZE, options = {}) {
  const camera = { yaw: scene.yaw, pitch: scene.pitch };
  const tallest = (scene.stacks || []).reduce((m, stack) => Math.max(m, stackHeightTotal(stack)), 0);
  return makeProjection(camera, view, { ...options, maxHeight: tallest });
}

/* ---------------------------------------------------------------- a cena --- */

// A cena é uma lista de pilhas, uma por célula ocupada. Guardar em PILHAS e não
// em objetos soltos é o que faz "empilhar" ser grátis: pôr uma forma na mesma
// célula já é empilhar, sem a criança ter que acertar altura no olho.
export function emptyScene() {
  return { yaw: DEFAULT_CAMERA.yaw, pitch: DEFAULT_CAMERA.pitch, stacks: [] };
}

export function stackAt(scene, x, z) {
  return scene.stacks.find((s) => s.x === x && s.z === z) || null;
}

// A altura em que a próxima forma daquela célula vai encostar. Somar as alturas
// anteriores é o que dispensa a criança de mirar a altura.
export function stackTop(scene, x, z) {
  const stack = stackAt(scene, x, z);
  if (!stack) return 0;
  return stack.items.reduce((sum, item) => sum + shapeHeight(item.shape, item.size), 0);
}

export function stackHeightTotal(stack) {
  return stack.items.reduce((sum, item) => sum + shapeHeight(item.shape, item.size), 0);
}

// Converte as pilhas em objetos posicionados no mundo. É a única ponte entre o
// modelo (grid) e o desenho (mundo).
export function layout(scene) {
  const objects = [];
  for (const stack of scene.stacks) {
    let y = 0;
    for (const item of stack.items) {
      const height = shapeHeight(item.shape, item.size);
      objects.push({
        shape: item.shape,
        color: item.color,
        size: item.size,
        x: (stack.x - HALF_GRID) * 1,
        y,
        z: (stack.z - HALF_GRID) * 1,
        height,
      });
      y += height;
    }
  }
  return objects;
}

/* --------------------------------------------------------------- desenho --- */

// A luz é FIXA NO MUNDO, não na câmera. Presa na câmera, girar o modelo não
// mudaria nenhuma sombra e a peça pareceria um adesivo girando; fixa no mundo,
// girar revela lados novos com luz nova, que é o que dá a sensação de volume.
const LIGHT = (() => {
  const v = [-0.42, 0.78, 0.46];
  const len = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / len, v[1] / len, v[2] / len];
})();

// Ambiente alto de propósito. Com ambiente baixo as faces viradas para o lado
// oposto da luz ficam quase pretas, e uma criança lendo a tela perde a forma.
const AMBIENT = 0.52;

function shade(hex, intensity) {
  const value = Math.max(0, Math.min(1, intensity));
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  // Arredonda: sem o |0 a cor sairia com centenas de casas e o canvas teria que
  // normalizar cada string a cada quadro.
  const mix = (channel) => Math.round(Math.min(255, channel * value));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

// Desenha uma cena inteira. Usado pelo jogo E pela miniatura da galeria - a
// mesma função, para a miniatura não poder divergir do jogo.
export function paintScene(ctx, scene, options = {}) {
  const camera = { yaw: scene.yaw, pitch: scene.pitch };
  const view = options.view || STUDIO_SIZE;
  let proj = sceneProjection(scene, view, options);
  const platform = options.platform !== false;

  ctx.clearRect(0, 0, view.w, view.h);

  if (platform) paintPlatform(ctx, proj, options);

  const objects = options.objects || layout(scene);

  // Enquadrar o modelo, e não a grade: na miniatura da galeria a grade
  // ocupava tudo e a criação da criança ficava do tamanho de uma unha. A
  // esfera envolvente é o jeito certo aqui porque ela não muda com o giro -
  // enquadrar por caixa alinhada faria a miniatura cortar o modelo em alguns
  // ângulos e não em outros.
  if (options.fitModel && objects.length) {
    const xs = objects.map((o) => o.x);
    const zs = objects.map((o) => o.z);
    const top = Math.max(...objects.map((o) => o.y + o.height));
    const minX = Math.min(...xs) - 0.6;
    const maxX = Math.max(...xs) + 0.6;
    const minZ = Math.min(...zs) - 0.6;
    const maxZ = Math.max(...zs) + 0.6;
    const center = [(minX + maxX) / 2, top / 2, (minZ + maxZ) / 2];
    const radius = Math.max(
      Math.hypot((maxX - minX) / 2, top / 2, (maxZ - minZ) / 2),
      0.8,
    );
    proj = makeProjection(camera, view, {
      ...options,
      center,
      scale: (Math.min(view.w, view.h) * 0.44) / radius,
    });
  }

  const faces = [];

  for (const object of objects) {
    const mesh = meshOf(object.shape);
    const palette = STUDIO_COLORS[object.color % STUDIO_COLORS.length];
    for (const part of mesh) {
      // Os pontos da malha são multiplicados pelo tamanho e deslocados para a
      // célula; a normal não sofre translação, só o giro da câmera.
      const worldPoints = part.points.map(([x, y, z]) => [
        object.x + x * object.size,
        object.y + y * object.size,
        object.z + z * object.size,
      ]);
      const normal = rotateNormal(part.normal, camera);
      // Descarte de face traseira: numa forma convexa e fechada, a face virada
      // para longe da câmera nunca é vista. No espaço da câmera a face da
      // frente é a que tem normal[2] POSITIVO. Cortar aqui
      // economiza metade dos polígonos e elimina o risco de a face de trás
      // vencer a de frente no empate de profundidade.
      if (normal[2] <= 0) continue;
      const screen = worldPoints.map((point) => proj.project(point));
      const depth = screen.reduce((sum, point) => sum + point.depth, 0) / screen.length;
      const lit = normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2];
      faces.push({
        screen,
        depth,
        fill: shade(palette.hex, AMBIENT + (1 - AMBIENT) * Math.max(0, lit)),
      });
    }
  }

  // Pintor: do mais longe para o mais perto. Como as formas são convexas e não
  // se atravessam, ordenar por profundidade média basta.
  faces.sort((a, b) => b.depth - a.depth);

  for (const item of faces) {
    ctx.beginPath();
    const [first, ...rest] = item.screen;
    ctx.moveTo(first.x, first.y);
    for (const point of rest) ctx.lineTo(point.x, point.y);
    ctx.closePath();
    ctx.fillStyle = item.fill;
    ctx.fill();
    // A costura de 0,7px fecha as frestas de antialiasing entre faces
    // vizinhas. Sem ela aparecem linhas claras no meio do cubo.
    ctx.strokeStyle = item.fill;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  if (options.highlight) paintHighlight(ctx, proj, options.highlight);
  return faces.length;
}

// A base: um tapete macio com a grade desenhada. A grade não é enfeite - é o
// que diz onde a criança pode soltar a peça, e sem ela o toque parece aleatório.
function paintPlatform(ctx, proj) {
  const cells = GRID;
  const half = cells / 2;

  ctx.save();
  for (let ix = 0; ix < cells; ix += 1) {
    for (let iz = 0; iz < cells; iz += 1) {
      // Centro da célula em unidades do mundo.
      const x = ix - half + 0.5;
      const z = iz - half + 0.5;
      const corners = [
        [x - 0.5, 0, z - 0.5],
        [x + 0.5, 0, z - 0.5],
        [x + 0.5, 0, z + 0.5],
        [x - 0.5, 0, z + 0.5],
      ].map((point) => proj.project(point));

      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath();
      // Xadrez suave: célula sim, célula não. Sem ele, semelhança de cor entre
      // células vizinhas apaga a grade.
      ctx.fillStyle = (ix + iz) % 2 === 0 ? '#f6efe3' : '#efe5d6';
      ctx.fill();
      ctx.strokeStyle = 'rgba(180,160,130,.42)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintHighlight(ctx, proj, cell) {
  const half = GRID / 2;
  const x = cell.x - half + 0.5;
  const z = cell.z - half + 0.5;
  const lift = cell.top || 0;
  const corners = [
    [x - 0.5, lift, z - 0.5],
    [x + 0.5, lift, z - 0.5],
    [x + 0.5, lift, z + 0.5],
    [x - 0.5, lift, z + 0.5],
  ].map((point) => proj.project(point));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,138,61,.95)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------- toque no palco --- */

// Dado um ponto da TELA, qual célula a criança quis.
//
// A tentação é desfazer a projeção sobre o plano do chão - é uma conta exata e
// barata. Está errada para peças com altura: um ponto na tela sobre uma torre
// de três unidades, desfeito no chão, cai numa célula ATRÁS da torre. Foi o que
// fez apagar clicando na peça não apagar nada.
//
// Então o toque é resolvido contra a SILHUETA: cada peça vira um quadrilátero
// na altura do seu próprio meio, e ganha quem estiver mais perto da câmera.
// Célula vazia continua sendo o quadrado do chão.
function insideQuad(px, py, quad) {
  let positive = 0;
  let negative = 0;
  for (let i = 0; i < quad.length; i += 1) {
    const a = quad[i];
    const b = quad[(i + 1) % quad.length];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (cross > 0) positive += 1;
    else if (cross < 0) negative += 1;
  }
  // Todos de um lado só (ou zero) = dentro. Um quadrilátero convexo projetado
  // continua convexo, então o teste de semiplanos é exato.
  return !(positive && negative);
}

export function pickTarget(scene, screenX, screenY, view = STUDIO_SIZE) {
  const proj = sceneProjection(scene, view);
  const half = GRID / 2;

  const quadAt = (x, z, y) => {
    const cx = x - half + 0.5;
    const cz = z - half + 0.5;
    return [
      [cx - 0.5, y, cz - 0.5],
      [cx + 0.5, y, cz - 0.5],
      [cx + 0.5, y, cz + 0.5],
      [cx - 0.5, y, cz + 0.5],
    ].map((point) => proj.project(point));
  };

  const candidates = [];
  // O chão de TODA célula é alvo, inclusive nas ocupadas. Sem ele, empilhar
  // na mesma casa parava de funcionar: a segunda peça não acha mais o chão
  // porque a primeira cobre aquela área da tela, e o toque não acertava nada.
  for (let x = 0; x < GRID; x += 1) {
    for (let z = 0; z < GRID; z += 1) candidates.push({ x, z, y: 0 });
  }
  for (const stack of scene.stacks || []) {
    let y = 0;
    for (const item of stack.items) {
      const height = shapeHeight(item.shape, item.size);
      // O meio da peça, não o topo: o meio é onde o corpo dela aparece - é o
      // que faz tocar o lado de uma torre alta acertar a torre.
      candidates.push({ x: stack.x, z: stack.z, y: y + height / 2 });
      y += height;
    }
  }

  let best = null;
  for (const candidate of candidates) {
    const quad = quadAt(candidate.x, candidate.z, candidate.y);
    if (!insideQuad(screenX, screenY, quad)) continue;
    const depth = quad.reduce((sum, point) => sum + point.depth, 0) / quad.length;
    if (!best || depth < best.depth) best = { x: candidate.x, z: candidate.z, depth };
  }
  return best ? { x: best.x, z: best.z } : null;
}

/* --------------------------------------------------------------- formato --- */

// A criação vai para o localStorage, que é pequeno e compartilhado com o resto
// do app. Guardar a imagem seria 300 KB por modelo; guardar as formas é ~1 KB e
// a miniatura é redesenhada na hora - a mesma decisão do Spin Art.
//
// Formato: versão | yaw | pitch | objetos
// objeto:  x,z,ordem,forma,tamanho,cor
export function encodeScene(scene) {
  const rows = [];
  for (const stack of scene.stacks) {
    stack.items.forEach((item, index) => {
      rows.push([
        stack.x, stack.z, index,
        STUDIO_SHAPES.indexOf(item.shape),
        STUDIO_SIZES.indexOf(item.size),
        item.color,
      ].join(','));
    });
  }
  const yaw = scene.yaw.toFixed(3);
  const pitch = scene.pitch.toFixed(3);
  return ['1', yaw, pitch, ...rows].join('|');
}

export function decodeScene(text) {
  if (typeof text !== 'string' || !text) return null;
  const parts = text.split('|');
  if (parts.length < 3 || parts[0] !== '1') return null;
  const yaw = Number.parseFloat(parts[1]);
  const pitch = Number.parseFloat(parts[2]);
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return null;

  const scene = { yaw, pitch: clampPitch(pitch), stacks: [] };
  for (const row of parts.slice(3)) {
    const [x, z, order, shape, size, color] = row.split(',').map(Number);
    if (!Number.isInteger(x) || !Number.isInteger(z)) continue;
    if (x < 0 || x >= GRID || z < 0 || z >= GRID) continue;
    const shapeName = STUDIO_SHAPES[shape];
    const sizeValue = STUDIO_SIZES[size];
    if (!shapeName || !sizeValue) continue;
    let stack = scene.stacks.find((s) => s.x === x && s.z === z);
    if (!stack) { stack = { x, z, items: [] }; scene.stacks.push(stack); }
    stack.items[order] = { shape: shapeName, size: sizeValue, color: Number.isInteger(color) ? color : 0 };
  }
  // Um buraco no meio da pilha (ordem faltando) deixaria `undefined` e o
  // `layout` quebraria no acesso a `.shape`. Compactar é mais seguro que
  // confiar no arquivo.
  for (const stack of scene.stacks) {
    stack.items = stack.items.filter(Boolean);
  }
  scene.stacks = scene.stacks.filter((stack) => stack.items.length);
  return scene;
}

export function sceneIsEmpty(scene) {
  return !scene || scene.stacks.length === 0;
}
