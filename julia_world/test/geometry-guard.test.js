// Testes da guarda de geometria.
//
// O defeito que estes testes trancam: duas ilhas de Malta estavam com a
// orientação contrária à de todos os outros países. O d3-geo lia cada uma
// delas como "a esfera menos a ilha", a malha do país passava a cobrir o globo
// inteiro, e o clique no atlas respondia "Malta" a qualquer toque.
//
// O teste do DADO é barato e o teste da MALHA é o que vale: a malha é o que o
// raycast acerta, e é ela que não pode passar do país.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ringShoelace, normalizeWinding, verifyIslandMeshes,
} from '../tools/geometry-guard.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EARTH = JSON.parse(
  readFileSync(join(root, 'data/earth-data.js'), 'utf8')
    .replace(/^window\.__EARTH__=/, '')
    .replace(/;\s*$/, ''),
);

test('toda ilha tem anel externo no sentido horário', () => {
  // A convenção do conjunto de dados: anel externo horário, buraco na
  // direção contrária. Um anel externo anti-horário é lido pelo d3-geo como
  // "a esfera menos a ilha".
  for (const feature of EARTH.features) {
    const islands = feature.geometry.type === 'MultiPolygon'
      ? feature.geometry.coordinates
      : [feature.geometry.coordinates];
    islands.forEach((island, index) => {
      const outer = ringShoelace(island[0]);
      assert.ok(
        outer < 0,
        `${feature.properties.i} (${feature.properties.n}) ilha ${index}: anel externo anti-horário (${outer})`,
      );
      island.slice(1).forEach((hole, holeIndex) => {
        assert.ok(
          ringShoelace(hole) > 0,
          `${feature.properties.i} ilha ${index} buraco ${holeIndex}: buraco no sentido do anel externo`,
        );
      });
    });
  }
});

test('a malha de cada ilha fica dentro da própria ilha', () => {
  // A medição, e não a regra. Se um dia entrar uma ilha com a orientação
  // errada - de uma fonte nova, de uma simplifier nova - o teste falha em vez
  // de publicar um atlas que responde "Malta" a qualquer clique.
  return verifyIslandMeshes(EARTH.features, root).then((result) => {
    if (result.skipped) return; // sem a biblioteca não há o que medir
    assert.deepEqual(result.problems, [], `ilhas com a malha fora do país:\n${result.problems.join('\n')}`);
  });
});

test('normalizeWinding conserta o anel anti-horário e mexe no resto', () => {
  const antiHorario = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const horario = [...antiHorario].reverse();
  assert.ok(ringShoelace(antiHorario) > 0);
  assert.ok(ringShoelace(horario) < 0);

  const { geometry, corrected } = normalizeWinding({
    type: 'Polygon',
    coordinates: [antiHorario],
  });
  assert.equal(corrected.length, 1);
  assert.ok(ringShoelace(geometry.coordinates[0]) < 0, 'o anel devia ficar horário');
  // O fechamento do anel tem que continuar no fim: um reverse() ingênuo
  // deixaria o anel aberto, que é pior que a orientação errada.
  const ring = geometry.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1]);
  assert.equal(ring.length, antiHorario.length);
});

test('normalizeWinding deixa o que já está bom intacto', () => {
  const horario = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
  const { geometry, corrected } = normalizeWinding({ type: 'Polygon', coordinates: [horario] });
  assert.deepEqual(corrected, []);
  assert.deepEqual(geometry.coordinates[0], horario);
});
