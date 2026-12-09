# MOBA online (3v3)

Servidor autoritativo em Node.js + o cliente do jogo (Babylon.js). O servidor serve a página e conversa com os
jogadores por WebSocket **na mesma porta**, então basta hospedar uma coisa só.

## Rodar no seu computador
```bash
npm install
npm start            # http://localhost:8080
npm test             # teste de ponta a ponta com 2 jogadores simulados
```
Abra `http://localhost:8080` em duas abas: **Multiplayer → Criar sala** numa e **Entrar** (com o código) na outra.

## Colocar online para os amigos
Qualquer hospedagem que rode Node com WebSocket serve. O servidor usa a variável `PORT`.

- **Fly.io** (recomendado, já tem `fly.toml` e `Dockerfile`): `fly launch --no-deploy`, depois `fly deploy`.
- **Render / Railway**: crie um *Web Service* a partir do repositório. Build: `npm install`. Start: `npm start`.
- Use sempre **https**: o cliente se conecta sozinho por `wss://` ao mesmo endereço.
- As salas ficam **na memória** de uma única instância. Não escale para mais de uma máquina por enquanto, e evite
  planos gratuitos que "dormem" (a sala some quando o servidor reinicia).

Os amigos só precisam abrir o endereço, clicar em **Multiplayer**, digitar o nome e o código da sala.
Por padrão eles entram no **mesmo time** do host (jogam juntos contra os bots); quem quiser jogar contra eles troca
de time no lobby.

**Render:** no plano gratuito o serviço "dorme" depois de uns minutos sem acesso e a primeira visita demora para
acordar. Quando ele reinicia, as salas somem. O servidor envia um *ping* a cada 25 s para a conexão não ser derrubada.

## Como funciona
```
 navegador ── comandos (mover, escolher campeão) ──▶ servidor  (decide tudo)
 navegador ◀── estado do jogo, 20 vezes por segundo ── servidor
```
- `server/index.js`: salas, lobby, seleção de campeões (ordem 1-1-2-2, 30 s por escolha, auto-pick ao esgotar o tempo,
  bots nas vagas vazias) e o laço da partida a 20 Hz. Valida e limita as mensagens de cada jogador.
- `server/sim.js`: a simulação da partida. **Aqui entra tudo que muda o jogo.**
- `client/index.html`: o jogo. No modo online ele não simula nada: mostra o que o servidor manda, interpolando
  as posições com ~110 ms de atraso para o movimento ficar suave, e envia os cliques.
- Quem joga de vermelho vê o mapa girado 180°, para a própria base ficar sempre à esquerda.
- Dentro da partida online aparece um painel no canto superior esquerdo com a **versão do servidor**, a sala, os humanos,
  a latência e a **composição dos dois times** (campeão e jogador). Os dois jogadores devem ver exatamente o mesmo texto
  (o time do outro lado aparece como "Inimigos"). Os retratos do topo vêm com o nome de cada jogador, na mesma ordem.
- A névoa de guerra fica **desligada no modo online** até a etapa 4, quando o servidor passa a enviar só o que cada
  jogador enxerga.

### Mensagens (JSON)
| cliente → servidor | efeito |
|---|---|
| `hello {name}` | identifica o jogador |
| `create` / `join {code}` / `leave` | sala |
| `team {team}` / `start` | escolhe o time / host inicia |
| `sel {id}` / `lock {id}` | marca / confirma o campeão |
| `move {x,z}` | anda até o ponto |

O servidor responde com `welcome`, `room`, `draft`, `match` e `snap` (posições).

## Estado atual e próximas etapas
- [x] **Etapa 1:** lobby, seleção de campeões e movimento sincronizados; testes automáticos.
- [ ] **Etapa 2:** ataques básicos teleguiados, minions, torres, base, vida e fim de partida no servidor.
- [ ] **Etapa 3:** habilidades dos 3 campeões, níveis, XP, recarga, status (paralisia, lentidão, raiz, escudos).
- [ ] **Etapa 4:** névoa e arbustos no servidor (só enviar inimigos visíveis), bots nas vagas vazias, recall,
      reconexão e polimento.

Enquanto as etapas 2 a 4 não chegam, no modo online só dá para andar: ataques e habilidades ainda são do modo offline.
