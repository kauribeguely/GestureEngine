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
 * const engine = new GestureEngine(); // auto-enables saved-gesture detection if GestureDetector.js is loaded
 * await engine.init();
 * engine.onUpdate((state) => { ... });
 */

class GestureEngine {
    constructor(gestureJsonPath = undefined) {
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

        // Optional gesture detector
        // - Default behavior: if GestureDetector.js is loaded, auto-load 'gestures.json'
        // - Override path: new GestureEngine('my_gestures.json')
        // - Disable: new GestureEngine(null) or new GestureEngine(false)
        const DetectorCtor = (typeof globalThis !== 'undefined') ? globalThis.GestureDetector : undefined;
        const detectorAvailable = typeof DetectorCtor === 'function';
        const gestureDetectionDisabled = (gestureJsonPath === null || gestureJsonPath === false);
        const gestureJsonPathResolved =
            (typeof gestureJsonPath === 'string' && gestureJsonPath.trim().length > 0)
                ? gestureJsonPath.trim()
                : 'gestures.json';

        this.gestureDetector = (!gestureDetectionDisabled && detectorAvailable)
            ? new DetectorCtor(gestureJsonPathResolved)
            : null;

        // Persistent Live State
        this.liveState = {
            hands: [
                { exists: false, isPinching: false, isThumbDown: false, thumbDownDist: 0, isDoublePinch: false, lastPinchTime: 0, pinchDistance: 1.0, rotation: 0, rotationThumbIndex: 0, position: { x: 0, y: 0, z: 0 }, handedness: 'None', landmarks: null },
                { exists: false, isPinching: false, isThumbDown: false, thumbDownDist: 0, isDoublePinch: false, lastPinchTime: 0, pinchDistance: 1.0, rotation: 0, rotationThumbIndex: 0, position: { x: 0, y: 0, z: 0 }, handedness: 'None', landmarks: null }
            ],
            global: {
                bothIndexesTouching: false,
                indexTouchDistance: 1.0
            }
        };

        this.debugColors = {
            cyan: '#00FFFF',
            orange: '#FFA500',
            magenta: '#FF00FF'
        };

        this.config = {
            clickThreshold: 0.45,
            touchThreshold: 0.45,
            thumbTouchThreshold: 0.8,
            width: 1280,
            height: 720
        };

        // Calibrated values storage
        this.calibratedValues = {
            clickThreshold: null,
            touchThreshold: null,
            thumbTouchThreshold: null
        };

        // Collected measurements for analysis
        this.collectedMeasurements = [];
    }

    /**
     * Initializes the MediaPipe HandLandmarker and starts the internal webcam.
     */
    async init({ videoElement = null, canvasElement = null, width = null, height = null, enableVideoPreview = true, debug = false } = {}) {
        try {
            // Store instance reference for debug UI buttons
            window.gestureEngineInstance = this;
            
            // Initialize gesture detector if configured
            if (this.gestureDetector) {
                await this.gestureDetector.init();
            }
            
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
                this.videoElement.style.border = `2px solid ${this.debugColors.cyan}`;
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
        this.debugPanel.style.color = this.debugColors.cyan;
        this.debugPanel.style.padding = '15px';
        this.debugPanel.style.fontFamily = 'monospace';
        this.debugPanel.style.fontSize = '14px';
        this.debugPanel.style.borderRadius = '8px';
        this.debugPanel.style.zIndex = '9999';
        // this.debugPanel.style.pointerEvents = 'none'; // Lets you click through it
        document.body.appendChild(this.debugPanel);
    }

    _updateDebugUI() {
        if (!this.isDebug || !this.debugPanel) return;
        
        let html = '<h3 style="margin:0 0 10px 0; color:white;">Engine Debug</h3>';
        html += `<div style="color:#aaa; font-size:12px; margin-bottom:8px;">`;
        html += `clickThreshold: <span style="color:${this.debugColors.magenta};">${this.config.clickThreshold}</span> | `;
        html += `touchThreshold: <span style="color:${this.debugColors.magenta};">${this.config.touchThreshold}</span> | `;
        html += `thumbTouchThreshold: <span style="color:${this.debugColors.magenta};">${this.config.thumbTouchThreshold}</span>`;
        html += `</div>`;
        
        this.liveState.hands.forEach((hand, index) => {
            html += `<div style="margin-bottom:10px; padding:8px; border:1px solid rgba(255,255,255,0.15); border-radius:6px;">`;
            html += `<b>Hand ${index}</b> `;
            html += `<span style="color:#888;">(${hand.handedness}${typeof hand.isPhysicalLeft === 'boolean' ? `, physicalLeft=${hand.isPhysicalLeft}` : ''})</span><br>`;

            if (hand.exists) {
                html += `position: <span style="color:${this.debugColors.magenta};">${hand.position.x.toFixed(0)}, ${hand.position.y.toFixed(0)}</span> | z: <span style="color:${this.debugColors.magenta};">${(hand.position.z ?? 0).toFixed(3)}</span><br>`;
                html += `rotation(wrist->middleMCP): <span style="color:${this.debugColors.magenta};">${hand.rotation.toFixed(1)} deg</span> | `;
                html += `rotation(thumbTip->indexTip): <span style="color:${this.debugColors.magenta};">${(hand.rotationThumbIndex ?? 0).toFixed(1)} deg</span><br>`;

                html += `isPinching: <span style="color:${hand.isPinching ? this.debugColors.cyan : this.debugColors.orange}">${hand.isPinching}</span> | `;
                html += `isDoublePinch: <span style="color:${hand.isDoublePinch ? this.debugColors.cyan : this.debugColors.orange}">${hand.isDoublePinch}</span> | `;
                html += `isThumbDown: <span style="color:${hand.isThumbDown ? this.debugColors.cyan : this.debugColors.orange}">${hand.isThumbDown}</span><br>`;
                
                // Store raw distances for display (calculate them again for display purposes)
                const landmarks = hand.landmarks;
                if (landmarks && landmarks.length >= 21) {
                    // Calculate hand size
                    const wristToThumbBase = Math.hypot(
                        landmarks[0].x - landmarks[1].x,
                        landmarks[0].y - landmarks[1].y,
                        (landmarks[0].z || 0) - (landmarks[1].z || 0)
                    );
                    const wristToPinkyBase = Math.hypot(
                        landmarks[0].x - landmarks[17].x,
                        landmarks[0].y - landmarks[17].y,
                        (landmarks[0].z || 0) - (landmarks[17].z || 0)
                    );
                    const thumbMCPToDIP = Math.hypot(
                        landmarks[2].x - landmarks[3].x,
                        landmarks[2].y - landmarks[3].y,
                        (landmarks[2].z || 0) - (landmarks[3].z || 0)
                    );
                    const handSize = (wristToThumbBase + wristToPinkyBase + thumbMCPToDIP) / 3;
                    
                    // Raw pinch distance
                    const thumbTip = landmarks[4];
                    const indexTip = landmarks[8];
                    const rawPinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y, (thumbTip.z || 0) - (indexTip.z || 0));
                    
                    // Raw thumb down distance
                    const thumbTip4 = landmarks[4];
                    const indexMCP5 = landmarks[5];
                    const rawThumbDownDist = Math.hypot(thumbTip4.x - indexMCP5.x, thumbTip4.y - indexMCP5.y, (thumbTip4.z || 0) - (indexMCP5.z || 0));
                    
                    html += `pinchDist: <span style="color:${this.debugColors.magenta};">${hand.pinchDistance.toFixed(4)}</span> (raw: ${rawPinchDist.toFixed(4)})<br>`;
                    html += `thumbDownDist: <span style="color:${this.debugColors.magenta};">${hand.thumbDownDist.toFixed(4)}</span> (raw: ${rawThumbDownDist.toFixed(4)})<br>`;
                    
                    html += `handSize: ${handSize.toFixed(4)} | landmarks: ${landmarks.length}<br>`;
                    html += `lastPinchTime: <span style="color:#888;">${hand.lastPinchTime || 0}</span><br>`;
                } else {
                    html += `<span style="color:#888;">landmarks: none</span><br>`;
                }
            } else {
                html += `<i style="color:#888;">No hand detected</i><br>`;
            }

            html += `</div>`;
        });
        
        // Show dual-hand index touch distance
        if (this.liveState.hands[0].exists && this.liveState.hands[1].exists) {
            html += `<b>Dual Hand</b><br>`;
            html += `bothIndexesTouching: <span style="color:${this.liveState.global.bothIndexesTouching ? this.debugColors.cyan : this.debugColors.orange}">${this.liveState.global.bothIndexesTouching}</span><br>`;
            
            // Raw index distance
            const index1 = this.liveState.hands[0].landmarks[8];
            const index2 = this.liveState.hands[1].landmarks[8];
            const rawIndexDist = Math.hypot(index1.x - index2.x, index1.y - index2.y, (index1.z || 0) - (index2.z || 0));
            
            html += `indexTouchDistance: <span style="color:${this.debugColors.magenta};">${this.liveState.global.indexTouchDistance.toFixed(4)}</span> (raw: ${rawIndexDist.toFixed(4)})<br>`;
            const handDistPx = this.getDistanceBetweenHands();
            if (typeof handDistPx === 'number') {
                html += `distanceBetweenHands(px): <span style="color:${this.debugColors.magenta};">${handDistPx.toFixed(0)}</span><br>`;
            }
        }
        
        // Add gesture detector debug info if available
        if (this.gestureDetector) {
            html += `<div style="background:rgba(50,0,50,0.25); padding:10px; margin-top:10px; border-radius:4px; border:1px solid ${this.debugColors.magenta};">`;
            html += this.gestureDetector.getDebugHtml();
            html += `</div>`;
        }
        
        if (!this.liveState.hands[0].exists && !this.liveState.hands[1].exists) {
            html += "<i>No hands detected</i>";
        }
        
        this.debugPanel.innerHTML = html;
    }

    printMeasurement(label, normalized, raw) {
        const entry = `${label}: ${normalized.toFixed(4)} (raw: ${raw.toFixed(4)})`;
        this.collectedMeasurements.push(entry);
        console.log(`Added: ${entry}`);
    }

    copyColl() {
        const text = this.collectedMeasurements.join('\n');
        navigator.clipboard.writeText(text).then(() => {
            console.log('Measurements copied to clipboard');
        }).catch(err => {
            console.error('Failed to copy:', err);
        });
    }

    /**
     * Get the top detected gesture for a hand
     * @param {number} handIndex - 0 for left, 1 for right
     * @returns {Object|null} Top match { name, similarity } or null
     */
    getDetectedGesture(handIndex) {
        if (!this.gestureDetector) return null;
        if (handIndex === 0) return this.gestureDetector.lastDetectionResults.lastLeftMatch;
        if (handIndex === 1) return this.gestureDetector.lastDetectionResults.lastRightMatch;
        return null;
    }

    /**
     * Get all detected gestures for a hand
     * @param {number} handIndex - 0 for left, 1 for right
     * @returns {Array} Array of matches [{ name, similarity }, ...]
     */
    getDetectedGestures(handIndex) {
        if (!this.gestureDetector) return [];
        if (handIndex === 0) return this.gestureDetector.lastDetectionResults.leftHand;
        if (handIndex === 1) return this.gestureDetector.lastDetectionResults.rightHand;
        return [];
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

                // Calculate hand size for normalized detection (independent of camera distance)
                // Average of wrist-to-thumb-base and wrist-to-pinky-base and thumb-MCP-to-thumb-DIP distances
                const wristToThumbBase = Math.hypot(
                    landmarks[0].x - landmarks[1].x,
                    landmarks[0].y - landmarks[1].y,
                    (landmarks[0].z || 0) - (landmarks[1].z || 0)
                );
                const wristToPinkyBase = Math.hypot(
                    landmarks[0].x - landmarks[17].x,
                    landmarks[0].y - landmarks[17].y,
                    (landmarks[0].z || 0) - (landmarks[17].z || 0)
                );
                // Thumb MCP (2) to Thumb DIP (3) - helps offset y-rotation fluctuations
                const thumbMCPToDIP = Math.hypot(
                    landmarks[2].x - landmarks[3].x,
                    landmarks[2].y - landmarks[3].y,
                    (landmarks[2].z || 0) - (landmarks[3].z || 0)
                );
                const handSize = (wristToThumbBase + wristToPinkyBase + thumbMCPToDIP) / 3;

                // Position (Midpoint of Thumb Tip and Index Tip for accurate interaction)
                const thumbTip = landmarks[4];
                const indexTip = landmarks[8];
                state.position = {
                    x: ((thumbTip.x + indexTip.x) / 2) * window.innerWidth,
                    y: ((thumbTip.y + indexTip.y) / 2) * window.innerHeight,
                    z: (thumbTip.z + indexTip.z) / 2
                };

                // Pinch detection (Thumb 4 -> Index 8) - normalized by hand size
                const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y, (thumbTip.z || 0) - (indexTip.z || 0));
                const normalizedPinchDist = handSize > 0 ? pinchDist / handSize : pinchDist;
                state.pinchDistance = normalizedPinchDist;

                const isPinchingNow = normalizedPinchDist < this.config.clickThreshold;
                if (isPinchingNow && !state.isPinching) {
                    const now = Date.now();
                    state.isDoublePinch = (now - state.lastPinchTime < 400);
                    state.lastPinchTime = now;
                } else if (!isPinchingNow) {
                    state.isDoublePinch = false;
                }
                state.isPinching = isPinchingNow;

                // Thumb Down detection (Thumb Tip 4 -> Index Knuckle 5) - normalized by hand size
                const thumbTip4 = landmarks[4];
                const indexMCP5 = landmarks[5];
                
                const thumbDownDist = Math.hypot(thumbTip4.x - indexMCP5.x, thumbTip4.y - indexMCP5.y, (thumbTip4.z || 0) - (indexMCP5.z || 0));
                const normalizedThumbDownDist = handSize > 0 ? thumbDownDist / handSize : thumbDownDist;
                
                state.thumbDownDist = normalizedThumbDownDist;
                state.isThumbDown = normalizedThumbDownDist < this.config.thumbTouchThreshold;

                // Rotation (Wrist 0 -> Middle MCP 9)
                const wrist = landmarks[0];
                const middleMCP = landmarks[9];
                const dy = middleMCP.y - wrist.y;
                const dx = middleMCP.x - wrist.x;
                let angle = Math.atan2(dy, dx) * (180 / Math.PI);
                angle = (angle + 90 + 360) % 360; // Upward hand = 0deg (was 270deg)
                state.rotation = angle;

                // Rotation 2 (Thumb Tip 4 -> Index Tip 8)
                const dy2 = indexTip.y - thumbTip.y;
                const dx2 = indexTip.x - thumbTip.x;
                let angle2 = Math.atan2(dy2, dx2) * (180 / Math.PI);
                angle2 = (angle2 + 90 + 360) % 360; // Upward vector = 0deg (was 270deg)
                state.rotationThumbIndex = angle2;
            });

            // Global Combinatorial Logic (Dual Hand)
            if (results.landmarks.length === 2) {
                const index1 = results.landmarks[0][8];
                const index2 = results.landmarks[1][8];
                
                // Calculate hand sizes for both hands
                const handSize1 = (() => {
                    const wristToThumb = Math.hypot(
                        results.landmarks[0][0].x - results.landmarks[0][1].x,
                        results.landmarks[0][0].y - results.landmarks[0][1].y,
                        (results.landmarks[0][0].z || 0) - (results.landmarks[0][1].z || 0)
                    );
                    const wristToPinky = Math.hypot(
                        results.landmarks[0][0].x - results.landmarks[0][17].x,
                        results.landmarks[0][0].y - results.landmarks[0][17].y,
                        (results.landmarks[0][0].z || 0) - (results.landmarks[0][17].z || 0)
                    );
                    const thumbMCPToDIP = Math.hypot(
                        results.landmarks[0][2].x - results.landmarks[0][3].x,
                        results.landmarks[0][2].y - results.landmarks[0][3].y,
                        (results.landmarks[0][2].z || 0) - (results.landmarks[0][3].z || 0)
                    );
                    return (wristToThumb + wristToPinky + thumbMCPToDIP) / 3;
                })();

                const handSize2 = (() => {
                    const wristToThumb = Math.hypot(
                        results.landmarks[1][0].x - results.landmarks[1][1].x,
                        results.landmarks[1][0].y - results.landmarks[1][1].y,
                        (results.landmarks[1][0].z || 0) - (results.landmarks[1][1].z || 0)
                    );
                    const wristToPinky = Math.hypot(
                        results.landmarks[1][0].x - results.landmarks[1][17].x,
                        results.landmarks[1][0].y - results.landmarks[1][17].y,
                        (results.landmarks[1][0].z || 0) - (results.landmarks[1][17].z || 0)
                    );
                    const thumbMCPToDIP = Math.hypot(
                        results.landmarks[1][2].x - results.landmarks[1][3].x,
                        results.landmarks[1][2].y - results.landmarks[1][3].y,
                        (results.landmarks[1][2].z || 0) - (results.landmarks[1][3].z || 0)
                    );
                    return (wristToThumb + wristToPinky + thumbMCPToDIP) / 3;
                })();

                const avgHandSize = (handSize1 + handSize2) / 2;
                const dist = Math.hypot(index1.x - index2.x, index1.y - index2.y, (index1.z || 0) - (index2.z || 0));
                const normalizedIndexDistance = avgHandSize > 0 ? dist / avgHandSize : dist;
                
                this.liveState.global.indexTouchDistance = normalizedIndexDistance;
                this.liveState.global.bothIndexesTouching = normalizedIndexDistance < this.config.touchThreshold;
            } else {
                this.liveState.global.bothIndexesTouching = false;
            }

            // Update gesture detector after state is built
            if (this.gestureDetector) {
                this.gestureDetector.updateDetectionForState(this.liveState);
            }

            this._updateDebugUI(); 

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

        // Draw hand landmarks from liveState (which has processed/mirrored landmarks)
        if (this.isDebug && this.liveState && this.liveState.hands) {
            this.liveState.hands.forEach((hand, index) => {
                if (!hand.exists || !hand.landmarks || hand.landmarks.length === 0) return;
                
                const color = hand.handedness === 'Left' ? this.debugColors.cyan : this.debugColors.orange;
                const landmarks = hand.landmarks;
                
                // Reset graphics state
                ctx.globalAlpha = 1.0;
                ctx.setLineDash([]);
                
                // Draw connections between landmarks
                if (window.HAND_CONNECTIONS) {
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 2;
                    
                    try {
                        // HAND_CONNECTIONS might be an array or iterable
                        const connections = Array.from(window.HAND_CONNECTIONS);
                        for (let i = 0; i < connections.length; i++) {
                            const connection = connections[i];
                            const start = connection[0];
                            const end = connection[1];
                            
                            if (landmarks[start] && landmarks[end]) {
                                const x1 = (1 - landmarks[start].x) * w;
                                const y1 = landmarks[start].y * h;
                                const x2 = (1 - landmarks[end].x) * w;
                                const y2 = landmarks[end].y * h;
                                
                                ctx.beginPath();
                                ctx.moveTo(x1, y1);
                                ctx.lineTo(x2, y2);
                                ctx.stroke();
                            }
                        }
                    } catch (e) {
                        // Silently skip if HAND_CONNECTIONS format is unexpected
                    }
                }
                
                // Draw wrist base as a square
                if (landmarks[0]) {
                    const wristX = (1 - landmarks[0].x) * w;
                    const wristY = landmarks[0].y * h;
                    const squareSize = 20;
                    
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 2;
                    ctx.strokeRect(wristX - squareSize/2, wristY - squareSize/2, squareSize, squareSize);
                }
                
                // Draw finger lines: 3 connections per finger (between all knuckles)
                // Fingers: Thumb (1-4), Index (5-8), Middle (9-12), Ring (13-16), Pinky (17-20)
                const fingerBases = [1, 5, 9, 13, 17];
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                
                for (let i = 0; i < fingerBases.length; i++) {
                    const base = fingerBases[i];
                    
                    // Draw 3 connections: base->joint1, joint1->joint2, joint2->tip
                    for (let j = 0; j < 3; j++) {
                        const start = base + j;
                        const end = base + j + 1;
                        
                        if (landmarks[start] && landmarks[end]) {
                            const x1 = (1 - landmarks[start].x) * w;
                            const y1 = landmarks[start].y * h;
                            const x2 = (1 - landmarks[end].x) * w;
                            const y2 = landmarks[end].y * h;
                            
                            ctx.beginPath();
                            ctx.moveTo(x1, y1);
                            ctx.lineTo(x2, y2);
                            ctx.stroke();
                        }
                    }
                }

                // Draw rotation vectors
                const toCanvas = (i) => {
                    const lm = landmarks[i];
                    if (!lm) return null;
                    return { x: (1 - lm.x) * w, y: lm.y * h };
                };

                const wristPt = toCanvas(0);
                const middleMCPPt = toCanvas(9);
                if (wristPt && middleMCPPt) {
                    ctx.strokeStyle = this.debugColors.magenta;
                    ctx.lineWidth = 2;
                    ctx.globalAlpha = 0.9;
                    ctx.beginPath();
                    ctx.moveTo(wristPt.x, wristPt.y);
                    ctx.lineTo(middleMCPPt.x, middleMCPPt.y);
                    ctx.stroke();

                    const midX = (wristPt.x + middleMCPPt.x) / 2;
                    const midY = (wristPt.y + middleMCPPt.y) / 2;
                    ctx.fillStyle = this.debugColors.magenta;
                    ctx.globalAlpha = 0.95;
                    ctx.beginPath();
                    ctx.arc(midX, midY, 5, 0, 2 * Math.PI);
                    ctx.fill();
                    ctx.strokeStyle = '#000';
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }

                const thumbTipPt = toCanvas(4);
                const indexTipPt = toCanvas(8);
                if (thumbTipPt && indexTipPt) {
                    ctx.strokeStyle = this.debugColors.cyan;
                    ctx.lineWidth = 2;
                    ctx.globalAlpha = 0.9;
                    ctx.beginPath();
                    ctx.moveTo(thumbTipPt.x, thumbTipPt.y);
                    ctx.lineTo(indexTipPt.x, indexTipPt.y);
                    ctx.stroke();

                    const midX = (thumbTipPt.x + indexTipPt.x) / 2;
                    const midY = (thumbTipPt.y + indexTipPt.y) / 2;
                    ctx.fillStyle = this.debugColors.cyan;
                    ctx.globalAlpha = 0.95;
                    ctx.beginPath();
                    ctx.arc(midX, midY, 5, 0, 2 * Math.PI);
                    ctx.fill();
                    ctx.strokeStyle = '#000';
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }
                
                // Draw landmark dots
                for (let i = 0; i < landmarks.length; i++) {
                    const landmark = landmarks[i];
                    if (landmark) {
                        const x = (1 - landmark.x) * w;
                        const y = landmark.y * h;
                        
                        // Draw filled circle
                        ctx.fillStyle = color;
                        ctx.globalAlpha = 1.0;
                        ctx.beginPath();
                        ctx.arc(x, y, 4, 0, 2 * Math.PI);
                        ctx.fill();
                        
                        // Draw outline
                        ctx.strokeStyle = '#fff';
                        ctx.lineWidth = 1;
                        ctx.stroke();
                    }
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
