(function () {
    "use strict";

    const canvas = document.querySelector("#life-canvas");
    const board = document.querySelector("#life-board");
    const context = canvas.getContext("2d");
    const columns = 48;
    const rows = 30;
    const cellCount = columns * rows;
    const grid = new Uint8Array(cellCount);
    const nextGrid = new Uint8Array(cellCount);
    const ages = new Uint8Array(cellCount);
    const nextAges = new Uint8Array(cellCount);
    const birthCounts = new Uint8Array(cellCount);
    const nextBirthCounts = new Uint8Array(cellCount);
    const state = {
        running: false,
        generation: 0,
        speed: 8,
        boundary: "wrap",
        rule: "classic",
        visualTime: 0,
        activePattern: "Custom seed",
        lifecycle: "Seeded",
        status: "Ready to evolve",
        pointerPainting: false,
        interactionMode: "idle",
        eraseBrush: false,
        paintValue: null,
        lastFrame: 0,
        accumulator: 0,
        hoveredCell: null,
        signatureHistory: new Map()
    };

    const runButton = document.querySelector("#run-button");
    const stepButton = document.querySelector("#step-button");
    const randomizeButton = document.querySelector("#randomize-button");
    const clearButton = document.querySelector("#clear-button");
    const fullscreenButton = document.querySelector("#fullscreen-button");
    const speedInput = document.querySelector("#speed-input");
    const speedValue = document.querySelector("#speed-value");
    const generationValue = document.querySelector("#generation-value");
    const populationValue = document.querySelector("#population-value");
    const statusValue = document.querySelector("#life-status");
    const coordinateReadout = document.querySelector("#coordinate-readout");
    const interactionReadout = document.querySelector("#interaction-readout");
    const eraseBrushButton = document.querySelector("#erase-brush");
    const lifecycleValue = document.querySelector("#lifecycle-value");
    const canvasFooter = document.querySelector(".canvas-footer");
    const patternButtons = Array.from(document.querySelectorAll("[data-pattern]"));
    const boundaryButtons = Array.from(document.querySelectorAll(".boundary-options [data-boundary]"));
    const boundaryNote = document.querySelector("#boundary-note");
    const ruleButtons = Array.from(document.querySelectorAll(".rule-options [data-rule]"));
    const ruleNote = document.querySelector("#rule-note");
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function indexFor(x, y) {
        return y * columns + x;
    }

    function signatureForGrid() {
        return Array.from(grid).join("");
    }

    function resetHistory() {
        state.signatureHistory = new Map();
        state.signatureHistory.set(signatureForGrid(), state.generation);
    }

    function lifecycleMessage() {
        if (state.lifecycle === "Extinct") return "Population extinct";
        if (state.lifecycle === "Still life") return "Still life found";
        if (state.lifecycle === "Cycle detected") return "Cycle detected";
        return "Generation stepped";
    }

    function observeLifecycle() {
        const population = countPopulation();
        const signature = signatureForGrid();
        if (population === 0) {
            state.lifecycle = "Extinct";
        } else if (state.signatureHistory.has(signature)) {
            const previousGeneration = state.signatureHistory.get(signature);
            state.lifecycle = state.generation - previousGeneration === 1 ? "Still life" : "Cycle detected";
        } else {
            state.lifecycle = "Evolving";
        }
        state.signatureHistory.set(signature, state.generation);
        if (state.signatureHistory.size > 180) {
            state.signatureHistory.delete(state.signatureHistory.keys().next().value);
        }
    }

    function seedAges() {
        for (let index = 0; index < cellCount; index += 1) {
            ages[index] = grid[index] ? 4 : 0;
        }
    }

    function clearGrid(announce) {
        grid.fill(0);
        ages.fill(0);
        nextAges.fill(0);
        birthCounts.fill(0);
        nextBirthCounts.fill(0);
        state.generation = 0;
        state.running = false;
        state.accumulator = 0;
        state.activePattern = "Empty board";
        state.lifecycle = "Empty";
        state.pointerPainting = false;
        setInteractionMode("idle");
        resetHistory();
        if (announce) setStatus("Board cleared");
        updateUi();
        render();
    }

    function placePattern(pattern, offsetX, offsetY) {
        pattern.forEach(function (point) {
            const x = point[0] + offsetX;
            const y = point[1] + offsetY;
            if (x >= 0 && x < columns && y >= 0 && y < rows) grid[indexFor(x, y)] = 1;
        });
    }

    function loadPattern(name) {
        grid.fill(0);
        ages.fill(0);
        nextAges.fill(0);
        birthCounts.fill(0);
        nextBirthCounts.fill(0);
        state.generation = 0;
        state.running = false;
        state.accumulator = 0;
        state.activePattern = name === "random" ? "Random soup" : name[0].toUpperCase() + name.slice(1);
        state.lifecycle = "Seeded";
        state.pointerPainting = false;
        setInteractionMode("idle");

        if (name === "glider") placePattern([[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]], 8, 7);
        if (name === "blinker") placePattern([[0, 0], [1, 0], [2, 0]], 10, 8);
        if (name === "beacon") placePattern([[0, 0], [1, 0], [0, 1], [1, 1], [2, 2], [3, 2], [2, 3], [3, 3]], 17, 11);
        if (name === "toad") placePattern([[1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1]], 18, 13);
        if (name === "r-pentomino") placePattern([[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]], 20, 12);
        if (name === "spaceship") placePattern([[1, 0], [2, 0], [3, 0], [4, 0], [0, 1], [4, 1], [4, 2], [0, 3], [3, 3]], 30, 12);
        if (name === "pulsar") {
            const pulsar = [
                [2, 0], [3, 0], [4, 0], [8, 0], [9, 0], [10, 0],
                [0, 2], [5, 2], [7, 2], [12, 2], [0, 3], [5, 3], [7, 3], [12, 3],
                [0, 4], [5, 4], [7, 4], [12, 4], [2, 5], [3, 5], [4, 5], [8, 5], [9, 5], [10, 5],
                [2, 7], [3, 7], [4, 7], [8, 7], [9, 7], [10, 7],
                [0, 8], [5, 8], [7, 8], [12, 8], [0, 9], [5, 9], [7, 9], [12, 9],
                [0, 10], [5, 10], [7, 10], [12, 10], [2, 12], [3, 12], [4, 12], [8, 12], [9, 12], [10, 12]
            ];
            placePattern(pulsar, 16, 8);
        }
        if (name === "random") {
            for (let i = 0; i < cellCount; i += 1) grid[i] = Math.random() > 0.76 ? 1 : 0;
        }

        seedAges();
        resetHistory();

        patternButtons.forEach(function (button) {
            button.classList.toggle("is-selected", button.dataset.pattern === name);
        });
        setStatus(state.activePattern + " loaded");
        updateUi();
        render();
    }

    function randomizeBoard() {
        loadPattern("random");
        state.activePattern = "Randomized board";
        setStatus("Random seed loaded");
        updateUi();
    }

    function countNeighbors(x, y) {
        let neighbors = 0;
        for (let yOffset = -1; yOffset <= 1; yOffset += 1) {
            for (let xOffset = -1; xOffset <= 1; xOffset += 1) {
                if (xOffset === 0 && yOffset === 0) continue;
                const rawX = x + xOffset;
                const rawY = y + yOffset;
                if (state.boundary === "sealed" && (rawX < 0 || rawX >= columns || rawY < 0 || rawY >= rows)) continue;
                const neighborX = (rawX + columns) % columns;
                const neighborY = (rawY + rows) % rows;
                neighbors += grid[indexFor(neighborX, neighborY)];
            }
        }
        return neighbors;
    }

    function stepSimulation() {
        for (let y = 0; y < rows; y += 1) {
            for (let x = 0; x < columns; x += 1) {
                const cellIndex = indexFor(x, y);
                const neighbors = countNeighbors(x, y);
                const born = !grid[cellIndex] && (neighbors === 3 || (state.rule === "highlife" && neighbors === 6));
                const survives = grid[cellIndex] ? (neighbors === 2 || neighbors === 3) : born;
                nextGrid[cellIndex] = survives ? 1 : 0;
                nextAges[cellIndex] = survives ? (grid[cellIndex] ? Math.min(255, ages[cellIndex] + 1) : 1) : 0;
                nextBirthCounts[cellIndex] = born ? neighbors : 0;
            }
        }
        grid.set(nextGrid);
        ages.set(nextAges);
        birthCounts.set(nextBirthCounts);
        state.generation += 1;
        state.activePattern = "Live simulation";
        observeLifecycle();
        setStatus(state.running ? "Simulation running" : lifecycleMessage());
        updateUi();
        render();
    }

    function countPopulation() {
        let population = 0;
        for (let i = 0; i < cellCount; i += 1) population += grid[i];
        return population;
    }

    function setStatus(message) {
        state.status = message;
        statusValue.textContent = message;
    }

    function setInteractionMode(mode) {
        state.interactionMode = mode;
        canvas.classList.toggle("is-placing", mode === "placing");
        canvas.classList.toggle("is-erasing", mode === "erasing");
        canvas.dataset.interactionMode = mode;
        if (interactionReadout) {
            interactionReadout.textContent = mode === "placing"
                ? "Placing cells"
                : mode === "erasing" ? "Erasing cells" : state.eraseBrush ? "Erase brush on · drag to clear cells" : "Brush ready · click to flip a cell; drag to paint";
        }
    }

    function setEraseBrush(enabled) {
        state.eraseBrush = enabled;
        eraseBrushButton.setAttribute("aria-pressed", String(enabled));
        eraseBrushButton.classList.toggle("is-active", enabled);
        eraseBrushButton.querySelector("strong").textContent = enabled ? "on" : "off";
        eraseBrushButton.setAttribute("aria-label", `Erase brush ${enabled ? "on" : "off"}; press E to ${enabled ? "return to toggle brush" : "erase cells"}`);
        if (!state.pointerPainting) setInteractionMode("idle");
        setStatus(enabled ? "Erase brush ready · drag to clear cells" : "Toggle brush ready · click to paint or erase");
    }

    function updateUi() {
        const population = countPopulation();
        runButton.textContent = state.running ? "Pause simulation" : "Start simulation";
        runButton.setAttribute("aria-pressed", String(state.running));
        generationValue.textContent = String(state.generation);
        populationValue.textContent = String(population);
        speedValue.textContent = state.speed + " gen/s";
        boundaryButtons.forEach(function (button) {
            const selected = button.dataset.boundary === state.boundary;
            button.classList.toggle("is-selected", selected);
            button.setAttribute("aria-pressed", String(selected));
        });
        if (boundaryNote) {
            boundaryNote.textContent = state.boundary === "sealed"
                ? "The glass edge is a wall; cells beyond it cannot exist."
                : "Cells leaving one side return on the opposite edge.";
        }
        canvas.dataset.boundary = state.boundary;
        canvas.dataset.rule = state.rule;
        ruleButtons.forEach(function (button) {
            const selected = button.dataset.rule === state.rule;
            button.classList.toggle("is-selected", selected);
            button.setAttribute("aria-pressed", String(selected));
        });
        if (ruleNote) {
            ruleNote.textContent = state.rule === "highlife"
                ? "Birth on 3 or 6 · survive on 2 or 3. Six-neighbor blooms glow gold."
                : "Birth on 3 neighbors · survive on 2 or 3.";
        }
        const notableLifecycle = ["Cycle detected", "Still life", "Extinct"].includes(state.lifecycle);
        lifecycleValue.textContent = notableLifecycle ? state.lifecycle : state.running ? "Running" : state.lifecycle;
        statusValue.textContent = state.status;
    }

    function resizeCanvas() {
        const boardStyles = window.getComputedStyle(board);
        const paddingX = parseFloat(boardStyles.paddingLeft) + parseFloat(boardStyles.paddingRight);
        const paddingY = parseFloat(boardStyles.paddingTop) + parseFloat(boardStyles.paddingBottom);
        const footerHeight = canvasFooter ? canvasFooter.getBoundingClientRect().height : 0;
        const availableWidth = Math.max(1, board.clientWidth - paddingX);
        const isDesktopLayout = window.matchMedia("(min-width: 901px)").matches;
        const availableHeight = isDesktopLayout
            ? Math.max(1, board.clientHeight - paddingY - footerHeight)
            : availableWidth * rows / columns;
        const cellSize = Math.max(1, Math.min(availableWidth / columns, availableHeight / rows));
        const canvasWidth = Math.max(1, Math.floor(cellSize * columns));
        const canvasHeight = Math.max(1, Math.floor(cellSize * rows));

        canvas.style.width = canvasWidth + "px";
        canvas.style.height = canvasHeight + "px";

        const rect = canvas.getBoundingClientRect();
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(rect.width * pixelRatio));
        canvas.height = Math.max(1, Math.floor(rect.height * pixelRatio));
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        render();
    }

    function render() {
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (!width || !height) return;
        const cellWidth = width / columns;
        const cellHeight = height / rows;
        context.clearRect(0, 0, width, height);
        const backdrop = context.createLinearGradient(0, 0, width, height);
        backdrop.addColorStop(0, "#17343a");
        backdrop.addColorStop(0.52, "#244747");
        backdrop.addColorStop(1, "#122e38");
        context.fillStyle = backdrop;
        context.fillRect(0, 0, width, height);

        const centerWash = context.createRadialGradient(width * 0.5, height * 0.44, 0, width * 0.5, height * 0.44, Math.max(width, height) * 0.72);
        centerWash.addColorStop(0, "rgba(157, 221, 186, 0.16)");
        centerWash.addColorStop(1, "rgba(157, 221, 186, 0)");
        context.fillStyle = centerWash;
        context.fillRect(0, 0, width, height);

        context.strokeStyle = "rgba(220, 242, 218, 0.11)";
        context.lineWidth = 1;
        context.beginPath();
        for (let x = 0; x <= columns; x += 1) {
            context.moveTo(Math.round(x * cellWidth) + 0.5, 0);
            context.lineTo(Math.round(x * cellWidth) + 0.5, height);
        }
        for (let y = 0; y <= rows; y += 1) {
            context.moveTo(0, Math.round(y * cellHeight) + 0.5);
            context.lineTo(width, Math.round(y * cellHeight) + 0.5);
        }
        context.stroke();

        for (let y = 0; y < rows; y += 1) {
            for (let x = 0; x < columns; x += 1) {
                if (!grid[indexFor(x, y)]) continue;
                const isHovered = state.hoveredCell && state.hoveredCell.x === x && state.hoveredCell.y === y;
                const cellAge = ages[indexFor(x, y)];
                const sixNeighborBloom = birthCounts[indexFor(x, y)] === 6;
                const cellColor = isHovered ? "#fff0a0" : sixNeighborBloom ? "#ffe08a" : cellAge <= 1 ? "#f2cb3f" : cellAge <= 3 ? "#e77952" : "#82d5bd";
                const inset = Math.max(1.5, Math.min(3, cellWidth * 0.12));
                const cellX = x * cellWidth + inset;
                const cellY = y * cellHeight + inset;
                const drawnWidth = Math.max(1, cellWidth - inset * 2);
                const drawnHeight = Math.max(1, cellHeight - inset * 2);
                context.fillStyle = cellColor;
                context.shadowColor = cellColor;
                const pulse = prefersReducedMotion
                    ? 1
                    : 0.78 + Math.sin(state.visualTime / 520 + x * 0.33 + y * 0.21) * 0.22;
                context.shadowBlur = sixNeighborBloom
                    ? Math.min(22, cellWidth * 0.82) * (prefersReducedMotion ? 1 : 0.68 + Math.sin(state.visualTime / 180) * 0.32)
                    : cellAge <= 1 || isHovered ? Math.min(11, cellWidth * 0.34) * pulse : cellAge > 3 ? Math.min(3, cellWidth * 0.1) : 0;
                if (typeof context.roundRect === "function") {
                    context.beginPath();
                    context.roundRect(cellX, cellY, drawnWidth, drawnHeight, Math.min(3, cellWidth * 0.16));
                    context.fill();
                } else {
                    context.fillRect(cellX, cellY, drawnWidth, drawnHeight);
                }
                context.shadowBlur = 0;
                if (sixNeighborBloom && !prefersReducedMotion) {
                    const bloomPhase = (state.visualTime % 720) / 720;
                    context.beginPath();
                    context.ellipse(cellX + drawnWidth / 2, cellY + drawnHeight / 2, drawnWidth * (0.65 + bloomPhase * 0.85), drawnHeight * (0.65 + bloomPhase * 0.85), 0, 0, Math.PI * 2);
                    context.strokeStyle = "rgba(255, 224, 138, " + (0.66 * (1 - bloomPhase)) + ")";
                    context.lineWidth = Math.max(1, cellWidth * 0.07);
                    context.stroke();
                }
                if (cellAge <= 1 && drawnWidth > 5) {
                    context.fillStyle = "rgba(255, 250, 240, 0.58)";
                    context.fillRect(cellX + 2, cellY + 2, Math.min(drawnWidth * 0.28, 6), 1.5);
                }
            }
        }

        if (state.boundary === "sealed") {
            context.save();
            context.shadowColor = "rgba(130, 213, 189, 0.58)";
            context.shadowBlur = Math.max(5, cellWidth * 0.45);
            context.strokeStyle = "rgba(199, 244, 224, 0.8)";
            context.lineWidth = Math.max(2, cellWidth * 0.18);
            context.beginPath();
            if (typeof context.roundRect === "function") context.roundRect(2, 2, width - 4, height - 4, Math.max(8, cellWidth * 0.7));
            else context.rect(2, 2, width - 4, height - 4);
            context.stroke();
            context.shadowBlur = 0;
            context.strokeStyle = "rgba(255, 255, 255, 0.22)";
            context.lineWidth = 1;
            context.strokeRect(5, 5, width - 10, height - 10);
            context.restore();
        } else {
            context.save();
            context.fillStyle = "rgba(130, 213, 189, 0.74)";
            const midX = width / 2;
            const midY = height / 2;
            [[midX, 5, 0], [midX, height - 5, Math.PI], [5, midY, -Math.PI / 2], [width - 5, midY, Math.PI / 2]].forEach(function (marker) {
                context.save();
                context.translate(marker[0], marker[1]);
                context.rotate(marker[2]);
                context.beginPath();
                context.moveTo(0, -4);
                context.lineTo(4, 3);
                context.lineTo(-4, 3);
                context.closePath();
                context.fill();
                context.restore();
            });
            context.restore();
        }

        if (state.hoveredCell && !state.pointerPainting) {
            const x = state.hoveredCell.x;
            const y = state.hoveredCell.y;
            context.fillStyle = grid[indexFor(x, y)] ? "rgba(231, 84, 56, 0.2)" : "rgba(23, 62, 143, 0.12)";
            context.fillRect(x * cellWidth + 1.5, y * cellHeight + 1.5, Math.max(1, cellWidth - 3), Math.max(1, cellHeight - 3));
            context.strokeStyle = state.interactionMode === "erasing" ? "rgba(231, 84, 56, 0.72)" : "rgba(23, 62, 143, 0.72)";
            context.lineWidth = 2;
            context.strokeRect(x * cellWidth + 1.5, y * cellHeight + 1.5, Math.max(1, cellWidth - 3), Math.max(1, cellHeight - 3));
        }
    }

    function cellFromPointer(event) {
        const rect = canvas.getBoundingClientRect();
        const x = Math.floor(((event.clientX - rect.left) / rect.width) * columns);
        const y = Math.floor(((event.clientY - rect.top) / rect.height) * rows);
        if (x < 0 || x >= columns || y < 0 || y >= rows) return null;
        return { x: x, y: y };
    }

    function paintCell(event) {
        if (!state.pointerPainting) return;
        const cell = cellFromPointer(event);
        if (!cell) return;
        state.hoveredCell = cell;
        const cellIndex = indexFor(cell.x, cell.y);
        grid[cellIndex] = state.paintValue;
        ages[cellIndex] = state.paintValue ? 1 : 0;
        birthCounts[cellIndex] = 0;
        state.generation = 0;
        state.accumulator = 0;
        state.lifecycle = "Seeded";
        resetHistory();
        state.activePattern = "Custom seed";
        setStatus(state.interactionMode === "erasing" ? "Erasing cells" : "Placing cells");
        updateUi();
        render();
        coordinateReadout.textContent = "x " + String(cell.x).padStart(2, "0") + " / y " + String(cell.y).padStart(2, "0");
    }

    function updateHoveredCell(event) {
        state.hoveredCell = cellFromPointer(event);
        if (state.hoveredCell) {
            coordinateReadout.textContent = "x " + String(state.hoveredCell.x).padStart(2, "0") + " / y " + String(state.hoveredCell.y).padStart(2, "0");
        }
        render();
    }

    function simulateElapsed(milliseconds) {
        if (!state.running) return;
        state.accumulator += milliseconds;
        const generationLength = 1000 / state.speed;
        let safety = 0;
        while (state.accumulator >= generationLength && safety < 120) {
            state.accumulator -= generationLength;
            stepSimulation();
            safety += 1;
        }
    }

    function animate(timestamp) {
        if (!state.lastFrame) state.lastFrame = timestamp;
        const elapsed = Math.min(100, timestamp - state.lastFrame);
        state.lastFrame = timestamp;
        state.visualTime = timestamp;
        simulateElapsed(elapsed);
        if (state.running) render();
        requestAnimationFrame(animate);
    }

    boundaryButtons.forEach(function (button) {
        button.addEventListener("click", function () {
            const boundary = button.dataset.boundary;
            if (state.boundary === boundary) return;
            state.boundary = boundary;
            state.lifecycle = state.generation ? "Evolving" : "Seeded";
            resetHistory();
            setStatus(boundary === "sealed" ? "Glass edge sealed" : "Edges connected");
            updateUi();
            render();
        });
    });

    ruleButtons.forEach(function (button) {
        button.addEventListener("click", function () {
            const rule = button.dataset.rule;
            if (state.rule === rule) return;
            state.rule = rule;
            state.lifecycle = state.generation ? "Evolving" : "Seeded";
            birthCounts.fill(0);
            resetHistory();
            setStatus(rule === "highlife" ? "HighLife rule selected · 6-neighbor births enabled" : "Classic Conway rule selected");
            updateUi();
            render();
        });
    });

    function toggleFullscreen() {
        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else if (board.requestFullscreen) {
            board.requestFullscreen();
        }
    }

    runButton.addEventListener("click", function () {
        state.running = !state.running;
        state.lastFrame = 0;
        setStatus(state.running ? "Simulation running" : "Simulation paused");
        updateUi();
    });
    stepButton.addEventListener("click", function () {
        state.running = false;
        stepSimulation();
    });
    randomizeButton.addEventListener("click", randomizeBoard);
    clearButton.addEventListener("click", function () { clearGrid(true); });
    fullscreenButton.addEventListener("click", toggleFullscreen);
    speedInput.addEventListener("input", function () {
        state.speed = Number(speedInput.value);
        updateUi();
    });
    patternButtons.forEach(function (button) {
        button.addEventListener("click", function () { loadPattern(button.dataset.pattern); });
    });
    eraseBrushButton.addEventListener("click", function () { setEraseBrush(!state.eraseBrush); });

    canvas.addEventListener("pointerdown", function (event) {
        const cell = cellFromPointer(event);
        if (!cell) return;
        if (state.running) {
            state.running = false;
            state.lastFrame = 0;
            setStatus("Simulation paused for editing");
        }
        canvas.setPointerCapture(event.pointerId);
        state.pointerPainting = true;
        state.paintValue = state.eraseBrush ? 0 : grid[indexFor(cell.x, cell.y)] ? 0 : 1;
        setInteractionMode(state.paintValue ? "placing" : "erasing");
        paintCell(event);
    });
    canvas.addEventListener("pointermove", function (event) {
        if (state.pointerPainting) paintCell(event);
        else updateHoveredCell(event);
    });
    canvas.addEventListener("pointerup", function () {
        state.pointerPainting = false;
        setInteractionMode("idle");
        setStatus("Click a cell to edit again");
        render();
    });
    canvas.addEventListener("pointercancel", function () {
        state.pointerPainting = false;
        setInteractionMode("idle");
        setStatus("Click a cell to edit again");
        render();
    });
    canvas.addEventListener("pointerleave", function () {
        if (!state.pointerPainting) {
            state.hoveredCell = null;
            render();
        }
    });
    window.addEventListener("keydown", function (event) {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        const key = event.key.toLowerCase();
        if (key === " ") {
            event.preventDefault();
            runButton.click();
        }
        if (key === "n") stepButton.click();
        if (key === "r") randomizeButton.click();
        if (key === "c") clearButton.click();
        if (key === "f") toggleFullscreen();
        if (key === "e") eraseBrushButton.click();
    });
    window.addEventListener("resize", resizeCanvas);
    document.addEventListener("fullscreenchange", resizeCanvas);

    window.render_game_to_text = function () {
        const liveCells = [];
        for (let y = 0; y < rows && liveCells.length < 18; y += 1) {
            for (let x = 0; x < columns && liveCells.length < 18; x += 1) {
                if (grid[indexFor(x, y)]) liveCells.push([x, y]);
            }
        }
        return JSON.stringify({
            mode: state.running ? "running" : "paused",
            generation: state.generation,
            population: countPopulation(),
            board: { columns: columns, rows: rows, coordinateSystem: "origin top-left; x increases right; y increases down" },
            speed: state.speed,
            boundary: state.boundary,
            rule: state.rule,
            eraseBrush: state.eraseBrush,
            interactionMode: state.interactionMode,
            lifecycle: state.lifecycle,
            status: state.status,
            activePattern: state.activePattern,
            liveCells: liveCells
        });
    };

    window.advanceTime = function (milliseconds) {
        simulateElapsed(milliseconds);
        render();
    };

    loadPattern("pulsar");
    resizeCanvas();
    runButton.click();
    requestAnimationFrame(animate);
}());
