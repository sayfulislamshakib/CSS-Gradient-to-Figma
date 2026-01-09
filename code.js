// Initialize plugin UI
figma.showUI(__html__, { width: 300, height: 200 });

// Handle messages from UI
figma.ui.onmessage = msg => {
    if (msg.type === 'create-gradient') {
        const gradientData = parseGradient(msg.css);
        if (gradientData) {
            applyGradientToSelection(gradientData);
        } else {
            figma.notify("Could not parse gradient");
        }
    } else if (msg.type === 'resize') {
        figma.ui.resize(msg.width, msg.height);
    }
};

/**
 * Applies gradient to selected Figma layers
 * Priority: 1) Existing fills, 2) Existing strokes, 3) New fills
 */
function applyGradientToSelection(data) {
    const selection = figma.currentPage.selection;

    if (selection.length === 0) {
        figma.notify("Please select a layer to apply the gradient");
        return;
    }

    // Create Figma gradient fill object
    const newFill = {
        type: "GRADIENT_LINEAR",
        gradientStops: data.stops,
        gradientTransform: calculateGradientTransform(data.angle)
    };

    let appliedCount = 0;
    for (const node of selection) {
        // Priority 1: Replace existing fills
        if ("fills" in node && node.fills.length > 0) {
            node.fills = [newFill];
            appliedCount++;
        }
        // Priority 2: Replace existing strokes if no fills
        else if ("strokes" in node && node.strokes.length > 0) {
            node.strokes = [newFill];
            appliedCount++;
        }
        // Priority 3: Add as new fill if supported
        else if ("fills" in node) {
            node.fills = [newFill];
            appliedCount++;
        }
    }

    // Provide user feedback
    if (appliedCount === 0) {
        figma.notify("Selected layers do not support fills or strokes");
    } else {
        figma.notify(appliedCount === 1 ? "Gradient applied to 1 layer" : `Gradient applied to ${appliedCount} layers`);
    }
}

/**
 * Parses CSS linear-gradient string into Figma-compatible format
 * @param {string} css - CSS gradient string (e.g., "linear-gradient(90deg, red, blue)")
 * @returns {object|null} - Object with angle and stops, or null if parsing fails
 */
function parseGradient(css) {
    // Sanitize: remove comments, newlines, and CSS property prefixes
    let clean = css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/[\n\r]/g, ' ')
        .replace(/(background|background-image)\s*:\s*/i, '')
        .trim();

    // Find start of linear-gradient function
    const startMatch = clean.match(/linear-gradient\s*\(/i);
    if (!startMatch) return null;

    // Extract content between balanced parentheses
    const startIndex = startMatch.index + startMatch[0].length;
    let depth = 1, endIndex = -1;

    for (let i = startIndex; i < clean.length; i++) {
        if (clean[i] === '(') depth++;
        else if (clean[i] === ')') depth--;
        if (depth === 0) {
            endIndex = i;
            break;
        }
    }

    // Fallback: split by common CSS delimiters if no closing paren found
    let content = endIndex !== -1 ? clean.substring(startIndex, endIndex) : clean.substring(startIndex).split(/[;{}]/)[0];
    const parts = splitWithParentheses(content.trim());

    // Parse angle/direction (first part if it contains deg/turn/to)
    let angle = 180, stopStartIndex = 0; // Default: 180deg (top to bottom)
    if (parts.length > 0) {
        const firstPart = parts[0].trim().toLowerCase();
        if (firstPart.includes('deg') || firstPart.includes('turn') || firstPart.includes('to ')) {
            angle = parseAngle(firstPart);
            stopStartIndex = 1; // Skip angle part when parsing color stops
        }
    }

    // Parse color stops with positions
    const stops = [];
    for (let i = stopStartIndex; i < parts.length; i++) {
        const stopStr = parts[i].trim();
        if (stopStr) {
            const stopsCount = Math.max(1, parts.length - 1 - stopStartIndex);
            const defaultPos = (i - stopStartIndex) / stopsCount; // Evenly distribute if no position specified
            stops.push(parseStop(stopStr, defaultPos));
        }
    }

    return { angle, stops };
}

/**
 * Converts CSS angle/direction to degrees
 * CSS: 0deg = up, 90deg = right, 180deg = down, 270deg = left
 */
function parseAngle(str) {
    if (str.includes('deg')) return parseFloat(str);
    if (str.includes('turn')) return parseFloat(str) * 360;
    // Named directions
    if (str.includes('to top')) return 0;
    if (str.includes('to right')) return 90;
    if (str.includes('to bottom')) return 180;
    if (str.includes('to left')) return 270;
    // Diagonal directions (approximate)
    if (str.includes('to top right')) return 45;
    if (str.includes('to bottom right')) return 135;
    if (str.includes('to bottom left')) return 225;
    if (str.includes('to top left')) return 315;
    return 180; // Default: top to bottom
}

/**
 * Parses a color stop (e.g., "red 50%" or "rgba(255,0,0,1)")
 */
function parseStop(str, defaultPos) {
    const parts = str.split(' ');
    let colorStr = str, position = defaultPos;

    // Extract position if specified (e.g., "50%")
    if (parts.length > 1 && parts[parts.length - 1].includes('%')) {
        position = parseFloat(parts[parts.length - 1]) / 100;
        colorStr = parts.slice(0, -1).join(' ');
    }

    return { position, color: parseColor(colorStr) };
}

/**
 * Parses CSS color string to RGBA object
 * Supports: hex (#fff, #ffffff), rgb/rgba, and named colors
 */
function parseColor(str) {
    str = str.trim();
    if (str.startsWith('#')) return hexToRgb(str);
    if (str.startsWith('rgb')) return parseRgb(str);
    return getNamedColor(str) || { r: 0, g: 0, b: 0, a: 1 }; // Fallback to black
}

/**
 * Converts hex color to RGB object (normalized 0-1)
 * Handles both shorthand (#fff) and full (#ffffff) formats
 */
function hexToRgb(hex) {
    // Expand shorthand format (e.g., #fff -> #ffffff)
    hex = hex.replace(/^#?([a-f\d])([a-f\d])([a-f\d])$/i, (m, r, g, b) => r + r + g + g + b + b);
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16) / 255,
        g: parseInt(result[2], 16) / 255,
        b: parseInt(result[3], 16) / 255,
        a: 1
    } : { r: 0, g: 0, b: 0, a: 1 };
}

/**
 * Parses rgb/rgba string to RGBA object
 * Example: "rgba(255, 128, 0, 0.5)" -> {r: 1, g: 0.5, b: 0, a: 0.5}
 */
function parseRgb(str) {
    const match = str.match(/[\d.]+/g);
    if (!match || match.length < 3) return { r: 0, g: 0, b: 0, a: 1 };
    return {
        r: parseFloat(match[0]) / 255,
        g: parseFloat(match[1]) / 255,
        b: parseFloat(match[2]) / 255,
        a: match[3] ? parseFloat(match[3]) : 1
    };
}

/**
 * Returns RGBA object for common named colors
 */
function getNamedColor(name) {
    const colors = {
        red: { r: 1, g: 0, b: 0, a: 1 },
        green: { r: 0, g: .5, b: 0, a: 1 },
        blue: { r: 0, g: 0, b: 1, a: 1 },
        white: { r: 1, g: 1, b: 1, a: 1 },
        black: { r: 0, g: 0, b: 0, a: 1 },
        yellow: { r: 1, g: 1, b: 0, a: 1 },
        cyan: { r: 0, g: 1, b: 1, a: 1 },
        magenta: { r: 1, g: 0, b: 1, a: 1 },
        transparent: { r: 0, g: 0, b: 0, a: 0 }
    };
    return colors[name.toLowerCase()];
}

/**
 * Splits string by commas while respecting nested parentheses
 * Example: "rgba(255,0,0), blue" -> ["rgba(255,0,0)", " blue"]
 */
function splitWithParentheses(str) {
    let parts = [], current = '', depth = 0;
    for (let char of str) {
        if (char === '(') depth++;
        if (char === ')') depth--;
        if (char === ',' && depth === 0) {
            parts.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    parts.push(current);
    return parts;
}

/**
 * Calculates Figma gradient transform matrix from CSS angle
 * CSS angles: 0deg=up, 90deg=right, 180deg=down, 270deg=left
 * Matrix rotates gradient around center point (0.5, 0.5)
 */
function calculateGradientTransform(angleDeg) {
    const angleRad = (angleDeg - 90) * (Math.PI / 180);
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    // 2x3 affine transformation matrix
    return [
        [cos, sin, 0.5 - (cos * 0.5 + sin * 0.5)],
        [-sin, cos, 0.5 - (-sin * 0.5 + cos * 0.5)]
    ];
}
