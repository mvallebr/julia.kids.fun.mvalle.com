// Guarda da geometria dos países.
//
// Existe por causa de um defeito que só se vê no navegador: Malta tinha duas
// ilhas com a ORIENTAÇÃO CONTRÁRIA à de todas as outras 176. O efeito era
// absurdo - clicar em qualquer país do globo abria a ficha de Malta.
//
// Por que a orientação importa tanto:
//
// 1. A malha de um país é triângulada por `three-conic-polygon-geometry`, que
//    pede os limites do anel ao d3-geo.
// 2. No `d3-geo`, `geoBounds` termina com `if (areaRingSum < 0)` e, nesse
//    caso, devolve os limites do MUNDO INTEIRO.
// 3. Com os limites errados, a biblioteca não aplica a regra "polígono
//    pequeno não ganha pontos internos" e espalha a grade em espiral pelo globo
//    inteiro.
// 4. Os triângulos do miolo não passam pelo teste de ponto dentro do polígono
//    (esse teste só roda nos triângulos da borda), então a malha de Malta
//    passou a cobrir o globo todo.
// 5. O raycast do globe.gl acerta essa malha fantasma em qualquer toque do
//    mouse - e devolve Malta.
//
// A regra do conjunto de dados é: anel externo no sentido HORÁRIO (shoelace
// negativo) e buraco no sentido contrário. A normalização abaixo garante
// essa regra, e a verificação garante que a malha de cada ilha não saia da
// própria ilha - que é o que realmente importa.

import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

/** Área com sinal de um anel (shoelace). Negativo = horário. */
export function ringShoelace(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return sum / 2;
}

/**
 * Inverte o sentido de um anel FECHADO, mantendo o fechamento no lugar.
 *
 * Um `reverse()` ingênuo trocaria a primeira e a última posição, e o anel
 * ficaria com o ponto duplicado no começo e nenhum no fim - e aí o anel deixa
 * de ser fechado, que é pior que a orientação errada.
 */
function reverseRing(ring) {
  if (ring.length < 4) return ring;
  return [ring[0], ...ring.slice(1, -1).reverse(), ring[ring.length - 1]];
}

function isPolygon(geometry) {
  return geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon');
}

function islandsOf(geometry) {
  if (!isPolygon(geometry)) return [];
  return geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
}

/**
 * Garante a orientação do conjunto de dados: anel externo horário, buraco
 * anti-horário. Devolve a geometria nova e a lista do que foi corrigido.
 */
export function normalizeWinding(geometry) {
  if (!isPolygon(geometry)) return { geometry, corrected: [] };
  const corrected = [];

  const fixIsland = (island, label) => {
    if (!island.length) return island;
    const outer = island[0];
    if (ringShoelace(outer) > 0) {
      corrected.push(`${label}: anel externo invertido (era anti-horário)`);
      island = [reverseRing(outer), ...island.slice(1)];
    }
    // Os buracos andam na direção contrária do anel externo.
    const outerIsClockwise = ringShoelace(island[0]) < 0;
    island = island.map((ring, index) => {
      if (index === 0) return ring;
      const holeIsClockwise = ringShoelace(ring) < 0;
      if (holeIsClockwise === outerIsClockwise) {
        corrected.push(`${label}: buraco ${index} invertido`);
        return reverseRing(ring);
      }
      return ring;
    });
    return island;
  };

  if (geometry.type === 'Polygon') {
    return {
      geometry: { ...geometry, coordinates: fixIsland(geometry.coordinates, 'polígono') },
      corrected,
    };
  }
  return {
    geometry: {
      ...geometry,
      coordinates: geometry.coordinates.map((island, index) => fixIsland(island, `ilha ${index}`)),
    },
    corrected,
  };
}

/**
 * Verifica, com a MESMA biblioteca que desenha o globo, que a malha de cada
 * ilha não passa da própria ilha.
 *
 * Medir é melhor que conferir regra: a regra é a hipótese, e a medição é o
 * fato. Se um dia entrar um anel com a orientação errada - de uma fonte nova,
 * de uma simplifier nova - o build falha em vez de publicar um atlas que
 * responde "Malta" a qualquer clique.
 */
export async function verifyIslandMeshes(features, root) {
  const libPath = join(root, 'node_modules/three-conic-polygon-geometry/src/geoPolygonTriangulate.js');
  let triangulate;
  try {
    ({ default: triangulate } = await import(pathToFileURL(libPath).href));
  } catch (error) {
    // Sem a biblioteca não dá para medir. Não é motivo para quebrar o build:
    // a dependência é transitiva e pode mudar de lugar.
    return { skipped: true, reason: error.message, problems: [] };
  }

  const problems = [];
  const TOLERANCE = 0.01; // graus

  for (const feature of features) {
    const islands = islandsOf(feature.geometry);
    islands.forEach((island, index) => {
      if (!island.length) return;
      const own = island.flat(1);
      const lngs = own.map((p) => p[0]);
      const lats = own.map((p) => p[1]);
      const ownLng = [Math.min(...lngs), Math.max(...lngs)];
      const ownLat = [Math.min(...lats), Math.max(...lats)];

      let mesh;
      try {
        mesh = triangulate(island, { resolution: 5 });
      } catch (error) {
        problems.push(`${feature.properties.i}: ilha ${index} não triangulou (${error.message})`);
        return;
      }
      const points = mesh.triangles.points;
      const meshLng = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))];
      const meshLat = [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))];

      const lngExcess = Math.max(ownLng[0] - meshLng[0], meshLng[1] - ownLng[1]);
      const latExcess = Math.max(ownLat[0] - meshLat[0], meshLat[1] - ownLat[1]);
      if (lngExcess > TOLERANCE || latExcess > TOLERANCE) {
        problems.push(
          `${feature.properties.i} (${feature.properties.n}) ilha ${index}: a malha sai da ilha `
          + `(${meshLng[0].toFixed(2)}..${meshLng[1].toFixed(2)} × ${meshLat[0].toFixed(2)}..${meshLat[1].toFixed(2)}) `
          + `para uma ilha de ${ownLng[0].toFixed(2)}..${ownLng[1].toFixed(2)} × ${ownLat[0].toFixed(2)}..${ownLat[1].toFixed(2)}`,
        );
      }
    });
  }
  return { skipped: false, problems };
}
