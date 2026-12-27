# Easter Egg

Jogo cooperativo 3D para 2 jogadores (2 controles USB ou teclado). Cinco fases de desafio, cada uma libera
uma letra (M, E, N, I, N) e o final revela o sexo do bebê (O ou A). A festa é no **domingo, 27/12/2026**.

## O fluxo do jogo

Letras M-E-N-I-N, uma por fase, e o bloco final (O ou A). Cinco novidades entram no meio:

1. **Pistas em tela dividida** (depois da fase 2, quando a letra E é revelada): Papai (pista da tecnologia: bugs, cabos
   e telas azuis caindo com sombra de aviso) à esquerda e Mamãe (pista das **viagens**: carimbos de passaporte e placas
   "Voo atrasado" gigantes, pilhas de malas que desabam, malas com rodinhas e carrinhos de bagagem rolando e o relógio
   "Embarque em 5 minutos", em meio a balcões de check-in, painel de voos, esteiras de bagagem e aviões) à direita, cada um com a sua câmera e sem limite de tempo. Ninguém
   perde: quem cai volta ao último ponto de retorno (a faixa no chão a cada 40 m). Quem chegar primeiro segura **○** no
   círculo para deixar os obstáculos do outro mais lentos. Quando os dois chegam, as telas se juntam e o jogo segue
   na fase 3.
2. **Fase bônus da Sofia** (depois da fase 5, antes do bloco final): "Agora é a vez da Sofia, a irmã mais velha!".
   Papai e Mamãe saem de cena e a Sofia (11 anos: uniforme de vôlei, joelheiras, rabo de cavalo e fone no pescoço),
   numa **quadra de vôlei com palco de show** (caixas de som, luzes que varrem a quadra, telão), corre um percurso de
   45 a 60 s, em tela cheia, desviando de **redes baixas** (é só pular), **bolas de vôlei quicando** e **discos de vinil
   girando**. No caminho há **notas musicais** para pegar (♪ n/total no contador; é só bônus, ninguém precisa pegar todas).
   O **analógico** anda e o **✕** pula (qualquer controle ligado; no teclado, setas/WASD e Espaço/Enter). Não há buracos e
   não dá para perder: bater só empurra um pouco. Se ficar 5 s sem comando, ela segue e pula sozinha (e passou de 1 minuto,
   é levada até o fim). No fim ela dá **cortadas** com o **✕** (uma por apertada) e cada bola estoura um dos 8 balões que
   prendem o último bloco (sem apertar, ela corta sozinha). Depois Papai e Mamãe voltam para o bloco final. A **trilha
   sonora é original e gerada pelo próprio jogo** (Web Audio: bumbo, palma, chimbal, baixo, arpejo e melodia em Lá menor,
   116 bpm; nenhum arquivo de áudio nem música de artista) e para quando a fase acaba. Os dados dela ficam em `SOFIA`
   (nome, idade, gosto, cabelo, roupa) no topo de `src/main.js`; hoje só o tema de vôlei e música está desenhado
   (o número da camisa vem da idade, que também define o ritmo; 11 anos: 5,6 m/s).
3. **Três chaves e o ovo dourado** (`CHAVES_LIGADAS`): a abertura da partida diz "Jogadores prontos? Três chaves abrem o ovo dourado." e três espaços de
   chave (Papai, Mamãe, Sofia) aparecem no canto da tela. **Papai e Mamãe ganham a chave no fim da pista de cada um** (a chave espera girando
   no círculo de chegada; cobre para o Papai, prata para a Mamãe) e a **Sofia ganha a dela no fim da fase dela**. O bloco final é um **ovo dourado**
   (sem azul nem rosa até a revelação). Quando a fase da Sofia acaba a câmera vai ao ovo: (a) "Sofia, coloque sua chave!", ela aperta **✕** em qualquer
   controle; (b) "Devolva o controle ao papai e à mamãe"; (c) Papai e Mamãe apertam **✕**, cada um no seu controle, para colocar as chaves deles;
   (d) os dois quebram o selo como sempre (pulo junto + segurar **○**), o ovo racha, abre e sai o O ou o A. Em (a) e (c), se ninguém apertar em 15 s
   a chave entra sozinha. A Sofia fica perto dos pais durante a revelação. Sem o bônus (`BONUS_LIGADO = false`) a chave dela é entregue sozinha e a etapa (a) não existe.
4. **Personagens com cara de gente** (`PERSONAGENS_LIGADOS`; o modelo atual é o da constante `PERSONAGENS_NOVOS`, logo abaixo; com `PERSONAGENS_NOVOS = false` vale o texto desta linha): Papai, Mamãe e Sofia têm proporção de gente (cabeça pequena, pescoço, tronco, braços e pernas
   articulados, mãos e tênis), rosto com olhos que piscam, sobrancelhas, nariz e boca, e animações de **andar, pular, segurar (○) e comemorar**. Tudo é modelado no código
   (nada de modelos baixados). **Papai** (Diego): cabelo castanho-escuro quase preto e levemente ondulado, pele morena média, barba cheia escura, moletom laranja e
   jeans. **Mamãe** (Jéssica): cabelo cacheado (3A-3B) castanho com luzes douradas, pele morena clara a média de fundo dourado, blazer roxo e calça. **Sofia** (11 anos,
   menor que os pais): cabelo castanho-escuro em rabo de cavalo, pele morena clara, uniforme de vôlei. A pele tem um pouco de luz própria para o cenário não mudar o tom.
   Física, colisão e controles não mudam. Desligada, voltam os bonequinhos de antes.
4b. **Modelo novo dos personagens** (`PERSONAGENS_NOVOS`, ligada): estilo de animação 3D simpática, feito a partir de uma foto de referência da família (a foto não faz parte do projeto). Cabeça maior (cerca de 1/4,5 da altura), olhos grandes com brilho, sorriso aberto com dentes, e ombros, braços e mãos contínuos (braços e pernas em cápsulas com juntas redondas; mãos com palma, dedos e polegar); cabelo e barba são cascas finas e mechas contínuas (nada de bolinhas). **Diego** (Papai): o mais alto e largo; cabelo preto curto com laterais baixas e o topo penteado para cima; barba cheia e aparada ligada ao bigode, sem esconder o sorriso; polo branca de manga curta com gola e botões, calça cinza e tênis branco. **Jéssica** (Mamãe): um pouco mais baixa e esguia; cabelo longo até abaixo dos ombros, repartido ao meio, com cachos em mechas contínuas, raiz escura e pontas caramelo; camisa azul-marinho de manga longa, calça bege de cintura alta, sapatilha nude e colar fino. **Sofia**: bate no peito do Diego; cabelo preto longo, liso, solto e repartido ao meio; na fase dela usa o uniforme de vôlei e, depois dela (chaves e revelação), blusa de alça com babado e saia longa amarelas e tênis branco (`roupa('esporte'|'festa')`, trocada sozinha). Mesma rig, mesma física e mesmos controles; modelado todo em código. Desligada (`PERSONAGENS_NOVOS = false`), voltam os personagens da linha 4.
5. **Cenário de entardecer** (`ENTARDECER_LIGADO`, **vem desligada**): céu em degradê (azul-violeta no alto, laranja e dourado no horizonte, com o brilho do sol baixo), névoa e
   luzes quentes, mar violeta, nuvens douradas, silhueta de cidade ao fundo (duas fileiras de prédios com janelas acesas e detalhes de neon) atrás do mundo principal, das pistas
   e da fase da Sofia. Só muda o fundo e as cores das luzes: placas, obstáculos, chaves e ovo continuam legíveis, o ovo e as chaves seguem sem azul nem rosa, e a pele dos
   personagens não muda de tom. **Por que vem desligada:** a regra era deixá-la desligada se o fps da tela dividida ficasse abaixo de 40. Na máquina de desenvolvimento (Intel UHD,
   1366x768, ocupada com outros programas) a tela dividida ficou em ~21-24 fps já **antes** das novidades (a versão anterior, sem nada disto, mede ~22-24) e o entardecer custa só
   ~1-3 fps a mais; em máquina livre a tela dividida chegava a ~44 fps. Para ligar: `ENTARDECER_LIGADO = true` e gere o build de novo.
6. **Revelação com o nome em destaque**: aparece grande "É um menino!" / "É uma menina!"; uns 3 s depois ele encolhe e
   o nome do bebê entra como o maior elemento da tela, com "Papai e Mamãe, vocês conseguiram!" numa linha só dela,
   centralizada logo abaixo do nome; mais uns 6 s e o letreiro sobe e encolhe (no topo o nome também
   é maior que o sexo). Um nome de 24 letras sempre cabe na largura da tela. Vale também no build offline.

Além disso, a faixa grande "Chá Revelação / Menino ou menina?" do início fica escondida sempre que entra no campo de
visão da câmera (acontecia quando um jogador corria na frente do outro e a câmera subia): ela nunca fica entre a câmera
e os jogadores, nem depois de reiniciar com **R** (`placaGuard` em `src/main.js`).

**Para desligar** qualquer uma e voltar ao fluxo anterior, mude a constante no topo de `src/main.js` (logo depois de
`ZS`) e gere o build de novo: `PISTAS_LIGADAS = false` (sem as pistas), `BONUS_LIGADO = false` (sem o bônus) e/ou `CHAVES_LIGADAS = false` (sem as chaves e o ovo: volta o cubo do bloco final) e/ou `PERSONAGENS_NOVOS = false` (volta o modelo de personagens da etapa anterior) e/ou `PERSONAGENS_LIGADOS = false` (voltam os bonequinhos de antes) e/ou `ENTARDECER_LIGADO = true` (liga o cenário de entardecer, que vem desligado). Com a
constante desligada a parte nem é construída. A tela dividida custa mais fps (medido numa placa integrada Intel UHD, em 24/12/2026, com a máquina de desenvolvimento
ocupada: o jogo normal fica em ~40 fps em 1366x768 e ~39 em 1920x1080, igual à versão anterior; as sombras usam um mapa
menor enquanto as telas estão divididas). A fase da Sofia (uma câmera só) mede ~50-60 fps em 1366x768 e ~44-54 fps em 1920x1080.

## Como o segredo funciona

1. Quem sabe o sexo abre **`/segredo`** no celular (https://easteregg.datrym.com/segredo), toca em MENINO ou
   MENINA, digita o **nome do bebê**, confirma e recebe um **código de 6 caracteres**.
2. Essa pessoa manda **só o código** a quem vai jogar.
3. No jogo, na tela inicial, digita-se o código (aceita minúsculas, espaços e hífen). O resultado só aparece na
   revelação final. O código não é de uso único: se a página recarregar, é só digitar de novo.

O sexo e o nome ficam guardados **somente no arquivo de dados do servidor** (`DATA_DIR/segredos.json`); no navegador
vivem só na memória da aba. O nome (2 a 24 letras, com acento, espaço, hífen ou apóstrofo) aparece no letreiro da revelação. Depois de validado o código, o jogo não usa mais a rede.

**Plano B (offline):** `npm run build:single` gera `dist-single/index.html`, um arquivo único que funciona sem
internet e sem servidor. Nele a tela inicial é a antiga: um convidado digita o sexo duas vezes (campos mascarados).

## Rodar (VS Code)

Pré-requisito: [Node.js LTS](https://nodejs.org) (20 ou mais novo).

```bash
npm install        # só na primeira vez
npm run dev        # abre http://localhost:5173 (recarrega ao salvar)
```

Para o código secreto funcionar no `npm run dev`, suba também a API num segundo terminal (o Vite encaminha
`/api` para `localhost:3000`; mude com `API_URL`):

```bash
DATA_DIR=.dados npm start            # bash / Git Bash
$env:DATA_DIR=".dados"; npm start    # PowerShell
```

A página do celular fica em http://localhost:5173/segredo. Ou use o botão "Fazer um ensaio" (não precisa de servidor).

No VS Code: `Ctrl+Shift+B` roda o servidor (tarefa "dev"), e `F5` abre o Chrome/Edge com depuração
(com o servidor rodando). Abra no **Chrome ou Edge**: a Gamepad API só enxerga o controle depois de
apertar um botão com a aba em foco.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento (Vite) |
| `npm start` | Servidor de produção: serve `dist/` e a API (rode `npm run build` antes) |
| `npm test` | Testes do jogo (`tests/simulate.mjs`) e do servidor (`tests/server.mjs`) |
| `npm run build` | Gera `dist/` (é o que vai na imagem Docker) |
| `npm run build:single` | Gera `dist-single/index.html`: **um único arquivo, 100% offline** (plano B) |
| `npm run preview` | Serve o build para conferir |

## Estrutura

```
index.html        marcação da interface (segredo, HUD, lobby, banner)
src/main.js       o jogo inteiro (por enquanto num arquivo)
src/style.css     estilos da interface
server/           servidor Node puro: API do código secreto + arquivos de dist/
shared/codec.js   ofuscação do campo `r` (servidor codifica, jogo decodifica)
public/segredo.html  página do celular de quem sabe o segredo (rota /segredo)
public/models/    modelos 3D (glTF/GLB) que forem entrando
public/audio/     músicas e sons
tests/            simulate.mjs (jogo completo) e server.mjs (API)
Dockerfile        imagem de produção (node:22-alpine, usuário não-root)
vite.config.js    build normal, build de arquivo único e proxy de /api
.vscode/          tarefas, depuração e extensões recomendadas
```

## Servidor

Variáveis: `PORT` (padrão 3000), `DATA_DIR` (padrão `/data`), `PROXY_HOPS` (padrão 1).

| Rota | O que faz |
|---|---|
| `POST /api/segredo {sexo, nome}` | Cria um código de 6 caracteres (`menino` ou `menina`, nome de 2 a 24 letras) |
| `POST /api/entrar {codigo}` | Devolve `{ok, r, n}` com sexo e nome ofuscados; 404 se o código não existe |
| `GET /api/health` | `{ok:true}` (usado pelo `HEALTHCHECK`) |
| `GET /segredo` | Página `segredo.html` |

Proteções: código aleatório de 31 símbolos (sem 0, O, 1, I, L) sem relação com o sexo; limite de 8 códigos errados
por IP a cada 10 min (429) e de 10 códigos criados por IP por hora; corpo máximo de 1 KB; sem path traversal; nenhum
endpoint lista códigos; o servidor nunca loga corpo de requisição nem o sexo; gravação atômica do arquivo de dados.
O IP vem do último valor de `X-Forwarded-For` (o que o proxy anexou).

## Deploy (Coolify + Cloudflare)

- Aplicação no Coolify a partir deste repositório, build pack **Dockerfile**, porta **3000**.
- **Armazenamento persistente em `/data`** (volume do Coolify). Sem ele os códigos se perdem a cada redeploy.
- Domínio `https://easteregg.datrym.com` (registro `A` "somente DNS" na Cloudflare, apontando para o servidor do Coolify).
- O `HEALTHCHECK` do Dockerfile consulta `/api/health`.
- **Em produção nunca abra o conteúdo de `/data`:** há um código real lá. Verifique tudo pela API.

## Branches e ambientes

`dev` (local: `DATA_DIR=.dados npm start`) -> `hmg` (https://hmg-easteregg.datrym.com) -> `main` (https://easteregg.datrym.com).
Cada app do Coolify publica só a sua branch e a hmg tem volume `/data` próprio. O avanço entre ambientes só acontece
com aprovação explícita (detalhes no CLAUDE.md).

## Depuração

- **Modo ensaio:** na tela do segredo, botão "Fazer um ensaio" (resultado sorteado, sem servidor). Nele, a tecla **N**
  pula a fase atual.
- **Atalho de emergência (jogo real):** segurar **Shift esquerdo + N por 2 segundos** pula a fase atual, sem aviso na
  tela. Não vale no bloco final nem na revelação. Para repetir, solte as teclas e segure de novo.
- No `npm run dev`, o console do navegador tem `window.__game` (jogadores, blocos, fase atual, etc., além de `pistas`, `lanes`,
  `LANE`, `bonus`, `BON`, `ovo`, `humano` e `renderFrame` das novidades). `__game.skip()` e a tecla N do ensaio também pulam as pistas, o bônus e a colocação das chaves.
  Exemplos: `__game.players[0].x = 0`, `__game.skip()`.
- Constantes de física e dificuldade ficam no topo de `src/main.js`: `GRAV`, `JUMP`, `SPEED`, `LEASH`,
  e `ZS` (início de cada fase). A sequência da fase 5 é `genSeq(5)`.

## Controles

- Controle PS4 (Chrome/Edge): analógico move, **✕** pula, **○** segura (e comemora fora do final); vibra ao revelar letras, na vassoura e no final. Em controle Xbox: A pula, B segura.
- Teclado 1: **WASD** + **Espaço** (pula) + **E** (segura).
- Teclado 2: **Setas** + **Enter** (pula) + **Shift direito** (segura).
- **T** troca os papéis no lobby, **F** tela cheia, **R** reinicia depois da revelação.

## Observações técnicas

- O `three` está **fixado na r128** de propósito: toda a iluminação e as cores foram calibradas para ela.
  Versões novas mudam o gerenciamento de cor e de luz, então a atualização deve ser uma tarefa
  própria (com revisão visual).
- Modelos glTF: coloque em `public/models/` e carregue com
  `import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'`.
  Efeitos como bloom: `three/examples/jsm/postprocessing/` (já vêm no pacote).
- A build de arquivo único embute o motor 3D e a fonte, então funciona sem internet.

## Próximos passos (plano até 27/12)

1. Dividir `main.js` em módulos (input, áudio, mundo, personagens, fases, interface, partículas).
2. Trocar os bonequinhos por modelos glTF com animação; melhorar cenário e iluminação (bloom, vinheta).
3. Polimento fase a fase (efeitos de impacto, câmera, dificuldade).
4. Final cinematográfico, música e sons.
5. Testes com os controles reais e o notebook da festa; congelar o código antes de 27/12.
