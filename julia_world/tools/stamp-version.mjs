// Grava no index.html a versão do bundle E a dos dados, derivadas do
// CONTEÚDO deles.
//
// A lição do RPG (roadmap 0.2) vale aqui com mais força: sem isso, quem abre
// a página pode estar executando o bundle anterior — o teste passa, a tela é
// da versão velha, e o QA mente.
//
// Aqui tinha um agravante: o `?v=` era escrito à mão no index.html, e a
// geometria dos países vive num arquivo SEPARADO (data/earth-data.js). Corrigir
// a geometria e esquecer de mudar o número da página fazia o navegador
// continuar servindo o dado velho — e o defeito continuava no ar com a
// correção "publicada".
//
// A versão é o sha256 do arquivo, não a data: uma data viraria todo dia mesmo
// sem o arquivo mudar.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = join(appRoot, 'index.html');

const hashOf = (relative) => createHash('sha256')
  .update(readFileSync(join(appRoot, relative)))
  .digest('hex')
  .slice(0, 12);

// O arquivo de dados carrega a data do build (`built`), que muda TODO DIA
// mesmo sem um país ter mudado. Hashear o arquivo inteiro fazia o `?v=`
// do dado virar um cache miss diário — o navegador baixava 525 kB de novo
// por nada. A data sai da conta; o resto do arquivo, não.
export const hashOfData = (texto) => createHash('sha256')
  .update(
    (texto ?? readFileSync(join(appRoot, 'data/earth-data.js'), 'utf8'))
      .replace(/"built":"[^"]*"/, '"built":"<data do build>"'),
  )
  .digest('hex')
  .slice(0, 12);

// Importado por um teste, o script não pode reescrever o index.html.
const executadoDireto = process.argv[1] && process.argv[1].endsWith('stamp-version.mjs');
const html = readFileSync(htmlPath, 'utf8');
const targets = [
  { pattern: /lib\/app\.bundle\.js\?v=[A-Za-z0-9._-]*/, stamp: `lib/app.bundle.js?v=${hashOf('lib/app.bundle.js')}` },
  { pattern: /data\/earth-data\.js\?v=[A-Za-z0-9._-]*/, stamp: `data/earth-data.js?v=${hashOfData()}` },
];

let replaced = html;
for (const { pattern, stamp } of targets) {
  if (!pattern.test(html)) {
    console.error(`não achei ${pattern} no index.html — nada foi carimbado`);
    process.exit(1);
  }
  replaced = replaced.replace(pattern, stamp);
}

if (replaced === html) {
  console.log('?v= já são os hashes dos arquivos');
} else if (executadoDireto) {
  writeFileSync(htmlPath, replaced);
  console.log(`?v= gravado: ${targets.map((t) => t.stamp).join(' | ')}`);
} else {
  console.log(`?v= seria gravado: ${targets.map((t) => t.stamp).join(' | ')}`);
}
