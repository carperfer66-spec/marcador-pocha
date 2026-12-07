const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let gameState = {
    started: false,
    adminPin: null,
    doubleOros: false,
    players: [],
    rounds: [],
    currentRoundIndex: 0,
    scores: []
};

// Calcula los puntos de una ronda y multiplica x2 si pinta Oros
function calcularPuntosRonda(roundIndex) {
    const round = gameState.rounds[roundIndex];
    const esOros = Boolean(round.isOros) || round.extra === '🪙 Oros';
    const esDoble = gameState.doubleOros && esOros;
    const multiplicador = esDoble ? 2 : 1;

    gameState.scores[roundIndex].forEach(entry => {
        if (entry.bid !== null && entry.won !== null) {
            let base = 0;
            if (entry.bid === entry.won) {
                base = 10 + (5 * entry.won);
            } else {
                base = -5 * Math.abs(entry.bid - entry.won);
            }
            entry.points = base * multiplicador;
        } else {
            entry.points = 0;
        }
    });
}

// Revisa que todo esté OK para poder avanzar de ronda
function rondaEstaOk(roundIndex) {
    const round = gameState.rounds[roundIndex];
    const roundScores = gameState.scores[roundIndex];

    // 1. Solo obligamos a elegir palo si es ronda de "Elige el mano"
    if (round.type === 'elige' && !round.extra) return false;

    // 2. Todos deben tener rellenas las bazas pedidas y ganadas
    const allBid = roundScores.every(s => s.bid !== null);
    const allWon = roundScores.every(s => s.won !== null);
    if (!allBid || !allWon) return false;

    // 3. Las pedidas NO pueden cuadrar con el número de cartas
    const totalBids = roundScores.reduce((acc, s) => acc + s.bid, 0);
    if (totalBids === round.cards) return false;

    // 4. Las ganadas SÍ deben sumar exactamente el número de cartas
    const totalWon = roundScores.reduce((acc, s) => acc + s.won, 0);
    if (totalWon !== round.cards) return false;

    return true;
}

io.on('connection', (socket) => {
    socket.emit('stateUpdate', getPublicState());

    socket.on('startGame', ({ pin, players, rounds, doubleOros }) => {
        gameState = {
            started: true,
            adminPin: pin,
            doubleOros: Boolean(doubleOros),
            players: players,
            rounds: rounds,
            currentRoundIndex: 0,
            scores: Array(rounds.length).fill(null).map(() => 
                Array(players.length).fill(null).map(() => ({ bid: null, won: null, points: 0 }))
            )
        };
        io.emit('stateUpdate', getPublicState());
    });

    socket.on('verifyPin', (pin, callback) => {
        callback({ valid: gameState.adminPin === pin });
    });

    socket.on('updateRoundData', ({ pin, roundIndex, playerIndex, field, value, extraInfo, isOros }) => {
        if (pin !== gameState.adminPin) return;

        if (isOros !== undefined) {
            gameState.rounds[roundIndex].isOros = Boolean(isOros);
            calcularPuntosRonda(roundIndex);
        } else if (extraInfo !== undefined) {
            gameState.rounds[roundIndex].extra = extraInfo;
            // Si elige Oros en el desplegable, marcamos también isOros automáticamente
            if (gameState.rounds[roundIndex].type === 'elige') {
                gameState.rounds[roundIndex].isOros = (extraInfo === '🪙 Oros');
            }
            calcularPuntosRonda(roundIndex);
        } else {
            const entry = gameState.scores[roundIndex][playerIndex];
            entry[field] = value === '' ? null : parseInt(value, 10);
            calcularPuntosRonda(roundIndex);
        }

        io.emit('stateUpdate', getPublicState());
    });

    socket.on('changeRound', ({ pin, roundIndex }) => {
        if (pin !== gameState.adminPin) return;

        if (roundIndex > gameState.currentRoundIndex) {
            if (!rondaEstaOk(gameState.currentRoundIndex)) {
                return;
            }
        }

        gameState.currentRoundIndex = roundIndex;
        io.emit('stateUpdate', getPublicState());
    });

    socket.on('resetGame', (pin) => {
        if (pin !== gameState.adminPin) return;
        gameState = {
            started: false,
            adminPin: null,
            doubleOros: false,
            players: [],
            rounds: [],
            currentRoundIndex: 0,
            scores: []
        };
        io.emit('stateUpdate', getPublicState());
    });
});

function getPublicState() {
    const { adminPin, ...publicData } = gameState;
    return publicData;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Servidor de Pocha corriendo en el puerto ${PORT}`);
});
