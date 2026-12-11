const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const SAVE_FILE = path.join(__dirname, 'partida.json');

let gameState = {
    started: false,
    finished: false,
    adminPin: null,
    doubleOros: false,
    players: new Array(),
    rounds: new Array(),
    currentRoundIndex: 0,
    maxReachedRound: 0,
    scores: new Array()
};

// Cargar partida guardada si Render se despertó de un reposo
try {
    if (fs.existsSync(SAVE_FILE)) {
        const raw = fs.readFileSync(SAVE_FILE, 'utf8');
        const loaded = JSON.parse(raw);
        if (loaded && loaded.started) {
            gameState = loaded;
            console.log('Partida recuperada correctamente desde partida.json');
        }
    }
} catch (err) {
    console.error('Error al cargar partida guardada:', err);
}

function saveState() {
    try {
        fs.writeFileSync(SAVE_FILE, JSON.stringify(gameState, null, 2));
    } catch (err) {
        console.error('Error al guardar partida:', err);
    }
}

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

function rondaEstaOk(roundIndex) {
    const round = gameState.rounds[roundIndex];
    const roundScores = gameState.scores[roundIndex];

    if (round.type === 'elige' && !round.extra) return false;

    const allBid = roundScores.every(s => s.bid !== null);
    const allWon = roundScores.every(s => s.won !== null);
    if (!allBid || !allWon) return false;

    const totalBids = roundScores.reduce((acc, s) => acc + s.bid, 0);
    if (totalBids === round.cards) return false;

    const totalWon = roundScores.reduce((acc, s) => acc + s.won, 0);
    if (totalWon !== round.cards) return false;

    return true;
}

io.on('connection', (socket) => {
    socket.emit('stateUpdate', getPublicState());

    socket.on('startGame', ({ pin, players, rounds, doubleOros }) => {
        gameState = {
            started: true,
            finished: false,
            adminPin: pin,
            doubleOros: Boolean(doubleOros),
            players: players,
            rounds: rounds,
            currentRoundIndex: 0,
            scores: Array(rounds.length).fill(null).map(() => 
                Array(players.length).fill(null).map(() => ({ bid: null, won: null, points: 0 }))
            )
        };
        saveState();
        io.emit('stateUpdate', getPublicState());
    });

    socket.on('verifyPin', (pin, callback) => {
        callback({ valid: gameState.adminPin === pin });
    });

    socket.on('updatePlayers', ({ pin, players }) => {
        if (pin !== gameState.adminPin) return;
        if (Array.isArray(players) && players.length === gameState.players.length) {
            gameState.players = players.map((p, i) => p.trim() || `Jugador ${i + 1}`);
            saveState();
            io.emit('stateUpdate', getPublicState());
        }
    });

    socket.on('updateRoundData', ({ pin, roundIndex, playerIndex, field, value, extraInfo, isOros }) => {
        if (pin !== gameState.adminPin) return;

        if (isOros !== undefined) {
            gameState.rounds[roundIndex].isOros = Boolean(isOros);
            calcularPuntosRonda(roundIndex);
        } else if (extraInfo !== undefined) {
            gameState.rounds[roundIndex].extra = extraInfo;
            if (gameState.rounds[roundIndex].type === 'elige') {
                gameState.rounds[roundIndex].isOros = (extraInfo === '🪙 Oros');
            }
            calcularPuntosRonda(roundIndex);
        } else {
            const entry = gameState.scores[roundIndex][playerIndex];
            entry[field] = value === '' ? null : parseInt(value, 10);
            calcularPuntosRonda(roundIndex);
        }

        saveState();
        io.emit('stateUpdate', getPublicState());
    });

        socket.on('changeRound', ({ pin, roundIndex, confirmed }) => {
        if (pin !== gameState.adminPin) return;

        // Si quiere avanzar hacia delante
        if (roundIndex > gameState.currentRoundIndex) {
            // 1. La ronda actual tiene que ser matemáticamente válida
            if (!rondaEstaOk(gameState.currentRoundIndex)) {
                return;
            }
            // 2. Si es una ronda nueva que nunca se había abierto, EXIGIMOS que venga del botón verde (confirmed: true)
            const maxReach = gameState.maxReachedRound || 0;
            if (roundIndex > maxReach && !confirmed) {
                return;
            }
            if (roundIndex > maxReach) {
                gameState.maxReachedRound = roundIndex;
            }
        }

        gameState.finished = false;
        gameState.currentRoundIndex = roundIndex;
        saveState();
        io.emit('stateUpdate', getPublicState());
    });


    socket.on('finishGame', ({ pin, finished }) => {
        if (pin !== gameState.adminPin) return;
        if (finished && !rondaEstaOk(gameState.currentRoundIndex)) return;
        gameState.finished = Boolean(finished);
        saveState();
        io.emit('stateUpdate', getPublicState());
    });

    socket.on('resetGame', (pin) => {
        if (pin !== gameState.adminPin) return;
        gameState = {
            started: false,
            finished: false,
            adminPin: null,
            doubleOros: false,
            players: new Array(),
            rounds: new Array(),
            currentRoundIndex: 0,
            scores: new Array()
        };
        saveState();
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
