import { describe, it, expect } from "vitest";
import { gridLayout } from "./grid";

describe("gridLayout length", () => {
    it("nodeCount 0 → empty array", () => {
        expect(gridLayout(0).length).toBe(0);
    });
    it("nodeCount 1 → 2 values", () => {
        expect(gridLayout(1).length).toBe(2);
    });
    it("nodeCount 5 → 10 values", () => {
        expect(gridLayout(5).length).toBe(10);
    });
    it("nodeCount 16 → 32 values", () => {
        expect(gridLayout(16).length).toBe(32);
    });
});

describe("gridLayout C5 exact positions", () => {
    // Row 0: nodes 0-3; row 1: node 4
    // EXTENT=0.6, STEP=0.4
    // node 0: col=0,row=0 → (-0.6, 0.6)
    // node 1: col=1,row=0 → (-0.2, 0.6)
    // node 2: col=2,row=0 → ( 0.2, 0.6)
    // node 3: col=3,row=0 → ( 0.6, 0.6)
    // node 4: col=0,row=1 → (-0.6, 0.2)
    const expected = new Float32Array([-0.6, 0.6, -0.2, 0.6, 0.2, 0.6, 0.6, 0.6, -0.6, 0.2]);

    it("matches expected coords", () => {
        const result = gridLayout(5);
        expect(Array.from(result)).toEqual(Array.from(expected));
    });
});

describe("gridLayout 16-node properties", () => {
    const positions = gridLayout(16);

    it("all coordinates are within [-1, 1]", () => {
        for (let i = 0; i < positions.length; i++) {
            expect(positions[i], `positions[${i}]`).toBeGreaterThanOrEqual(-1);
            expect(positions[i], `positions[${i}]`).toBeLessThanOrEqual(1);
        }
    });

    it("all 16 node positions are distinct", () => {
        const seen = new Set<string>();
        for (let i = 0; i < 16; i++) {
            const key = `${positions[i * 2]},${positions[i * 2 + 1]}`;
            expect(seen.has(key), `duplicate position at node ${i}: ${key}`).toBe(false);
            seen.add(key);
        }
    });
});

describe("gridLayout error cases", () => {
    it("throws on nodeCount > 16", () => {
        expect(() => gridLayout(17)).toThrow(/16 nodes/);
    });
    it("throws on negative nodeCount", () => {
        expect(() => gridLayout(-1)).toThrow();
    });
    it("throws on non-integer nodeCount", () => {
        expect(() => gridLayout(1.5)).toThrow();
    });
});
