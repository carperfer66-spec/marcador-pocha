const socket = io();

let state = null;
let myPin = localStorage.getItem('pochaAdminPin') || null;
let isAdmin = false;
let pendingFocus = null;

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

function generatePochaRounds(numPlayers) {
    let maxCards = 0;
    if (numPlayers === 4) maxCards = 10;
    else if (numPlayers === 5) maxCards = 8;
    else if (numPlayers === 6) maxCards = 6;
    else if (numPlayers === 7) maxCards = 5;
    else if (numPlayers === 8) maxCards = 5;

    const rounds =;
    let dealerIndex = 0;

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

    for (let i = 0; i < numPlayers; i++) {
        addRound(1, 'normal', '1 Carta (Subida) - Pinta normal');
    }

    for (let c = 2; c < maxCards; c++) {
        addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    }

    for (let i = 0; i < numPlayers; i++) {
        addRound(maxCards, 'normal', `${maxCards} Cartas (Vuelta 1/3) - Pinta normal`);
    }
    for (let i = 0; i < numPlayers; i++) {
        addRound(maxCards, 'elige', `${maxCards} Cartas (Vuelta 2/3) - Elige el mano`);
    }
    for (let i = 0; i < numPlayers; i++) {
        addRound(maxCards, 'sin_pinte', `${maxCards} Cartas (Vuelta 3/3) - SIN PINTE`);
    }

    for (let c = maxCards - 1; c >= 2; c--) {
        addRound(c, 'normal', `${c} Cartas - Pinta normal`);
    }

    for (let i = 0; i < numPlayers; i++) {
        addRound(1, 'normal', '1 Carta (Bajada) - Pinta normal');
    }

    return rounds;
}

document.getElementById('startBtn').addEventListener('click', () => {
    const count = parseInt(numPlayersSelect.value, 10);
    const pin = document.getElementById('setupPin').value.trim();
    if (!pin) return alert('Por favor, escribe un PIN de administrador.');

    const players =;
    for (let i = 0; i < count; i++) {
        const val = document.getElementById(`player_${i}`).value.trim();
        players.push(val || `Jugador ${i + 1}`);
    }

    const rounds = generatePochaRounds(count);
    myPin = pin;
    localStorage.setItem('pochaAdminPin', pin);

    socket.emit('startGame', { pin, players, rounds });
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
        pendingFocus = null;
        socket.emit('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex - 1 });
    }
});
document.getElementById('nextRoundBtn').addEventListener('click', () => {
    if (state.currentRoundIndex < state.rounds.length - 1) {
        pendingFocus = null;
        socket.emit('changeRound', { pin: myPin, roundIndex: state.currentRoundIndex + 1 });
    }
});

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

// Devuelve los índices de los jugadores ordenados según el turno de la ronda (empezando por el MANO)
function getTurnOrder(manoIndex, totalPlayers) {
    const order =;
    for (let i = 0; i < totalPlayers; i++) {
        order.push((manoIndex + i) % totalPlayers);
    }
    return order;
}

// Calcula el siguiente recuadro siguiendo el orden exacto de la ronda
function getNextTarget(currentOrderPos, field, turnOrder) {
    const totalPlayers = turnOrder.length;
    if (field === 'bid') {
        if (currentOrderPos + 1 < totalPlayers) {
            return { p: turnOrder[currentOrderPos + 1], f: 'bid' };
        } else {
            return { p: turnOrder[0], f: 'won' }; // Salta al primero que pidió para anotar las ganadas
        }
    } else if (field === 'won') {
        if (currentOrderPos + 1 < totalPlayers) {
            return { p: turnOrder[currentOrderPos + 1], f: 'won' };
        }
    }
    return null;
}

function renderGame() {
    updateBadge();
    const rIdx = state.currentRoundIndex;
    const round = state.rounds[rIdx];
    const turnOrder = getTurnOrder(round.manoIndex, state.players.length);

    // 1. Calcular totales (Clasificación fija)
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

    // 2. Renderizar cabecera de ronda activa
    document.getElementById('currentRoundTitle').textContent = `Ronda ${rIdx + 1} de ${state.rounds.length}`;
    document.getElementById('currentRoundRules').textContent = round.label + (round.extra ? ` (${round.extra})` : '');

    document.getElementById('prevRoundBtn').disabled = !isAdmin || rIdx === 0;
    document.getElementById('nextRoundBtn').disabled = !isAdmin || rIdx === state.rounds.length - 1;

    const pinteContainer = document.getElementById('pinteSelectorContainer');
    const pinteSelect = document.getElementById('pinteSelect');
    if (round.type === 'elige' && isAdmin) {
        pinteContainer.classList.remove('hidden');
        pinteSelect.value = round.extra || '';
    } else {
        pinteContainer.classList.add('hidden');
    }

    const roundScores = state.scores[rIdx];
    let totalBids = 0;
    let allBid = true;
    roundScores.forEach(s => {
        if (s.bid === null) allBid = false;
        else totalBids += s.bid;
    });

    const warningDiv = document.getElementById('validationWarning');
    if (allBid && totalBids === round.cards) {
        warningDiv.textContent = `⚠️ ¡Ojo! Se han pedido ${totalBids} bazas para ${round.cards} cartas. No puede cuadrar.`;
        warningDiv.classList.remove('hidden');
    } else {
        warningDiv.classList.add('hidden');
    }

    // 3. Renderizar jugadores ORDENADOS SEGÚN EL TURNO DE LA RONDA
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
        const isLastInput = isPostre;

        const row = document.createElement('div');
        row.className = 'player-row';

        let roleTag = '';
        if (isMano) roleTag = '<span class="mano-tag">MANO</span>';
        else if (isPostre) roleTag = '<span class="mano-tag" style="background:#475569; color:#f8fafc;">POSTRE</span>';

        row.innerHTML = `
            <div>${player} ${roleTag}</div>
            <div>
                <input type="number" inputmode="numeric" enterkeyhint="next" min="0" max="${round.cards}" 
                value="${entry.bid ?? ''}" ${!isAdmin ? 'disabled' : ''} data-p="${pIdx}" data-pos="${orderPos}" data-f="bid">
            </div>
            <div>
                <input type="number" inputmode="numeric" enterkeyhint="${isLastInput ? 'done' : 'next'}" min="0" max="${round.cards}" 
                value="${entry.won ?? ''}" ${!isAdmin ? 'disabled' : ''} data-p="${pIdx}" data-pos="${orderPos}" data-f="won">
            </div>
            <div style="text-align:center; font-weight:bold; color:${entry.points >= 0 ? '#4ade80' : '#f87171'};">
                ${entry.bid !== null && entry.won !== null ? entry.points : '-'}
            </div>
        `;
        listDiv.appendChild(row);
    });

    if (isAdmin) {
        listDiv.querySelectorAll('input').forEach(inp => {
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.keyCode === 13) {
                    e.preventDefault();
                    const pIdx = parseInt(inp.dataset.p, 10);
                    const orderPos = parseInt(inp.dataset.pos, 10);
                    const field = inp.dataset.f;
                    const next = getNextTarget(orderPos, field, turnOrder);
                    
                    pendingFocus = next;

                    socket.emit('updateRoundData', {
                        pin: myPin,
                        roundIndex: rIdx,
                        playerIndex: pIdx,
                        field: field,
                        value: inp.value
                    });

                    if (next) {
                        const nextEl = listDiv.querySelector(`input[data-p="${next.p}"][data-f="${next.f}"]`);
                        if (nextEl) {
                            nextEl.focus();
                            nextEl.select();
                        }
                    } else {
                        inp.blur();
                    }
                }
            });

            inp.addEventListener('change', (e) => {
                const pIdx = parseInt(e.target.dataset.p, 10);
                const field = e.target.dataset.f;
                socket.emit('updateRoundData', {
                    pin: myPin,
                    roundIndex: rIdx,
                    playerIndex: pIdx,
                    field: field,
                    value: e.target.value
                });
            });
        });

        if (pendingFocus) {
            const targetEl = listDiv.querySelector(`input[data-p="${pendingFocus.p}"][data-f="${pendingFocus.f}"]`);
            if (targetEl) {
                targetEl.focus();
                targetEl.select();
            }
            pendingFocus = null;
        }
    }

    // 4. Tabla histórica completa (mantiene columnas fijas por jugador para que sea fácil de leer)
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
