<div align="center">

# ⚔️ Legends of the Arena

**Equipe de desenvolvimento**

Ariel Melo • Pedro Luis • Arthur Silva

**Equipe de suporte**

Guilherme Felix • Wallace Amaral • Lucas Ariel • Samuel Melo • Jaylon Gomes

<img src="docs/images/banner.webp" alt="Banner de Legends of the Arena: logo do jogo sobre o Templo das Sombras, com os doze lutadores em pixel art" width="100%">

[![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Node.js 22](https://img.shields.io/badge/Node.js-22_LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Canvas 2D](https://img.shields.io/badge/Canvas-2D-E8C477?logo=html5&logoColor=101218)](https://developer.mozilla.org/docs/Web/API/Canvas_API)
[![WebSocket](https://img.shields.io/badge/WebSocket-local-8B2525)](#controle-pelo-celular)
[![Linux](https://img.shields.io/badge/Linux-amd64-FCC624?logo=linux&logoColor=101218)](#instalação-do-jogo-no-linux)
[![Windows](https://img.shields.io/badge/Windows-código--fonte-0078D4?logo=windows&logoColor=white)](#como-executar-no-windows)

*Diferentes guerreiros. Diferentes poderes. Uma única arena.*

**12 personagens** · **6 arenas** · **3 modos de jogo** · **48 habilidades especiais** · **até 2 jogadores locais** · **432 testes aprovados** na última validação registrada

</div>

Jogo de luta 2D em pixel art, feito por estudantes. Dois lutadores entram na arena, cada um com vida, energia e quatro especiais próprios. A partida é decidida em melhor de três rounds.

Este repositório é ao mesmo tempo o jogo, o portfólio de quem o construiu e o manual para instalá-lo e executá-lo.

## Índice

- [Sobre o projeto](#sobre-o-projeto)
- [Principais funcionalidades](#principais-funcionalidades)
- [Personagens](#personagens)
- [Arenas](#arenas)
- [Modos de jogo](#modos-de-jogo)
- [Galeria de gameplay](#galeria-de-gameplay)
- [Controles](#controles)
- [Controle pelo celular](#controle-pelo-celular)
- [Tecnologias utilizadas](#tecnologias-utilizadas)
- [Pré-requisitos gerais](#pré-requisitos-gerais)
- [Execução offline](#execução-offline)
- [Como executar no Windows](#como-executar-no-windows)
- [Como executar no Linux](#como-executar-no-linux)
- [Runtime de produção](#runtime-de-produção)
- [Instalação do jogo no Linux](#instalação-do-jogo-no-linux)
- [Rede e firewall](#rede-e-firewall)
- [Solução de problemas](#solução-de-problemas)
- [Arquitetura](#arquitetura)
- [Testes automatizados](#testes-automatizados)
- [Limitações conhecidas](#limitações-conhecidas)
- [Autoria e licença](#autoria-e-licença)

## Sobre o projeto

Legends of the Arena é um jogo de luta de dois lutadores, desenhado e programado em contexto acadêmico. A autoria é dos estudantes creditados no topo desta página.

A proposta é simples: escolher um guerreiro, escolher uma arena e lutar. O visual parte de pixel art. Cada personagem tem deslocamento, golpes normais e quatro habilidades especiais com nome, custo de energia e efeito próprios. As arenas mudam o cenário — templo, coliseu, floresta, catedral, terras nórdicas ou uma rua de comunidade — e são compostas no canvas, com camadas e parallax onde o cenário foi construído assim.

Há três modos: Arcade, contra a inteligência artificial; Versus local, com duas pessoas no mesmo computador; e Torneio, com chave de quatro ou oito participantes. A interação entre jogadores é local. O segundo jogador pode usar outro conjunto de teclas, um gamepad reconhecido pelo navegador ou um celular na mesma rede, servido por WebSocket. Não há partida pela internet.

O desenvolvimento começou com apoio do Google AI Studio e seguiu no código deste repositório: motor de combate, rostos e arenas próprios, input de teclado, gamepad e celular, servidor mobile e empacotamento Linux. A documentação descreve o jogo que está no código, não a ferramenta usada na origem.

## Principais funcionalidades

- Combate 2D desenhado em HTML5 Canvas.
- 12 personagens jogáveis e 6 arenas.
- Quatro habilidades especiais por personagem, 48 no total.
- Ataques normais, incluindo soco, chute, variações agachadas e aéreas, e agarrão.
- Encadeamento de golpes: um segundo soco durante o soco vira soco forte; chute durante o soco entra na cadeia de combo.
- Barra de vida e barra de energia. A energia da rodada começa em 50 e vai de 0 a 100. Os especiais consomem energia.
- Melhor de três rounds. Cada round tem timer de 99 segundos.
- Inteligência artificial nas dificuldades fácil, normal e difícil.
- Arcade, Versus local e Torneio de 4 ou 8 participantes.
- Teclado, com conjuntos de teclas diferentes para o jogador 1 e o jogador 2.
- Gamepads pela Gamepad API do navegador, com perfis e atribuição ao jogador.
- Celular como controle local, por WebSocket, com pareamento por QR Code, até dois aparelhos quando há slot livre, e reserva de reconexão.
- Navegação dos menus também pelo controle pareado.
- Configurações de áudio (volume geral, música e efeitos), qualidade gráfica, partículas, efeitos visuais e tela cheia.

Não existe multiplayer online. Dois jogadores no mesmo computador, ou um celular na rede local apontando para esse computador, não são uma partida remota pela internet.

<img src="docs/images/screenshots/settings.webp" alt="Janela de configurações na aba Teclado, com volumes de áudio, qualidade gráfica, partículas e efeitos visuais" width="80%">

<sub>Configurações de áudio e vídeo, na aba Teclado. A captura não mostra QR Code.</sub>

## Personagens

<img src="docs/images/characters.webp" alt="Grade com os doze personagens: Ninja, Minotauro, Elfo Arqueiro, Necromante, Sacerdote, Troll, Zé da Pinga, Nikola Tesla, Belze, Dono do Morro, Adão e Jack Estripador, cada um com o título oficial" width="100%">

Os nomes, títulos e estilos abaixo vêm do roster do jogo.

| Personagem | Título | Estilo de combate | Características |
| --- | --- | --- | --- |
| Ninja | Sombra Escarlate | Velocidade, agilidade e técnicas de ninjutsu | Some em fumaça, ataca pelas costas e controla o ritmo com shurikens e cortes. |
| Minotauro | Colosso do Coliseu | Força bruta, chifradas e resistência imparável | Impactos que abalam o chão e quebram a defesa de perto. |
| Elfo Arqueiro | Guardião da Floresta | Combate à distância, precisão elemental e agilidade | Flechas de fogo, gelo, salva e disparo arcano. |
| Necromante | Senhor do Submundo | Magia negra, invocações espectrais e controle de área | Prende o rival, invoca espíritos e se desloca em névoa. |
| Sacerdote | Arauto Celestial | Magia divina, escudos protetores e explosões sagradas | Barreira, martelo de luz e onda de energia. |
| Troll | Fera das Cavernas | Força esmagadora, saltos sísmicos e fúria selvagem | Soco colossal, salto, rocha e um estado de fúria temporário. |
| Zé da Pinga | Velho Cachaceiro | Briga de boteco, arremesso de casco e baforada flamejante | Casco atordoante, poça escorregadia, gole que recupera vida e baforada. |
| Nikola Tesla | O Gênio da Eletricidade | Tecnologia eletromagnética e bobinas de alta tensão | Esferas, teleporte elétrico e feixes que interferem nos especiais do alvo. |
| Belze | O Senhor das Moscas | Técnico, zoner: veneno, crânios e sombras | Veneno, caveiras, ossos e sombras. |
| Dono do Morro | O Chefe da Quebrada | Técnico, rushdown | Armas, rádio, camuflagem e velocidade para ocupar o território. |
| Adão | O Primeiro Homem | Artes marciais e replicação | Transcende o tempo e reproduz habilidades do adversário. |
| Jack Estripador | O Cavalheiro da Névoa | Lâminas ocultas, olho da alma e tesoura gigante | Até oito facas, dreno de energia, giro da tesoura e maldição de sangue. |

<details>
<summary>Nomes das 48 habilidades especiais</summary>

Cada linha lista os quatro especiais implementados, na ordem especial 1 a 4.

| Personagem | Especiais |
| --- | --- |
| Ninja | Lâmina Sombria, Teletransporte, Chuva de Shurikens, Corte Fantasma |
| Minotauro | Investida Brutal, Pisão Sísmico, Chifrada Devastadora, Arremesso do Coliseu |
| Elfo Arqueiro | Flecha Flamejante, Flecha Congelante, Chuva de Flechas, Flecha Arcana |
| Necromante | Esfera das Trevas, Mãos do Submundo, Exército Espectral, Teleporte Sombrio |
| Sacerdote | Raio Divino, Escudo Sagrado, Martelo Celestial, Explosão Sagrada |
| Troll | Pancada Brutal, Salto Esmagador, Arremesso de Pedra, Fúria do Troll |
| Zé da Pinga | Lança Casco de Cerveja, Ressaca Braba, Gole na Cerveja, Malboro |
| Nikola Tesla | Bola Elétrica, Teleporte Elétrico, Feixe de Eletricidade, Gaiola Elétrica |
| Belze | Malboro, Veneno Mortal, Crânio Invocador, Domínio das Sombras |
| Dono do Morro | Festa na Favela, Atividade, Camuflagem de Cria, Onda da MaryJuana |
| Adão | Jabs de Meteoro, Replicação Divina, Time Transcending Fist, Machado Divino |
| Jack Estripador | Lançar Facas, Olho da Alma, Tesoura Gigante, Mãos de Deus |

</details>

Os efeitos, custos de energia e durações estão no roster. Esta página não repete a ficha completa de cada golpe.

## Arenas

<img src="docs/images/arenas.webp" alt="Grade com as seis arenas compostas pelo jogo: Templo das Sombras, Coliseu dos Minotauros, Floresta Élfica, Catedral Celestial, Terra dos Trolls e Favela — Vida Loka" width="100%">

| Arena | Subtítulo |
| --- | --- |
| Templo das Sombras | Santuário Oriental |
| Coliseu dos Minotauros | Templo do Imperador Demoníaco |
| Floresta Élfica | Santuário Encantado sob a Lua |
| Catedral Celestial | Nave Sagrada |
| Terra dos Trolls | Mitologia Nórdica · Lua de Sangue |
| Favela — Vida Loka | Comunidade · Rua de Concreto |

O palco lógico mede 480×270. O jogo desenha cada arena no canvas, em `renderArena`. As imagens desta página saíram desse canvas, não de uma camada isolada.

O mecanismo não é o mesmo nas seis:

- Templo das Sombras, Coliseu dos Minotauros, Floresta Élfica, Terra dos Trolls e Favela — Vida Loka usam várias camadas (fundo distante, meio, piso e adereços). O renderer aplica deslocamento de parallax e, em vários casos, desenha fogo, névoa, partículas ou figuras por código.
- A camada do meio da Favela tem o centro transparente. Sozinha, ela não representa o cenário. A imagem publicada é a composição.
- A Catedral Celestial parte de um único fundo. Vitrais, velas e feixes são desenhados por código, não por um conjunto far/mid/floor.

## Modos de jogo

### Arcade

Um jogador contra a inteligência artificial. O jogador escolhe o personagem, a arena e a dificuldade: fácil, normal ou difícil. A campanha percorre os outros onze lutadores do roster. A cada vitória, o próximo adversário entra com a arena de origem daquele personagem. A IA lê o estado da luta e responde conforme a dificuldade. Não é uma simulação por soma de atributos: essa simulação existe só no torneio, entre dois lutadores controlados pelo computador.

### Versus local

Duas pessoas no mesmo computador. Cada uma escolhe o lutador. A arena é escolhida em seguida. Os controles podem ser os dois conjuntos de teclas, gamepads atribuídos ou celulares pareados, conforme o que estiver conectado e configurado.

O navegador enxerga um teclado lógico. Ele não separa dois teclados físicos independentes. Por isso o jogador 2 usa as setas e o teclado numérico, não uma segunda cópia de WASD.

### Torneio

Chave de quatro ou oito participantes. Há lutador humano e lutadores controlados pelo computador. A dificuldade da chave vale para as partidas jogadas contra a IA.

Quando os dois lados de um confronto são CPU, o jogo não roda o motor de combate. O resultado sai de `simulateCpuMatch`: a soma de poder, velocidade, defesa e alcance define a chance, e o placar registrado é 2–0 ou 2–1. Quando há humano, a luta abre de verdade, em Arcade se o adversário for a IA e em Versus se os dois lados forem humanos.

<img src="docs/images/screenshots/tournament.webp" alt="Tela Torneio da Arena com chave de quatro lutadores, dificuldade Normal e os quatro primeiros personagens do roster" width="100%">

## Galeria de gameplay

Capturas da interface em execução. Não são ilustrações conceituais.

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/screenshots/title-screen.webp" alt="Tela inicial com o logo Legends of the Arena e o menu JOGAR, 2 JOGADORES LOCAL, TORNEIO, CONFIGURAÇÕES e COMO JOGAR" width="100%">
      <sub>Tela inicial, depois da introdução.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/screenshots/character-selection.webp" alt="Seleção de lutadores no versus local, com Ninja no jogador 1, Minotauro no jogador 2 e os doze retratos" width="100%">
      <sub>Seleção de personagens no versus local.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/screenshots/arena-selection.webp" alt="Seleção de cenário com as seis arenas e o Templo das Sombras selecionado, Ninja contra Minotauro" width="100%">
      <sub>Seleção de arena, com os cenários já compostos.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/screenshots/gameplay.webp" alt="Round 1 de Ninja contra Minotauro no Templo das Sombras, timer em 99 e barras de vida cheias" width="100%">
      <sub>Round 1, timer de 99 segundos.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/screenshots/special-attack.webp" alt="Ninja executando a Lâmina Sombria, especial da tecla R, contra o Minotauro no round 2" width="100%">
      <sub>Especial do Ninja (tecla R, Lâmina Sombria) no round 2.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/screenshots/victory.webp" alt="Diálogo Vitória do Jogador 1 com o retrato do Ninja, placar 2 a 0 e a frase de vitória do personagem" width="100%">
      <sub>Vitória em melhor de três. A frase é a do personagem no roster.</sub>
    </td>
  </tr>
</table>

## Controles

### Teclado

O jogador 1 e o jogador 2 usam conjuntos diferentes no mesmo teclado.

**Jogador 1**

| Ação | Teclas |
| --- | --- |
| Andar | A e D |
| Pular | W |
| Agachar | S |
| Soco | F. Outro F durante o soco inicia o soco forte. |
| Chute | G. Agachado, o chute vira rasteira. No ar, voadora. |
| Agarrão | E, ou F e G juntos de perto |
| Defesa | H. Com S, defesa baixa. |
| Especiais 1 a 4 | R, T, Y e U |
| Especiais 1 a 4 no Arcade | Também 1, 2, 3 e 4, ou o teclado numérico 1 a 4 |
| Pausa | Esc ou P |

No Versus, as teclas 1 a 4 e o numérico pertencem ao jogador 2. Não as use como especiais do jogador 1 nesse modo.

**Jogador 2 (somente Versus e lutas locais equivalentes)**

| Ação | Teclas |
| --- | --- |
| Andar | Setas esquerda e direita |
| Pular | Seta para cima |
| Agachar | Seta para baixo |
| Soco | 1 ou Num 1 |
| Chute | 2 ou Num 2 |
| Defesa | 3 ou Num 3, mantidos |
| Agarrão | 0 ou Num 0. O jogo também descreve 1 e 2 juntos. |
| Especiais 1 a 4 | 4, 5, 6 e 7, ou Num 4 a Num 7. O especial 3 também responde enquanto 6 ou Num 6 está segurado. |
| Pausa | Esc ou P |

### Gamepads

O suporte usa a Gamepad API. A compatibilidade depende do sistema, do navegador, do driver e do controle. Não houve homologação física de uma lista de aparelhos USB ou Bluetooth.

Para usar um controle:

1. Conecte-o ao sistema por USB ou Bluetooth, do jeito que o sistema operacional já reconhece aparelhos.
2. Abra o jogo no navegador. Se o controle não aparecer, pressione um botão: vários navegadores só entregam o dispositivo depois de um input.
3. Durante a luta, pause. A pausa lista os controles detectados.
4. Escolha o perfil, atribua o aparelho ao jogador 1 ou ao jogador 2 e confirme.
5. Se quiser outro mapeamento, abra Configurar. Dá para ajustar botões, zona morta e a janela de combo, e gravar no navegador.

Os perfis gravados pelo jogo, com os nomes reais da interface, são:

| Nome na interface | Tipo |
| --- | --- |
| Modern (standard) | `modern` |
| Classic4 (template) | `classic4` |
| Six (template) | `six` |
| Perfil personalizado | `custom`, criado pelo botão Novo custom |

Modern é recomendado quando o aparelho cabe nesse mapa. Classic4 usa quatro botões de face. Six usa seis. O perfil personalizado deixa os botões livres, dentro da validação do dispositivo.

<img src="docs/images/screenshots/gamepad-settings.webp" alt="Menu de pausa no Templo das Sombras, aba USB e Bluetooth, com a mensagem Nenhum gamepad detectado" width="80%">

A captura mostra a pausa sem nenhum gamepad conectado. Ela não é o editor completo de perfil. O editor só abre depois que um controle é reconhecido e o jogador escolhe Configurar.

## Controle pelo celular

O celular é um controle local. Não é preciso instalar um aplicativo nativo. A página do controle é servida pelo próprio jogo, e os comandos viajam por WebSocket até o computador da partida.

1. Execute o jogo com o servidor mobile ligado. No desenvolvimento, o caminho é `npm run play`. No Linux instalado, use o atalho ou o comando de Mobile LAN.
2. Coloque o computador e o celular na mesma rede local, por Wi-Fi ou cabo, sem isolamento entre os aparelhos.
3. No computador, abra Configurações.
4. Em Controles, escolha Celular.
5. Gere o QR Code. O código vale 120 segundos.
6. Aponte a câmera do celular para o QR, ou abra o endereço local mostrado na tela e digite o código.
7. Espere o pareamento e a atribuição ao jogador.
8. Gire o celular para a horizontal e use o controle.
9. Se a chave ou o modo tiver outro slot livre, repita o pareamento para um segundo celular.

Botões da página, como implementados:

| Botão | Função |
| --- | --- |
| Direcional | Cima, baixo, esquerda e direita |
| A | Soco |
| B | Chute |
| C | Agarrão |
| D | Defesa |
| S1, S2, S3, S4 | Especiais 1 a 4. S3 também pode ser mantido. |
| MENU | Fora do combate, volta ao menu inicial. Na tela inicial, se um painel secundário estiver aberto, o primeiro toque só fecha esse painel. Durante a luta, abre a pausa. Se a luta já estiver pausada, não faz nada. Na vitória, volta ao menu inicial. |
| SELECT | Confirma a opção em foco e avança entre as telas. Na grade de personagens, o direcional escolhe o lutador e SELECT segue para continuar. Na escolha da arena, SELECT leva o foco para lutar e, já nesse botão, inicia a partida. Não retoma sozinho uma luta pausada porque o celular caiu: Continuar permanece bloqueado até o controle voltar. |

Se a conexão cair no meio da luta, a sessão pode ser recuperada por até 120 segundos, enquanto a reserva daquela sessão ainda vale. A luta entra em pausa. O botão Continuar fica indisponível até a confirmação de que o controle voltou. Não basta o celular reconectar sozinho para a luta seguir.

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/screenshots/mobile-pairing.webp" alt="Página Parear do controle mobile, desconectada, com o campo de código vazio e o botão Conectar" width="100%">
      <sub>Pareamento. O campo de código está vazio. Nenhum QR ativo foi publicado.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/screenshots/mobile-controller.webp" alt="Layout horizontal do controle mobile, com direcional, MENU, SELECT e os botões S1 a S4, D, C, A e B, antes do pareamento" width="100%">
      <sub>Interface em paisagem antes da conclusão do pareamento. Não é uma sessão já conectada.</sub>
    </td>
  </tr>
</table>

## Tecnologias utilizadas

| Tecnologia | Papel |
| --- | --- |
| React 19 | Interface dos menus, da luta e das configurações. |
| TypeScript | Tipagem do jogo, do runtime e do servidor mobile. |
| Vite 8 | Servidor de desenvolvimento e build do frontend. |
| Tailwind CSS 4 | Estilo da interface. |
| HTML5 Canvas 2D | Arena, lutadores e efeitos. |
| Node.js | Servidor mobile, runtime de produção e scripts. |
| WebSocket (`ws`) | Canal entre o celular e o computador. |
| Web Audio API | Música e efeitos, no navegador. |
| Gamepad API | Leitura de controles, no navegador. |
| localStorage | Configurações de áudio e vídeo, e perfis de controle, no navegador. |
| esbuild | Empacotamento do runtime de produção e do assistente de firewall. Dependência de desenvolvimento. |
| Node.js Test Runner | Testes, invocados com `node --test`. |
| tsx | Executa TypeScript nos testes e no servidor mobile durante o desenvolvimento. Dependência de desenvolvimento. |

Não há banco de dados, Docker nem chave da API Gemini. Pacotes presentes no projeto, mas sem papel na arquitetura do jogo — entre eles o cliente da API Gemini — não são parte do que o jogador precisa configurar.

O navegador atualizado é o ambiente de jogo. Node.js entra para desenvolver, para o servidor mobile e para o runtime empacotado.

## Pré-requisitos gerais

Para rodar a partir do código-fonte:

- Node.js 22 LTS, em versão ainda mantida. Dentro da linha 22, o mínimo compatível com o Vite 8 é 22.12.0. O Vite 8 também aceita Node.js 20.19.0 ou mais novo na linha 20. Este guia padroniza a linha 22, a mesma do runtime Linux empacotado.
- npm, que acompanha o instalador oficial do Node.js.
- Git, se for clonar. Quem baixar o código em ZIP não precisa de Git.
- Um navegador atualizado.

A primeira instalação das dependências (`npm ci`) precisa de internet. Os pacotes Linux descritos mais adiante já trazem o Node.js e não usam esta lista.

## Execução offline

Baixar o código e instalar as dependências pela primeira vez exige internet. Gerar os pacotes Linux pela primeira vez também pode exigir internet, porque o script baixa o Node.js empacotado.

Depois disso, o jogo instalado e a versão portátil funcionam sem internet. Arcade, Versus local e Torneio não se conectam à rede. O controle pelo celular precisa falar com o computador na rede local, mas não precisa de acesso à internet.

## Como executar no Windows

Não existe instalador para Windows. A execução é pelo código-fonte. A compatibilidade nativa no Windows ainda não foi homologada. Os comandos abaixo são o caminho previsto, não um certificado de teste naquele sistema.

### Instalação das ferramentas

1. Instale o Node.js 22 LTS em [nodejs.org](https://nodejs.org/). Inclua o npm e a opção de colocar o Node no PATH.
2. Se for clonar o repositório, instale o Git em [git-scm.com](https://git-scm.com/).
3. Feche e abra o terminal depois da instalação. Um terminal que já estava aberto não enxerga o PATH novo.

### Verificação

```powershell
node --version
npm --version
git --version
```

`node --version` deve mostrar v22.12.0 ou uma 22 mais nova. Se o Git não for usado, o terceiro comando pode falhar sem impedir o jogo.

### Clonagem

```powershell
git clone https://github.com/arthursilvasousa-bot/Legends-of-Arena2.git
cd Legends-of-Arena2
```

Quem baixou o ZIP entra na pasta extraída e segue a partir das dependências.

### Dependências

```powershell
npm ci
```

`npm ci` usa o `package-lock.json` e instala exatamente as versões travadas.

### Execução recomendada

```powershell
npm run play
```

Esse comando sobe o jogo e o servidor do celular, com o celular alcançável na rede local. O terminal mostra o endereço do jogo, em geral `http://localhost:3000/`. O script não abre o navegador: abra esse endereço manualmente. Deixe o terminal aberto enquanto joga.

### Execução convencional

```powershell
npm run dev
```

Sobe só o Vite, também em `http://localhost:3000/`, e também não abre o navegador. O servidor do celular não entra nesse comando. Sem ele, o pareamento do celular não funciona. Use `npm run play` quando quiser o controle mobile.

### Encerramento

No terminal do jogo, pressione Ctrl+C.

Se o PowerShell bloquear `npm.ps1` por política de execução, chame o executável direto, sem afrouxar a política do sistema:

```powershell
npm.cmd ci
npm.cmd run play
```

## Como executar no Linux

Instruções para Debian, Ubuntu e Linux Mint, a partir do código-fonte.

### Git

```bash
sudo apt update
sudo apt install git
```

### Node.js

Não use `sudo apt install nodejs npm` como atalho. O Node.js dos repositórios da distribuição pode ser antigo demais para o Vite 8.

O caminho recomendado para quem está começando é o NVM, o gerenciador de versões publicado em [github.com/nvm-sh/nvm](https://github.com/nvm-sh/nvm). Estas instruções não foram executadas como homologação nesta revisão. Siga o comando de instalação que o README oficial desse repositório mostrar no momento. Ele muda de tag com o tempo, então esta página não fixa um número de versão do instalador.

Depois da instalação, feche o terminal e abra outro. Se o comando `nvm` ainda não existir, carregue o NVM na sessão atual. O instalador oficial acrescenta algo equivalente a isto no arquivo de inicialização do shell:

```bash
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
```

Em seguida:

```bash
nvm install 22
nvm use 22
nvm alias default 22

node --version
npm --version
```

`node --version` precisa mostrar v22.12.0 ou uma versão mais nova da linha 22. O `nvm alias default 22` faz os próximos terminais usarem essa linha. Quem preferir o tarball oficial pode baixá-lo em [nodejs.org](https://nodejs.org/), sem passar pelo NVM.

### Código e dependências

```bash
git clone https://github.com/arthursilvasousa-bot/Legends-of-Arena2.git
cd Legends-of-Arena2
npm ci
```

### Jogar

```bash
npm run play
```

Abra `http://localhost:3000/` no navegador. O script não faz isso sozinho. O terminal precisa continuar aberto.

Só o frontend de desenvolvimento, sem servidor mobile:

```bash
npm run dev
```

Encerre com Ctrl+C no terminal que iniciou o comando.

## Runtime de produção

O desenvolvimento usa o Vite, que recompila enquanto o código muda. A produção serve o frontend já compilado e o servidor mobile pelo Node.js, sem o Vite no processo que o jogador deixa aberto.

```bash
npm run build:production
npm run start:production
```

`build:production` gera o runtime em `release/loa-runtime/`. `start:production` sobe esse runtime. O jogo em si escuta só em loopback, na porta 3000, salvo se `LOA_GAME_PORT` definir outra. O servidor mobile sobe junto, também em loopback na porta 3001, salvo `LOA_MOBILE_PORT`. O navegador padrão abre o endereço local. Para não abri-lo, use `LOA_OPEN_BROWSER=0`.

O mobile só aceita aparelhos de fora da máquina quando a exposição LAN é pedida. No Bash:

```bash
LOA_MOBILE_LAN=1 npm run start:production
```

No PowerShell:

```powershell
$env:LOA_MOBILE_LAN = "1"; npm run start:production
```

`LOA_MOBILE_ENABLED=0` desliga o servidor mobile. O runtime de produção no Windows não foi homologado. Os comandos existem; o teste registrado foi em Linux.

Uma instância nova recusa subir se outra ainda estiver viva. Encerre a anterior com Ctrl+C, ou, no pacote Linux, com o comando de parada da seção seguinte. Não mate processos Node.js à força.

## Instalação do jogo no Linux

Esta seção é para quem quer o jogo instalado, sem o ambiente de desenvolvimento. Os dois artefatos incluem o Node.js 22.12.0 de que a execução precisa. A arquitetura é AMD64, também chamada x86-64.

- `legends-of-the-arena_0.1.0_amd64.deb`
- `Legends-of-the-Arena-Linux-x64-Portable.tar.gz`

Não há GitHub Release publicada com esses arquivos. Eles são gerados a partir do código-fonte.

### Geração dos pacotes

Além de Node.js e npm, a geração do `.deb` usa `dpkg-deb`. Se `fakeroot` estiver instalado, o script o utiliza. O pacote portátil usa `tar`. O script também baixa o Node.js oficial descrito em `packaging/linux/node-dist.json`, então a máquina precisa alcançar `nodejs.org` nessa etapa.

```bash
npm ci
npm run package:linux
```

Só o Debian, ou só o portátil:

```bash
npm run package:linux:deb
npm run package:linux:portable
```

A saída fica em `release/linux/`.

### Instalação Debian

```bash
cd release/linux
sudo apt install ./legends-of-the-arena_0.1.0_amd64.deb
```

Equivalente direto do dpkg, se preferir:

```bash
sudo dpkg -i ./legends-of-the-arena_0.1.0_amd64.deb
```

Se o dpkg apontar dependências faltando, `sudo apt -f install` completa a instalação. Não ignore o aviso.

### Inicialização

No menu de aplicativos, os nomes exatos dos atalhos são:

- Legends of the Arena
- Legends of the Arena (Mobile LAN)

Cada atalho tem a ação Stop Game.

No terminal:

```bash
legends-of-the-arena
```

Com o celular exposto na rede local:

```bash
legends-of-the-arena-mobile-lan
```

Para encerrar os servidores do jogo:

```bash
legends-of-the-arena-stop
```

A ação Stop Game dos atalhos chama esse mesmo comando. Fechar a aba do navegador não desliga o servidor.

### Desinstalação

Encerre o jogo antes de remover o pacote:

```bash
legends-of-the-arena-stop
sudo apt remove legends-of-the-arena
```

O pacote não apaga o estado em `~/.local/share/legends-of-the-arena/` (ou em `$XDG_DATA_HOME/legends-of-the-arena/`). Configurações de áudio e perfis de controle ficam no localStorage do navegador e também permanecem.

### Distribuição portátil

Extraia o arquivo:

```bash
tar -xzf Legends-of-the-Arena-Linux-x64-Portable.tar.gz
cd Legends-of-the-Arena-Linux-x64-Portable
```

Jogo:

```bash
./"Play Legends of the Arena.sh"
```

Celular na rede local:

```bash
./"Play Legends of the Arena (Mobile LAN).sh"
```

Encerrar:

```bash
./"Stop Legends of the Arena.sh"
```

Não é preciso instalar Node.js no sistema nem usar privilégio de administrador para jogar. Partições montadas com `noexec` podem impedir o Node.js embutido. Nesse caso, copie a pasta para o seu diretório de usuário.

### Integridade dos arquivos

Cada artefato pode ser conferido sozinho:

```bash
sha256sum legends-of-the-arena_0.1.0_amd64.deb
sha256sum Legends-of-the-Arena-Linux-x64-Portable.tar.gz
```

Compare a saída com um hash publicado junto do arquivo que você recebeu. O manifesto local desta árvore de desenvolvimento não lista os dois artefatos ao mesmo tempo: quando a geração fica só no Debian, o portátil não entra na soma. Antes de uma publicação, os dois hashes precisam constar de um manifesto completo. Não trate um hash parcial como prova dos dois pacotes.

## Rede e firewall

| Porta | Uso |
| --- | --- |
| 3000 | Página do jogo |
| 3001 | Servidor do controle mobile |

No `npm run dev`, o Vite escuta em todas as interfaces, mas não sobe o servidor mobile. No `npm run play`, o jogo e o mobile sobem, e o mobile aceita a rede local. No runtime de produção, a página do jogo fica em loopback. O mobile também fica em loopback, até que `LOA_MOBILE_LAN=1` ou o atalho Mobile LAN peça a exposição.

Para o celular conectar:

- Computador e celular na mesma rede.
- Sem isolamento de clientes no roteador ou na rede da escola. Esse isolamento é comum e impede um aparelho de falar com o outro.
- Porta 3001 alcançável. Se estiver ocupada, encerre a instância anterior ou escolha outra porta com `LOA_MOBILE_PORT`.
- Use o endereço que o próprio jogo mostrar. Não publique esse endereço.

O assistente Linux só imprime uma sugestão. Ele não altera o firewall:

```bash
legends-of-the-arena-firewall
```

No portátil, o script equivalente é `Configure Mobile LAN Firewall.sh`.

Antes de qualquer regra, identifique a interface e a sub-rede. Em Linux, `ip -4 addr` mostra o nome da interface (por exemplo a do Wi-Fi) e o endereço com a máscara. Não use um IP copiado de outra máquina.

Exemplo de UFW, com valores que você mesmo substitui, limitado à porta 3001 e à sub-rede local:

```bash
sudo ufw allow in on <interface> from <sub-rede/cidr> to any port 3001 proto tcp comment loa-dist-firewall-02eb
```

A porta 3000 do runtime de produção não deve ser aberta: o jogo permanece em loopback.

No Windows, se o celular não alcançar o computador, autorize só a porta 3001 no perfil de rede privada. Não faça isso na rede pública.

```powershell
New-NetFirewallRule `
  -DisplayName "Legends of the Arena Mobile" `
  -Direction Inbound `
  -Protocol TCP `
  -LocalPort 3001 `
  -RemoteAddress LocalSubnet `
  -Profile Private `
  -Action Allow
```

Somente a criação dessa regra de firewall exige privilégio de administrador. Não execute o jogo como administrador.

Não desative o firewall, não publique a porta mobile na internet e não abra todas as portas.

## Solução de problemas

| Problema | Causa provável | O que fazer |
| --- | --- | --- |
| `node` não encontrado | Node.js ausente ou terminal aberto antes da instalação | Instale o Node.js 22 LTS e abra um terminal novo. |
| `npm` não encontrado | Instalação incompleta, ou PATH sem a pasta do npm | Reinstale o Node.js oficial, que inclui o npm, e abra outro terminal. |
| Versão incompatível do Node.js | Linha antiga, ou 22 abaixo de 22.12.0 | Instale Node.js 22.12.0 ou mais novo na linha 22. |
| Dependências ausentes | `npm ci` não foi executado, ou falhou | Na raiz do código, rode `npm ci` com internet. |
| Porta 3000 ocupada | Outra instância do jogo ou outro programa | Encerre a instância com Ctrl+C ou `legends-of-the-arena-stop`. Não encerre todos os processos Node.js da máquina. |
| Porta 3001 ocupada | Servidor mobile anterior ainda no ar | O mesmo procedimento da porta 3000. |
| O navegador não abre | `npm run play` e `npm run dev` não abrem o navegador | Abra `http://localhost:3000/` manualmente. No runtime de produção, confira se `LOA_OPEN_BROWSER` não está em 0. |
| O celular não conecta | Redes diferentes, isolamento, firewall ou servidor mobile desligado | Use `npm run play` ou o atalho Mobile LAN. Confira a mesma rede e a porta 3001. |
| QR Code expirado | O código dura 120 segundos | Gere outro em Configurações, aba Celular. |
| Gamepad não reconhecido | Navegador sem input ainda, driver ou perfil | Pressione um botão, pause a luta e veja se o aparelho apareceu. A compatibilidade não é garantida para todo controle. |
| Já existe uma instância | O runtime de produção encontrou o lock de outro processo vivo | Use o comando de parada ou Ctrl+C na instância antiga. Não apague locks à mão enquanto o processo existir. |
| Rede da escola | Isolamento entre alunos ou filtro | O celular e o computador precisam se enxergar. Se a rede impedir, use teclado ou gamepad. |

## Arquitetura

```text
Legends-of-Arena2/
├── src/          interface React, motor de combate, arenas e input
├── public/       sprites, retratos, arenas e logo
├── server/       servidor mobile e página do controle
├── runtime/      servidor HTTP de produção e launcher
├── packaging/    empacotamento Linux
├── scripts/      play, build de produção e geração dos pacotes
├── docs/         imagens desta documentação
├── package.json
└── README.md
```

A interface React conduz menus, seleção e a HUD. O motor de combate, em `src/game`, avança o round, a vida, a energia e os golpes. O Canvas 2D desenha arena e lutadores. O input junta teclado, Gamepad API e o celular. O servidor mobile autentica o pareamento e retransmite os botões. O runtime de produção serve o site compilado sem o Vite. O empacotamento Linux monta o `.deb` e o tar.gz com um Node.js próprio. `docs/images` guarda o banner, as galerias e as capturas usadas nesta página.

```mermaid
flowchart LR
  subgraph navegador [Navegador]
    UI[Interface React]
    Canvas[Canvas 2D]
    Input[Teclado e gamepad]
  end
  Motor[Motor de combate]
  Mobile[Servidor mobile]
  Celular[Página do celular]
  UI --> Canvas
  UI --> Motor
  Input --> Motor
  Celular --> Mobile
  Mobile --> Input
```

Não há serviços externos, banco ou fila. Tudo que a partida precisa está neste repositório e no navegador.

## Testes automatizados

A última validação registrada aprovou 432 testes. O número não é cobertura de código.

| Suíte | Testes aprovados |
| --- | ---: |
| Jogo e sistema de input | 340 |
| Servidor mobile | 72 |
| Runtime de produção | 10 |
| Empacotamento Linux | 10 |
| Total | 432 |

Comandos atuais do `package.json` e o comando de testes do jogo usado na validação em Linux:

```bash
npm run lint
npm run lint:mobile
find src -type f -name '*.test.ts' -print0 \
  | xargs -0 -r node --import tsx --test
npm run test:mobile
npm run test:production
npm run test:linux-packaging
npm run build
```

O `find` acima é o comando homologado nessa validação. Um glob direto não foi o comando registrado. Se alguém quiser experimentá-lo, trate como alternativa não homologada, no Bash e no PowerShell:

```bash
node --import tsx --test 'src/**/*.test.ts'
```

```powershell
node --import tsx --test "src/**/*.test.ts"
```

## Limitações conhecidas

- Não há instalador Windows. No Windows o caminho é o código-fonte, e essa execução ainda não teve homologação nativa.
- Gamepads dependem do sistema, do navegador, do driver e do aparelho.
- O celular é um controle de rede local. Não é um modo online.
- Uma hospedagem só de arquivos estáticos não inclui o servidor mobile.
- Os pacotes Linux foram exercitados no ambiente de teste do projeto. Isso não garante todas as distribuições.
- Antes de uma publicação definitiva, ainda há pendências de atualização do runtime embutido e de robustez no controle de instâncias.

## Autoria e licença

Legends of the Arena é um trabalho acadêmico dos estudantes nomeados no início desta página.

Não há arquivo `LICENSE` na raiz. Este README não atribui MIT, GPL, Apache nem qualquer outra licença. O repositório ser público não significa, por si, que o código ou a arte possam ser redistribuídos. Nenhuma permissão extra sobre os assets foi registrada aqui.
