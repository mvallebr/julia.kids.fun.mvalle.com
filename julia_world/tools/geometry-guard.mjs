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
// negativo) e buraco no sentido contrário. A normalização abaixo CORRIGE o que
// está errado, e a validação estrutural REPROVA o que não dá para corrigir
// (NaN, anel aberto, anel curto, geometria estranha).
//
// Uma ressalva honesta: como a normalização roda antes, um anel anti-horário
// na FONTE é corrigido em silêncio e o build passa. O que o build reprova é o
// resíduo: o que a normalização não conseguiu corrigir, e a malha que ainda
// sai da ilha.

import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

/**
 * Distância esférica entre dois pontos, em graus.
 *
 * A longitude vai de -180 a 180, então uma aresta que atravessa o
 * antimeridiano tem DOIS graus, não 358. Medir pelo `Math.hypot` cru dava
 * 358 e inflava a folga da guarda a ponto de ela parar de reprovar.
 */
export function sphericalDistance(a, b) {
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  let dLng = (b[0] - a[0]) * toRad;
  dLng = ((((dLng + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const lat1 = a[1] * toRad;
  const lat2 = b[1] * toRad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h))) * (180 / Math.PI);
}

/**
 * A ilha cruza o antimeridiano?
 *
 * Nesse caso o d3-geo devolve os limites do MUNDO — tanto para um anel
 * legítimo quanto para um anel virado. A checagem de limites não distingue os
 * dois casos, e uma ilha legítima no antimeridiano seria reprovada por engano.
 * A ORIENTAÇÃO continua sendo conferida em separado, pela validação
 * estrutural, que é exata e não depende do d3-geo.
 */
function crossesAntimeridian(own) {
  return own.lng[0] < -170 && own.lng[1] > 170;
}

/** Área com sinal de um anel (shoelace). Negativo = horário. */
export function ringShoelace(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return sum / 2;
}

/**
 * Inverte o sentido de um anel.
 *
 * Inverter um anel FECHADO não o abre: o primeiro e o último ponto são o mesmo,
 * então depois do.reverse() eles continuam sendo o mesmo. A inversão troca o
 * sentido do percorrido e pronto.
 *
 * Menos de quatro pontos não é um anel, e a validação estrutural reprova
 * esse caso — aqui a função só devolve o anel intacto, para a normalização
 * não anunciar uma correção que não fez.
 */
function reverseRing(ring) {
  if (ring.length < 4) return ring;
  return [...ring].reverse();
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
      const fixed = reverseRing(outer);
      // `reverseRing` devolve intacto um anel com menos de quatro pontos. Dizer
      // "corrigido" quando não corrigiu é pior que não dizer nada — e a
      // validação estrutural vai reprovar o anel assim mesmo.
      if (fixed === outer) {
        corrected.push(`${label}: anel externo anti-horário com ${outer.length} pontos — não dá para inverter`);
      } else {
        corrected.push(`${label}: anel externo invertido (era anti-horário)`);
        island = [fixed, ...island.slice(1)];
      }
    }
    // Os buracos andam na direção contrária do anel externo.
    const outerIsClockwise = ringShoelace(island[0]) < 0;
    island = island.map((ring, index) => {
      if (index === 0) return ring;
      const holeIsClockwise = ringShoelace(ring) < 0;
      if (holeIsClockwise === outerIsClockwise) {
        const fixed = reverseRing(ring);
        if (fixed === ring) {
          corrected.push(`${label}: buraco ${index} na orientação errada com ${ring.length} pontos — não dá para inverter`);
          return ring;
        }
        corrected.push(`${label}: buraco ${index} invertido`);
        return fixed;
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
 * Valida a ESTRUTURA de uma ilha, depois da normalização.
 *
 * A normalização corrige o que dá para corrigir (a orientação). O que não dá
 * — coordenada NaN, anel aberto, anel com menos de quatro pontos, anel de
 * área zero, geometria que não é polígono — precisa PARAR o build, porque
 * nenhuma normalização conserta isso e o dado sairia publicado assim.
 *
 * E a normalização não pode anunciar uma correção que não fez: `reverseRing`
 * devolve intacto um anel com menos de quatro pontos, e dizer "corrigido"
 * nesse caso é pior que não dizer nada.
 */
export function validateStructure(feature) {
  const problems = [];
  const label = `${feature.properties.i} (${feature.properties.n})`;
  const geometry = feature.geometry;

  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) {
    problems.push(`${label}: geometria do tipo "${geometry?.type ?? 'nenhuma'}" — o atlas só sabe desenhar Polygon e MultiPolygon`);
    return problems;
  }

  const islands = islandsOf(geometry);
  if (!islands.length) problems.push(`${label}: sem nenhuma ilha`);

  islands.forEach((island, index) => {
    const where = `${label} ilha ${index}`;
    if (!island.length) {
      problems.push(`${where}: anel vazio`);
      return;
    }
    island.forEach((ring, ringIndex) => {
      const ringWhere = `${where} anel ${ringIndex}`;
      if (ring.length < 4) {
        problems.push(`${ringWhere}: ${ring.length} ponto(s) — um anel precisa de pelo menos 4`);
        return;
      }
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        problems.push(`${ringWhere}: anel aberto (começa em ${first} e termina em ${last})`);
      }
      if (ring.some((point) => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) {
        problems.push(`${ringWhere}: coordenada não finita`);
        return;
      }
      const area = ringShoelace(ring);
      if (area === 0) problems.push(`${ringWhere}: área zero`);
      // A orientação: o anel externo horário, o buraco na direção contrária.
      // É a MESMA regra que a normalização aplica — aqui ela é conferida em vez
      // de corrigida, e uma falha é erro de build.
      const shouldBeClockwise = ringIndex === 0;
      const isClockwise = area < 0;
      if (shouldBeClockwise !== isClockwise) {
        problems.push(`${ringWhere}: anel ${isClockwise ? 'horário' : 'anti-horário'} onde a regra pede ${shouldBeClockwise ? 'horário' : 'anti-horário'}`);
      }
    });
  });
  return problems;
}

/**
 * A folga da checagem, em graus: de quanto a malha pode passar da caixa da
 * ilha sem que isso seja defeito.
 *
 * Não é um número mágico: o d3-geo trabalha na esfera, e o polígono esférico
 * avança um pouco além da caixa plana do anel. O avanço cresce com o quadrado
 * do comprimento da aresta (para uma aresta de L radianos, o desvio é da ordem
 * de L²/8). Medido no conjunto atual: o maior avanço legítimo é 0,0123 grau
 * (Sudão), e um polígono de 10 graus já falharia com a tolerância antiga de
 * 0,01.
 *
 * A aresta é medida ENTRE PONTOS DE UM MESMO ANEL, e em distância esférica.
 * Duas coisas davam folga inflada e deixavam a guarda sem dente:
 *  - a última aresta de um anel e a primeira do anel seguinte (a borda de um
 *    buraco) não são uma aresta: achatavam a folga;
 *  - uma aresta que atravessa o antimeridiano (179 para -179) tem DOIS graus,
 *    não 358: a folga virava centenas de graus e a guarda passava batendo em
 *    qualquer coisa.
 */
export function slackFor(island) {
  let longest = 0;
  for (const ring of island) {
    for (let i = 1; i < ring.length; i += 1) {
      const length = sphericalDistance(ring[i - 1], ring[i]);
      if (length > longest) longest = length;
    }
  }
  const radians = (longest * Math.PI) / 180;
  // Dobro do limite teórico: o geodésico não é o arco de latitude uniforme.
  return Math.max(0.05, ((radians * radians) / 8) * (180 / Math.PI) * 2);
}

/**
 * Verifica que a malha de cada ilha não passa da própria ilha.
 *
 * São DUAS checagens, e a ordem importa:
 *
 * 1. A CHECAGEM PRIMÁRIA, que é fatal: o d3-geo tem de devolver os limites
 *    reais da ilha. É a raiz do defeito — com os limites do mundo inteiro, a
 *    biblioteca não aplica a regra "polígono pequeno não ganha pontos
 *    internos" e espalha a grade em espiral pelo globo, e a malha passa a
 *    cobrir tudo. Esta checagem depende de `d3-geo`, que é uma dependência
 *    DECLARADA: se ela sumir, o build quebra em vez de continuar sem
 *    verificação nenhuma.
 *
 * 2. A MEDIÇÃO, que é extra: a malha triangulada de verdade fica dentro da
 *    ilha? Ela confirma o fim da história medindo, e não por regra. Depende de
 *    um caminho interno de `three-conic-polygon-geometry`, que pode mudar de
 *    lugar a cada versão — por isso ela AVISA e segue, em vez de fingir que
 *    verificou.
 */
export async function verifyIslandMeshes(features, root) {
  const ownBounds = (island) => {
    const points = island.flat(1);
    const lngs = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    return {
      points,
      lng: [Math.min(...lngs), Math.max(...lngs)],
      lat: [Math.min(...lats), Math.max(...lats)],
    };
  };

  const problems = [];
  const skippedAntimeridian = [];

  // ── 1. Primária: os limites que o d3-geo devolve ──────────────────────────
  //
  // A comparação tem dois braços, e é assim porque "os limites são maiores
  // que os da ilha" NÃO é, sozinho, defeito: o d3-geo trabalha na esfera, e o
  // polígono esférico avança um pouco além da caixa plana do anel. Medido no
  // conjunto de dados inteiro: o maior avanço legítimo é 0,0123 grau (Sudão),
  // por causa da curvatura. O defeito, esse, são ~180 graus.
  //
  // Por isso o primeiro braço é a ASSINATURA exata: os limites viraram o
  // mundo inteiro (o d3-geo lendo o anel como "a esfera menos a ilha"). O
  // segundo é uma margem folgada, 80 vezes o avanço legítimo, para pegar
  // qualquer outra degeneração.
  const WORLD_SPAN = 359.9; // graus de longitude: o mundo inteiro

  const { geoBounds } = await import('d3-geo');
  for (const feature of features) {
    for (const [index, island] of islandsOf(feature.geometry).entries()) {
      if (!island.length) continue;
      const own = ownBounds(island);
      const bounds = geoBounds({ type: 'Polygon', coordinates: island });
      const finite = bounds.every((pair) => pair.every((value) => Number.isFinite(value)));
      if (!finite) {
        problems.push(
          `${feature.properties.i} (${feature.properties.n}) ilha ${index}: o d3-geo não devolveu limites utilizáveis`,
        );
        continue;
      }
      const ownLngSpan = own.lng[1] - own.lng[0];
      const boundsLngSpan = bounds[1][0] - bounds[0][0];
      const label = `${feature.properties.i} (${feature.properties.n}) ilha ${index}`;
      if (crossesAntimeridian(own)) {
        // Não dá para distinguir "ilha no antimeridiano" de "anel virado" pelos
        // limites: os dois devolvem o mundo. A guarda pula esta ilha e diz que
        // pulou, em vez de reprovar uma ilha legítima.
        skippedAntimeridian.push(label);
        continue;
      }
      if (boundsLngSpan >= WORLD_SPAN && ownLngSpan < WORLD_SPAN) {
        problems.push(
          `${label}: o d3-geo leu a ilha como "a esfera menos a ilha" e devolveu os limites do mundo `
          + `(longitude de ${bounds[0][0].toFixed(1)} a ${bounds[1][0].toFixed(1)} para uma ilha de `
          + `${own.lng[0].toFixed(2)} a ${own.lng[1].toFixed(2)})`,
        );
        continue;
      }
      const excess = Math.max(
        own.lng[0] - bounds[0][0], bounds[1][0] - own.lng[1],
        own.lat[0] - bounds[0][1], bounds[1][1] - own.lat[1],
      );
      if (excess > slackFor(island)) {
        problems.push(
          `${label}: os limites passam da ilha em ${excess.toFixed(3)} graus `
          + `(${JSON.stringify(bounds.map((p) => p.map((v) => +v.toFixed(2))))} para uma ilha de `
          + `${JSON.stringify([own.lng.map((v) => +v.toFixed(2)), own.lat.map((v) => +v.toFixed(2))])})`,
        );
      }
    }
  }

  // ── 2. Medição: a malha de verdade ────────────────────────────────────────
  const libPath = join(root, 'node_modules/three-conic-polygon-geometry/src/geoPolygonTriangulate.js');
  let triangulate = null;
  try {
    ({ default: triangulate } = await import(pathToFileURL(libPath).href));
  } catch (error) {
    console.log(`atenção: medição de malha pulada (${error.message}) — a checagem primária segue valendo`);
  }

  if (triangulate) {
    for (const feature of features) {
      for (const [index, island] of islandsOf(feature.geometry).entries()) {
        if (!island.length) continue;
        const own = ownBounds(island);
        if (crossesAntimeridian(own)) continue;
        let mesh;
        try {
          mesh = triangulate(island, { resolution: 5 });
        } catch (error) {
          problems.push(`${feature.properties.i}: ilha ${index} não triangulou (${error.message})`);
          continue;
        }
        const points = mesh.triangles.points;
        const meshLng = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))];
        const meshLat = [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))];
        const excess = Math.max(
          own.lng[0] - meshLng[0], meshLng[1] - own.lng[1],
          own.lat[0] - meshLat[0], meshLat[1] - own.lat[1],
        );
        if (excess > slackFor(island)) {
          problems.push(
            `${feature.properties.i} (${feature.properties.n}) ilha ${index}: a malha sai da ilha `
            + `(${meshLng[0].toFixed(2)}..${meshLng[1].toFixed(2)} × ${meshLat[0].toFixed(2)}..${meshLat[1].toFixed(2)}) `
            + `para uma ilha de ${own.lng[0].toFixed(2)}..${own.lng[1].toFixed(2)} × ${own.lat[0].toFixed(2)}..${own.lat[1].toFixed(2)}`,
          );
        }
      }
    }
  }

  return { problems, meshMeasured: Boolean(triangulate), skippedAntimeridian };
}
