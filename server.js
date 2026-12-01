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
    scores: [] // Matriz: [ronda][jugador] = { bid, won, points }
};

io.on('connection', (socket) => {
    // Enviar el estado actual a cualquier persona que se conecte en cualquier momento
    socket.emit('stateUpdate', getPublicState());

    // Iniciar una nueva partida (crea el PIN de administrador)
    socket.on('startGame', ({ pin, players, rounds }) => {
        gameState = {
            started: true,
            adminPin: pin,
            players: players,
            rounds: rounds,
            currentRoundIndex: 0,
            scores: Array(rounds.length).fill(null).map(() => 
                Array(players.length).fill(null).map(() => ({ bid: null, won: null, points: 0 }))
            )
        };
        io.emit('stateUpdate', getPublicState());
    });

    // Verificar PIN para permitir editar a un dispositivo
    socket.on('verifyPin', (pin, callback) => {
        if (gameState.adminPin === pin) {
            callback({ valid: true });
        } else {
            callback({ valid: false });
        }
    });

    // Actualizar apuestas o bazas ganadas de una ronda
    socket.on('updateRoundData', ({ pin, roundIndex, playerIndex, field, value, extraInfo }) => {
        if (pin !== gameState.adminPin) return;

        if (extraInfo !== undefined) {
            gameState.rounds[roundIndex].extra = extraInfo;
        } else {
            const entry = gameState.scores[roundIndex][playerIndex];
            entry[field] = value === '' ? null : parseInt(value, 10);

            // Cálculo estándar de puntos de Pocha:
            // Acierto: 10 + (5 * bazas) | Fallo: -5 * diferencia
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

    // Cambiar de ronda activa
    socket.on('changeRound', ({ pin, roundIndex }) => {
        if (pin !== gameState.adminPin) return;
        gameState.currentRoundIndex = roundIndex;
        io.emit('stateUpdate', getPublicState());
    });

    // Reiniciar partida completa
    socket.on('resetGame', (pin) => {
        if (pin !== gameState.adminPin) return;
        gameState = {
            started: false,
            adminPin: null,
            players: [],
            rounds: [],
            currentRoundIndex: 0,
            scores: []
        };
        io.emit('stateUpdate', getPublicState());
    });
});

// Oculta el PIN real al enviarlo a los espectadores
function getPublicState() {
    const { adminPin, ...publicData } = gameState;
    return publicData;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Servidor de Pocha corriendo en el puerto ${PORT}`);
});
Usa el código con precaución.

3. Archivo public/index.html

La interfaz web adaptada a móviles (funciona perfecto en Android y iPhone).
html
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Marcador de Pocha en Directo</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
    <header>
        <h1>🃏 Pocha en Directo</h1>
        <div id="roleBadge" class="badge spectator">Modo Espectador</div>
    </header>

    <!-- PANTALLA DE CONFIGURACIÓN INICIAL -->
    <section id="setupScreen" class="card">
        <h2>Nueva Partida</h2>
        <p class="subtitle">Si ya hay una partida en curso, espera a que cargue o recarga la página.</p>
        
        <label>Número de jugadores (4 a 8):</label>
        <select id="numPlayersSelect">
            <option value="4">4 Jugadores (40 cartas - Máx. 10)</option>
            <option value="5" selected>5 Jugadores (40 cartas - Máx. 8)</option>
            <option value="6">6 Jugadores (36 cartas, sin los 4 - Máx. 6)</option>
            <option value="7">7 Jugadores (35 cartas, sin un 4 - Máx. 5)</option>
            <option value="8">8 Jugadores (40 cartas - Máx. 5)</option>
        </select>

        <div id="playerInputs"></div>

        <label>PIN de Administrador (para que solo tú cargues datos):</label>
        <input type="password" id="setupPin" placeholder="Ej: 1234" maxlength="6">

        <button id="startBtn" class="btn primary">Empezar Partida</button>
    </section>

    <!-- PANTALLA DE PARTIDA EN CURSO -->
    <section id="gameScreen" class="hidden">
        <!-- Barra de control de Admin -->
        <div class="admin-bar card">
            <div id="unlockContainer">
                <input type="password" id="loginPin" placeholder="PIN Admin">
                <button id="unlockBtn" class="btn secondary">Desbloquear Edición</button>
            </div>
            <div id="adminControls" class="hidden">
                <span>✏️ Editando partida</span>
                <button id="resetBtn" class="btn danger">Nueva Partida</button>
            </div>
        </div>

        <!-- Marcador Total -->
        <div class="card">
            <h3>Clasificación Actual</h3>
            <div id="scoreboardTotals" class="totals-grid"></div>
        </div>

        <!-- Ronda Activa (Para introducir datos fácilmente) -->
        <div id="activeRoundCard" class="card highlight-card">
            <div class="round-header">
                <button id="prevRoundBtn" class="btn small">◀</button>
                <div class="round-title">
                    <h3 id="currentRoundTitle">Ronda 1</h3>
                    <span id="currentRoundRules" class="rule-tag"></span>
                </div>
                <button id="nextRoundBtn" class="btn small">▶</button>
            </div>

            <div id="pinteSelectorContainer" class="hidden pinte-box">
                <label>Palo elegido por el mano:</label>
                <select id="pinteSelect">
                    <option value="">-- Seleccionar palo --</option>
                    <option value="🪙 Oros">🪙 Oros</option>
                    <option value="🏆 Copas">🏆 Copas</option>
                    <option value="⚔️ Espadas">⚔️ Espadas</option>
                    <option value="🪵 Bastos">🪵 Bastos</option>
                </select>
            </div>

            <div id="validationWarning" class="warning hidden"></div>
            <div id="roundInputsList"></div>
        </div>

        <!-- Tabla Histórica Completa -->
        <div class="card table-container">
            <h3>Hoja de Puntuación Completa</h3>
            <table id="historyTable">
                <thead id="historyHead"></thead>
                <tbody id="historyBody"></tbody>
            </table>
        </div>
    </section>

    <script src="/socket.io/socket.io.js"></script>
    <script src="app.js"></script>
</body>
</html>