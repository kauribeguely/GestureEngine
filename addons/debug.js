(function () {
    function installGestureDetectorDebug(GestureDetectorCtor) {
        if (!GestureDetectorCtor || !GestureDetectorCtor.prototype) return false;
        if (typeof GestureDetectorCtor.prototype.getDebugHtml === 'function') return true;

        GestureDetectorCtor.prototype.getDebugHtml = function () {
            if (!this || !this.lastDetectionResults) {
                return '<b style="color:#ff8800;">GestureDetector: No detection results</b><br>';
            }

            if (!Array.isArray(this.savedGestures) || this.savedGestures.length === 0) {
                return '<b style="color:#ff8800;">GestureDetector: No gestures loaded</b><br>';
            }

            let html = '<b style="color:#00ffff;">Gesture Detection</b><br>';

            const left = Array.isArray(this.lastDetectionResults.leftHand) ? this.lastDetectionResults.leftHand : [];
            const right = Array.isArray(this.lastDetectionResults.rightHand) ? this.lastDetectionResults.rightHand : [];

            if (left.length > 0) {
                html += '<span style="color:#888; font-size:11px;">Left Hand:</span><br>';
                left.forEach((match, idx) => {
                    const color = idx === 0 ? '#00ffff' : '#777';
                    html += `<span style="color:${color}; font-size:11px; margin-left:10px;">${match.name}: ${match.similarity}%</span><br>`;
                });
            }

            if (right.length > 0) {
                html += '<span style="color:#888; font-size:11px;">Right Hand:</span><br>';
                right.forEach((match, idx) => {
                    const color = idx === 0 ? '#00ffff' : '#777';
                    html += `<span style="color:${color}; font-size:11px; margin-left:10px;">${match.name}: ${match.similarity}%</span><br>`;
                });
            }

            if (left.length === 0 && right.length === 0) {
                html += '<span style="color:#888; font-size:11px;"><i>No hands detected</i></span><br>';
            }

            return html;
        };

        return true;
    }

    const api = (typeof globalThis !== 'undefined') ? globalThis : window;
    api.GestureDetectorDebug = api.GestureDetectorDebug || {};
    api.GestureDetectorDebug.install = installGestureDetectorDebug;

    // Best-effort immediate install if GestureDetector is already present.
    try {
        installGestureDetectorDebug(api.GestureDetector);
    } catch (e) {}
})();

