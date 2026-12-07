const socket = io();

let state = null;
let myPin = localStorage.getItem('pochaAdminPin') || null;
let isAdmin = false;

const setupScreen = document.getElementById('setupScreen');
const gameScreen = document.getElementById('gameScreen');
const numPlayersSelect = document.getElementById('numPlayersSelect');
const playerInputsDiv = document.getElementById('playerInputs');
const roleBadge = document.getElementById('roleBadge');

function renderPlayerNameInputs() {
    const count = parseInt(numPlayersSelect.value, 10);
    playerInputsDiv.innerHTML = '';
    for (let i = 0; i < count; i++) {
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = `Jugador ${i + 1} (en orden de mesa)`;
        input.id = `player_${i}`;
        playerInputsDiv.appendChild(input);
    }
}
numPlayersSelect.addEventListener('change', renderPlayerNameInputs);
renderPlayerNameInputs();

const maxRoundsCountSelect = document.getElementById('maxRoundsCount');
const maxRoundsTrumpsContainer = document.getElementById('maxRoundsTrumpsContainer');

function renderTrumpSelectors() {
    const count = parseInt(maxRoundsCountSelect.value, 10);
    const defaultTypes = ['normal', 'elige', 'sin_pinte'];
    maxRoundsTrumpsContainer.innerHTML = '';

    for (let i = 0; i < count; i++) {
        const div = document.createElement('div');
        div.innerHTML = `
            <label style="font-size: 0.9rem; color: #cbd5e1;">Pinte de la Vuelta ${i + 1}:</label>
            <select class="max-round-trump-select">
                <option value="normal" ${defaultTypes[i] === 'normal' ? 'selected' : ''}>Pinta normal</option>
                <option value="elige" ${defaultTypes[i] === 'elige' ? 'selected' : ''}>Pinta el mano</option>
                <option value="sin_pinte" ${defaultTypes[i] === 'sin_pinte' ? 'selected' : ''}>No hay pinte</option>
            </select>
        `;
        maxRoundsTrumpsContainer.appendChild(div);
    }
}

maxRoundsCountSelect.addEventListener('change', renderTrumpSelectors);
renderTrumpSelectors();

function generatePochaRounds(numPlayers, allManoOneCard, selectedTrumps) {
    let maxCards = 0;
    if (numPlayers === 4) maxCards = 10;
    else if (numPlayers === 5) maxCards = 8;
    else if (numPlayers === 6) maxCards = 6;
    else if (numPlayers === 7) maxCards = 5;
    else if (numPlayers === 8) maxCards = 5;

    const rounds = [];
    let dealerIndex = Math.floor(Math.random() * numPlayers);

    const addRound = (cards, type, label) => {
        rounds.push({
            cards,
            type,
            label,
            manoIndex: dealerIndex % numPlayers,
            extra: ''
        });
        dealerIndex++;
    };

    const oneCardCount = allManoOneCard ? numPlayers : 1;
    for (let i = 0; i < oneCardCount; i++) {
        addRound(1, 'normal', '1 Carta (Subida) - Pinta normal');
    }

    for (let c = 2; c < maxCards; c++) {
        addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    }

    const totalVueltas = selectedTrumps.length;
    const typeNames = {
        normal: 'Pinta normal',
        elige: 'Elige el mano',
        sin_pinte: 'SIN PINTE'
    };

    selectedTrumps.forEach((trumpType, idx) => {
        for (let i = 0; i < numPlayers; i++) {
            addRound(
                maxCards,
                trumpType,
                `${maxCards} Cartas (Vuelta ${idx + 1}/${totalVueltas}) - ${typeNames[trumpType]}`
            );
        }
    });

    for (let c = maxCards - 1; c >= 2; c--) {
        addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    }

    for (let i = 0; i < oneCardCount; i++) {
        addRound(1, 'normal', '1 Carta (Bajada) - Pinta normal');
    }

    return rounds;
}

document.getElementById('startBtn').addEventListener('click', () => {
    const count = parseInt(numPlayersSelect.value, 10);
    const pin = document.getElementById('setupPin').value.trim();
    if (!pin) return alert('Por favor, escribe un PIN de administrador.');

    const players = [];
    for (let i = 0; i < count; i++) {
        const val = document.getElementById(`player_${i}`).value.trim();
        players.push(val || `Jugador ${i + 1}`);
    }

    const allManoOneCard = document.getElementById('allManoOneCard').checked;
    // NUEVO: Leemos si marcó la casilla de Oros dobles
    const doubleOros = document.getElementById('doubleOrosCheck').checked;
    const trumpSelects = document.querySelectorAll('.max-round-trump-select');
    const selectedTrumps = Array.from(trumpSelects).map(s => s.value);

    const rounds = generatePochaRounds(count, allManoOneCard, selectedTrumps);
    myPin = pin;
    localStorage.setItem('pochaAdminPin', pin);

    // Enviamos también doubleOros al servidor
    socket.emit('startGame', { pin, players, rounds, doubleOros });
});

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

document.getElementById('resetBtn').addEventListener('click', () => {
    if (confirm('¿Seguro que quieres borrar la partida actual y empezar una nueva?')) {
        socket.emit('resetGame', myPin);
    }
});

document.getElementById('prevRoundBtn').addEventListener('click', () => {
    if (state.currentRoundIndex > 0) {
        socket.emit('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex - 1 });
    }
});

function goToNextRound() {
    if (state.currentRoundIndex < state.rounds.length - 1) {
        socket.emit('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex + 1 });
    }
}

document.getElementById('nextRoundBtn').addEventListener('click', goToNextRound);
// NUEVO: El botón verde grande de abajo hace lo mismo
document.getElementById('advanceRoundOkBtn').addEventListener('click', goToNextRound);

document.getElementById('pinteSelect').addEventListener('change', (e) => {
    socket.emit('updateRoundData', {
        pin: myPin,
        roundIndex: state.currentRoundIndex,
        extraInfo: e.target.value
    });
});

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

function getTurnOrder(manoIndex, totalPlayers) {
    const order = [];
    for (let i = 0; i < totalPlayers; i++) {
        order.push((manoIndex + i) % totalPlayers);
    }
    return order;
}

function renderGame() {
    updateBadge();
    const rIdx = state.currentRoundIndex;
    const round = state.rounds[rIdx];
    const turnOrder = getTurnOrder(round.manoIndex, state.players.length);

    const ranking = state.players.map((name, pIdx) => {
        const total = state.scores.reduce((acc, rScores) => acc + (rScores[pIdx]?.points || 0), 0);
        return { name, total };
    }).sort((a, b) => b.total - a.total);

    const totalsDiv = document.getElementById('scoreboardTotals');
    totalsDiv.innerHTML = ranking.map((item, pos) => `
        <div class="player-score-box">
            <div class="rank">${pos + 1}º</div>
            <div class="name">${item.name}</div>
            <div class="pts">${item.total}</div>
        </div>
    `).join('');
