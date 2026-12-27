# Easter Egg — CLAUDE.md

## O que é este projeto

Jogo cooperativo 3D para 2 jogadores (Papai e Mamãe) criado para um chá revelação de bebê.
Cada jogador usa um controle USB ou metade do teclado; ao completar 5 fases, as letras M-E-N-I-N
são reveladas uma a uma e o bloco final exibe O ou A (MENINO / MENINA).

**Como o segredo chega ao jogo (build web):** quem sabe o sexo abre `/segredo` no celular, escolhe
MENINO ou MENINA, digita o **nome do bebê**, confirma e recebe um **código de 6 caracteres**. Só o código é enviado a quem vai
jogar. Na tela inicial do jogo, digita-se o código; o jogo chama `POST /api/entrar`, recebe o resultado
ofuscado (`r` = sexo, `n` = nome), guarda **só na memória da aba** (`let SECRET`, `let NOME`) e nunca os mostra antes da revelação final.
O código não é de uso único (pode ser digitado de novo se a página recarregar).

**Plano B offline:** `npm run build:single` gera `dist-single/index.html` (arquivo único, sem servidor
e sem internet). Nele (`import.meta.env.MODE === 'single'`) vale a tela antiga: o sexo é digitado duas vezes
por um convidado, e fica só na memória da aba.

**Novidades no meio do jogo** (cada uma tem uma constante no topo de `src/main.js`, logo depois de `ZS`, para desligar e voltar ao fluxo antigo):
- `PISTAS_LIGADAS`: **pistas em tela dividida** entre as fases 2 e 3 (letra E revelada). Papai (tecnologia) à esquerda, Mamãe
  (**viagens/aeroporto**: carimbos de passaporte (`kind` 'passaporte') e placas "Voo atrasado" ('atrasado'), pilhas de malas que desabam (`type` 'papers'), malas com rodinhas ('mala') e carrinhos de bagagem ('carrinho') rolando (`type` 'clip'), relógio "Embarque em 5 minutos"; balcões de check-in, painel de voos, esteiras de bagagem e aviões na decoração; só visual e textos, mesmos tamanhos, tempos e dificuldade) à direita, duas câmeras extras (`camL`/`camR`) desenhadas com scissor/viewport; pistas longe do mundo
  principal (x = ±150). Sem game over: quem cai volta ao último ponto de retorno; quem chega primeiro segura ○ no círculo e
  deixa os obstáculos do outro mais lentos; quando os dois chegam as telas se juntam. Com a tela dividida o mapa de sombras
  do sol cai de 2048 para 1024 (`shadowRes`) e a decoração das pistas é fundida em poucas malhas e não projeta sombra, por fps.
- `BONUS_LIGADO`: **fase bônus da Sofia** (irmã mais velha, 11 anos) depois da fase 5 e antes do bloco final. Papai e Mamãe saem de cena; a Sofia
  (avatar de vôlei com fone no pescoço e rabo de cavalo; cenário próprio em x = 420: quadra de vôlei com palco, caixas de som e luzes) corre um percurso de 45-60 s em tela cheia: analógico anda, ✕ pula
  (botão 0 de qualquer controle; teclado: setas/WASD e Espaço/Enter), sem buracos, bater só empurra, 5 s sem comando e ela segue e
  pula sozinha (`BON.idle`); passou de 60 s (`BON.cap`) é levada até o fim. Obstáculos em `bonus.hz` com `type` 'rede' (baixa, só pular), 'bola' (vôlei quicando) e 'disco' (vinil girando).
  **Notas musicais** em `bonus.notes` (coletar = `bonus.got`++, contador `#snotas`; só bônus, nada depende delas). No fim o ✕ dá uma **cortada**: `popNext` solta uma bola (`bonus.balls`) que voa até o balão e `burstBalloon` estoura (`bonus.bursts`);
  quando os 8 estouram o último bloco é liberado. **Trilha**: `MUS`/`musicStart`/`musicTick`/`musicStop` sintetizam a música na hora (Web Audio, sem arquivos nem músicas de artistas; não adicione arquivos de áudio). Dados dela na constante `SOFIA` (nome, idade, gosto, cabelo, roupa; só o tema de vôlei e música existe, a
  idade define o ritmo e o número da camisa).
- `CHAVES_LIGADAS`: **três chaves e ovo dourado** (arte e textos próprios). Abertura da partida (`ABERTURA`): "Jogadores prontos? Três chaves abrem o ovo dourado."; três espaços na tela (`#chaves`, `ovo.hud`). Papai e Mamãe ganham a chave no fim da própria pista (`lanesUpdate` → `darChave`) e a Sofia no fim da fase dela (`burstBalloon`). O ovo (`ovo.egg`, em `buildOvo`) **substitui visualmente o último bloco** (o sólido, `hitBlock` e a mecânica de `fin` não mudam; `blocks[5].mesh` fica escondido até a revelação). Sem azul nem rosa no ovo e nas chaves antes da revelação (cobre = Papai, prata = Mamãe, ouro = Sofia). Depois do bônus (`bonusFinish` → `ovoStart`): (a) câmera no ovo, "Sofia, coloque sua chave!", ✕ em qualquer controle; (b) "Devolva o controle ao papai e à mamãe"; (c) Papai (`p.jedge`, Espaço/botão 0 do controle dele) e Mamãe (Enter) colocam as chaves; (d) selo + segurar ○ como antes, o ovo racha e abre. Em (a) e (c) sem apertar por `OVO_T` (15 s) a chave entra sozinha. `stageLogic`: o bloco 5 só fica ativo com `bonus.done` (se ligado) e `ovo.done` (se ligado). A Sofia aparece ao lado dos pais na revelação (`ovoSofiaStep`). Com `BONUS_LIGADO` desligada a chave dela é entregue sozinha e a etapa (a) some. `ovo` entra em `window.__game`.
- `PERSONAGENS_NOVOS` (ligada): **modelo novo dos três personagens**, estilo animação 3D simpática (`buildHumanNovo`, `hnShell`/`hnLock`/`hnGrid` e `criaGente` em `src/main.js`, logo depois de `poseHuman`). Feito a partir de uma foto de referência da família que **não** está no repositório (nunca commitar fotos). Cabeça ~1/4,5 da altura (`dim.cabeca / dim.altura`), olhos grandes, sorriso aberto com dentes (decalques colados na face), ombros/braços/mãos contínuos (cápsulas com juntas redondas, mãos com dedos e polegar). Diego (Papai): 1,66 m, largo, cabelo preto curto de laterais baixas e topo penteado para cima, barba cheia ligada ao bigode, polo branca, calça cinza, tênis branco. Jéssica (Mamãe): 1,54 m, esguia, cabelo longo repartido ao meio em mechas de cachos contínuas (raiz escura, pontas caramelo; `hairB` balança), camisa azul-marinho de manga longa, calça bege de cintura alta, sapatilha nude, colar fino. Sofia: 1,22 m (bate no peito do Diego), cabelo preto longo, liso e solto; `roupa('esporte')` na fase dela e `roupa('festa')` depois (blusa de alça com babado e saia longa amarelas, tênis branco; `bonusFrame` troca sozinho; a saia longa encurta os passos em `poseHuman`). Mesma rig e mesmos nomes de antes (mais `handL/handR`, `D`, `esc`, `hairB`), mesma física, colisão e controles; `poseHuman` anima os dois modelos. Desligada, voltam os personagens da constante abaixo.
- `PERSONAGENS_LIGADOS`: **personagens com cara de gente** (`buildHuman`/`poseHuman` em `src/main.js`, antes de `players`). Proporção de gente (cabeça ~20% da altura, pescoço, tronco, braços e pernas articulados com ombro/cotovelo/quadril/joelho/tornozelo, mãos e tênis), rosto com olhos que piscam, sobrancelhas, nariz e boca; animações andar, pular, segurar (○, `p.inp.hold`) e comemorar (revelação). Papai (Diego): cabelo castanho-escuro quase preto ondulado, pele morena média, barba cheia escura, moletom laranja e jeans. Mamãe (Jéssica): cabelo cacheado 3A-3B castanho com luzes douradas (cachos mesclados em poucas malhas), pele morena clara a média de fundo dourado, blazer roxo e calça. Sofia (11): cabelo castanho-escuro em rabo de cavalo (`tail`), pele morena clara, uniforme de vôlei, escala 0,84. Tudo modelado em código (não adicione modelos baixados). A pele tem emissão própria (`humPele`) para a luz do cenário não mudar o tom. `o.g`, `bonus.char.g`, `armL/armR/legL/legR` continuam existindo; física, colisão e controles não mudam. Desligada, voltam `buildChar` e o `buildSofia` antigo. `window.__game.humano` expõe `buildHuman`, `poseHuman` e `HUM` (usados nos testes).
- `ENTARDECER_LIGADO` (**vem `false`**): **cenário de entardecer**. Céu em degradê com o horizonte no meio (`gradTex`; `ceuPara(cam)` desloca o fundo a cada câmera, também nas áreas da tela dividida), névoa e luzes quentes (`HEMI_COR`/`HEMI_I`/`SUN_I`), mar violeta, nuvens douradas e `buildSkyline()` (uma malha de cores por vértice, `userData.skyline`, mais 4 brilhos de sol em x = -150, 0, 150 e `BON.x0`; duas fileiras de prédios com janelas e neon). Só visual: não muda física, placas, obstáculos nem controles; ovo e chaves seguem sem azul nem rosa. Regra do Diego: se o fps da tela dividida ficar abaixo de 40 o item fica desligado. Medido em 24/12/2026 (Intel UHD, 1366x768, máquina ocupada): ~21-24 fps na tela dividida mesmo sem o entardecer (a versão sem nenhuma das três novidades também), e o entardecer custa ~1-3 fps; por isso vem desligado. Os testes cobrem as duas situações (`jogoComChaves({ ENTARDECER_LIGADO: true })`).
- **Revelação**: 1º tempo "É um menino!/É uma menina!" grande; após `NOME_T` (3 s) o sexo encolhe e o nome entra como maior elemento
  (classe `nome` no `#banner`; `.b3` "Papai e Mamãe, vocês conseguiram!" fica numa linha própria, `display:block`, centralizada abaixo do nome); após mais `MINI_T` (6 s) o letreiro sobe e encolhe (`mini`). `fitNome` faz o nome de até 24 letras
  caber e grava `--fn`, que limita o tamanho do sexo no CSS para ele ficar sempre menor que o nome. Vale também no build offline.
- **Faixa do início** (`makeBoard('Chá Revelação','Menino ou menina?')` em `buildWorld`, marcada com `userData.placaInicio`): `placaGuard` a esconde (fade) sempre que ela cai dentro de um campo de visão alargado da câmera; antes ela cobria a tela quando um jogador corria na frente do outro e a câmera subia. `resetGame` define `state` antes de `snapCamera()` (senão o R depois da revelação posicionava a câmera como na revelação).
- `debugSkip` e o atalho de emergência também pulam as pistas, o bônus e a colocação das chaves (`ovoSkip`). Os testes cobrem as duas novidades e cada constante
  desligada (`jogoComChaves` em `tests/simulate.mjs`).

A festa é no **domingo, 27/12/2026**. Produção: https://easteregg.datrym.com; homologação: https://hmg-easteregg.datrym.com
(Coolify + Cloudflare). Veja "Fluxo de branches e ambientes" abaixo.

## Comandos

```bash
npm install          # instalar dependências (só na primeira vez)
npm run dev          # servidor de desenvolvimento em http://localhost:5173 (/api vai para localhost:3000)
npm start            # servidor de produção: serve dist/ e a API (precisa de `npm run build` antes)
npm test             # suíte completa: tests/simulate.mjs (jogo) + tests/server.mjs (servidor)
npm run build        # gera dist/ (para hospedar)
npm run build:single # gera dist-single/index.html — arquivo único, 100% offline (plano B)
npm run preview      # serve o build para conferir
```

Para rodar a API local: `DATA_DIR=.data npm start` (o padrão `/data` é o do contêiner). `.data/` está no
`.gitignore`. Variáveis do servidor: `PORT` (padrão 3000), `DATA_DIR` (padrão `/data`),
`PROXY_HOPS` (padrão 1: quantos proxies confiáveis à frente, para o IP vindo de `X-Forwarded-For`).

## Regras fixas — não negociáveis

### Three.js travado na r128
`three` está fixado em `0.128.0` no package.json de propósito: toda a iluminação e paleta de
cores foram calibradas para essa versão. Versões novas mudam o gerenciamento de cor e de luz.
**Não atualize o three** sem fazer uma revisão visual completa e criar uma tarefa específica
para isso.

### O segredo nunca pode vazar
Desde 23/12/2026 existe um servidor, e o sexo **pode ser persistido somente no arquivo de dados do
servidor** (`DATA_DIR/segredos.json`). Todo o resto continua proibido:

- No navegador: proibido gravar o valor de `SECRET` em `localStorage`, `sessionStorage`, cookie ou qualquer
  outra forma de persistência. O dado circula apenas na variável `let SECRET` em memória, o campo de
  entrada é apagado logo após a leitura e nunca é serializado.
- Proibido chamar `console.log`, `console.warn` ou qualquer log com o valor de `SECRET`, com o código
  secreto ou com qualquer string derivada deles. No servidor: nunca logar corpo de requisição nem o
  sexo (atenção: a mensagem de erro do `JSON.parse` cita trecho do conteúdo, não a registre).
- O sexo só sai do servidor dentro de `r` em `POST /api/entrar`, ofuscado (`shared/codec.js`). A
  ofuscação só evita ler a olho na aba Network; **não é criptografia**. A proteção real é o código
  aleatório (sem relação com o sexo) e o limite de tentativas por IP.
- Nenhum endpoint pode listar códigos ou o conteúdo dos dados.
- **Em produção, nunca leia o conteúdo de `/data`**: lá há um código real. Verifique tudo pela API.
- Depois de validado o código, o jogo não pode depender de rede.

### Contrato `window.__game`
O objeto `window.__game` exposto em modo DEV é usado pelos testes automatizados em
`tests/simulate.mjs`. Mantenha sempre estas propriedades acessíveis:

```js
window.__game = {
  players,   // array com os 2 jogadores
  blocks,    // array com os 6 blocos
  solids,    // array de sólidos de colisão
  stage1,    // estado da fase 1
  elev,      // estado do elevador (fase 3)
  simon,     // estado da fase de memória (fase 5)
  fin,       // estado do bloco final
  pads,      // discos da fase 5
  sweepers,  // vassouras da fase 4
  plates,    // botões da fase 1
  scene,     // THREE.Scene
  camera,    // THREE.Camera
  pistas, lanes, LANE,   // pistas em tela dividida (estado, pistas de cada jogador, medidas)
  humano,                // `buildHuman` (o modelo ativo), `buildHumanAntigo`, `buildHumanNovo`, `poseHuman`, `HUM`, `novos` (personagens com cara de gente)
  ovo,                   // três chaves e ovo dourado (fases a-d, `keys`, `egg`, `hud`)
  bonus, BON,            // fase bônus da Sofia (estado e parâmetros; `bonus.s` é a Sofia, `bonus.hz` os obstáculos, `bonus.notes` as notas)
  musica: MUS,           // estado da trilha gerada da fase da Sofia
  keys, update, frame, renderFrame,   // entrada, passo fixo, quadro e desenho (já usados pelos testes)
  get SECRET() { return SECRET; }, get NOME() { return NOME; }, get revealed() { return revealed; },
  get state() { return state; },
  get cur()   { return cur; },
  skip: debugSkip   // pula a fase atual (só modo ensaio)
}
```

Qualquer refatoração que quebre esse contrato deve atualizar `tests/simulate.mjs`
**na mesma tarefa**, não em separado.

### Toda mudança deve passar nos testes e no build
Antes de considerar uma alteração concluída:

```bash
npm test             # deve terminar sem erros (jogo + servidor)
npm run build        # deve gerar dist/ sem erros
npm run build:single # deve gerar dist-single/index.html sem erros
```

### Mensagens de commit em português
Escreva as mensagens de commit em português, no imperativo, descrevendo o que a mudança faz.
Exemplos: `adiciona suporte a gamepad`, `corrige colisão na fase 2`, `refatora módulo de áudio`.

## Servidor e deploy

- `server/app.js` (Node puro, sem dependências) serve `dist/` e a API; `server/index.js` é a entrada.
  `shared/codec.js` é usado pelo servidor (codifica `r`) e pelo jogo (decodifica): mexa nos dois lados juntos.
- `public/segredo.html` é a página do celular de quem sabe o segredo (autocontida, rota `/segredo`).
- `Dockerfile` multi-stage (`node:22-alpine`), usuário não-root, `/data` com dono `node`, `HEALTHCHECK` em
  `/api/health`. No Coolify: build pack Dockerfile, porta 3000, **armazenamento persistente montado em `/data`**
  (sem ele os códigos somem a cada redeploy), domínio https://easteregg.datrym.com, DNS `A` "somente DNS"
  (nuvem cinza) na Cloudflare. O servidor do Coolify roda outras aplicações: nunca mexer nelas, em DNS alheio
  nem em configurações globais da zona (inclusive o modo SSL).
- Credenciais do Coolify e da Cloudflare ficam em variáveis de ambiente; nunca imprimir, gravar ou commitar valores.

## Atalho de emergência (jogo real)

Segurar **Shift esquerdo + N por 2 segundos** pula a fase atual, sem aviso na tela. Não vale no bloco final nem
na revelação, e no ensaio a tecla N já pula na hora. Só repete depois de soltar as teclas.

## Nome do bebê
O nome é tão secreto quanto o sexo: só no arquivo de dados do servidor e na memória da aba. Nunca em log nem em armazenamento do navegador. A regra de validação está em `shared/nome.js` (repetida em `public/segredo.html`).

## Fluxo de branches e ambientes

| Branch | Ambiente | Onde |
|---|---|---|
| `dev` | desenvolvimento e teste local | `DATA_DIR=.dados npm start` (http://localhost:3000) |
| `hmg` | homologação | https://hmg-easteregg.datrym.com (Coolify, app `easter-egg-hmg`, branch `hmg`) |
| `main` | produção | https://easteregg.datrym.com (Coolify, app `easter-egg`, branch `main`) |

- Trabalhe sempre na `dev`. **Nunca** faça merge em `hmg` ou `main`, nem deploy de hmg ou produção, por conta própria.
- Só avance de ambiente quando o Diego escrever:
  - **"ok dev"**: merge `dev` -> `hmg`, push, deploy da hmg e verificação de `/api/health`.
  - **"ok hmg"**: merge `hmg` -> `main`, push, deploy de produção, verificação de `/api/health` e gerar de novo `dist-single/index.html`.
- Cada aplicação do Coolify publica só a sua branch. A hmg tem armazenamento `/data` próprio: nunca compartilhe o volume da produção.
- Em produção nunca leia o conteúdo de `/data`.
