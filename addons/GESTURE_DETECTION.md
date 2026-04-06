# GestureEngine + GestureDetector Integration

## Overview

GestureEngine now supports an optional **GestureDetector** module that enables real-time gesture recognition against saved gestures. The detector loads gestures from a JSON file and provides normalized distance-based matching.

## Architecture

### Three-Layer System

1. **GestureEngine** (`GestureEngine.js`) - Core hand tracking
   - MediaPipe hand detection
   - State management for both hands
   - Normalized distance calculations
   - Pinch, thumb-down, index-touch detection

2. **GestureDetector** (`addons/GestureDetector.js`) - Gesture matching
   - Loads saved gestures from JSON
   - Computes distance signatures
   - Matches against saved gestures
   - Returns top matches with percentages

3. **Your Application** - Integration
   - Initialize engine with gesture JSON path
   - Subscribe to hand updates
   - Query detected gestures
   - Display results

## Quick Start

### 1. Include the Libraries

```html
<script src="GestureEngine.js"></script>
<!-- Optional (manual include): -->
<!-- <script src="addons/GestureDetector.js"></script> -->
<!-- Optional (detector debug UI extension): -->
<!-- <script src="addons/debug.js"></script> -->
```

### 2. Create Engine with Gesture Detection

```javascript
// Auto-load the detector (no extra script tag needed)
const engine = new GestureEngine({ gestureDetector: true });

await engine.init({ 
    enableVideoPreview: true, 
    debugLines: true,  // Draw hand landmarks/lines
    debugPanel: true   // Show engine debug panel
});
```

### 3. Subscribe to Updates

```javascript
engine.onUpdate((state) => {
    // Get detected gestures for each hand
    const rightMatch = engine.getDetectedGesture(1);  // returns top match
    const allRightMatches = engine.getDetectedGestures(1);  // returns top 5
    
    if (rightMatch && rightMatch.similarity > 60) {
        console.log(`Detected: ${rightMatch.name} (${rightMatch.similarity}%)`);
    }
});
```

## API Reference

### GestureEngine Constructor

```javascript
new GestureEngine(gestureJsonPathOrOptions = undefined, maybeOptions = undefined)
```

- **gestureJsonPathOrOptions** (string|object|undefined|null|false, optional)
  - If string: uses that JSON path for saved-gesture detection
  - If object: config object (see below)
  - If null/false: gesture detection disabled

#### Detector auto-load options

When passing an options object:
- `gestureDetector: true` auto-loads `addons/GestureDetector.js`
- `gestureDetector: false` disables saved-gesture detection entirely
- `gestureJsonPath: string` overrides the JSON path (default: `addons/gestures.json`)
- `gestureDetectorScript: string` custom detector script URL (advanced)
- `gestureDetectorDebug: true` auto-loads `addons/debug.js` (adds `getDebugHtml()` to the detector)
- `gestureDetectorDebugScript: string` custom debug extension script URL (advanced)

### Engine Methods

#### `getDetectedGesture(handIndex)`
Get the highest-matching gesture for a hand.

```javascript
const gesture = engine.getDetectedGesture(1);  // 0=left, 1=right
if (gesture) {
    console.log(`${gesture.name}: ${gesture.similarity}%`);
}
```

#### `getDetectedGestures(handIndex)`
Get all top 5 matches for a hand.

```javascript
const matches = engine.getDetectedGestures(1);
matches.forEach(m => {
    console.log(`- ${m.name}: ${m.similarity}%`);
});
```

### GestureDetector Methods

#### `init()`
Load gestures from JSON file (called automatically by GestureEngine).

```javascript
await detector.init();
```

#### `updateDetectionForState(liveState)`
Update matches for both hands (called automatically by GestureEngine).

```javascript
detector.updateDetectionForState(liveState);
```

#### `getDetectedSavedGesture(landmarks)`
Get top match for specific landmarks.

```javascript
const match = detector.getDetectedSavedGesture(hand.landmarks);
```

#### `getMatchesForLandmarks(landmarks)`
Get all top 5 matches for specific landmarks.

```javascript
const matches = detector.getMatchesForLandmarks(hand.landmarks);
```

#### `getDebugHtml()`
Generate HTML debug display (used by Engine debug panel).

```javascript
const html = detector.getDebugHtml();
```

#### `getGestureCount()`
Get number of loaded gestures.

```javascript
const count = detector.getGestureCount();  // e.g., 5
```

#### `getGestureNames()`
Get all loaded gesture names.

```javascript
const names = detector.getGestureNames();  // e.g., ["Thumbs Up", "Ok", ...]
```

## Gesture JSON Format

Gestures should be saved with the following format:

```json
[
  {
    "id": 1680000000000,
    "name": "Thumbs Up",
    "landmarks": [
      {"x": 0.5, "y": 0.5, "z": 0.1},
      {"x": 0.51, "y": 0.51, "z": 0.11},
      ...21 total landmarks...
    ],
    "handedness": "Right",
    "timestamp": "2024-01-01T12:00:00.000Z"
  },
  ...more gestures...
]
```

**Note:** Landmarks are rounded to 3 decimal places for file size optimization.

## How It Works

### Detection Algorithm

1. **Hand Size Normalization**
   - Calculates hand size from three distances:
     - Wrist to thumb base
     - Wrist to pinky base
     - Thumb MCP to DIP
   - Averages these for rotation/depth invariance

2. **Distance Signature**
   - Extracts 11 key distances between hand landmarks
   - All distances normalized by hand size
   - Creates a scale-invariant gesture "fingerprint"

3. **Similarity Matching**
   - Compares normalized distances
   - Gives 3x weight to thumb-to-index-knuckle (critical for distinction)
   - Calculates weighted error percentage
   - Converts to 0-100% similarity score

4. **Dual-Hand Detection**
   - Independently detects gestures for each hand
   - Maintains separate match lists for left/right
   - Returns top 5 matches per hand

### Debug Panel Display

When debug mode is enabled, the engine shows:

- **Engine Debug**: hand tracking, pinch detection, thresholds
- **Gesture Detection**: top 5 matches for each hand
- **Collected Measurements**: manual calibration data

## Usage Examples

### Example 1: Simple Gesture Display

```javascript
const engine = new GestureEngine({ gestureDetector: true, gestureJsonPath: 'addons/gestures.json' });
await engine.init({ debugLines: true, debugPanel: true });

engine.onUpdate((state) => {
    const match = engine.getDetectedGesture(1);
    if (match && match.similarity > 75) {
        document.getElementById('gesture-name').textContent = match.name;
    }
});
```

### Example 2: Dual-Hand Gestures

```javascript
engine.onUpdate((state) => {
    const leftMatch = engine.getDetectedGesture(0);
    const rightMatch = engine.getDetectedGesture(1);
    
    if (leftMatch && rightMatch) {
        console.log(`Left: ${leftMatch.name}, Right: ${rightMatch.name}`);
    }
});
```

### Example 3: Filtering by Confidence

```javascript
engine.onUpdate((state) => {
    const matches = engine.getDetectedGestures(1);
    const confident = matches.filter(m => m.similarity > 70);
    
    if (confident.length > 0) {
        console.log(`Best match: ${confident[0].name}`);
    }
});
```

### Example 4: Accessing All Detector Functions

```javascript
if (engine.gestureDetector) {
    console.log(`Loaded ${engine.gestureDetector.getGestureCount()} gestures`);
    console.log(`Available gestures: ${engine.gestureDetector.getGestureNames().join(', ')}`);
}
```

## Configuration

### Matching Sensitivity

Adjust similarity thresholds in your application logic:

```javascript
// High confidence threshold
if (match.similarity > 80) { ... }

// Medium confidence threshold
if (match.similarity > 60) { ... }

// Low confidence threshold
if (match.similarity > 40) { ... }
```

To fine-tune detection accuracy, use the debug panel to collect measurements and adjust gesture recordings.

## Troubleshooting

### Gestures not loading

1. Verify `addons/gestures.json` exists and is fetch-accessible from your page
2. Check browser console for fetch errors
3. Ensure JSON format is correct
4. Use debug mode to see loaded gesture count

### Low matching accuracy

1. Collect more gesture samples at different distances/angles
2. Ensure recorded gestures are distinct from each other
3. Use debug panel to calibrate thresholds
4. Check that hand is fully visible to camera

### Performance

- Gesture matching runs per-frame (~60fps)
- ~1ms per hand detection with 5 saved gestures
- JSON is rounded to 3 decimal places to minimize file size

## See Also

- `gesture_detection_example.html` - Complete working example
- `gesture_recorder.html` - Record and manage gestures
- `GestureEngine.js` - Core hand tracking engine
- `addons/GestureDetector.js` - Gesture matching implementation
