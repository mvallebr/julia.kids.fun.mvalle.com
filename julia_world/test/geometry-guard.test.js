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
  slackFor, sphericalDistance, ringArea, isComplement,
} from '../tools/geometry-guard.mjs';
import { hashOfData } from '../tools/stamp-version.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EARTH = JSON.parse(
  readFileSync(join(root, 'data/earth-data.js'), 'utf8')
    .replace(/^window\.__EARTH__=/, '')
    .replace(/;\s*$/, ''),
);

test('toda ilha externa é lida pelo d3-geo como o país', () => {
  // O d3-geo é quem triangula o país: área pequena = o país; área perto de
  // 4π = "a esfera menos a ilha". Shoelace plano não serve aqui, porque em
  // anéis que cruzam o antimeridiano ele pode dar o sentido contrário.
  for (const feature of EARTH.features) {
    const islands = feature.geometry.type === 'MultiPolygon'
      ? feature.geometry.coordinates
      : [feature.geometry.coordinates];
    islands.forEach((island, index) => {
      assert.ok(
        !isComplement(ringArea(island[0])),
        `${feature.properties.i} (${feature.properties.n}) ilha ${index}: o anel externo é lido como o complemento`,
      );
      island.slice(1).forEach((hole, holeIndex) => {
        assert.ok(
          isComplement(ringArea(hole)),
          `${feature.properties.i} ilha ${index} buraco ${holeIndex}: o buraco não é lido como complemento`,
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
test('a normalização corrige exterior e buraco em qualquer combinação e preserva o buraco', async () => {
  // Quatro combinações independentes: o exterior e o buraco podem chegar cada
  // um em qualquer sentido. O d3 precisa ler o exterior como o país (área
  // pequena) e o buraco como o complemento (área perto de 4π).
  const exterior = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const buraco = [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]];
  const pointInRing = ([x, y], ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const triangulate = (await import('../node_modules/three-conic-polygon-geometry/src/geoPolygonTriangulate.js')).default;

  for (const virarExterior of [false, true]) {
    for (const virarBuraco of [false, true]) {
      const outer = virarExterior ? [...exterior].reverse() : exterior;
      const hole = virarBuraco ? [...buraco].reverse() : buraco;
      const source = {
        properties: { i: 'ZZ', n: 'Teste com buraco' },
        geometry: { type: 'Polygon', coordinates: [outer, hole] },
      };
      const { geometry } = normalizeWinding(source.geometry);
      assert.ok(!isComplement(ringArea(geometry.coordinates[0])), 'exterior ainda é lido como complemento');
      assert.ok(isComplement(ringArea(geometry.coordinates[1])), 'buraco ainda é lido como país');
      assert.deepEqual(validateStructure({ ...source, geometry }), []);

      const mesh = triangulate(geometry.coordinates, { resolution: 5 }).triangles;
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const a = mesh.points[mesh.indices[i]];
        const b = mesh.points[mesh.indices[i + 1]];
        const c = mesh.points[mesh.indices[i + 2]];
        const center = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
        assert.equal(pointInRing(center, geometry.coordinates[1]), false, 'a malha preencheu o buraco');
      }
    }
  }
});

test('normalizeWinding não anuncia correção que não fez', () => {
  // Um anel de três pontos não é lido pelo d3 como "a esfera menos a ilha" —
  // ele não tem área nenhuma. Então não há o que inverter, e a normalização
  // não tem nada a anunciar. Quem reprova o anel é a validação estrutural
  // (faltam pontos para fechar um anel).
  const curto = [[0, 0], [1, 0], [1, 1]];
  const { corrected } = normalizeWinding({ type: 'Polygon', coordinates: [curto] });
  assert.deepEqual(corrected, [], 'a normalização anunciou correção onde não tinha o que corrigir');
  assert.ok(validateStructure({
    properties: { i: 'XX', n: 'Teste' },
    geometry: { type: 'Polygon', coordinates: [curto] },
  }).length > 0, 'a validação estrutural aceitou um anel de três pontos');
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
  //
  // A fixture é montada para que a ligação artificial seja a MAIOR aresta: se
  // ela for menor que as arestas de verdade, o teste passa mesmo com a
  // implementação errada — e foi exatamente o que aconteceu na primeira
  // versão deste teste.
  const comBuraco = [
    [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
    [[0.9, 0.9], [0.1, 0.9], [0.1, 0.1], [0.9, 0.1], [0.9, 0.9]],
  ];
  const soOExterior = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];
  assert.equal(slackFor(comBuraco), slackFor(soOExterior), 'o buraco inflou a folga');
  // E a folga não pode ser a de uma aresta de 1,3 grau (a ligação entre os
  // anéis achatados): com a implementação antiga, o achatamento media essa
  // ligação e a folga crescia.
  assert.ok(slackFor(comBuraco) < 0.2, `a folga foi inflada pelo buraco: ${slackFor(comBuraco)}`);
});

test('no antimeridiano, a ASSINATURA do defeito é a área, não os limites', async () => {
  // Este é o caso que a terceira revisão achou: uma ilha pequena que cruza o
  // antimeridiano tem os LIMITES do mundo tanto virada quanto não virada — o
  // d3-geo não distingue as duas coisas. Quem distingue é a ÁREA: virada, a
  // ilha é lida como "a esfera menos a ilha" (área perto de 4π).
  //
  // E é por isso que a guarda NÃO pode pular as ilhas do antimeridiano: pular
  // uma ilha que a biblioteca de malha não sabe triangular é o defeito do
  // Malta voltando sem ninguém ver.
  const virada = { type: 'Polygon', coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]] };
  const correta = { type: 'Polygon', coordinates: [[[179, -1], [179, 1], [-179, 1], [-179, -1], [179, -1]]] };

  const featureVirada = { properties: { i: 'ZZ', n: 'Teste' }, geometry: virada };
  const resultadoVirada = await verifyIslandMeshes([featureVirada], root);
  assert.ok(resultadoVirada.problems.length > 0, 'a guarda passou em cima da ilha virada no antimeridiano');

  // E a ilha CORRETA no antimeridiano não pode ser reprovada.
  const featureCorreta = { properties: { i: 'ZZ', n: 'Teste' }, geometry: correta };
  const resultadoCorreto = await verifyIslandMeshes([featureCorreta], root);
  assert.deepEqual(resultadoCorreto.problems, [], `ilha legítima reprovada:\n${resultadoCorreto.problems.join('\n')}`);
});

test('normalizar uma ilha no antimeridiano deixa a malha LOCAL', async () => {
  // O ponto final de tudo: depois de normalizar, a ilha do antimeridiano tem
  // de triangular para uma malha pequena. A malha globalizada era o defeito
  // do Malta — e a assinatura dela era a área, não os limites.
  const virada = { type: 'Polygon', coordinates: [[[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]] };
  const { geometry } = normalizeWinding(virada);
  const area = ringArea(geometry.coordinates[0]);
  assert.ok(!isComplement(area), `a ilha normalizada ainda é lida como a esfera menos a ilha (área ${area.toFixed(4)})`);

  // E a malha de verdade: pequena, não o globo inteiro.
  const triangulate = (await import('../node_modules/three-conic-polygon-geometry/src/geoPolygonTriangulate.js')).default;
  const pontos = triangulate(geometry.coordinates, { resolution: 5 }).triangles.points;
  const altura = Math.max(...pontos.map((p) => p[1])) - Math.min(...pontos.map((p) => p[1]));
  assert.ok(altura < 10, `a malha ainda cobre o globo: ${altura.toFixed(1)} graus de latitude`);
});
