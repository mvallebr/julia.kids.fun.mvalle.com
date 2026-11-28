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
import { geoArea } from 'd3-geo';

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

/**
 * A área que o d3-geo devolve para um anel lido como polígono.
 *
 * É a MESMA convenção que a biblioteca de malha usa para decidir o que é o
 * país. Por isso ela é o critério certo, e o shoelace plano não é: num anel que
 * cruza o antimeridiano o shoelace dá o sentido CONTRÁRIO, e normalizar pelo
 * sentido errado produzia uma malha que cobria o globo — o mesmo defeito do
 * Malta, só que com outro disfarce.
 *
 * Lido pelo d3, um anel devolve a área do PAÍS (pequena) ou a área do
 * COMPLEMENTO (perto de 4π). Uma ilha com área perto de 4π é o defeito: o d3
 * está lendo "a esfera menos a ilha".
 */
const FULL_SPHERE = 4 * Math.PI;

export function ringArea(ring) {
  return geoArea({ type: 'Polygon', coordinates: [ring] });
}

/** O anel está sendo lido como o complemento da esfera? */
export function isComplement(area) {
  return Number.isFinite(area) && area > FULL_SPHERE / 2;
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
    // O anel externo tem de ser lido pelo d3 como o PAÍS (área pequena). Se
    // ele é lido como o complemento, está virado.
    const outer = island[0];
    if (isComplement(ringArea(outer))) {
      const fixed = reverseRing(outer);
      // `reverseRing` devolve intacto um anel com menos de quatro pontos. Dizer
      // "corrigido" quando não corrigiu é pior que não dizer nada — e a
      // validação estrutural vai reprovar o anel assim mesmo.
      if (fixed === outer) {
        corrected.push(`${label}: anel externo lido como a esfera menos a ilha, com ${outer.length} pontos — não dá para inverter`);
      } else {
        corrected.push(`${label}: anel externo invertido (o d3 lia "a esfera menos a ilha")`);
        island = [fixed, ...island.slice(1)];
      }
    }
    // E os buracos andam ao contrário: lidos sozinhos, um buraco é o
    // complemento (área perto de 4π), e o anel externo é o país (área
    // pequena).
    island = island.map((ring, index) => {
      if (index === 0) return ring;
      if (!isComplement(ringArea(ring))) {
        const fixed = reverseRing(ring);
        if (fixed === ring) {
          corrected.push(`${label}: buraco ${index} lido como país com ${ring.length} pontos — não dá para inverter`);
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
      const area = ringArea(ring);
      if (!Number.isFinite(area)) {
        problems.push(`${ringWhere}: a área do d3-geo não é um número`);
        return;
      }
      if (area === 0) problems.push(`${ringWhere}: área zero`);
      // A ORIENTAÇÃO, pela área do d3: o anel externo tem de ser lido como o
      // país (área pequena) e o buraco como o complemento (área perto de 4π).
      // É a mesma regra que a normalização aplica, e a mesma que a biblioteca
      // de malha usa — por isso ela vale também no antimeridiano, onde o
      // shoelace plano mente.
      const lidoComoComplemento = isComplement(area);
      const deveSerComplemento = ringIndex > 0;
      if (lidoComoComplemento !== deveSerComplemento) {
        problems.push(
          `${ringWhere}: o d3-geo lê este anel como ${lidoComoComplemento ? 'a esfera menos a ilha' : 'a ilha'} `
          + `e a regra pede ${deveSerComplemento ? 'o complemento' : 'a ilha'} (área ${area.toFixed(4)})`,
        );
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

  // ── 1. Primária: a área que o d3-geo devolve ───────────────────────────────
  //
  // O defeito tem uma assinatura EXATA: o d3-geo lê a ilha como "a esfera
  // menos a ilha", e a área do anel externo sai perto de 4π.
  //
  // A assinatura por ÁREA funciona para qualquer geometria, inclusive as que
  // cruzam o antimeridiano — onde os LIMITES também viram o mundo, e não
  // distinguiam uma ilha legítima de uma virada. Foi por isso que a guarda
  // pulava as ilhas do antimeridiano: e pular uma ilha que a biblioteca de
  // malha NÃO sabe triangular é exatamente o defeito voltando sem ninguém
  // ver.
  const { geoBounds } = await import('d3-geo');
  for (const feature of features) {
    for (const [index, island] of islandsOf(feature.geometry).entries()) {
      if (!island.length) continue;
      const own = ownBounds(island);
      const label = `${feature.properties.i} (${feature.properties.n}) ilha ${index}`;
      const area = ringArea(island[0]);
      if (isComplement(area)) {
        problems.push(
          `${label}: o d3-geo lê a ilha como "a esfera menos a ilha" `
          + `(área ${area.toFixed(4)} de ${FULL_SPHERE.toFixed(4)})`,
        );
        continue;
      }
      // Os limites ainda são conferidos, com a folga derivada da aresta. Numa
      // ilha que cruza o antimeridiano os limites saem com a longitude virada
      // (minLng maior que maxLng), e a comparação não quer dizer nada — quem
      // protege esse caso é a área, acima.
      if (own.lng[0] < -170 && own.lng[1] > 170) continue;
      const bounds = geoBounds({ type: 'Polygon', coordinates: island });
      const finite = bounds.every((pair) => pair.every((value) => Number.isFinite(value)));
      if (!finite) {
        problems.push(`${label}: o d3-geo não devolveu limites utilizáveis`);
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

  return { problems, meshMeasured: Boolean(triangulate) };
}
