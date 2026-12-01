const socket = io();

let state = null;
let myPin = localStorage.getItem('pochaAdminPin') || null;
let isAdmin = false;

// Referencias DOM
const setupScreen = document.getElementById('setupScreen');
const gameScreen = document.getElementById('gameScreen');
const numPlayersSelect = document.getElementById('numPlayersSelect');
const playerInputsDiv = document.getElementById('playerInputs');
const roleBadge = document.getElementById('roleBadge');

// Generar inputs de nombres según número de jugadores
function renderPlayerNameInputs() {
    const count = parseInt(numPlayersSelect.value, 10);
    playerInputsDiv.innerHTML = '';
    for (let i = 0; i < count; i++) {
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = `Nombre Jugador ${i + 1}`;
        input.id = `player_${i}`;
        playerInputsDiv.appendChild(input);
    }
}
numPlayersSelect.addEventListener('change', renderPlayerNameInputs);
renderPlayerNameInputs();

// Generar estructura exacta de rondas de Pocha según reglas
function generatePochaRounds(numPlayers) {
    let maxCards = 0;
    if (numPlayers === 4) maxCards = 10;      // 40 / 4 = 10
    else if (numPlayers === 5) maxCards = 8;  // 40 / 5 = 8
    else if (numPlayers === 6) maxCards = 6;  // 36 / 6 = 6 (sin los 4)
    else if (numPlayers === 7) maxCards = 5;  // 35 / 7 = 5 (sin un 4)
    else if (numPlayers === 8) maxCards = 5;  // 40 / 8 = 5

    const rounds = [];
    let dealerIndex = 0; // El mano va rotando en cada ronda

    const addRound = (cards, type, label) => {
        rounds.push({
            cards,
            type, // 'normal', 'elige', 'sin_pinte'
            label,
            manoIndex: dealerIndex % numPlayers,
            extra: ''
        });
        dealerIndex++;
    };

    // 1. Subida inicial de 1 carta (repetida tantas veces como jugadores)
    for (let i = 0; i < numPlayers; i++) {
        addRound(1, 'normal', '1 Carta (Subida) - Pinta normal');
    }

    // 2. Subida normal hasta maxCards - 1
    for (let c = 2; c < maxCards; c++) {
        addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    }

    // 3. Rondas máximas (todas las cartas repartidas): 3 vueltas completas
    // Vuelta 1: Pinta normal la última carta (todos son mano una vez)
    for (let i = 0; i < numPlayers; i++) {
        addRound(maxCards, 'normal', `${maxCards} Cartas (Vuelta 1/3) - Pinta normal`);
    }
    // Vuelta 2: El pinte lo elige el mano (todos son mano una vez)
    for (let i = 0; i < numPlayers; i++) {
        addRound(maxCards, 'elige', `${maxCards} Cartas (Vuelta 2/3) - Elige el mano`);
    }
    // Vuelta 3: Sin pinte (todos son mano una vez)
    for (let i = 0; i < numPlayers; i++) {
        addRound(maxCards, 'sin_pinte', `${maxCards} Cartas (Vuelta 3/3) - SIN PINTE`);
    }

    // 4. Bajada normal desde maxCards - 1 hasta 2
    for (let c = maxCards - 1; c >= 2; c--) {
        addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    }

    // 5. Bajada final de 1 carta (repetida tantas veces como jugadores)
    for (let i = 0; i < numPlayers; i++) {
        addRound(1, 'normal', '1 Carta (Bajada) - Pinta normal');
    }

    return rounds;
}

// Botón Iniciar Partida
document.getElementById('startBtn').addEventListener('click', () => {
    const count = parseInt(numPlayersSelect.value, 10);
    const pin = document.getElementById('setupPin').value.trim();
    if (!pin) return alert('Por favor, escribe un PIN de administrador.');

    const players = [];
    for (let i = 0; i < count; i++) {
        const val = document.getElementById(`player_${i}`).value.trim();
        players.push(val || `Jugador ${i + 1}`);
    }

    const rounds = generatePochaRounds(count);
    myPin = pin;
    localStorage.setItem('pochaAdminPin', pin);

    socket.emit('startGame', { pin, players, rounds });
});

// Desbloquear edición con PIN
document.getElementById('unlockBtn').addEventListener('click', () => {
    const pinInput = document.getElementById('loginPin').value.trim();
    socket.emit('verifyPin', pinInput, (res) => {
        if (res.valid) {
            myPin = pinInput;
            localStorage.setItem('pochaAdminPin', pinInput);
            isAdmin = true;
            renderGame();
        } else {
            alert('PIN incorrecto. Solo puedes ver la partida.');
        }
    });
});

// Reiniciar partida
document.getElementById('resetBtn').addEventListener('click', () => {
    if (confirm('¿Seguro que quieres borrar la partida actual y empezar una nueva?')) {
        socket.emit('resetGame', myPin);
    }
});

// Navegar entre rondas
document.getElementById('prevRoundBtn').addEventListener('click', () => {
    if (state.currentRoundIndex > 0) {
        socket.emit('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex - 1 });
    }
});
document.getElementById('nextRoundBtn').addEventListener('click', () => {
    if (state.currentRoundIndex < state.rounds.length - 1) {
        socket.emit('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex + 1 });
    }
});

// Selector de palo cuando elige el mano
document.getElementById('pinteSelect').addEventListener('change', (e) => {
    socket.emit('updateRoundData', {
        pin: myPin,
        roundIndex: state.currentRoundIndex,
        extraInfo: e.target.value
    });
});

// Recibir actualización en tiempo real del servidor
socket.on('stateUpdate', (newState) => {
    state = newState;
    if (!state.started) {
        isAdmin = false;
        setupScreen.classList.remove('hidden');
        gameScreen.classList.add('hidden');
        updateBadge();
        return;
    }

    setupScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');

    // Comprobar si tenemos el PIN guardado automáticamente
    if (myPin && !isAdmin) {
        socket.emit('verifyPin', myPin, (res) => {
            isAdmin = res.valid;
            renderGame();
        });
    } else {
        renderGame();
    }
});

function updateBadge() {
    if (isAdmin) {
        roleBadge.textContent = '👑 Administrador';
        roleBadge.className = 'badge admin';
        document.getElementById('unlockContainer').classList.add('hidden');
        document.getElementById('adminControls').classList.remove('hidden');
    } else {
        roleBadge.textContent = '👀 Espectador';
        roleBadge.className = 'badge spectator';
        document.getElementById('unlockContainer').classList.remove('hidden');
        document.getElementById('adminControls').classList.add('hidden');
    }
}

function renderGame() {
    updateBadge();
    const rIdx = state.currentRoundIndex;
    const round = state.rounds[rIdx];

    // 1. Calcular totales
    const totals = state.players.map((_, pIdx) => {
        return state.scores.reduce((acc, rScores) => acc + (rScores[pIdx]?.points || 0), 0);
    });

    const totalsDiv = document.getElementById('scoreboardTotals');
    totalsDiv.innerHTML = state.players.map((name, idx) => `
        <div class="player-score-box">
            <div class="name">${name}</div>
            <div class="pts">${totals[idx]}</div>
        </div>
    `).join('');

    // 2. Renderizar ronda activa
    document.getElementById('currentRoundTitle').textContent = `Ronda ${rIdx + 1} de ${state.rounds.length}`;
    document.getElementById('currentRoundRules').textContent = round.label + (round.extra ? ` (${round.extra})` : '');

    document.getElementById('prevRoundBtn').disabled = !isAdmin || rIdx === 0;
    document.getElementById('nextRoundBtn').disabled = !isAdmin || rIdx === state.rounds.length - 1;

    // Mostrar selector de palo si toca elegir al mano
    const pinteContainer = document.getElementById('pinteSelectorContainer');
    const pinteSelect = document.getElementById('pinteSelect');
    if (round.type === 'elige' && isAdmin) {
        pinteContainer.classList.remove('hidden');
        pinteSelect.value = round.extra || '';
    } else {
        pinteContainer.classList.add('hidden');
    }

    // Comprobar regla de la pocha: la suma de bazas pedidas NO puede igualar al número de cartas
    const roundScores = state.scores[rIdx];
    let totalBids = 0;
    let allBid = true;
    roundScores.forEach(s => {
        if (s.bid === null) allBid = false;
        else totalBids += s.bid;
    });

    const warningDiv = document.getElementById('validationWarning');
    if (allBid && totalBids === round.cards) {
        warningDiv.textContent = `⚠️ ¡Ojo! Se han pedido ${totalBids} bazas para ${round.cards} cartas. El mano no puede cuadrar.`;
        warningDiv.classList.remove('hidden');
    } else {
        warningDiv.classList.add('hidden');
    }

    // Inputs de jugadores en la ronda activa
    const listDiv = document.getElementById('roundInputsList');
    listDiv.innerHTML = `
        <div class="player-row" style="font-weight:bold; font-size:0.8rem; color:#94a3b8;">
            <div>Jugador</div>
            <div style="text-align:center;">Pide</div>
            <div style="text-align:center;">Gana</div>
            <div style="text-align:center;">Pts</div>
        </div>
    `;

    state.players.forEach((player, pIdx) => {
        const entry = roundScores[pIdx];
        const isMano = pIdx === round.manoIndex;
        const row = document.createElement('div');
        row.className = 'player-row';

        row.innerHTML = `
            <div>${player} ${isMano ? '<span class="mano-tag">MANO</span>' : ''}</div>
            <div><input type="number" min="0" max="${round.cards}" value="${entry.bid ?? ''}" ${!isAdmin ? 'disabled' : ''} data-p="${pIdx}" data-f="bid"></div>
            <div><input type="number" min="0" max="${round.cards}" value="${entry.won ?? ''}" ${!isAdmin ? 'disabled' : ''} data-p="${pIdx}" data-f="won"></div>
            <div style="text-align:center; font-weight:bold; color:${entry.points >= 0 ? '#4ade80' : '#f87171'};">
                ${entry.bid !== null && entry.won !== null ? entry.points : '-'}
            </div>
        `;
        listDiv.appendChild(row);
    });

    if (isAdmin) {
        listDiv.querySelectorAll('input').forEach(inp => {
            inp.addEventListener('change', (e) => {
                socket.emit('updateRoundData', {
                    pin: myPin,
                    roundIndex: rIdx,
                    playerIndex: parseInt(e.target.dataset.p, 10),
                    field: e.target.dataset.f,
                    value: e.target.value
                });
            });
        });
    }

    // 3. Renderizar tabla completa
    const head = document.getElementById('historyHead');
    const body = document.getElementById('historyBody');

    head.innerHTML = `<tr><th>Ronda</th>${state.players.map(p => `<th>${p}</th>`).join('')}</tr>`;
    body.innerHTML = state.rounds.map((r, idx) => {
        const rowScores = state.scores[idx];
        return `
            <tr class="${idx === rIdx ? 'active-row' : ''}">
                <td><strong>${r.cards}</strong> <small>(${r.type === 'elige' ? 'Elige' : r.type === 'sin_pinte' ? 'Sin' : 'Norm'})</small></td>
                ${rowScores.map(s => `
                    <td>${s.bid !== null ? `${s.bid}/${s.won ?? '?'} (${s.points})` : '-'}</td>
                `).join('')}
            </tr>
        `;
    }).join('');
}