# Roadmap — RPG Welling

Status deste arquivo: **vivo**. Atualizado em 2026-09-27 depois da rodada 8
"a rua da Welling, a história e o lugar" (live `?v=cf717787cb4d`, **413 testes**).

A rodada 4 nasceu do `tools/qa-visual.mjs` (4.6) e andar sobre ele. Tudo o que
ela mediu virou item: o chão que não alcançava a câmera (4.7), o telhado que
tarpava a tela (4.2) e a mata escura (4.4). A rodada 5 fechou o que restava
dela (4.5), resolveu o 1.2 de verdade — as 45 glosas que o diário prometia e
o mundo não entregava — e deu a primeira fatia do 0.3. A rodada 6 fechou a Fase 1 e a Fase 4: Capítulo 3, o 1.1 rolável de verdade, o
3.5 com som e idioma no painel, e as três fatias do 0.3 — o jogo saiu de
`world.js` com 6.623 linhas em três arquivos para três módulos com rede de
segurança. A rodada 7 fecha o que ainda estava anotado como dívida ou como
escolha: o 3.1 na verdade (o cache de disco existia, o problema era outro), o
0.2 automatizado, a ressalva falsa do 4.5 removida com medição, e a dívida do
3.3 fechada sem esperar a instanciação que o roadmap exigia.

Este é o plano de evolução do jogo da Julia. Ele existe para que qualquer sessão
futura saiba o que já foi feito, o que está em andamento e o que é próximo —
sem depender de conversa anterior.

---

## 1. Onde o jogo estava antes desta rodada (diagnóstico de 2026-09-24)

Levantamento inicial, feito por leitura de código. Está aqui como linha de base
— os números de hoje estão nas tabelas das fases.

**Conteúdo**

| Item | Estado real |
|---|---|
| Zonas jogáveis | 5: school, woods, highstreet, academy, classroom |
| NPCs | 5 (Finch, Page, Crumb, Raven, Willow) |
| Conversações | 6 registros em `content.js`; Baker, Raven e Willow têm texto inline em `main.js` |
| Minigames | 3: quiz de 3 opções, duelo de 3 perguntas, lousa com 6 palavras (+ enigma das pedras 2-4-6-8) |
| Missão principal | Termina no portão da mata com "continua no próximo capítulo" (`main.js:1072-1113`) — **não há capítulo 2** |
| Missões secundárias | 2: encomenda da Sra. Page (3 itens, 3 zonas) e guarda-chuva |
| Pistas ocultas | 6 |
| Glossário | **34 palavras**, todas trilingues. Teto `MAX_WORDS = 60` em `vocab.js:4` |
| Progressão | Flags, peças de mapa, `duelWins`, 3 faixas de medalha (3/6/10). **Sem XP, sem níveis, sem conquistas** |
| Recompensa diária | Baú com 3 palavras, 1× por dia |
| Relatório para os pais | Total, dominadas, devidas, pistas, challenges, medalhas, zonas, últimos 7 dias, streak |

**Técnico**

| Item | Estado real |
|---|---|
| `world.js` | 2.931 linhas, 60 funções — asset loading, texturas procedurais, personagens, **5 builders de zona**, colisores |
| `main.js` | 1.830 linhas, 59 funções — boot, input, rotas, diálogo, missões, quiz, HUD, autosave |
| Concentração | Os dois arquivos = **74% do código** (4.761 de 6.446 linhas) |
| Testes | 39 testes cobrindo 4 módulos (`pathfind`, `vocab`, `state`, `quest`) = **10% das linhas**. `world.js` e `main.js` **sem nenhum teste** |
| CI | Nenhum workflow, nenhum lint, nenhum typecheck |
| Service worker | `julia-kids-v1` **fixo**, sem hash; a "versão" é o `?v=` digitado à mão no `index.html` |
| Assets | 15 GLBs = **70 MB**. Sete personagens rigged = 64,5 MB (88%), **todos precarregados no boot** |
| Draw calls | woods: ~71 clones de `trees.glb` → até 426 draw calls. school: 114 esferas de sebe. Fachada usa `InstancedMesh` (padrão correto) |
| Vazamento | `disposeScene` libera geometria e `material.map`, mas **não** o material nem as texturas normal/roughness |
| Acessibilidade | Alvos de toque abaixo de 44px (X do diário = 26×26), `Escape` não fecha modal, sem focus trap, vários `aria-label` fixos em português |
| Documentação | README diz "24 testes" e "33 MB de modelos" (real: 39 e 70 MB); `CREDITS.md` afirma que books/chest/bush ainda não foram integrados |

**O incidente que motivou a Fase 0.** O commit `e0045be` passou a cor da névoa
da zona (um número, `0x8fc9e8`) direto para `g.addColorStop()`. O Chrome
rejeita número como cor, a promise de boot morre e **nenhuma zona carrega**. O
jogo ficou quebrado no ar entre `?v=20260924j` e o fix. Os dois arquivos que
podiam conter esse bug são exatamente os que não têm teste.

---

## 2. Fase 0 — Fundação

Pré-requisito de quase todo o resto: sem teste de boot e sem cache versionado,
qualquer item de conteúdo é uma roleta de regressão silenciosa.

| # | Item | Tamanho | Status |
|---|---|---|---|
| 0.1 | Teste de fumaça de boot: as 5 zonas constroem sem lançar | M | **entregue** |
| 0.2 | Cache do service worker versionado pelo hash do bundle | P | **entregue (o que dá para fazer sem build no deploy)** — `sw.js` + `sw-cache-name.js` com namespace por `?v=`, nome ativo persistido em cache de metadados, rotação na navegação HTML, limpeza só depois de provar HTML + bundle da MESMA versão, fallback para reservas antigas completas, manifesto e fontes num cache compartilhado persistente, isolamento total dos outros jogos (network-only) e política de MIME/escopo para tudo que entra no cache. O `?v=` continua **manual** por escolha: `index.html` estático no GitHub Pages não roda build, então derivar o hash do bundle no deploy exigiria mudar o pipeline — ver "Sobre 0.2" |
| 0.3 | Quebrar `world.js` e `main.js` em módulos (destrava o paralelismo) | G | **3 de 3 fatias — o plano fechou** — `world.js` saiu de 3.747 para **3.079** (`src/textures.js` com 26 geradores/materiais/primitivas, `src/sky.js` com céu, foto panorâmica e feixe) e o `main.js` de 2.876 para **2.785**. As fatias do main.js foram escolhidas por serem as de **risco quase zero e ganho alto**: os rótulos trilíngues de interação, objetivo e zona (73 linhas de dado puro) foram para o `i18n.js`, que é onde dado de interface já morava; e a **colisão** virou `src/collision.js`. A segunda foi a que mais valeu, por um motivo que não é tamanho: `moveWithCollision` **fechava no `zone` do módulo** e por isso estava entre as razões de o main.js figurar como "sem nenhum teste" no diagnóstico da fase 0. Com a zona virando parâmetro, a lógica de deslizar no canto ficou pura e ganhou **10 testes** — inclusive a checagem de que a zona não é mutada. **Três armadilhas que os testes pegaram:** (a) `mat()` fechava em `matCache` declarado 450 linhas depois; (b) `skyDome` usava `cssColor`, que tinha ido para o módulo anterior; (c) `emptyState()` tinha um literal de settings enquanto `normalizeState()` usava `normalizeSettings()` — duas fontes de verdade que divergiram no primeiro campo novo. (a) é a mais perigosa das três: **não quebra teste nenhum**, a cena só fica mais lenta. O que sobra não é fatia de código, é decisão: `main.js` ainda é o maior arquivo do jogo, e quebrá-lo em `hud.js`/`dialogue.js`/`interactions.js` é o próximo passo natural |
| 0.4 | CI: `npm ci && npm run build && npm test` + grep de CJK | P | **entregue** — `.github/workflows/ci.yml`, Node 20.19.4, e `git diff --exit-code -- lib/bundle.js` |

Sobre 0.1: o teste roda em Node, onde não existe `document` nem canvas, com um
stub de DOM em `test/helpers/dom-stub.js` que **valida os argumentos** entregues
às APIs de canvas (é aí que o bug mora). São 8 casos: as 5 zonas constroem e,
em `highstreet`, o centro de cada saída fica dentro dos limites da zona de
origem e fora dos colisores segundo o mesmo predicado de produção.

Sobre 0.2: o service worker parou de apagar cache de origem inteira e parou de
promover respostas parciais, redirecionadas, de origem errada ou de tipo
errado. O namespace agora é derivado do `?v=` do bundle e persistido em um
cache de metadados, a rotação acontece na navegação HTML (não no `install`),
e a limpeza só roda depois de provar uma reserva completa: HTML cujo corpo
declara a mesma versão do namespace **e** o bundle correspondente, com resposta
armazenada válida. Offline, o worker entrega sempre um par coerente — nunca
HTML de uma versão com bundle de outra. Manifesto e fontes ficam num cache
compartilhado que sobrevive à limpeza, e os outros jogos do site continuam
network-only.

**Entregue em 2026-09-27 (rodada 7):** `.github/workflows/version.yml` deriva o `?v=` do **sha256 do bundle commitado** e reescreve o `index.html`, commitando quando muda. Idempotente: se o hash já está lá, não commita, e o commit que ele faz re-dispara o workflow, que então não faz nada.

**Por que hash e não data:** o `?v=` vira o nome do cache do service worker. Uma
data mudaria todo dia mesmo sem o bundle mudar, e cada rotação recarrega HTML e
JavaScript. O hash só muda quando o artefato muda.

O hash é do `lib/bundle.js` **commitado**, não de um build local: é esse arquivo
que o Pages entrega, e versionar um build que ninguém está servindo invalidaria
o cache de nada. O workflow roda `git diff --exit-code -- lib/bundle.js` no fim,
para o `?v=` nunca apontar para um hash que o repositório não contém.

Consequência para quem desenvolve: **não suba mais o `?v=` na mão** — o CI faz
isso no push para a `main`. Localmente o valor não é publicado, então mude à
vontade para testar.

## 3. Fase 1 — Progressão e repetibilidade

O que faz a Julia querer voltar amanhã. Hoje o progresso é flags e peças de
mapa; depois do portão da mata, acabou.

| # | Item | Tamanho | Status |
|---|---|---|---|
| 1.1 | Missões roláveis a partir de tabelas (gerar objetivos, não lista fixa) | M-G | **entregue** — a base por tabela já vinha da rodada 2, e o que faltava era a rolagem de verdade. Decisão de escopo: os **OBJETIVOS continuam fixos**, porque estão amarrados a conteúdo que existe no mundo (não dá para sortear "fale com a Sra. Page" num passo onde ela não está). O que rola é a **RECOMPENSA**: cada fragmento de estrela pagava sempre as mesmas 12 palavras, então refazer o capítulo entregava conteúdo idêntico. Agora cada fragmento sorteia 3 palavras do **seu pool temático** — misturar "dragon" com "socks" numa recompensa de biblioteca estragaria o sentido do que ela está aprendendo ali. Determinístico de propósito: a semente mora no save (`state.chapter2Seed`), então a recompensa não muda entre recargas nem entre abas. `Math.random()` no menu daria palavra diferente a cada abertura e a menina acharia que o jogo esqueceu o que premiou. 7 testes novos cobrem os três partes do contrato: semente nova dá recompensa nova, semente igual dá recompensa igual, e 25 leituras seguidas não mudam nada (a HUD, o menu de oferta e o fim de capítulo leem a lista em lugares diferentes). Validado no navegador: semente `17938875` sobreviveu ao reload |
| 1.2 | Glossário de 34 → 120–150 palavras por tema, trilingue | M | **entregue** — o número de glosas já estava bom desde a rodada anterior (171 entradas, todas com pt/en/es). O que faltava era o **caminho**: um rastreio palavra por palavra no conteúdo mostrou que só 126 das 171 apareciam em algum lugar por onde a menina passa. As 45 órfãs não eram avulsas, eram temas inteiros sem uma única palavra ancorada — comida, roupa, cor, transporte, emoção, verbo, adjetivo. O diário prometia uma coisa que o mundo não entregava. **12 âncoras novas** do minigame de vocabulário no cenário cobrem as 45 sem repetir nenhuma (montra da padaria, em frente à estação, mural de avisos, meio da rua, cacifo, objeto perdido, quadro-negro, fim da aula, beira do riacho, fundo do bosque, arena do duelo, o gol do campo), todas perto de uma âncora já existente da mesma zona, que se sabe alcançável, para nenhuma cair dentro de colisor. Validei em runtime, não só em teste: abri as âncoras da High Street, toquei e salvei, e cheese/milk/egg/rice entraram no diário com a glosa. Rastreio final: **0 órfãs** |
| 1.3 | Capítulo 2 (e 3): um ramo de mapa + NPC + minigame por capítulo | G | **entregue (3 capítulos)** — 2 "A Torre de Severndroog" (fragmentos de estrela), 3 "O Jardim Secreto" (sementes) e 4 "O Passaporte para Malta" (carimbos). O capítulo 4 fecha uma ponta que o jogo tinha aberto sem pagar a conta: o globo da biblioteca diz, desde o commit da Malta, que "um dia a gente visita Malta". **A viagem acontece no que a menina faz para partir, não no avião** — passaporte, carta, carimbo, livro — que é mais divertido e é jogável no tablet. Nenhum minigame novo em nenhum dos três: o corredor, o correio, a livraria, a estação, o globo e o duelo já existiam. **E o 4 trouxe o ramo de NARRATIVA ao motor:** `askChoice` é pergunta de palavra (uma certa, uma errada, errar devolve a pergunta), que é bom para vocabulário e ruim para história — numa escolha de história não existe errar, e quem escolhe "chato" não pode levar sermão. O nó `branch` tem todas as opções válidas e cada uma devolve as próprias falas: a diferença é de CARÁTER, não de acerto. Há dois ramos (intro do 3 e oferta do 4). O ciclo de capítulos continua genérico: `CHAPTERS` ganhou o 4 e o ternário que escolhia o texto de fim virou `CHAPTER_ENDING_KEY`, porque ele só conhecia dois capítulos e o terceiro mentia em silêncio |
| 1.4 | 12–20 conquistas com painel próprio | M | **entregue** — 18 conquistas em `achievements.js`, painel "🏅 Conquistas" no relatório, toast em cadeia ao ganhar |

## 4. Fase 2 — Minigames

Cada um é um arquivo novo, sem tocar nos outros.

| # | Item | Tamanho | Status |
|---|---|---|---|
| 2.1 | Escutar e repetir (fala com pontuação por semelhança) | M | **entregue** — `games/listen.js`: 20 palavras em 5 zonas (sem sobrepor as de 2.4), âncora `listenSchool` no pátio do parquinho, 3 tentativas, pontuação por similaridade de Levenshtein (0,9/0,6/0,35 = 3/2/1 estrelas — a estrela decide se a rodada passou e quantos confetes são lançados, não aparece desenhada) e digitação como reserva quando o navegador não tem `SpeechRecognition`; a fala é reprovada em 0,2 se **qualquer** palavra da frase for negação ("I don't know swing", "não sei swing"), com uma única exceção documentada: um "no," inicial é marcador de discurso e é removido antes da varredura — reprovar quem disse a frase errada é melhor do que aprovar quem disse "não sei"; o acerto grava a palavra no diário e conta no histórico de estudo |
| 2.2 | Sequência / memória (4–6 itens) | M | **entregue** — `games/memory.js` na biblioteca da escola (âncora `memoryLibrary`), 4 rodadas 3→6 cartas, dica no 2º erro, erro repete a sequência |
| 2.3 | Ditado de campo (3 frases escondidas no mundo) | M | **entregue** — `games/dictation.js` no correio (High Street), placa do Green Chain e torre Severndroog (woods); flags `dictation1/2/3`, 1 deslize de digitação perdoado, revelação gentil após 3 tentativas |
| 2.4 | Vocabulário no cenário (toque no objeto oferece 4 palavras) | M | **entregue** — `games/words.js`: 5 âncoras (`wordsSchool`, `wordsWoods`, `wordsHighStreet`, `wordsClassroom`, `wordsAcademy`), 4 palavras por lugar, revelação por toque, áudio por `speechSynthesis` (quando há voz) e "Guardar no diário" que grava **só** o que a criança revelou; o painel só anuncia sucesso quando houve gravação real (`saved > 0`), senão diz "Nada novo para guardar" |
| 2.5 | Pênaltis (arraste + direção) | M | **entregue fora do plano** — `games/penalty.js` (538 linhas) nasceu da rodada 3, como jogo de futebol no pátio. Nunca entrou em tabela nenhuma: foi escrito direto no código e o roadmap ficou para trás. Ganhou o rótulo de minigame do dia; ver também 4.5, porque a câmera o expôs |

## 5. Fase 3 — Payload, performance e acesso

| # | Item | Tamanho | Status |
|---|---|---|---|
| 3.1 | Personagens sob demanda (só quem está na zona; cache em disco) | M-G | **entregue** — `CORE_MODEL_FILES` (Ivy, Oakley, coruja, NPC, criança animada — 22,8 MB) carrega no boot e `ZONE_MODEL_FILES` por zona, com `preloadZoneModels()` e painel de progresso dentro do véu da troca (`loadingZone` nos três idiomas); cada arquivo falha sozinho (`Promise.allSettled` + aviso) e os fallbacks procedurais (`makeKid`/`makeOwl`/`makeAdult`) seguram o jogo; o boot caiu de **65,6 MB para 24,9 MB na mata**; `kid.glb` saiu do preload (9,6 MB que o jogo nunca usava). **A nota antiga desta linha estava errada nos dois sentidos, e o QA em navegador provou o contrário:** existe cache em disco (é o service worker, cache-first), e pedir o mesmo arquivo duas vezes NÃO paga duas vezes (o `createGlbCache` memoiza a *promise* por arquivo). O problema real era outro e era pior: **os .glb estavam no cache por VERSÃO**, e eles não mudam com o `?v=` — que é a versão do *bundle*. Então cada bump rebaixava e rearmazenava os ~25 MB dos modelos da zona. A sessão de QA acumulou **11 caches de versão**, cada um com cópia dos mesmos arquivos de ~9 MB. **Conserto:** os .glb passaram para o cache compartilhado, que sobrevive à rotação por design — é a mesma casa onde já moravam o manifesto e as fontes. Medido depois: cache de versão com **zero** .glb, compartilhado com 9, e um bump de `?v=` generates **4 requisições** (HTML, bundle, sw, helper) e **nenhum byte de modelo**. Atrito documentado: o cache compartilhado não se auto-invalida, então substituir um .glb não o atualiza — o conserto é subir `SHARED_ASSET_EPOCH`, que muda o nome do cache e apaga o antigo. **Aprendizado de campo:** alterar `sw-cache-name.js` NÃO atualiza o service worker. O algoritmo de update só reinstala quando os *bytes* do script principal mudam, então o `sw.js` ganhou `SW_VERSION` e um comentário explicando que ele precisa ser tocado a cada mudança de comportamento do worker ou do helper. Sem esse bump o código estava certo e nada acontecia |
| 3.2 | Instanciar vegetação (InstancedMesh, como a fachada) | M | **entregue** — árvores da escola e da mata, arbustos, sebes e copas em InstancedMesh por primitiva do GLB (~28 clones × 6 primitivas → 6 draw calls na mata) |
| 3.3 | Corrigir `disposeScene` (material + normal/roughness) | P | **entregue** — `stashZoneResources` no fim dos 5 builders: materiais, todas as maps e buffers de instância da zona anterior liberados na troca |
| 3.4 | Toque ≥44px, `Escape` fecha modal, focus trap, aria-labels i18n | P-M | **entregue** — (rodada 1: foco/Escape/aria/reduced-motion/contraste; os alvos de toque já estavam em 44px desde então — a nota de "X do diário pequeno" estava desatualizada) |
| 3.5 | Tela de opções (efeitos / ambiente / fala / idioma / tamanho de texto) | P | **entregue** — o painel tinha só tamanho de texto e som do ambiente; idioma e som geral viviam soltos no HUD, e para uma criança de 6 anos procurar som num botão e idioma noutro é Davies. Agora as quatro coisas estão no mesmo lugar: texto, ambiente, som, idioma. Três decisões que valem registro: (1) os dois switches viraram uma **fábrica** (`buildSwitch`) em vez de código copiado — são o mesmo controle com texto diferente, e o teclado é delicado, porque o handler global do jogo cancela o espaço na janela e o toggle precisa acontecer dentro do painel, uma única vez; (2) `sound` e `language` **continuam no topo do state**, não foram para `settings` — são anteriores ao painel, e duplicá-los criaria duas fontes de verdade para a mesma preferência, então o painel os trata como campos da visão e o `main.js` mapeia de volta; (3) cada idioma aparece escrito **no próprio idioma** (Português / English / Español), porque quem ainda não lê português reconhece o nome na primeira tela. O `main.js` ganhou `applySound` e `applyLanguage` extraídos dos handlers do HUD, para o botão e o painel passarem pelo mesmo caminho — dois lugares com a mesma linha divergem na primeira vez que um esquecer o outro |
| 3.6 | README e CREDITS desatualizados | P | **entregue** |

**Dívida do 3.3 — FECHADA em 2026-09-27.** `stashZoneResources` descartava todo
material e textura da cena anterior no fim de cada zona, **inclusive os que o
cache de GLB ainda ia reusar** — o mesmo modelo vive na escola e na mata, e o
cache guarda a cena original, então a próxima zona clonava material já
descartado. O roadmap mandava não mexer "até os personagens da Ivy e do Oakley
passarem a ser instanciados de verdade". **A condição nunca foi a instanciação:
era o cache.** O conserto é um registro de posse: o loader marca, ao carregar,
quais materiais, texturas e InstancedMesh pertencem ao cache, e o teardown da
zona pula esses. Um teste trava a garantia (material do cache sobrevive,
material da zona é descartado) sem baixar 9 MB de modelo para isso.

O `.glb` literal dentro de um comentário meu tripped o guard de nomes do
`model-preload.test.js` — que existe justamente para pegar arquivo embutido
fora do catálogo. O comentário foi reescrito; é o segundo guard útil que pegou
algo meu nesta rodada, e vale mais que a correção.

Assets medidos em 2026-09-27: `assets/` = **72 MB**, 15 GLBs. Os sete rigs de
personagem somam **64,6 MB (90%)** — `ivy-rigged.glb` 10,9 MB, `oakley-rigged.glb`
9,7 MB, `willow-rigged.glb` 9,5 MB, `raven-rigged.glb` e `crumb-rigged.glb` 9,2 MB
cada, `finch-rigged.glb` 8,6 MB, `page-rigged.glb` 7,5 MB. O maior item de
props é `trees.glb` (1,9 MB). O 3.1 cortou o boot pela metade, mas o disco
continua crescendo: cada rig novo entra com ~9 MB.

## 5.1 Fase 5 — A rua, a história e o lugar

Rodada aberta pelo pedido "mais imagens de Welling, mais texturas, mais fases,
história mais divertida". Não é lista de defeito: é trabalho que o QA não
acharia sozinho, porque nada aqui está quebrado — está apenas faltando.

| # | Item | Tamanho | Status |
|---|---|---|---|
| 5.1 | Texturas de superfície na High Street | P | **entregue** — a calçada e a pista usavam a MESMA textura de pedra, com a pista pintada de cinza por cima, e as vitrines eram `mat(cor)` chapada. Agora há laje com junta (a junta é o que dá escala ao chão), asfalto com agregado e faixas de desgaste, e vidro em gradiente com reflexo diagonal. A paleta foi **medida numa captura da rua** antes de desenhar, para não destoar. Duas das três iterações da pista foram erro meu, e estão no commit: base escura com tinta por cima dava pista quase preta, e base clara sem tinta dava pista da mesma cor da calçada. O valor final é o meio do caminho, **sem tintagem** — a textura entrega a cor, não a sombra dela |
| 5.2 | A faixa de foto real no horizonte da High Street | P | **ligado, aguardando o arquivo** — a mata já usava `photoBand()` com a foto do Oxleas Wood; a rua não usava nenhuma. A chamada está feita, apontando para `assets/welling-highstreet-backdrop.jpg`, com céu e névoa tirados da **própria zona** (horizon `#cfe3ee`, fog `#7ab8d8`) para a ponta da foto desbotar no mesmo céu que a cúpula pinta. Enquanto o arquivo não estiver lá a faixa fica no placeholder procedural, que é como a função foi desenhada — então ligar antes de a foto existir é seguro. Foto do autor do jogo: sem licença de terceiro, sem atribuição, igual ao backdrop da mata |
| 5.3 | Mobiliário e vida no calçamento | M | **entregue** — a rua já tinha o que é oficial (caixa de correio, cabine K6, postes, faixa de pedestres, pub, estação); faltava o que fica no calçamento, que é onde a menina passa o tempo. Bancos, lixeiras, floreiras com flor, balizadores de guia amarela e inglesa, suporte de bicicletas. Tudo em primitivas baratas, sem GLB novo, no mesmo registro de rua conservada |
| 5.4 | Os pombos | P | **entregue** — o Welling FC se chama "The Pigeons" e a High Street é a casa deles. Um bando no calçamento e um no parapeito, com a inclinação de cabeça de pica-pau que faz pombos parecerem pombos, e uma animação de cabecear sem sair do lugar. É o detalhe mais local do jogo inteiro e sai por seis primitivas |
| 5.5 | Ramo de NARRATIVA no motor de diálogo | M | **entregue** — `askChoice` é pergunta de palavra: uma opção certa, uma errada, e errar devolve a pergunta. Bom para vocabulário, ruim para história, porque numa escolha de história não existe errar e quem escolhe "chato" não pode levar sermão. O nó `branch` tem todas as opções válidas e cada uma devolve as próprias falas: a diferença é de **caráter**, não de acerto. Dois ramos agora (intro do capítulo 3 e oferta do capítulo 4) |
| 5.6 | Capítulo 4 "O Passaporte para Malta" | G | **entregue** — fecha uma ponta que o jogo tinha aberto sem pagar a conta: o globo da biblioteca diz, desde o commit da Malta, que "um dia a gente visita Malta". A viagem acontece no que a menina **faz para partir** (passaporte, carta, carimbo, livro) e não no avião — mais justo, porque uma menina de 6 anos não vai a Malta jogando no tablet, mas pode planejar a viagem inteira. Quatro missões, nenhum minigame novo |
| 5.8 | A High Street como a rua é de verdade | G | **entregue** — o diagnóstico veio de fotos da rua, e o que elas mostraram não era|textura faltando: era **geometria errada**. A pista tinha 9 m e as fachadas ficavam a x ±4, ou seja DENTRO da pista (que ia a ±4,5), sobrando um calçadao vazio de 7 m de cada lado. Agora: **14 m de pista, 3 m de calçada e a fachada na guia**, com o fio de pedra que separa as duas coisas — sem ele os dois planos de mesmo tom se fundem num lençol só. Em cima disso veio o que as fotos têm e o jogo não tinha: **guia**, **doze carros estacionados** no recuo dos dois lados, **ônibus vermelho de dois pisos** parado no ponto, a **Upper Wickham Lane atravessando** a rua com faixa de pedestres nas duas cabeceiras e rotulas nos quatro cantos, e o **Lidl no quarteirão** — volume baixo e largo, fachada de vidro escuro, letreiro amarelo e vermelho. O Lidl foi para o bloco **oeste** porque é o único terreno livre dos dois lados: do lado leste o bookshop ocupa z −14 a −3,6, e a primeira versão foi parar em cima dele. Duas armadilhas que só a captura pegou: a guia tem 16 cm e a menina sobe nela sem esforço, então ela é **só visual** — com colisor de altura cheia virou parede invisível atravessando a rua, e a High Street virou um corredor de calçada; e as cinco âncoras de vocabulário estavam no meio da pista, agora foram para a calçada, cada uma perto do lugar que descreve (padaria a oeste, estação e Costa a leste, cruzamento a oeste) |
| 5.7 | Quatro palavras de viagem + 21ª conquista | P | **entregue** — `send`, `island`, `ticket` e `fly` entraram no glossário porque o capítulo 4 precisa delas, e a conquista `chapter-four` fecha o ciclo. As palavras de viagem aproveitam as âncoras de vocabulário que a rodada 6 criou na High Street: o que ela aprende na história é o mesmo que pode descobrir andando |
| 5.13 | Varredura de bugs antes da release | G | **entregue** — os testes estavam verdes e o jogo já tinha seis rodadas de QA visual, e mesmo assim a varredura achou **cinco bugs reais**, quatro deles introduzidos por trabalho anterior. O que os achou não foi teste nenhum: foi uma **auditoria de alcance** que roda dentro do navegador e pergunta, para cada `interactable`, "existe algum ponto em que a menina consiga ficar dentro do raio sem estar dentro de um colisor?". O teste de fumaça garante que o ponto existe e é válido; ele nunca perguntou se dá para chegar. **Os cinco:** (1) **`woodCafe` inalcançável** — as mesas do terraço cercaram o ponto de conversa, e eu tinha virado o prédio para o sul e deixado o terraço do lado errado; (2) **`postOffice` inalcançável** na High Street — o ponto estava em x −4,1, no meio da faixa de rolamento, e o **ônibus vermelho parava em cima dele**: a conversa do Post Office era impossível desde a remodelação da rua; (3) **a caixa de correio com o colisor a 4 m de distância** da própria malha (x −3,3 contra x −7,3), com o colisor plantado na pista — e o mesmo erro em mais três lugares, a cabine K6, a placa de rua e a placa de boas-vindas: **malha movida para a calçada, colisor esquecido na rua**; (4) **`duelArena` dentro do prédio da academia**, em (x −4, −11) com o bloco ocupando x −5..5, z −14..−10 — uma palavra de vocabulário que ninguém podia aprender, desde antes de qualquer trabalho meu; (5) **o lago sem colisor**, que só ficou visível depois que a água passou a ser nivelada no fundo da cavidade: sem colisor a menina atravessava a pé e ficava dentro d'água. E uma limpeza de cenário: **14 pieces de mobiliário e 5 âncoras ainda estavam no meio da pista** quando a rua foi alargada de 9 para 14 m — bancos, lixeiras, floreiras, suportes de bicicleta, balizadores e o ponto do padeiro. A contagem de colisor na pista caiu de **44 para 24**, e os 24 restantes são os 12 carros, o ônibus e os postes do cruzamento. Achei também a **pegadinha do `addCollider`**: existem duas convenções convivendo no mesmo arquivo — a de módulo divide `w`/`d` por dois, e as locals de três zonas recebem `hw`/`hd` que já são meias medidas. Isso já custou dois bugs (o colisor do café com metade da largura e um valor de teste pela metade) e agora está escrito na própria função |
| 5.11 | A colina que faltava: relevo de verdade no Oxleas Wood | G | **entregue** — as fotos do café responderam o que o mapa não tinha: **o café fica no topo de uma colina**, e o jogo era um lençol plano. O pior não era o cenário, era a **promessa quebrada**: o diálogo do café e o cartão de vocabulário já falavam em "no topo da colina" e na palavra `hill`, e não havia nada no mundo para apontar. `zone.heightAt(x, z)` é a única função de relevo do jogo, e ela é **opcional de propósito** — escola, sala, academia e rua são planas de verdade, e nenhuma delas precisa saber que isso existe; onde falta `heightAt`, a menina segue em y = 0. A crista é uma cúpula de 5,4 m achatada no eixo Z (0,78), que estica a ladeira na direção do portão: ela sobe devagar vindo do norte e abre para o lado de onde a menina olha. O chão e a trilha passaram a ter segmentos de verdade (o `PlaneGeometry` de 1 × 1 dos outros planos não tem vértice para uma cúpula aparecer) e 36 objetos foram ancorados — árvores nos dois caminhos (instância e fallback), tufos, cogumelos, riacho, pedras de travessia, marco, baú, portão do capítulo, castelo, lago, patos, juncos, academia, placas, flores e as quatro sebes de borda, que ganharam um `groundAt` opcional. A menina, a câmera, a coruja e o irmão seguem o chão: **o y da câmera era 7,5 cravado** e o `lookAt` apontava para 0,6 fixo, então na crista a câmera encostava nela e olhava para dentro do morro. **A água é o caso que custou uma captura para aprender**: o riacho pode deitar sobre o relevo, porque água corrente acompanha o chão, mas **água parada é nível** — o lago, um disco de 4 m assentado na cúpula, aparecia com a grama cortando a beira, e drapeado virava fatia azul deitada no morro. A saída foi **cavar o terreno** e pôr a água no fundo da cavidade. E o riacho, que tem 44 m de comprimento, era um plano chapado: cortava a encosta ao meio e aparecia em fatias triangulares |
| 5.12 | O café pela foto, e sete placas que eram borrão | M | **entregue** — o prédio era uma caixa com **telhado de cone**, que é a silhueta de uma tenda, e a foto mostra um edifício baixo e longo de **duas águas**, com a empena virada para quem chega, o painel branco grande na frente, e um terraço de grama cortada cheio de mesas de piquenique e guarda-sóis de várias cores, com guarda-corpo na borda porque ali o chão acaba. Agora são 13 × 7 m, duas águas simétricas em torno da cumeeira, empena triangular nas pontas, e oito piqueniques com perna em A mais quatro guarda-sóis. A frente olha para o **sul**, que é de onde a menina chega — na versão anterior ela via o telhado pelas costas, e o prédio ficava exatamente onde a câmera quer ficar, o que a espremia entre o telhado e o chão. **E sete placas eram borrão**: `makeLabelSprite` desenha o texto num badge quadrado de 128 px com fonte de 62 px, feito para duas ou três letras, e ainda é achatado por um `scale` largo. "OXLEAS WOOD CAFÉ" (16 letras) transbordava o badge inteiro. As sete migratei para `fasciaSign`, que é canvas 512 × 96 com encolhimento de fonte e já funcionava na High Street: o café, o castelo, o rótulo de Malta, a placa do anexo, a do Green Chain Walk e as quatro dos portões da escola. `makeLabelSprite` ficou só para o que ele foi feito: número nas pedras de travessia |
| 5.10 | Geografia real: o café fica no prado, não dentro da mata | P | **entregue** — o pedido foi "veja onde está a Leigh Stationers Academy, o Oxleas Woods e o café do Oxleas Wood", e a resposta das fotos aéreas foi dura com a cena: as **Oxleas Meadows** são reserva natural local conhecida pelas flores silvestres, e o café fica **na borda do bosque, no prado**, com campina dos dois lados — não entulhado em mata fechada. A cena já era geometricamente aberta (as árvores da mata são só a treeline do perímetro), e o que faltava era o **chão**: era o mesmo tufó verde do resto do bosque, e sem isso a clareira lia como *falta de mata* em vez de prado. Entrou `wildflowerTexture()` — a mesma palha e as mesmas folhas do tufo, com corola de 5 pétalas e miolo escuro por cima, que é o que separa "flor" de "botão" — e um anel de 72 flores em volta do café e das mesas, sem entrar em cima delas. **Não entrou placa "OXLEAS MEADOWS"**: a primeira versão tinha uma e na captura saiu um ovo preto ilegível no meio do prado, porque `makeLabelSprite` desenha a arte numa tela pequena e o sprite não cresce junto. O café já tem a placa dele, e quem precisa saber o nome do prado descobre pelas flores. **A captura dessa cena veio pelo navegador, não pelo `--at` do QA**: o `--at` reposiciona a menina mas a IA de missão a devolve para o portão, e ela atravessa a saída antes do disparo — pedir (8, 21) na mata devolveu a captura da **escola**, duas zonas adiante. Ancorar por `setPos` a cada ida-e-volta do CDP não resolve (o ida-e-volta custa mais que o tempo de andar um metro, e o raio da saída é de 1 m); o que resolve é `setInterval` de 60 ms instalado de dentro da página, que roda no laço do navegador sem esperar a rede |
| 5.9 | O carro que a rua estava com cara de baú, e a pista que estava com cara de terra | M | **entregue** — os dois problemas saíram da **captura**, não do código, e nenhum dos dois era "falta de textura". **O carro**: era um cubo colorido com outro cubo preto em cima, do mesmo tamanho — dois blocos empilhados. Estreitar a caixa de cima não resolveu, porque um cubo estreito em cima de um cubo largo ainda lê como dois cubos. O que faz o olho ler "carro" são duas coisas que a caixa não tem: a cabine **afunila para o topo** e **recua dos extremos**, deixando capô e porta-malas à mostra. A cabine virou tronco de pirâmide (`tronco(0.88, 0.55)`) — 12% na largura e 45% no comprimento, e o comprimento é o eixo que importa, porque é ele que libera o capô. O vidro deixou de ser uma caixa preta em cima e virou **faixa escura atravessando a cabine na mesma rampa de afunilamento**: faixa com cor do corpo em volta é o que o olho lê como teto entre vidros. O ônibus ganhou as seis rodas que faltavam — boiava 34 cm acima do asfalto. **A pista**: a base era `#5f5748`, quente, e a zona tem sol quente (`0xffe2b0` a 1,8) — quente no albedo vira terra batida na tela, e a rua inteira lia como chão de terra. Asphalt é **neutro com leve viés frio**; é a luz da zona que o deixa amarelado na captura, e é esse amarelado que está certo. **A Upper Wickham Lane** tinha o mesmo defeito pelo motivo contrário: o comentário dizia asfalto e o código pintava `stoneTexture()`, e a transversal saía como uma faixa clara de pedra cruzando a pista escura — lia como praça. E faltava a **linha central**: sem ela a metade de baixo do quadro, onde a câmera abre atrás da menina, era um retângulo de asfalto sem uma única referência — o olho não tinha com que medir que aquilo era uma rua e não um chão qualquer. A tracejada também é o que dá profundidade, porque o traço que corre para o horizonte puxa a rua para longe |

## 5.1 Fase 4 — Visual e jogabilidade

Rodada nova, nascida do **QA visual com navegador**, e não de leitura de código.
Em 2026-09-27 o jogo foi aberto em Chrome headless via CDP, com o servidor local
de `jogar.sh`, e cada zona foi capturada depois do boot real. Os itens abaixo
foram vistos nas imagens, não deduzidos.

| # | Item | Tamanho | Status |
|---|---|---|---|
| 4.1 | Câmera não deixa a sebe tapar a personagem na mata | M | **entregue** — causa: não era o enquadramento, era a sebe ficar entre a câmera e a menina. Três filtros independentes a escondiam do fader, e qualquer um só já bastava: (1) `hedgeRow` é `InstancedMesh` e `main.js` pula InstancedMesh no montage de occluders; (2) as bolinhas têm raio 0,74 m, abaixo do `CAM_OCCLUDER_MIN_RADIUS = 1.6`; (3) o corte de camada só liga com pitch >= 0.9 ou câmera a >= 20 m, e o defeito aparecia no enquadramento de sempre. O conserto dá à barreira de borda uma identidade: `hedgeRow` marca a malha com `userData.boundaryHedge`, `main.js` aceita InstancedMesh marcado apesar dos dois filtros, e `occlusion.js` esmaece a barreira que cruzar o segmento câmera→menina no plano do chão — sem depender do raio acertar. A sebe é **moldura**, não obstáculo: quem trava a jogadora é `zone.bounds`. Medido: `fadedCount` 0 → 1 e a sebe norte (`centerZ 33.8`, 28 instâncias) some do enquadramento; a personagem passa a aparecer inteira. Vale nos DOIS pontos de entrada da mata — o spawn de debug em `[0,32]` e a entrada real da High Street em `[0,-14]`, onde a câmera a ~9,5 m atravessa a sebe sul em `z -20.8` |
| 4.2 | Faixa preta no topo e texto cortado na fachada da escola | P | **entregue (com uma ressalva registrada)** — a faixa preta **não** era a silhueta da cidade, que foi a primeira hipótese e estava errada: a cor dela mudou para `#93b3c9` e a faixa continuou. Era a **laje do telhado**: `BoxGeometry` de 14,6 m em `y` 4,3-4,5, a 11,8 m da câmera, que fica ACIMA do telhado enquanto o corte de camada não roda nesse enquadramento (pitch 0,51 contra o piso de 0,9). Conserto: ardósia média (`FACADE_ROOF` → `0x8f96a2`) e cor própria para a silhueta da escola; a faixa foi de `#363228` para `#a09881`. **Duas decisões tomadas em 27/09, ambas reversíveis em uma linha:** (a) o corte de camada **continua** com o piso de pitch 0,9 — a faixa já foi resolvida pela cor, e baixar o piso transformaria toda zona interna em casa de boneca no enquadramento padrão, que é troca maior que o defeito; (b) o letreiro "RD"/"GR" **não** é texto cortado: é uma placa parcialmente atrás de uma coluna, na borda do quadro. Cosmético e dependente da câmera, deixado como está |
| 4.4 | Cena da mata escura e sem contraste | P-M | **entregue** — a suspeita inicial (sol fraco) estava errada: o sol já era 1,75. O que apagava a cena era a cor **de baixo** do hemisférico, `0x24401f`, praticamente preta, que pinta de sombra tudo que a luz direcional não pega — num bosque fechado, quase o chão inteiro. E como é quente-escura, não só escurecia: tirava a separação de valor entre grama, caminho de terra e água, e o riacho virava a mesma mancha do resto. Cor de baixo para `0x40643f`, hemisférico 1,0 → 1,25, sol 1,95. A atmosfera de bosque continua, o chão ficou legível |
| 4.5 | Pênaltis e diorama expostos pela câmera | M | **entregue** — o que restava era o muro de tijolos da frente da escola tapando a menina da cintura para baixo, e a causa também não era o fader: ela está no **vão do portão** (x −1 a 1), então os raios passam por dentro do vão e nunca acertam o muro. Geometria pura. A conta fecha: a câmera abre 9,51 m atrás do spawn e o muro está 6,11 m à frente dela; com 2,2 m o topo do muro cai a 31,3° de elevação, ACIMA dos pés da menina (31,9°), e a 1,6 m cai para 35,2°, abaixo. Baixado para 1,6 m — plausível para muro frontal de escola primária UK, e abre o pátio inteiro. O colisor sai do *footprint* no helper `wall()`, não da altura, então **não abriu passagem**. Medido com câmera e jogadora nas mesmas coordenadas dos dois lados, então a comparação é limpa. **Correção de 2026-09-27:** eu tinha escrito aqui que com o zoom-out no máximo a cobertura voltaria, e que resolver exigia mexer no orçamento do fader. **Era falso, e o navegador desmentiu.** A altura da câmera escala com a distância (o pitch é constante), então quanto mais longe, mais alto o olho e mais o topo do muro desce na tela. Medido no zoom máximo, câmera em `y 11,14` e `z 18,77`: cabeça a 30,1°, pés a 31,5°, topo do muro a 32,9° — o muro aparece **abaixo** dos pés. E nesse enquadramento o corte de camada LIGA (`dist >= 20`), o que abre a vista de diorama da escola inteira com o andar de cima esmaecido. Bonus não previsto: a resolucao máxima do jogo ficou sendo a melhor vista. Nenhum conserto foi necessário aqui — só a medicao que separa a ressalva inventada da real. A captura ficou em `qa-out/escola_zoom_max.png` |
| 4.6 | QA visual automatizado como verificação, não como ritual | M | **entregue** — `tools/qa-visual.mjs` no repo. Um comando abre as 5 zonas em Chrome headless (SwiftShader, para não depender de GPU), espera o boot em **tempo real**, mede posição da câmera/da jogadora, quantos fantasmas estão ativos, o que o raycast acertou e **o que está entre a câmera e a jogadora** (slabe de caixa envolvente, sem depender de `THREE`, que é bundlado e não está no escopo da página), e grava um PNG por zona. Sai JSON no stdout e as imagens em `qa-out/` (fora do git). `node tools/qa-visual.mjs [--zone woods] [--at x,z] [--out dir] [--settle ms] [--keep]`. O relatório completo vai para `qa-out/report.json` e o stdout é só o resumo — com as 5 zonas e os três diagnósticos o JSON passa de 60 KB, e canalizar isso por pipe é frágil (o pipe trunca e o `JSON.parse` do consumidor estoura, com a mensagem apontando para o parser em vez do QA).
| 4.7 | O chão não alcança a câmera (o mundo acaba no meio do quadro) | M | **entregue (4 zonas)** — a classe de defeito mais widespread que o QA encontrou, e invisível para o teste de fumaça: as 5 zonas construíam sem lançar e mesmo assim o terço de baixo do quadro era a cor da névoa ou o fundo da zona. A causa é sempre a mesma e é geométrica, não de material: **a câmera abre ~10 m atrás do jogador e o chão é um plano finito que termina antes dela.** Medido: sala de aula terminava em `z +9` com a câmera em `~16`; Academia, `z +14` com a câmera em `~19,5`; High Street, calçada `z +17` e pista `z +18` com a câmera em `~22,4`; escola, gramado `z +4,5` com a câmera em `~10,6`. O conserto em todas: o chão avança bem além da câmera, e o **repeat da textura acompanha o tamanho novo** (senão a pedra/grama estica no pedaço acrescentado) — 4 × 9 na sala, 4 × 10 no pátio, 13 × 20 na calçada, 4 × 19 na pista, 8 × 17 no gramado. Onde havia parede que acompanhava o chão, ela foi estendida também, com o colisor cobrindo só a área jogável. A High Street ganhou largura (40 m) porque com 22 m as bordas do quadro ainda mostravam a aresta dura da calçada — o defeito é a aresta, não o vazio. No que sobrou nos cantos da High Street é **céu** (`horizon #cfe3ee`), confirmado por medição |

  São três diagnósticos, e a ordem em que foram escritos é a lição: **`between`** (o que está entre a câmera e a menina), **`SCREEN`** (que malhas cobrem a faixa de cima e a de baixo do quadro, por projeção NDC) e **`PICK`** (o que está NA FRENTE num ponto NDC, por raycast). O SCREEN sozinho não resolveu o 4.2: ele diz quais malhas *cobrem* a faixa, não qual está na frente, e foi por isso que a primeira tentativa no 4.2 mudou a silhueta errada. O PICK precisa de `debug().camera()` — a câmera não é filha da cena no three.js — e de ignorar malha que contém a câmera, senão a cúpula do céu dá `t = 0` em toda mira e esconde o resto. Baseline de hoje: **5/5 zonas bootam, zero erro de console** |

O que o QA mostrou sobre o método: `--screenshot` puro não serve, porque
dispara no evento `load` e o boot do RPG só termina depois de baixar ~25 MB de
GLB — a primeira captura pegou a tela de loading em 100%, sem a cena. É
obrigatório **esperar em tempo real** (55 s bastaram para a escola) e só então
capturar. Vale registrar: teste de boot em Node não pega nada disso, porque
`world.js` renderiza certo e *parece* errado.

---

## 6. Ordem recomendada

1. **0.1** teste de fumaça — pequeno, impede o próximo item de conteúdo de
   quebrar o jogo sem ninguém perceber.
2. **1.2** glossário grande — maior ganho pedagógico, não toca em 3D, sai em
   lotes de 30 palavras.
3. **1.4** conquistas + **3.5** tela de opções — baratos, e o par que mais
   devolve "quero jogar de novo".
4. **3.1** personagens sob demanda — muda a experiência nos primeiros 30
   segundos no celular.
5. **1.3** capítulo 2 — só depois dos minigames e da progressão, para não ser
   mais um mapa igual.

## 7. O que pode correr em paralelo

**Regra:** tudo que não tocar `world.js` e `main.js` ao mesmo tempo é
paralelizável. Depois de 0.3, cada trilha tem dono de arquivo.

| Trilha | Arquivos | Paralela com |
|---|---|---|
| A — Narrativa/capítulos | `content.js`, `i18n.js`, `chapters.js` | B, D, E |
| B — Progressão/pedagogia | `vocab.js`, `quest.js`, `state.js`, `test/` | A, D, E |
| C — Minigames | `game/minigames/*` + uma tabela de registro | A, B, D |
| D — Payload/performance | `world/shared.js`, `assets/`, `sw.js` | A, B, E |
| E — Acessibilidade/UX | `index.html`, CSS, chaves novas de i18n | A, B, D |

**Não paralelizáveis:** duas alterações no mesmo builder de zona; qualquer
mudança no formato de `state.js` (B precisa coordenar com A, porque capítulos
gravam flags novas).

### Regras de isolamento para agentes que trabalham neste repo

O repositório é um diretório de trabalho **compartilhado** e um único branch.
Para que vários agentes trabalhando em paralelo não se atropelem:

- **Nenhum agente roda git.** `add`/`commit`/`checkout`/`stash`/`branch` são do
  agente principal, sempre. Checkout paralelo destrói o trabalho do vizinho.
- **Nenhum agente usa navegador.** Só existe uma instância do Chrome, e QA de
  navegador é feito uma vez, no fim, pelo agente principal.
  **Revisto em 2026-09-27:** a regra valia porque só havia um Chrome e ele
  disputava a tela com o agente principal. Headless muda isso — o agente
  principal sobe o servidor e a sessão de QA visual, e um subagente pode fazer
  o mesmo em porta e `--user-data-dir` próprios, sem roubar a tela de ninguém.
  O que continua valendo: **um único agente principal por navegador de QA**, e
  ninguém mexe no Chrome que a pessoa está usando. A instância do
  `chrome-devtools-mcp` é do host e não deve ser disputada.

  **Conserto do `chrome-devtools-mcp` (2026-09-27).** Ele falhava em toda
  chamada com *"The browser is already running for
  `~/.cache/chrome-devtools-mcp/chrome-profile`"*. Não é falta de Chrome nem
  config: o puppeteer atrás dele acha um Chrome vivo segurando o perfil e
  recusa. O navegador órfão veio de uma chamada anterior que o MCP lançou e
  depois perdeu o controle. O conserto é matar **só o navegador**, sem tocar
  no servidor MCP:

  ```sh
  pkill -f "user-data-dir=.*chrome-devtools-[m]cp"   # [m] evita auto-match
  ```

  O `[m]` não é decoração: sem ele o `pkill -f` casa com a própria linha de
  comando e mata o shell. Com o navegador fora, a próxima chamada do MCP
  relança limpo. Vale mais que o driver CDP manual para QA: o MCP dá
  `evaluate_script` (o `window.__rpgWelling` do README), snapshot da árvore de
  acessibilidade, console e rede, tudo em chamada nativa.

- **Nenhum agente sobe servidor.** Nenhuma porta compartilhada.
- **Nenhum agente roda `npm install`** nem mexe em `node_modules`/`package-lock.json`.
- **Nenhum agente roda `npm run build`** nem edita `lib/bundle.js` — é artefato
  compartilhado. O build é feito uma vez, pelo principal.
- **Dono exclusivo de arquivo:** cada agente só edita os arquivos listados no
  próprio prompt. Se precisar de um arquivo de outro, anota no relatório em vez
  de editar.
- Testes podem ser rodados com `node --test <arquivo>` (não escreve nada
  compartilhado).

## 8. Portão de qualidade de cada entrega

Antes de qualquer commit:

1. `npm run verify` passa — ele já roda o grep PCRE de CJK, o build e os testes
   (texto CJK já corrompeu arquivos três vezes).
2. `npm run build` passa.
3. `npm test` passa (baseline hoje: **419**; eram 39 antes das rodadas 1-2, 141
   depois da rodada 2, 255 no meio da rodada 3, 374 antes do conserto do
   celular).
4. Se tocou `world.js` ou qualquer builder: **teste de fumaça de boot** passa.
5. Se tocou em cor, luz, material, câmera ou geometria de zona: **captura de
   tela** da zona passa. O teste de boot não cobre isso — o `world.js` pode
   construir as 5 zonas sem lançar e ainda assim a imagem estar errada. Foi
   exatamente assim que 4.1 a 4.4 apareceram.
6. Se tocou `index.html`: **não** bump de `?v=` na mão — desde a rodada 7 o
   workflow `Version` deriva do hash do bundle no push para a `main`.
   Localmente, para testar, o valor não é publicado: mude à vontade.
   **E se tocou QUALQUER coisa em `src/`, o bump é obrigatório, não opcional.**
   Não é superstição: em 2026-09-27 o service worker serviu um bundle velho
   pro navegador mesmo depois de o arquivo no disco já estar novo — o
   `fetch` direto devolvia o texto com as chaves novas, mas o bundle
   executado era o antigo, e o `__rpgWelling` em tela não tinha
   `scene`/`fadedCount`. Diagnóstico: comparar o que `fetch` devolve com o que
   a página executou; o conserto é `caches.delete` + `unregister` e recarregar.
   Sem o bump, o sintoma é QA mentindo: o teste passa, a captura é da versão
   antiga.
7. Depois do push: conferir o `?v=` no ar e o **md5 do bundle live = local**.
8. **Teste de TOQUE em qualquer coisa que possa passar da dobra.** O corpo
   tem `touch-action: none` para o dedo não roubar o arrasto do mundo 3D — e
   isso alcança os modais: um painel com `overflow-y: auto` dentro de um
   corpo sem toque **não rola no toque**. No computador a roda do mouse rola
   tudo, e por isso o defeito só aparecia no celular: os botões de resposta do
   quiz e os botões do minijogo ficavam embaixo da dobra, sem como chegar lá,
   e o jogo ficava injogável. Todo painel rolável precisa do seu próprio
   `touch-action: pan-y`.

   O que existe hoje, e é estático: `test/css-layout.test.js` lê o
   `index.html` e confere a INTENÇÃO declarada (`touch-action`, teto de altura,
   `dvh`, backdrop como rolador). Apagar o `pan-y` de um painel reprova o
   teste. É o que fecha o ciclo sem navegador.

   O que **não** existe: um teste de layout de verdade, com arrasto de toque.
   O projeto não tem Playwright (`package.json` traz só `esbuild` e `three`),
   e `page.touchscreen` é API dele — o passo a passo abaixo descreve o que
   fazer, não um comando que rode. Quando houver navegador no CI, este é o
   lugar de subir o teste de layout:

   1. abrir o minigame em viewport de celular;
   2. arrastar o dedo DENTRO do painel (toque de verdade, não
      `scrollTop = n`, que passa e não prova nada);
   3. conferir que o `scrollTop` do painel mudou e que os botões de ação
      entraram na tela.

   Manual, hoje: `npm run dev`, abrir em tela de celular (ou no modo
   dispositivo do navegador), e arrastar o dedo dentro do painel aberto.
9. **O grep de CJK do `verify` só olha `src/`.** Em 2026-09-27 o caractere
   escapou quatro vezes: em `.md`, em um comentário de teste, em dois `.js` e
   **uma vez na mensagem de um commit**, que o grep nunca vê. Confira `src/`,
   `test/`, `tools/`, `ROADMAP.md` **e a mensagem do commit** antes de amend.
