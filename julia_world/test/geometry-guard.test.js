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
  ringShoelace, normalizeWinding, validateStructure, verifyIslandMeshes,
  slackFor, sphericalDistance,
} from '../tools/geometry-guard.mjs';
import { hashOfData } from '../tools/stamp-version.mjs';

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

test('a malha de cada ilha fica dentro da própria ilha', async () => {
  // A medição, e não a regra. Se um dia entrar uma ilha com a orientação
  // errada - de uma fonte nova, de uma simplifier nova - o teste falha em vez
  // de publicar um atlas que responde "Malta" a qualquer clique.
  const result = await verifyIslandMeshes(EARTH.features, root);
  assert.deepEqual(result.problems, [], `ilhas com a malha fora do país:\n${result.problems.join('\n')}`);
});

test('o hash do dado ignora a data do build', () => {
  // O arquivo de dados carrega `built`, que muda todo dia. Se a data entrar na
  // conta, o `?v=` vira cache miss diário sem nenhuma mudança de verdade.
  const hoje = 'window.__EARTH__={"built":"2026-11-28","features":[]};';
  const amanha = 'window.__EARTH__={"built":"2026-11-29","features":[]};';
  assert.equal(hashOfData(hoje), hashOfData(amanha), 'a data do build entrou no hash');
  // E o resto do conteúdo tem que entrar.
  const outro = 'window.__EARTH__={"built":"2026-11-28","features":[1]};';
  assert.notEqual(hashOfData(hoje), hashOfData(outro), 'o conteúdo não entrou no hash');
});

test('a guarda PEGA o defeito: os dados crus de Malta', async () => {
  // O teste acima diz que o dado de HOJE está bom. Este diz que a guarda
  // sabe dizer que o dado está RUIM — senão ela passa em cima de qualquer
  // coisa, e o "teste passa" não quer dizer nada.
  const raw = JSON.parse(readFileSync(join(root, 'data/world.geojson'), 'utf8'));
  const mlt = raw.features.find((f) => f.properties.iso_a3 === 'MLT');
  const feature = { properties: { i: 'MLT', n: 'Malta' }, geometry: mlt.geometry };

  const result = await verifyIslandMeshes([feature], root);
  assert.ok(result.problems.length > 0, 'a guarda passou em cima da Malta crua');
  assert.match(result.problems.join('\n'), /MLT/);
  // A mensagem tem que ser a da checagem PRIMÁRIA (os limites do d3-geo), e
  // não a da medição da malha. As duas pegam a Malta crua sozinhas, e por isso
  // aceitar "qualquer uma das duas" deixava a primária sem tranca: desligar o
  // laço dela deixava a suíte toda verde.
  assert.match(result.problems.join('\n'), /esfera menos a ilha/);
});

test('a guarda reprova geometria que a normalização não conserta', () => {
  const base = { properties: { i: 'XX', n: 'Teste' } };
  const casos = [
    ['anel aberto', { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0.5]]] }],
    ['coordenada NaN', { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, NaN], [0, 0]]] }],
    ['anel de três pontos', { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1]]] }],
    ['anel de área zero', { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 0], [0, 0]]] }],
    ['geometria de outro tipo', { type: 'GeometryCollection', geometries: [] }],
  ];
  for (const [nome, geometry] of casos) {
    const problems = validateStructure({ ...base, geometry });
    assert.ok(problems.length > 0, `a guarda aceitou: ${nome}`);
  }
});

test('a validação estrutural aceita o que é válido', () => {
  const valido = {
    properties: { i: 'XX', n: 'Teste' },
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] },
  };
  assert.deepEqual(validateStructure(valido), []);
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

test('normalizeWinding não anuncia correção que não fez', () => {
  // Um anel de três pontos não dá para inverter: `reverseRing` devolve o
  // anel intacto. Dizer "corrigido" nesse caso é pior que não dizer nada, e a
  // validação estrutural tem que reprovar o anel.
  const curto = [[0, 0], [1, 0], [1, 1]];
  const { corrected } = normalizeWinding({ type: 'Polygon', coordinates: [curto] });
  assert.equal(corrected.length, 1);
  assert.match(corrected[0], /não dá para inverter/);
});

test('normalizeWinding deixa o que já está bom intacto', () => {
  const horario = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
  const { geometry, corrected } = normalizeWinding({ type: 'Polygon', coordinates: [horario] });
  assert.deepEqual(corrected, []);
  assert.deepEqual(geometry.coordinates[0], horario);
});

test('o pino de Malta continua clicável e ancorado no lugar', () => {
  // O pino tem duas exigências que o navegador não avisa quando quebra:
  // receber o clique (`pointer-events`) e ficar ancorado no ponto projetado
  // (o `translate` compõe com o `transform` inline do CSS2DRenderer, e um
  // valor a mais joga o pino uma largura inteira para fora).
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const bloco = html.match(/\.malta-pin\s*\{([^}]*)\}/);
  assert.ok(bloco, 'não achei o bloco .malta-pin no index.html');
  const css = bloco[1];
  assert.match(css, /pointer-events:\s*auto/, 'o pino precisa receber o clique');
  assert.match(css, /translate:\s*0\s+-50%/, 'o pino precisa ficar ancorado pela base');
  assert.doesNotMatch(css, /translate:\s*-50%/, 'o translate do pino soma com o do CSS2DRenderer');
});

test('o pino de Malta para a propagação do ponteiro', () => {
  // O bug do pino era uma CORRIDA: o globe.gl dispara o clique do país dentro
  // de um requestAnimationFrame, ou seja, depois do `click` do navegador. O
  // pino abria Malta e um quadro depois o globo sobrescrevia com a Itália.
  // O que impede é o `pointerdown` parar a propagação — o listener do
  // container do globe.gl é de bolha, e nunca chega a marcar o toque.
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const bloco = app.match(/\.htmlElement\(\(f\) => \{([\s\S]*?)\n  \}\);/);
  assert.ok(bloco, 'não achei o acessor htmlElement do atlas');
  const codigo = bloco[1];
  assert.match(codigo, /addEventListener\('pointerdown'[\s\S]*?stopPropagation\(\)/, 'o pino precisa parar o pointerdown');
  assert.match(codigo, /addEventListener\('pointerup'[\s\S]*?stopPropagation\(\)/, 'o pino precisa parar o pointerup');
  assert.match(codigo, /hideTooltip\(\)/, 'o pino precisa esconder o tooltip do país que está por baixo');
});

test('a folga da guarda não é inflada por aresta fantasma', () => {
  // A folga vem do comprimento da maior aresta. Medir errado a aresta deixa a
  // guarda sem dente: uma folga de centenas de graus passa batendo em
  // qualquer coisa.
  //
  // Caso 1: uma aresta que atravessa o antimeridiano tem DOIS graus.
  assert.ok(sphericalDistance([179, 0], [-179, 0]) < 3, 'o antimeridiano foi medido como 358 graus');
  const antimeridiano = [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]];
  assert.ok(slackFor(antimeridiano) < 5, `folga inflada pelo antimeridiano: ${slackFor(antimeridiano)}`);

  // Caso 2: a última aresta de um anel e a primeira do anel seguinte (a borda
  // de um buraco) não são uma aresta.
  const comBuraco = [
    [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
    [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]],
  ];
  const soOExterior = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]];
  assert.equal(slackFor(comBuraco), slackFor(soOExterior), 'o buraco inflou a folga');
});

test('uma ilha legítima no antimeridiano não é reprovada', async () => {
  // Uma ilha que atravessa o antimeridiano é legítima, e os limites do d3-geo
  // saem com a longitude virada (minLng maior que maxLng). A guarda tem que
  // aguentar esse caso sem chamar de defeito — e sem inflar a folga, que é o
  // que a faria deixar passar qualquer coisa.
  const feature = {
    properties: { i: 'ZZ', n: 'Teste' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]],
    },
  };
  const result = await verifyIslandMeshes([feature], root);
  assert.deepEqual(result.problems, [], `ilha legítima reprovada:\n${result.problems.join('\n')}`);
  assert.deepEqual(validateStructure(feature), [], 'a ilha legítima devia passar na validação estrutural');
  // E a guarda tem que DECLARAR que pulou, em vez de fingir que conferiu.
  assert.equal(result.skippedAntimeridian.length, 1, 'a guarda pulou a ilha sem dizer');
});

test('a folga pequena ainda reprova um defeito de verdade', async () => {
  // O teste de cima é o caso legítimo; este é o defeito. A ilha está no
  // antimeridiano e o anel está na orientação errada: o d3-geo vai ler
  // "a esfera menos a ilha", e a guarda tem que dizer.
  const feature = {
    properties: { i: 'ZZ', n: 'Teste' },
    geometry: {
      type: 'Polygon',
      coordinates: [[[179, -1], [179, 1], [-179, 1], [-179, -1], [179, -1]]],
    },
  };
  // No antimeridiano, os limites não distinguem anel virado de anel legítimo.
  // Quem pega o anel virado é a validação estrutural, que confere a
  // ORIENTAÇÃO — e essa é exata, sem depender do d3-geo.
  assert.deepEqual(validateStructure(feature).length > 0, true, 'a validação estrutural aceitou o anel virado');
});
