/**
 * @fileoverview GestureDetector - Add-on library for GestureEngine that loads and matches saved gestures
 * @version 1.0.0
 * 
 * Usage:
 * const detector = new GestureDetector('gestures.json');
 * await detector.init();
 * const matches = detector.getMatchesForLandmarks(landmarks);
 * const topMatch = detector.getDetectedSavedGesture(landmarks);
 * const debugHtml = detector.getDebugHtml();
 */

class GestureDetector {
    constructor(gestureJsonPath = 'gestures.json') {
        this.gestureJsonPath = gestureJsonPath;
        this.savedGestures = [];
        this.lastDetectionResults = {
            leftHand: [],
            rightHand: [],
            lastLeftMatch: null,
            lastRightMatch: null
        };

        // Key points mapping (same as gesture_recorder.html)
        this.KEY_POINTS = {
            wrist: 0,
            thumbCMC: 1,
            thumbMCP: 2,
            thumbIP: 3,
            thumbTip: 4,
            indexMCP: 5,
            indexPIP: 6,
            indexDIP: 7,
            indexTip: 8,
            middleMCP: 9,
            middlePIP: 10,
            middleDIP: 11,
            middleTip: 12,
            ringMCP: 13,
            ringPIP: 14,
            ringDIP: 15,
            ringTip: 16,
            pinkyMCP: 17,
            pinkyPIP: 18,
            pinkyDIP: 19,
            pinkyTip: 20
        };
    }

    /**
     * Load gestures from JSON file
     */
    async init() {
        try {
            const response = await fetch(this.gestureJsonPath);
            if (response.ok) {
                this.savedGestures = await response.json();
                console.log(`GestureDetector: Loaded ${this.savedGestures.length} gestures from ${this.gestureJsonPath}`);
            } else {
                console.warn(`GestureDetector: Could not find ${this.gestureJsonPath}, starting with empty gesture list`);
                this.savedGestures = [];
            }
        } catch (err) {
            console.warn(`GestureDetector: Failed to load gestures:`, err);
            this.savedGestures = [];
        }
    }

    /**
     * Calculate distance between two landmarks (3D)
     */
    dist(p1, p2) {
        return Math.hypot(p1.x - p2.x, p1.y - p2.y, (p1.z || 0) - (p2.z || 0));
    }

    /**
     * Extract normalized distance signature from landmarks
     */
    getDistanceSignature(landmarks) {
        if (!landmarks || landmarks.length < 21) return null;

        const sig = {};
        const points = this.KEY_POINTS;

        // Calculate hand size as average of wrist-to-thumb-base, wrist-to-pinky-base, and thumb-MCP-to-DIP
        const wristToThumbBase = this.dist(landmarks[0], landmarks[1]);
        const wristToPinkyBase = this.dist(landmarks[0], landmarks[17]);
        const thumbMCPToDIP = this.dist(landmarks[2], landmarks[3]);
        const handSize = (wristToThumbBase + wristToPinkyBase + thumbMCPToDIP) / 3;

        if (handSize === 0) return null;

        // Normalized distances (as fraction of hand size)
        sig.thumbToIndex = this.dist(landmarks[points.thumbTip], landmarks[points.indexTip]) / handSize;
        sig.indexToMiddle = this.dist(landmarks[points.indexTip], landmarks[points.middleTip]) / handSize;
        sig.middleToRing = this.dist(landmarks[points.middleTip], landmarks[points.ringTip]) / handSize;
        sig.ringToPinky = this.dist(landmarks[points.ringTip], landmarks[points.pinkyTip]) / handSize;
        sig.wristToThumb = this.dist(landmarks[points.wrist], landmarks[points.thumbTip]) / handSize;
        sig.wristToIndex = this.dist(landmarks[points.wrist], landmarks[points.indexTip]) / handSize;
        sig.wristToMiddle = this.dist(landmarks[points.wrist], landmarks[points.middleTip]) / handSize;
        sig.wristToPinky = this.dist(landmarks[points.wrist], landmarks[points.pinkyTip]) / handSize;
        sig.thumbToMiddle = this.dist(landmarks[points.thumbTip], landmarks[points.middleTip]) / handSize;
        sig.indexToPinky = this.dist(landmarks[points.indexTip], landmarks[points.pinkyTip]) / handSize;
        sig.thumbToIndexKnuckle = this.dist(landmarks[4], landmarks[5]) / handSize;

        return sig;
    }

    /**
     * Calculate similarity between two signatures (0-100%)
     */
    calculateSimilarity(sig1, sig2) {
        if (!sig1 || !sig2) return 0;

        let totalWeightedError = 0;
        let totalWeight = 0;

        for (const key in sig1) {
            const val1 = sig1[key];
            const val2 = sig2[key];
            if (Math.max(val1, val2) > 0) {
                const error = Math.abs(val1 - val2) / Math.max(val1, val2);
                const weight = (key === 'thumbToIndexKnuckle') ? 3 : 1;
                totalWeightedError += error * weight;
                totalWeight += weight;
            }
        }

        const avgError = totalWeightedError / totalWeight;
        const similarity = Math.max(0, 100 - (avgError * 100));
        return similarity;
    }

    /**
     * Find matching gestures for landmarks
     */
    getMatchesForLandmarks(landmarks) {
        if (this.savedGestures.length === 0) return [];

        const currentSig = this.getDistanceSignature(landmarks);
        if (!currentSig) return [];

        const matches = this.savedGestures.map(gesture => {
            const savedSig = this.getDistanceSignature(gesture.landmarks);
            const similarity = this.calculateSimilarity(currentSig, savedSig);
            return {
                id: gesture.id,
                name: gesture.name,
                similarity: Math.round(similarity * 100) / 100
            };
        });

        return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 5);
    }

    /**
     * Get the highest match for landmarks
     */
    getDetectedSavedGesture(landmarks) {
        const matches = this.getMatchesForLandmarks(landmarks);
        return matches.length > 0 ? matches[0] : null;
    }

    /**
     * Update detection results for both hands (call this with GestureEngine state)
     */
    updateDetectionForState(liveState) {
        if (!liveState || !liveState.hands) return;

        // Detect for left hand
        if (liveState.hands[0].exists && liveState.hands[0].landmarks) {
            this.lastDetectionResults.leftHand = this.getMatchesForLandmarks(liveState.hands[0].landmarks);
            this.lastDetectionResults.lastLeftMatch = this.lastDetectionResults.leftHand.length > 0 ? this.lastDetectionResults.leftHand[0] : null;
        } else {
            this.lastDetectionResults.leftHand = [];
            this.lastDetectionResults.lastLeftMatch = null;
        }

        // Detect for right hand
        if (liveState.hands[1].exists && liveState.hands[1].landmarks) {
            this.lastDetectionResults.rightHand = this.getMatchesForLandmarks(liveState.hands[1].landmarks);
            this.lastDetectionResults.lastRightMatch = this.lastDetectionResults.rightHand.length > 0 ? this.lastDetectionResults.rightHand[0] : null;
        } else {
            this.lastDetectionResults.rightHand = [];
            this.lastDetectionResults.lastRightMatch = null;
        }
    }

    /**
     * Generate HTML for debug display
     */
    getDebugHtml() {
        if (this.savedGestures.length === 0) {
            return '<b style="color:#ff8800;">GestureDetector: No gestures loaded</b><br>';
        }

        let html = '<b style="color:#00ffff;">Gesture Detection</b><br>';

        // Left hand matches
        if (this.lastDetectionResults.leftHand.length > 0) {
            html += '<span style="color:#888; font-size:11px;">🤚 Left Hand:</span><br>';
            this.lastDetectionResults.leftHand.forEach((match, idx) => {
                const color = idx === 0 ? '#00ffff' : '#777';
                html += `<span style="color:${color}; font-size:11px; margin-left:10px;">${match.name}: ${match.similarity}%</span><br>`;
            });
        }

        // Right hand matches
        if (this.lastDetectionResults.rightHand.length > 0) {
            html += '<span style="color:#888; font-size:11px;">🤜 Right Hand:</span><br>';
            this.lastDetectionResults.rightHand.forEach((match, idx) => {
                const color = idx === 0 ? '#00ffff' : '#777';
                html += `<span style="color:${color}; font-size:11px; margin-left:10px;">${match.name}: ${match.similarity}%</span><br>`;
            });
        }

        if (this.lastDetectionResults.leftHand.length === 0 && this.lastDetectionResults.rightHand.length === 0) {
            html += '<span style="color:#888; font-size:11px;"><i>No hands detected</i></span><br>';
        }

        return html;
    }

    /**
     * Get count of loaded gestures
     */
    getGestureCount() {
        return this.savedGestures.length;
    }

    /**
     * Get all loaded gesture names
     */
    getGestureNames() {
        return this.savedGestures.map(g => g.name);
    }
}

window.GestureDetector = GestureDetector;
