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

// Hace las cuentas y multiplica por 2 si pinta Oros
function calcularPuntosRonda(roundIndex) {
    const round = gameState.rounds[roundIndex];
    const esDoble = gameState.doubleOros && round.suit === 'oros';
    const multiplicador = esDoble ? 2 : 1;

    gameState.scores[roundIndex].forEach(entry => {
        if (entry.bid !== null && entry.won !== null) {
            let puntosBase = 0;
            if (entry.bid === entry.won) {
                puntosBase = 10 + (5 * entry.won);
            } else {
                puntosBase = -5 * Math.abs(entry.bid - entry.won);
            }
            entry.points = puntosBase * multiplicador;
        } else {
            entry.points = 0;
        }
    });
}

// Revisa si está todo bien para dejar pasar a la siguiente ronda
function rondaListaParaAvanzar(roundIndex) {
    const round = gameState.rounds[roundIndex];
    const roundScores = gameState.scores[roundIndex];

    // 1. Si activaste lo de Oros, hay que elegir qué palo pinta
    if (gameState.doubleOros && !round.suit) return false;

    // 2. Todos deben tener rellenas las pedidas y las hechas
    const todoRelleno = roundScores.every(s => s.bid !== null && s.won !== null);
    if (!todoRelleno) return false;

    // 3. Las bazas hechas deben sumar el total de cartas de esa ronda
    if (round.cards !== undefined) {
        const sumaHechas = roundScores.reduce((suma, s) => suma + s.won, 0);
        if (sumaHechas !== round.cards) return false;
    }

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

    socket.on('updateRoundData', ({ pin, roundIndex, playerIndex, field, value, extraInfo, suit }) => {
        if (pin !== gameState.adminPin) return;

        if (suit !== undefined) {
            gameState.rounds[roundIndex].suit = suit;
            calcularPuntosRonda(roundIndex);
        } else if (extraInfo !== undefined) {
            gameState.rounds[roundIndex].extra = extraInfo;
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
            if (!rondaListaParaAvanzar(gameState.currentRoundIndex)) {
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
