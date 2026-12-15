const socket = typeof io !== 'undefined' ? io({ reconnectionAttempts: 2, timeout: 3000 }) : null;

let isOfflineMode = !navigator.onLine || !socket;
let state = null;
let myPin = localStorage.getItem('pochaAdminPin') || null;
let isAdmin = false;
let wakeLock = null;

const LOCAL_STORAGE_KEY = 'pochaOfflineState';

function loadOfflineState() {
    try {
        const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
        started: false,
        finished: false,
        adminPin: null,
        doubleOros: false,
        players: [],
        rounds: [],
        currentRoundIndex: 0,
        maxReachedRound: 0,
        scores: []
    };
}

function saveOfflineState() {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
}

function calcularPuntosRondaLocal(roundIndex) {
    const round = state.rounds[roundIndex];
    const esOros = Boolean(round.isOros) || round.extra === '🪙 Oros';
    const esDoble = state.doubleOros && esOros;
    const multiplicador = esDoble ? 2 : 1;

    state.scores[roundIndex].forEach(entry => {
        if (entry.bid !== null && entry.won !== null) {
            let base = (entry.bid === entry.won)
                ? 10 + (5 * entry.won)
                : -5 * Math.abs(entry.bid - entry.won);
            entry.points = base * multiplicador;
        } else {
            entry.points = 0;
        }
    });
}

function rondaEstaOkLocal(roundIndex) {
    const round = state.rounds[roundIndex];
    const roundScores = state.scores[roundIndex];
    if (round.type === 'elige' && !round.extra) return false;
    if (!roundScores.every(s => s.bid !== null) || !roundScores.every(s => s.won !== null)) return false;
    if (roundScores.reduce((acc, s) => acc + s.bid, 0) === round.cards) return false;
    if (roundScores.reduce((acc, s) => acc + s.won, 0) !== round.cards) return false;
    return true;
}

function sendAction(event, payload, callback) {
    if (!isOfflineMode && socket && socket.connected) {
        if (callback) socket.emit(event, payload, callback);
        else socket.emit(event, payload);
        return;
    }

    isOfflineMode = true;
    if (!state) state = loadOfflineState();

    if (event === 'startGame') {
        state = {
            started: true,
            finished: false,
            adminPin: payload.pin,
            doubleOros: Boolean(payload.doubleOros),
            players: payload.players,
            rounds: payload.rounds,
            currentRoundIndex: 0,
            maxReachedRound: 0,
            scores: Array(payload.rounds.length).fill(null).map(() =>
                Array(payload.players.length).fill(null).map(() => ({ bid: null, won: null, points: 0 }))
            )
        };
        isAdmin = true;
    } else if (event === 'verifyPin') {
        if (callback) callback({ valid: !state.adminPin || state.adminPin === payload });
        return;
    } else if (event === 'updatePlayers') {
        state.players = payload.players.map((p, i) => p.trim() || `Jugador ${i + 1}`);
    } else if (event === 'updateRoundData') {
        const { roundIndex, playerIndex, field, value, extraInfo, isOros } = payload;
        if (isOros !== undefined) {
            state.rounds[roundIndex].isOros = Boolean(isOros);
        } else if (extraInfo !== undefined) {
            state.rounds[roundIndex].extra = extraInfo;
            if (state.rounds[roundIndex].type === 'elige') {
                state.rounds[roundIndex].isOros = (extraInfo === '🪙 Oros');
            }
        } else {
            state.scores[roundIndex][playerIndex][field] = value === '' ? null : parseInt(value, 10);
        }
        calcularPuntosRondaLocal(roundIndex);
    } else if (event === 'changeRound') {
        const { roundIndex, confirmed } = payload;
        if (roundIndex > state.currentRoundIndex) {
            if (!rondaEstaOkLocal(state.currentRoundIndex)) return;
            const maxReach = state.maxReachedRound || 0;
            if (roundIndex > maxReach && !confirmed) return;
            if (roundIndex > maxReach) state.maxReachedRound = roundIndex;
        }
        state.finished = false;
        state.currentRoundIndex = roundIndex;
    } else if (event === 'finishGame') {
        if (payload.finished && !rondaEstaOkLocal(state.currentRoundIndex)) return;
        state.finished = Boolean(payload.finished);
    } else if (event === 'resetGame') {
        state = {
            started: false, finished: false, adminPin: null, doubleOros: false,
            players: [], rounds: [], currentRoundIndex: 0, maxReachedRound: 0, scores: []
        };
    }

    saveOfflineState();
    handleStateUpdate(state);
}


const setupScreen = document.getElementById('setupScreen');
const gameScreen = document.getElementById('gameScreen');
const numPlayersSelect = document.getElementById('numPlayersSelect');
const playerInputsDiv = document.getElementById('playerInputs');
const roleBadge = document.getElementById('roleBadge');

async function requestWakeLock() {
    try {
        if ('wakeLock' in navigator && !wakeLock) {
            wakeLock = await navigator.wakeLock.request('screen');
            const ind = document.getElementById('wakeLockIndicator');
            if (ind) ind.textContent = '💡 Pantalla activa';
            wakeLock.addEventListener('release', () => { wakeLock = null; });
        }
    } catch (err) {}
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state && state.started) requestWakeLock();
});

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
    else if (numPlayers === 7 || numPlayers === 8) maxCards = 5;

    const rounds = [];
    let dealerIndex = Math.floor(Math.random() * numPlayers);

    const addRound = (cards, type, label) => {
        rounds.push({ cards, type, label, manoIndex: dealerIndex % numPlayers, extra: '', isOros: false });
        dealerIndex++;
    };

    const oneCardCount = allManoOneCard ? numPlayers : 1;
    for (let i = 0; i < oneCardCount; i++) addRound(1, 'normal', '1 Carta (Subida) - Pinta normal');
    for (let c = 2; c < maxCards; c++) addRound(c, 'normal', `${c} Cartas - Pinta normal`);

    const totalVueltas = selectedTrumps.length;
    const typeNames = { normal: 'Pinta normal', elige: 'Elige el mano', sin_pinte: 'SIN PINTE' };

    selectedTrumps.forEach((trumpType, idx) => {
        for (let i = 0; i < numPlayers; i++) {
            addRound(maxCards, trumpType, `${maxCards} Cartas (Vuelta ${idx + 1}/${totalVueltas}) - ${typeNames[trumpType]}`);
        }
    });

    for (let c = maxCards - 1; c >= 2; c--) addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    for (let i = 0; i < oneCardCount; i++) addRound(1, 'normal', '1 Carta (Bajada) - Pinta normal');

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
    const doubleOros = document.getElementById('doubleOrosCheck').checked;
    const trumpSelects = document.querySelectorAll('.max-round-trump-select');
    const selectedTrumps = Array.from(trumpSelects).map(s => s.value);

    const rounds = generatePochaRounds(count, allManoOneCard, selectedTrumps);
    myPin = pin;
    localStorage.setItem('pochaAdminPin', pin);
    requestWakeLock();

    sendAction('startGame', { pin, players, rounds, doubleOros });
});

document.getElementById('unlockBtn').addEventListener('click', () => {
    const pinInput = document.getElementById('loginPin').value.trim();
    sendAction('verifyPin', pinInput, (res) => {
        if (res.valid) {
            myPin = pinInput;
            localStorage.setItem('pochaAdminPin', pinInput);
            isAdmin = true;
            requestWakeLock();
            renderGame();
        } else {
            alert('PIN incorrecto. Solo puedes ver la partida.');
        }
    });
});

document.getElementById('editNamesBtn').addEventListener('click', () => {
    const container = document.getElementById('editNamesInputs');
    container.innerHTML = state.players.map((name, i) => `
        <input type="text" class="edit-player-name-input" value="${name}" placeholder="Jugador ${i + 1}">
    `).join('');
    document.getElementById('editNamesCard').classList.remove('hidden');
});

document.getElementById('cancelNamesBtn').addEventListener('click', () => {
    document.getElementById('editNamesCard').classList.add('hidden');
});

document.getElementById('saveNamesBtn').addEventListener('click', () => {
    const inputs = document.querySelectorAll('.edit-player-name-input');
    const updated = Array.from(inputs).map(inp => inp.value);
    sendAction('updatePlayers', { pin: myPin, players: updated });
    document.getElementById('editNamesCard').classList.add('hidden');
});

document.getElementById('resetBtn').addEventListener('click', () => {
    if (confirm('¿Seguro que quieres borrar la partida actual y empezar una nueva?')) {
        sendAction('resetGame', myPin);
    }
});

document.getElementById('prevRoundBtn').addEventListener('click', () => {
    if (state.currentRoundIndex > 0) {
        sendAction('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex - 1 });
    }
});

function goToNextRound() {
    if (state.currentRoundIndex < state.rounds.length - 1) {
        sendAction('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex + 1, confirmed: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

document.getElementById('nextRoundBtn').addEventListener('click', () => {
    if (state.currentRoundIndex < state.rounds.length - 1) {
        sendAction('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex + 1, confirmed: false });
    }
});
document.getElementById('advanceRoundOkBtn').addEventListener('click', goToNextRound);

document.getElementById('finishGameBtn').addEventListener('click', () => {
    sendAction('finishGame', { pin: myPin, finished: true });
});

document.getElementById('reopenRoundsBtn').addEventListener('click', () => {
    sendAction('finishGame', { pin: myPin, finished: false });
});

function copyWhatsappSummary() {
    if (!state) return;
    const ranking = state.players.map((name, pIdx) => {
        const total = state.scores.reduce((acc, rScores) => acc + (rScores[pIdx]?.points || 0), 0);
        return { name, total };
    }).sort((a, b) => b.total - a.total);

    const medals = ['🥇', '🥈', '🥉'];
    const title = state.finished ? '🏆 *RESULTADO FINAL - POCHA* 🏆' : `🃏 *MARCADOR POCHA (Ronda ${state.currentRoundIndex + 1}/${state.rounds.length})*`;
    const lines = ranking.map((p, i) => `${medals[i] || `${i + 1}º`} *${p.name}*: ${p.total} pts`);
    const text = `${title}\n\n${lines.join('\n')}`;

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => alert('¡Resumen copiado! Listo para pegar en WhatsApp.'));
    } else {
        prompt('Copia este texto para WhatsApp:', text);
    }
}

document.getElementById('shareWhatsappBtn').addEventListener('click', copyWhatsappSummary);
document.getElementById('quickShareBtn').addEventListener('click', copyWhatsappSummary);

document.getElementById('pinteSelect').addEventListener('change', (e) => {
    sendAction('updateRoundData', { pin: myPin, roundIndex: state.currentRoundIndex, extraInfo: e.target.value });
});

document.getElementById('roundIsOrosCheck').addEventListener('change', (e) => {
    sendAction('updateRoundData', { pin: myPin, roundIndex: state.currentRoundIndex, isOros: e.target.checked });
});


function handleStateUpdate(newState) {
    state = newState;
    if (!isOfflineMode) saveOfflineState();

    if (!state || !state.started) {
        isAdmin = false;
        setupScreen.classList.remove('hidden');
        gameScreen.classList.add('hidden');
        updateBadge();
        return;
    }

    setupScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    requestWakeLock();

    if (isOfflineMode) {
        isAdmin = true;
        renderGame();
    } else if (myPin && !isAdmin) {
        sendAction('verifyPin', myPin, (res) => {
            isAdmin = res.valid;
            renderGame();
        });
    } else {
        renderGame();
    }
}

if (socket) {
    socket.on('connect', () => { isOfflineMode = false; });
    socket.on('connect_error', () => {
        if (!isOfflineMode) {
            isOfflineMode = true;
            handleStateUpdate(loadOfflineState());
        }
    });
    socket.on('stateUpdate', handleStateUpdate);
}

if (isOfflineMode) {
    handleStateUpdate(loadOfflineState());
}

function updateBadge() {
    if (isAdmin) {
        roleBadge.textContent = isOfflineMode ? '✈️ Admin (Sin red)' : '👑 Administrador';
        roleBadge.className = 'badge admin';
        document.getElementById('unlockContainer').classList.add('hidden');
        document.getElementById('adminControls').classList.remove('hidden');
    } else {
        roleBadge.textContent = '👀 Espectador';
        roleBadge.className = 'badge spectator';
        document.getElementById('unlockContainer').classList.remove('hidden');
        document.getElementById('adminControls').classList.add('hidden');
        document.getElementById('editNamesCard').classList.add('hidden');
    }
}

function getTurnOrder(manoIndex, totalPlayers) {
    const order = [];
    for (let i = 0; i < totalPlayers; i++) order.push((manoIndex + i) % totalPlayers);
    return order;
}

function renderPodiumAndStats(ranking) {
    const podiumCard = document.getElementById('podiumCard');
    const activeRoundCard = document.getElementById('activeRoundCard');

    if (!state.finished) {
        podiumCard.classList.add('hidden');
        activeRoundCard.classList.remove('hidden');
        return;
    }

    podiumCard.classList.remove('hidden');
    activeRoundCard.classList.add('hidden');

    const reopenBtn = document.getElementById('reopenRoundsBtn');
    if (isAdmin) reopenBtn.classList.remove('hidden');
    else reopenBtn.classList.add('hidden');

    const classes = ['first', 'second', 'third'];
    const icons = ['🥇', '🥈', '🥉'];
    document.getElementById('podiumPlaces').innerHTML = ranking.map((item, i) => `
        <div class="podium-item ${classes[i] || ''}">
            <span>${icons[i] || `${i + 1}º`} ${item.name}</span>
            <span style="color: #4ade80;">${item.total} pts</span>
        </div>
    `).join('');

    let bestRound = { name: '-', pts: -999 };
    let bestStreak = { name: '-', count: 0 };
    let mostOptimistic = { name: '-', over: 0 };

    state.players.forEach((name, pIdx) => {
        let currentStreak = 0;
        let overCount = 0;

        state.scores.forEach(rScores => {
            const s = rScores[pIdx];
            if (!s || s.bid === null || s.won === null) return;
            if (s.points > bestRound.pts) bestRound = { name, pts: s.points };
            if (s.bid === s.won) {
                currentStreak++;
                if (currentStreak > bestStreak.count) bestStreak = { name, count: currentStreak };
            } else {
                currentStreak = 0;
                if (s.bid > s.won) overCount += (s.bid - s.won);
            }
        });

        if (overCount > mostOptimistic.over) mostOptimistic = { name, over: overCount };
    });

    document.getElementById('gameStatsBox').innerHTML = `
        <div>🔥 <strong>Mejor ronda:</strong> ${bestRound.name} (+${bestRound.pts} pts)</div>
        <div>🎯 <strong>Mayor racha de aciertos:</strong> ${bestStreak.name} (${bestStreak.count} seguidas)</div>
        <div>🎈 <strong>El más optimista:</strong> ${mostOptimistic.name} (pidió ${mostOptimistic.over} bazas de más)</div>
    `;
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

    renderPodiumAndStats(ranking);

    const totalsDiv = document.getElementById('scoreboardTotals');
    totalsDiv.innerHTML = ranking.map((item, pos) => `
        <div class="player-score-box">
            <div class="rank">${pos + 1}º</div>
            <div class="name">${item.name}</div>
            <div class="pts">${item.total}</div>
        </div>
    `).join('');

    const isOrosRound = Boolean(round.isOros) || round.extra === '🪙 Oros';
    const isDoubleActive = state.doubleOros && isOrosRound;

    document.getElementById('currentRoundTitle').textContent = `Ronda ${rIdx + 1} de ${state.rounds.length}`;
    document.getElementById('currentRoundRules').textContent = 
        round.label + (round.extra ? ` (${round.extra})` : '') + (isDoubleActive ? ' 🔥 ¡PUNTOS DOBLES!' : '');

    const pinteContainer = document.getElementById('pinteSelectorContainer');
    const pinteSelect = document.getElementById('pinteSelect');
    if (round.type === 'elige' && isAdmin) {
        pinteContainer.classList.remove('hidden');
        pinteSelect.value = round.extra || '';
    } else {
        pinteContainer.classList.add('hidden');
    }

    const orosCheckContainer = document.getElementById('orosCheckContainer');
    const roundIsOrosCheck = document.getElementById('roundIsOrosCheck');
    if (state.doubleOros && round.type === 'normal' && isAdmin) {
        orosCheckContainer.classList.remove('hidden');
        roundIsOrosCheck.checked = Boolean(round.isOros);
    } else {
        orosCheckContainer.classList.add('hidden');
    }

    const roundScores = state.scores[rIdx];
    let totalBids = 0, allBid = true, totalWon = 0, allWon = true;

    roundScores.forEach(s => {
        if (s.bid === null) allBid = false;
        else totalBids += s.bid;

        if (s.won === null) allWon = false;
        else totalWon += s.won;
    });

    const warningDiv = document.getElementById('validationWarning');
    let warnings = [];

    if (round.type === 'elige' && !round.extra) {
        warnings.push('🃏 Selecciona qué palo ha elegido el mano.');
    }

    const postreIdx = turnOrder[turnOrder.length - 1];
    const postreName = state.players[postreIdx];
    let othersAllBid = true, bidsWithoutPostre = 0;

    turnOrder.forEach((pIdx, pos) => {
        if (pos < turnOrder.length - 1) {
            if (roundScores[pIdx].bid === null) othersAllBid = false;
            else bidsWithoutPostre += roundScores[pIdx].bid;
        }
    });

    if (othersAllBid) {
        const forbiddenBid = round.cards - bidsWithoutPostre;
        if (forbiddenBid >= 0 && forbiddenBid <= round.cards) {
            const textoBaza = forbiddenBid === 1 ? 'baza' : 'bazas';
            warnings.push(`📢 Turno de <strong>${postreName}</strong> (POSTRE): <strong>NO puede pedir ${forbiddenBid} ${textoBaza}</strong>.`);
        } else {
            warnings.push(`✅ Turno de <strong>${postreName}</strong> (POSTRE): Puede pedir cualquier cantidad.`);
        }
    }

    if (allBid && totalBids === round.cards) {
        warnings.push(`⚠️ ¡Ojo! Se han pedido ${totalBids} bazas para ${round.cards} cartas. No puede cuadrar.`);
    }
    if (totalWon > round.cards) {
        warnings.push(`❌ Error: Hay ${totalWon} bazas ganadas, pero solo se repartieron ${round.cards} cartas.`);
    } else if (allWon && totalWon < round.cards) {
        warnings.push(`⚠️ Faltan bazas por asignar: se han apuntado ${totalWon} de ${round.cards} cartas.`);
    }

    if (warnings.length > 0) {
        warningDiv.innerHTML = warnings.join('<br>');
        warningDiv.classList.remove('hidden');
    } else {
        warningDiv.classList.add('hidden');
    }

    const isPinteOk = (round.type !== 'elige') || Boolean(round.extra);
    const isRoundOk = isPinteOk && allBid && (totalBids !== round.cards) && allWon && (totalWon === round.cards);
    const isLastRound = rIdx === state.rounds.length - 1;

    const maxReached = state.maxReachedRound || 0;
    document.getElementById('prevRoundBtn').disabled = !isAdmin || rIdx === 0;
    document.getElementById('nextRoundBtn').disabled = !isAdmin || isLastRound || !isRoundOk || (rIdx >= maxReached);

    const advanceBtn = document.getElementById('advanceRoundOkBtn');
    const finishBtn = document.getElementById('finishGameBtn');
    if (isAdmin && isRoundOk && !isLastRound) advanceBtn.classList.remove('hidden');
    else advanceBtn.classList.add('hidden');

    if (isAdmin && isRoundOk && isLastRound) finishBtn.classList.remove('hidden');
    else finishBtn.classList.add('hidden');


    const listDiv = document.getElementById('roundInputsList');
    listDiv.innerHTML = `
        <div class="player-row" style="font-weight:bold; font-size:0.8rem; color:#94a3b8;">
            <div>Turno (Orden)</div>
            <div style="text-align:center;">Pide</div>
            <div style="text-align:center;">Gana</div>
            <div style="text-align:center;">Pts</div>
        </div>
    `;

    turnOrder.forEach((pIdx, orderPos) => {
        const player = state.players[pIdx];
        const entry = roundScores[pIdx];
        const isMano = orderPos === 0;
        const isPostre = orderPos === turnOrder.length - 1;

        const row = document.createElement('div');
        row.className = 'player-row';

        let roleTag = '';
        if (isMano) roleTag = '<span class="mano-tag">MANO</span>';
        else if (isPostre) roleTag = '<span class="mano-tag" style="background:#475569; color:#f8fafc;">POSTRE</span>';

        const createStepper = (field, val) => {
            const displayVal = val !== null ? val : '-';
            if (!isAdmin) return `<div class="counter-val">${displayVal}</div>`;

            const disableMinus = val === null || val <= 0;
            let disablePlus = val !== null && val >= round.cards;
            if (field === 'won' && val !== null && totalWon >= round.cards) {
                disablePlus = true;
            }

            return `
                <div class="counter-box">
                    <button type="button" class="counter-btn" data-p="${pIdx}" data-f="${field}" data-delta="-1" ${disableMinus ? 'disabled' : ''}>−</button>
                    <span class="counter-val">${displayVal}</span>
                    <button type="button" class="counter-btn" data-p="${pIdx}" data-f="${field}" data-delta="1" ${disablePlus ? 'disabled' : ''}>+</button>
                </div>
            `;
        };

        row.innerHTML = `
            <div>${player} ${roleTag}</div>
            <div>${createStepper('bid', entry.bid)}</div>
            <div>${createStepper('won', entry.won)}</div>
            <div style="text-align:center; font-weight:bold; color:${entry.points >= 0 ? '#4ade80' : '#f87171'};">
                ${entry.bid !== null && entry.won !== null ? entry.points : '-'}
            </div>
        `;
        listDiv.appendChild(row);
    });

    if (isAdmin) {
        listDiv.querySelectorAll('.counter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const pIdx = parseInt(btn.dataset.p, 10);
                const field = btn.dataset.f;
                const delta = parseInt(btn.dataset.delta, 10);
                const currentVal = state.scores[rIdx][pIdx][field];
                let newVal;

                if (currentVal === null) {
                    newVal = 0;
                } else {
                    newVal = currentVal + delta;
                    if (newVal < 0) newVal = 0;
                    if (newVal > round.cards) newVal = round.cards;
                }

                if (field === 'won' && delta > 0) {
                    const otherWon = totalWon - (currentVal || 0);
                    if (otherWon + newVal > round.cards) return;
                }

                sendAction('updateRoundData', {
                    pin: myPin,
                    roundIndex: rIdx,
                    playerIndex: pIdx,
                    field: field,
                    value: newVal
                });
            });
        });
    }

    const head = document.getElementById('historyHead');
    const body = document.getElementById('historyBody');

    head.innerHTML = `<tr><th>Ronda</th>${state.players.map(p => `<th>${p}</th>`).join('')}</tr>`;
    body.innerHTML = state.rounds.map((r, idx) => {
        const rowScores = state.scores[idx];
        const orosTag = (state.doubleOros && (r.isOros || r.extra === '🪙 Oros')) ? ' 🪙x2' : '';
        return `
            <tr id="hist_row_${idx}" class="${idx === rIdx ? 'active-row' : ''}">
                <td><strong>${r.cards}</strong> <small>(${r.type === 'elige' ? 'Elige' : r.type === 'sin_pinte' ? 'Sin' : 'Norm'}${orosTag})</small></td>
                ${rowScores.map(s => {
                    const hasResult = s.bid !== null && s.won !== null;
                    const cellClass = hasResult ? (s.bid === s.won ? 'cell-hit' : 'cell-miss') : '';
                    return `<td class="${cellClass}">${s.bid !== null ? `${s.bid}/${s.won ?? '?'} (${s.points})` : '-'}</td>`;
                }).join('')}
            </tr>
        `;
    }).join('');
}
