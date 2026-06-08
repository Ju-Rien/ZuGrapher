/**
 * Dummy 4×4-grid node positions (NDC).
 *
 * Places up to 16 nodes in a regular grid for use as placeholder positions
 * until the Phase-2 Fiedler layout replaces this module. Positions are NDC
 * (they stretch with the canvas aspect ratio — that is acceptable for a
 * placeholder).
 *
 * Layout constants:
 *   EXTENT = 0.6  — grid spans [-0.6, 0.6] on both axes
 *   STEP   = 0.4  — spacing between adjacent nodes (NDC units)
 *   Columns: node i → col = i % 4,  x = -0.6 + col * 0.4
 *   Rows:    node i → row = i / 4,  y =  0.6 - row * 0.4  (row 0 at top)
 */

const EXTENT = 0.6;
const STEP   = 0.4;
const MAX_NODES = 16;

/**
 * Return a Float32Array of NDC (x, y) pairs, one per node, in node-id order.
 * Length = 2 * nodeCount. Maps directly to the `positions` storage buffer
 * (array<vec2f>) consumed by both shader pipelines.
 *
 * Throws if nodeCount > 16, < 0, or non-integer.
 */
export function gridLayout(nodeCount: number): Float32Array {
    if (!Number.isInteger(nodeCount) || nodeCount < 0) {
        throw new Error(
            `gridLayout: nodeCount must be a non-negative integer, got ${nodeCount}`,
        );
    }
    if (nodeCount > MAX_NODES) {
        throw new Error(
            `gridLayout: 4×4 dummy grid supports at most 16 nodes, got ${nodeCount}`,
        );
    }

    const out = new Float32Array(nodeCount * 2);
    for (let i = 0; i < nodeCount; i++) {
        const col = i % 4;
        const row = Math.floor(i / 4);
        out[i * 2]     = -EXTENT + col * STEP;  // x: left → right
        out[i * 2 + 1] =  EXTENT - row * STEP;  // y: top → bottom
    }
    return out;
}
