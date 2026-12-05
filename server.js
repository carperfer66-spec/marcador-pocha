const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Estado global de la partida en curso
let gameState = {
    started: false,
    adminPin: null,
    players: [],
    rounds: [],
    currentRoundIndex: 0,
    firstDealerIndex: 0,
    scores: []
};

io.on('connection', (socket) => {
    socket.emit('stateUpdate', getPublicState());

    socket.on('startGame', ({ pin, players, rounds }) => {
        // Elegimos un jugador al azar para empezar
        const randomStart = Math.floor(Math.random() * players.length);

        gameState = {
            started: true,
            adminPin: pin,
            players: players,
            rounds: rounds,
            currentRoundIndex: 0,
            firstDealerIndex: randomStart,
            scores: Array(rounds.length).fill(null).map(() => 
                Array(players.length).fill(null).map(() => ({ bid: null, won: null, points: 0 }))
            )
        };
        io.emit('stateUpdate', getPublicState());
    });

    socket.on('verifyPin', (pin, callback) => {
        if (gameState.adminPin === pin) {
            callback({ valid: true });
        } else {
            callback({ valid: false });
        }
    });

    socket.on('updateRoundData', ({ pin, roundIndex, playerIndex, field, value, extraInfo }) => {
        if (pin !== gameState.adminPin) return;

        if (extraInfo !== undefined) {
            gameState.rounds[roundIndex].extra = extraInfo;
        } else {
            const entry = gameState.scores[roundIndex][playerIndex];
            entry[field] = value === '' ? null : parseInt(value, 10);

            if (entry.bid !== null && entry.won !== null) {
                if (entry.bid === entry.won) {
                    entry.points = 10 + (5 * entry.won);
                } else {
                    entry.points = -5 * Math.abs(entry.bid - entry.won);
                }
            } else {
                entry.points = 0;
            }
        }

        io.emit('stateUpdate', getPublicState());
    });

    socket.on('changeRound', ({ pin, roundIndex }) => {
        if (pin !== gameState.adminPin) return;
        gameState.currentRoundIndex = roundIndex;
        io.emit('stateUpdate', getPublicState());
    });

    socket.on('resetGame', (pin) => {
        if (pin !== gameState.adminPin) return;
        gameState = {
            started: false,
            adminPin: null,
            players: [],
            rounds: [],
            currentRoundIndex: 0,
            firstDealerIndex: 0,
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
