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

const html = readFileSync(htmlPath, 'utf8');
const targets = [
  { pattern: /lib\/app\.bundle\.js\?v=[A-Za-z0-9._-]*/, stamp: `lib/app.bundle.js?v=${hashOf('lib/app.bundle.js')}` },
  { pattern: /data\/earth-data\.js\?v=[A-Za-z0-9._-]*/, stamp: `data/earth-data.js?v=${hashOf('data/earth-data.js')}` },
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
} else {
  writeFileSync(htmlPath, replaced);
  console.log(`?v= gravado: ${targets.map((t) => t.stamp).join(' | ')}`);
}
