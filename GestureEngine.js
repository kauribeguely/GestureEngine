/**
 * @fileoverview GestureEngine - A standalone, headless, self-starting MediaPipe hand tracking and gesture detection engine.
 * @version 1.0.0
 * 
 * Capabilities:
 * - Real-time hand tracking (up to 2 hands) using MediaPipe Tasks API.
 * - Persistent Live State management for both hands (isPinching, rotation, position).
 * - Active Zone checking (isHandInVolume) for 3D coordinate-based interactions.
 * - Self-starting initialization and webcam management.
 * - Per-hand parity (Left/Right) mapping.
 * 
 * Usage:
 * const engine = new GestureEngine();
 * await engine.init();
 * engine.onUpdate((state) => { ... });
 */

class GestureEngine {
    constructor() {
        this.handLandmarker = null;
        this.video = null;
        this.lastVideoTime = -1;
        this.isRunning = false;
        this.onUpdateCallback = null;

        this.videoElement = null;
        this.canvasElement = null;
        this.canvasCtx = null;
        this.isExternalVideo = false;
        this.enableVideoPreview = false;
        this.isDebug = false;
        this.debugPanel = null;

        // Persistent Live State
        this.liveState = {
            hands: [
                { exists: false, isPinching: false, isThumbDown: false, thumbDownDist: 0, isDoublePinch: false, lastPinchTime: 0, pinchDistance: 1.0, rotation: 0, position: { x: 0, y: 0, z: 0 }, handedness: 'None', landmarks: null },
                { exists: false, isPinching: false, isThumbDown: false, thumbDownDist: 0, isDoublePinch: false, lastPinchTime: 0, pinchDistance: 1.0, rotation: 0, position: { x: 0, y: 0, z: 0 }, handedness: 'None', landmarks: null }
            ],
            global: {
                bothIndexesTouching: false,
                indexTouchDistance: 1.0
            }
        };

        this.config = {
            clickThreshold: 0.06,
            touchThreshold: 0.06,
            thumbTouchThreshold: 0.12,
            width: 1280,
            height: 720
        };
    }

    /**
     * Initializes the MediaPipe HandLandmarker and starts the internal webcam.
     */
    async init({ videoElement = null, canvasElement = null, width = null, height = null, enableVideoPreview = true, debug = false } = {}) {
        try {
            this.isDebug = debug;
            if (this.isDebug) this._initDebugUI();
            if (width) this.config.width = width;
            if (height) this.config.height = height;
            this.enableVideoPreview = enableVideoPreview;

            this.videoElement = videoElement || document.querySelector('.input_video') || null;
            this.canvasElement = canvasElement || document.querySelector('.output_canvas') || null;
            this.canvasCtx = this.canvasElement ? this.canvasElement.getContext('2d') : null;
            this.isExternalVideo = !!this.videoElement;

            if (!this.videoElement && this.enableVideoPreview) {
                // create autofeed markup + overlay (visible feed by default for preview)
                this.videoElement = document.createElement('video');
                this.videoElement.className = 'input_video';
                this.videoElement.style.position = 'absolute';
                this.videoElement.style.top = '5px';
                this.videoElement.style.left = '5px';
                this.videoElement.style.width = '320px';
                this.videoElement.style.height = '240px';
                // this.videoElement.style.zIndex = '1000';
                this.videoElement.style.border = '2px solid #0f0';
                this.videoElement.style.display = 'none';
                this.videoElement.style.transform = 'scale(-1, 1)';

                this.videoElement.setAttribute('playsinline', '');
                this.videoElement.setAttribute('autoplay', '');
                this.videoElement.muted = true;
                document.body.appendChild(this.videoElement);

                this.canvasElement = this.canvasElement || document.createElement('canvas');
                this.canvasElement.className = 'output_canvas';
                this.canvasElement.style.position = 'absolute';
                this.canvasElement.style.top = '0';
                this.canvasElement.style.left = '0';
                this.canvasElement.style.width = '100vw';
                this.canvasElement.style.height = '100vh';
                this.canvasElement.style.pointerEvents = 'none';
                // this.canvasElement.style.zIndex = '999';
                this.canvasElement.style.transform = 'scale(-1, 1)';

                document.body.appendChild(this.canvasElement);
                this.canvasCtx = this.canvasElement.getContext('2d');
            }

            this.canvasElement = canvasElement || document.querySelector('.output_canvas') || null;
            if (this.enableVideoPreview && this.videoElement) {
                this.videoElement.style.display = 'block';
                this.videoElement.style.visibility = 'visible';
            }
            if (this.enableVideoPreview && this.canvasElement) {
                this.canvasElement.style.display = 'block';
                this.canvasElement.style.visibility = 'visible';
            }
            this.canvasCtx = this.canvasElement ? this.canvasElement.getContext('2d') : null;
            this.isExternalVideo = !!this.videoElement;

            // Dynamically load MediaPipe Tasks Vision
            // We use the ES module version of Tasks Vision
            const visionModule = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest");
            const HandLandmarker = visionModule.HandLandmarker;
            const FilesetResolver = visionModule.FilesetResolver;

            window.HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;

            // Inject drawing_utils.js if not already present (required for "everything required" mandate)
            if (!window.drawConnectors && !document.querySelector('script[src*="drawing_utils"]')) {
                const script = document.createElement('script');
                script.src = "https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js";
                script.crossOrigin = "anonymous";
                document.head.appendChild(script);
                await new Promise(resolve => script.onload = resolve);
            }

            const vision = await FilesetResolver.forVisionTasks(
                "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
            );
            this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
                baseOptions: {
                    modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
                    delegate: "GPU"
                },
                runningMode: "VIDEO",
                numHands: 2,
                minHandDetectionConfidence: 0.7,
                minHandPresenceConfidence: 0.7,
                minTrackingConfidence: 0.7
            });

            await this._initVideo();
            this.isRunning = true;
            this._loop();
            console.log("GestureEngine: Initialized successfully with MediaPipe loader.");
        } catch (error) {
            console.error("GestureEngine: Initialization failed:", error);
        }
    }

    async _initVideo() {
        // 1. Assign the target video element
        this.video = this.videoElement || document.createElement('video');
        this.video.setAttribute('autoplay', '');
        this.video.setAttribute('playsinline', '');
        this.video.muted = true;

        // 2. THE FIX: If the video doesn't have a stream yet, ask for the webcam!
        if (!this.video.srcObject && !this.video.src) {
            try {
                const constraints = {
                    video: { width: this.config.width, height: this.config.height }
                };
                const stream = await navigator.mediaDevices.getUserMedia(constraints);
                this.video.srcObject = stream;
            } catch (err) {
                console.error("GestureEngine: Webcam access denied or unavailable.", err);
                return; // Stop here if user denies camera
            }
        }

        // 3. Wait for the video to load metadata, size the canvas, and resolve
        return new Promise((resolve) => {
            const onReady = () => {
                this.video.play().catch(err => console.warn('GestureEngine: Play error', err));
                if (this.canvasElement) {
                    this.canvasElement.width = this.video.videoWidth || this.config.width;
                    this.canvasElement.height = this.video.videoHeight || this.config.height;
                }
                resolve();
            };

            // If it's already loaded, run immediately, otherwise wait for event
            if (this.video.readyState >= 2) {
                onReady();
            } else {
                this.video.onloadedmetadata = onReady;
            }
        });
    }

    _initDebugUI() {
        this.debugPanel = document.createElement('div');
        this.debugPanel.style.position = 'absolute';
        this.debugPanel.style.top = '10px';
        this.debugPanel.style.right = '10px';
        this.debugPanel.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
        this.debugPanel.style.color = '#00FF00';
        this.debugPanel.style.padding = '15px';
        this.debugPanel.style.fontFamily = 'monospace';
        this.debugPanel.style.fontSize = '14px';
        this.debugPanel.style.borderRadius = '8px';
        this.debugPanel.style.zIndex = '9999';
        this.debugPanel.style.pointerEvents = 'none'; // Lets you click through it
        document.body.appendChild(this.debugPanel);
    }

    _updateDebugUI() {
        if (!this.isDebug || !this.debugPanel) return;
        
        let html = '<h3 style="margin:0 0 10px 0; color:white;">Engine Debug</h3>';
        
        this.liveState.hands.forEach((hand, index) => {
            if (hand.exists) {
                html += `<b>Hand ${index} (${hand.handedness})</b><br>`;
                html += `isThumbDown: <span style="color:${hand.isThumbDown ? '#0f0' : '#f00'}">${hand.isThumbDown}</span><br>`;
                // Outputting thumbDownDist so you can calibrate your config threshold!
                html += `thumbDownDist: ${hand.thumbDownDist.toFixed(4)}<br>`;
                html += `pinchDist: ${hand.pinchDistance.toFixed(4)}<br><br>`;
            }
        });
        
        if (!this.liveState.hands[0].exists && !this.liveState.hands[1].exists) {
            html += "<i>No hands detected</i>";
        }
        
        this.debugPanel.innerHTML = html;
    }

    _loop() {
        if (!this.isRunning) return;

        const startTimeMs = performance.now();
        if (this.lastVideoTime !== this.video.currentTime) {
            this.lastVideoTime = this.video.currentTime;
            const results = this.handLandmarker.detectForVideo(this.video, startTimeMs);
            this._processResults(results);
            this._renderOverlay(results);
        }

        requestAnimationFrame(() => this._loop());
    }

    _processResults(results) {
        // Reset state for non-detected hands
        this.liveState.hands.forEach(h => h.exists = false);

        if (results.landmarks && results.landmarks.length > 0) {
            results.landmarks.forEach((rawLandmarks, index) => {
                const handedness = results.handednesses[index][0].categoryName; // "Left" or "Right"
                // MediaPipe Tasks usually returns the corrected handedness.
                const isPhysicalLeft = handedness === 'Left';
                const handIndex = index; // We map them as they come for simplicity, but script.js might need specific logic

                // Mirror the X coordinate for all landmarks to align with true physical DOM coordinates
                const landmarks = rawLandmarks.map(lm => ({ ...lm, x: 1 - lm.x }));

                const state = this.liveState.hands[index];

                state.exists = true;
                state.isPhysicalLeft = isPhysicalLeft;
                state.handedness = handedness;
                state.landmarks = landmarks;

                // Position (Midpoint of Thumb Tip and Index Tip for accurate interaction)
                const thumbTip = landmarks[4];
                const indexTip = landmarks[8];
                state.position = {
                    x: ((thumbTip.x + indexTip.x) / 2) * window.innerWidth,
                    y: ((thumbTip.y + indexTip.y) / 2) * window.innerHeight,
                    z: (thumbTip.z + indexTip.z) / 2
                };

                // Pinch detection (Thumb 4 -> Index 8)
                const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
                state.pinchDistance = pinchDist;

                const isPinchingNow = pinchDist < this.config.clickThreshold;
                if (isPinchingNow && !state.isPinching) {
                    const now = Date.now();
                    state.isDoublePinch = (now - state.lastPinchTime < 400);
                    state.lastPinchTime = now;
                } else if (!isPinchingNow) {
                    state.isDoublePinch = false;
                }
                state.isPinching = isPinchingNow;

                // Thumb Down detection (Thumb Tip 4 -> Pinky MCP 17)
                // This detects when the thumb is pulled in towards the palm/hand
                const thumbTip4 = landmarks[4];
                const indexMCP5 = landmarks[5]; // Changed from Pinky (17) to Index Knuckle (5)
                
                // Calculate distance using hypotenuse (standard 2D distance formula)
                const thumbDownDist = Math.hypot(thumbTip4.x - indexMCP5.x, thumbTip4.y - indexMCP5.y);
                
                state.thumbDownDist = thumbDownDist;
                state.isThumbDown = thumbDownDist < this.config.thumbTouchThreshold;

                // Rotation (Wrist 0 -> Middle MCP 9)
                const wrist = landmarks[0];
                const middleMCP = landmarks[9];
                const dy = middleMCP.y - wrist.y;
                const dx = middleMCP.x - wrist.x;
                let angle = Math.atan2(dy, dx) * (180 / Math.PI);
                if (angle < 0) angle += 360;
                state.rotation = angle;
            });

            // Global Combinatorial Logic (Dual Hand)
            if (results.landmarks.length === 2) {
                const index1 = results.landmarks[0][8];
                const index2 = results.landmarks[1][8];
                const dist = Math.hypot(index1.x - index2.x, index1.y - index2.y);
                this.liveState.global.indexTouchDistance = dist;
                this.liveState.global.bothIndexesTouching = dist < this.config.touchThreshold;
            } else {
                this.liveState.global.bothIndexesTouching = false;
            }

            this._updateDebugUI(); // <--- ADD THIS LINE

            if (this.onUpdateCallback) {
                this.onUpdateCallback(this.liveState);
            }
        }

        if (this.onUpdateCallback) {
            this.onUpdateCallback(this.liveState);
        }
    }

    _renderOverlay(results) {
        if (!this.canvasCtx || !this.canvasElement || !this.video) return;
        const ctx = this.canvasCtx;

        // Match canvas dimensions to video source
        this.canvasElement.width = this.video.videoWidth || this.config.width;
        this.canvasElement.height = this.video.videoHeight || this.config.height;

        const w = this.canvasElement.width;
        const h = this.canvasElement.height;

        ctx.save();
        ctx.clearRect(0, 0, w, h);

        // Draw Video Frame
        ctx.drawImage(this.video, 0, 0, w, h);

        // Apply dark overlay
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.fillRect(0, 0, w, h);

        // Draw hand landmarks and connections
        if (this.isDebug && results && results.landmarks && Array.isArray(results.landmarks)) {
            results.landmarks.forEach((landmarks, index) => {
                const color = index === 0 ? '#00FF00' : '#FF0000';
                try {
                    if (window.drawConnectors) {
                        window.drawConnectors(ctx, landmarks, window.HAND_CONNECTIONS || [], { color, lineWidth: 2 });
                        window.drawLandmarks(ctx, landmarks, { color, lineWidth: 1 });
                    } else if (window.drawLandmarks) {
                        window.drawLandmarks(ctx, landmarks, { color, lineWidth: 1 });
                    }
                } catch (err) {
                    // ignored: might not have drawing utils loaded in fallback mode
                }
            });
        }

        ctx.restore();
    }

    /**
     * Checks if a specific hand's center is within a defined 3D volume.
     * @param {number} handIndex - Index of the hand (0 or 1).
     * @param {Object} volume - { minX, maxX, minY, maxY, minZ, maxZ } in pixels/normalized for Z.
     * @returns {boolean}
     */
    isHandInVolume(handIndex, volume) {
        const hand = this.liveState.hands[handIndex];
        if (!hand || !hand.exists) return false;

        const { x, y, z } = hand.position;
        // Z is normalized from MediaPipe (-1 to 1 usually, around 0 is focal plane)
        return (
            x >= volume.minX && x <= volume.maxX &&
            y >= volume.minY && y <= volume.maxY &&
            z >= volume.minZ && z <= volume.maxZ
        );
    }

    /**
     * Registers a callback for real-time state updates.
     * @param {Function} callback 
     */
    onUpdate(callback) {
        this.onUpdateCallback = callback;
    }

    /**
     * Returns the current live state.
     * @returns {Object}
     */
    getState() {
        return this.liveState;
    }

    /**
     * Returns the raw video element used by the engine.
     * Helpful for drawing debug overlays if needed.
     */
    getVideo() {
        return this.video;
    }

    // --- Reusable Gesture Utilities ---

    /**
     * Helper to get the 2D screen distance between the two hands based on their positions.
     * @returns {number|null} Distance in pixels, or null if both hands aren't detected.
     */
    getDistanceBetweenHands() {
        const h1 = this.liveState.hands[0];
        const h2 = this.liveState.hands[1];
        if (h1.exists && h2.exists) {
            return Math.hypot(h1.position.x - h2.position.x, h1.position.y - h2.position.y);
        }
        return null;
    }

    /**
     * Helper to get DOM elements currently at a specific hand's position.
     * @param {number} handIndex - Index of the hand (0 or 1).
     * @returns {Element[]} Array of DOM elements at that position.
     */
    getElementsAtHand(handIndex) {
        const hand = this.liveState.hands[handIndex];
        if (!hand || !hand.exists) return [];
        return document.elementsFromPoint(hand.position.x, hand.position.y);
    }

    /**
     * Helper to calculate the 2D angle between two points in degrees.
     * @param {Object} p1 - {x, y}
     * @param {Object} p2 - {x, y}
     * @returns {number} Angle in degrees.
     */
    getAngleBetweenPoints(p1, p2) {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        return Math.atan2(dy, dx) * (180 / Math.PI);
    }
}

window.GestureEngine = GestureEngine;
