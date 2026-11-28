// Testes do CSS do RPG.
//
// Até aqui, o CSS do index.html não tinha NENHUM teste: apagar o
// `touch-action: pan-y` de um painel deixava os 400+ testes do projeto
// verdes, e o defeito só voltava no celular. Estes testes são estáticos — leem
// o index.html e conferem a INTENÇÃO declarada, sem navegador.
//
// A checagem de layout de verdade (o arrasto de toque rolando o painel) é
// manual por agora: o projeto não tem Playwright, e `page.touchscreen` é API
// dele. O passo a passo está no ROADMAP.md, item 8. Quando houver um
// navegador no CI, este arquivo é o lugar para subir a checagem de layout.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');

// O bloco de CSS de um seletor, com o conteúdo entre as chaves.
//
// O seletor precisa estar no COMEÇO da linha: sem isso, `body` casava com
// `html, body { height: 100% }` e o teste lia a regra errada.
const blocoDe = (seletor) => {
  const match = html.match(new RegExp(`(?:^|\\n)\\s*${seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `não achei o bloco "${seletor}" no index.html`);
  return match[1];
};

// O MESMO bloco, sem os comentários.
//
// Um bloco de CSS é cheio de PROSA — e a prosa menciona as palavras que o
// teste procura. A mutação `max-height: 88dvh` -> `88vh` deixava o teste
// verde, porque o comentário acima da regra dizia "dvh". Asserção de CSS tem
// que olhar a DECLARAÇÃO, não o texto em volta dela.
const declaracoesDe = (seletor) => blocoDe(seletor).replace(/\/\*[\s\S]*?\*\//g, '');

test('o corpo bloqueia o toque - é o que protege o arrasto do mundo 3D', () => {
  // Se essa regra cair, o dedo passa a girar o mundo ao arrastar um painel, e
  // o jogo fica injogável de um jeito diferente. O teste registra que a regra
  // EXISTE de propósito, e o motivo está no comentário do CSS.
  const body = blocoDe('body');
  assert.match(body, /touch-action:\s*none/);
});

test('todo painel rolável tem o seu próprio touch-action', () => {
  // O `touch-action: none` do corpo alcança os modais: um painel com
  // `overflow-y: auto` dentro de um corpo sem toque NÃO rola no toque, e
  // tudo abaixo da dobra (as opções de resposta do quiz, os botões do
  // minijogo) fica inalcançável. Cada contêiner rolável precisa do seu.
  const rolavel = ['.rpg-panel', '.backdrop', '.rpg-story, .rpg-select, .rpg-ending', '#journal', '#dialogText'];
  for (const seletor of rolavel) {
    const css = declaracoesDe(seletor);
    assert.match(css, /touch-action:\s*pan-y/, `${seletor} precisa de touch-action: pan-y`);
    assert.match(css, /overscroll-behavior:\s*contain/, `${seletor} precisa de overscroll-behavior: contain`);
  }
});

test('todo painel rolável tem teto de altura', () => {
  // O backdrop é um flex centralizado: um painel mais alto que a tela perde o
  // topo E rodapé, porque o excesso do início do bloco não é rolável. O teto
  // evita isso, e o `dvh` evita que o teto seja calculado sobre a altura
  // grande da viewport (com a barra de URL escondida).
  for (const seletor of ['.rpg-panel', '#journal', '#dialog']) {
    const css = declaracoesDe(seletor);
    assert.match(css, /max-height:/, `${seletor} precisa de max-height`);
    // A DECLARAÇÃO, não a prosa: `max-height: 88dvh` tem que estar no CSS.
    assert.match(css, /max-height:[^;]*dvh/, `${seletor} precisa de dvh (a altura real da viewport no celular)`);
  }
  const backdrop = declaracoesDe('.backdrop');
  assert.match(backdrop, /overflow-y:\s*auto/, 'o backdrop precisa ser o rolador');
});

test('as três travas do conserto do celular estão no CSS', () => {
  // Cada uma destas estava no conserto e nenhuma tinha teste: apagá-las
  // deixava a suíte verde. São a diferença entre "o painel rola" e "o painel
  // rola e o topo não some".
  const painel = declaracoesDe('.rpg-panel');
  assert.match(painel, /margin:\s*auto/, 'sem margin auto o painel não encosta no topo quando é alto demais');
  assert.match(painel, /overflow-y:\s*auto/, 'sem overflow o painel não rola');
  // A regra do flex-shrink vive num bloco próprio, com seletor de filho.
  const filhos = declaracoesDe('.rpg-story > *, .rpg-select > *, .rpg-ending > *');
  assert.match(filhos, /flex-shrink:\s*0/, 'sem flex-shrink 0 o texto do capítulo é espremido em vez de rolar');
  const fechar = declaracoesDe('#journalClose');
  assert.match(fechar, /position:\s*sticky/, 'o fechar do caderno precisa ficar grudado');
});

test('no diálogo rola o texto, e não a caixa', () => {
  // A caixa do diálogo tem o botão de fechar PENDURADO fora do canto. Com
  // `overflow` nela, esse botão era recortado — e os botões de resposta
  // desciam junto com o texto. Rolar o texto mantém o nome de quem fala e as
  // opções visíveis, e o ✕ para de ser cortado.
  const dialogo = declaracoesDe('#dialog');
  assert.match(dialogo, /overflow:\s*visible/, 'a caixa do diálogo não pode recortar o botão de fechar');
  const texto = declaracoesDe('#dialogText');
  assert.match(texto, /overflow-y:\s*auto/, 'é o texto que rola');
  assert.match(texto, /min-height:\s*0/, 'sem min-height 0 o texto não encolhe para rolar');
});

test('o caderno desconta as duas áreas seguras', () => {
  const css = blocoDe('#journal');
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});

test('os overlays de tela cheia não perdem o topo quando transbordam', () => {
  // Cada seletor recebe a MESMA regra; checar só a história deixava seleção e
  // final livres para regredir sem o teste perceber.
  const css = declaracoesDe('.rpg-story, .rpg-select, .rpg-ending');
  assert.match(css, /justify-content:\s*flex-start/, 'centralizar num contêiner rolável esconde o topo');
  for (const overlay of ['.rpg-story', '.rpg-select', '.rpg-ending']) {
    const escaped = overlay.replace('.', '\\.');
    assert.match(
      html,
      new RegExp(`${escaped} > :first-child[^}]*margin-top:\\s*auto`),
      `${overlay}: o primeiro filho precisa de margin-top: auto`,
    );
    assert.match(
      html,
      new RegExp(`${escaped} > :last-child[^}]*margin-bottom:\\s*auto`),
      `${overlay}: o último filho precisa de margin-bottom: auto`,
    );
  }
});
