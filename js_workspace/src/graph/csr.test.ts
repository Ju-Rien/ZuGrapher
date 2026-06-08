import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
    buildCSR,
    parseNodeLink,
    serializeCSR,
    parseCSR,
    edgeList,
} from "./csr";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const C5_JSON = {
    directed: false,
    nodes: [{}, {}, {}, {}, {}],
    edges: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 0],
    ],
};

// ---------------------------------------------------------------------------
// C5 structure
// ---------------------------------------------------------------------------

describe("C5 structure (buildCSR)", () => {
    const g = buildCSR(5, [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 0],
    ]);

    it("nodeCount === 5", () => {
        expect(g.nodeCount).toBe(5);
    });

    it("colIndices.length === 10  (2 × edgeCount)", () => {
        expect(g.colIndices.length).toBe(10);
    });

    it("rowOffsets === [0, 2, 4, 6, 8, 10]", () => {
        expect(Array.from(g.rowOffsets)).toEqual([0, 2, 4, 6, 8, 10]);
    });

    it("every node has degree 2", () => {
        for (let u = 0; u < g.nodeCount; u++) {
            expect(g.rowOffsets[u + 1] - g.rowOffsets[u], `degree(${u})`).toBe(2);
        }
    });

    it("symmetric: v ∈ adj(u) ↔ u ∈ adj(v)", () => {
        for (let u = 0; u < g.nodeCount; u++) {
            for (let j = g.rowOffsets[u]; j < g.rowOffsets[u + 1]; j++) {
                const v = g.colIndices[j];
                const vRow = Array.from(
                    g.colIndices.slice(g.rowOffsets[v], g.rowOffsets[v + 1]),
                );
                expect(vRow, `u=${u} must appear in adj(${v})`).toContain(u);
            }
        }
    });

    it("neighbour rows are sorted ascending", () => {
        for (let u = 0; u < g.nodeCount; u++) {
            for (let j = g.rowOffsets[u] + 1; j < g.rowOffsets[u + 1]; j++) {
                expect(
                    g.colIndices[j],
                    `colIndices[${j}] > colIndices[${j - 1}] for node ${u}`,
                ).toBeGreaterThan(g.colIndices[j - 1]);
            }
        }
    });
});

// ---------------------------------------------------------------------------
// edgeList
// ---------------------------------------------------------------------------

describe("edgeList", () => {
    const g = buildCSR(5, [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 0],
    ]);
    const el = edgeList(g);

    it("returns 5 pairs (10 values)", () => {
        expect(el.length).toBe(10);
    });

    it("every pair has u < v", () => {
        for (let i = 0; i < el.length; i += 2) {
            expect(el[i], `pair[${i / 2}]: u < v`).toBeLessThan(el[i + 1]);
        }
    });

    it("contains exactly the 5 C5 edges", () => {
        const pairs = new Set<string>();
        for (let i = 0; i < el.length; i += 2) {
            pairs.add(`${el[i]},${el[i + 1]}`);
        }
        for (const expected of ["0,1", "1,2", "2,3", "3,4", "0,4"]) {
            expect(pairs.has(expected), `missing edge ${expected}`).toBe(true);
        }
    });
});

// ---------------------------------------------------------------------------
// parseNodeLink
// ---------------------------------------------------------------------------

describe("parseNodeLink", () => {
    it("parses C5 JSON into correct CSR", () => {
        const g = parseNodeLink(C5_JSON);
        expect(g.nodeCount).toBe(5);
        expect(Array.from(g.rowOffsets)).toEqual([0, 2, 4, 6, 8, 10]);
        expect(g.colIndices.length).toBe(10);
    });

    it("throws on directed: true", () => {
        expect(() =>
            parseNodeLink({ directed: true, nodes: [], edges: [] }),
        ).toThrow(/directed/);
    });

    it("throws when 'nodes' is missing", () => {
        expect(() => parseNodeLink({ edges: [] })).toThrow(/nodes/);
    });

    it("throws when 'edges' is missing", () => {
        expect(() => parseNodeLink({ nodes: [] })).toThrow(/edges/);
    });

    it("throws on non-object input", () => {
        expect(() => parseNodeLink("nope")).toThrow();
        expect(() => parseNodeLink(null)).toThrow();
        expect(() => parseNodeLink([1, 2])).toThrow();
    });
});

// ---------------------------------------------------------------------------
// Binary round-trip
// ---------------------------------------------------------------------------

describe("binary round-trip", () => {
    const g = parseNodeLink(C5_JSON);
    const buf = serializeCSR(g);
    const g2 = parseCSR(buf);

    it("nodeCount matches", () => {
        expect(g2.nodeCount).toBe(g.nodeCount);
    });

    it("rowOffsets deep-equal", () => {
        expect(Array.from(g2.rowOffsets)).toEqual(Array.from(g.rowOffsets));
    });

    it("colIndices deep-equal", () => {
        expect(Array.from(g2.colIndices)).toEqual(Array.from(g.colIndices));
    });

    it("serialized bytes match committed c5.csr.bin", () => {
        const binPath = path.resolve(
            __dirname,
            "../../public/graphs/c5.csr.bin",
        );
        const fileBytes = new Uint8Array(fs.readFileSync(binPath));
        const serialized = new Uint8Array(buf);
        expect(serialized.length).toBe(fileBytes.length);
        expect(Array.from(serialized)).toEqual(Array.from(fileBytes));
    });
});

// ---------------------------------------------------------------------------
// parseCSR error cases
// ---------------------------------------------------------------------------

describe("parseCSR error cases", () => {
    it("throws on buffer too small for header", () => {
        expect(() => parseCSR(new ArrayBuffer(8))).toThrow(/too small/i);
    });

    it("throws on bad magic", () => {
        const buf = new ArrayBuffer(80);
        const view = new DataView(buf);
        view.setUint32(0, 0xdeadbeef, true);
        view.setUint32(4, 1, true); // valid version
        view.setUint32(8, 5, true); // nodeCount
        view.setUint32(12, 10, true); // nnz
        expect(() => parseCSR(buf)).toThrow(/magic/i);
    });

    it("throws on unsupported version", () => {
        const g = parseNodeLink(C5_JSON);
        const buf = serializeCSR(g);
        new DataView(buf).setUint32(4, 99, true);
        expect(() => parseCSR(buf)).toThrow(/version/i);
    });
});

// ---------------------------------------------------------------------------
// buildCSR error cases
// ---------------------------------------------------------------------------

describe("buildCSR error cases", () => {
    it("throws when endpoint >= nodeCount", () => {
        expect(() => buildCSR(3, [[0, 5]])).toThrow(/out of range/i);
    });

    it("throws on self-loop", () => {
        expect(() => buildCSR(3, [[1, 1]])).toThrow(/self-loop/i);
    });

    it("throws on duplicate edge (forward)", () => {
        expect(() => buildCSR(3, [[0, 1], [0, 1]])).toThrow(/duplicate/i);
    });

    it("throws on duplicate edge (reversed)", () => {
        expect(() => buildCSR(3, [[0, 1], [1, 0]])).toThrow(/duplicate/i);
    });

    it("throws on negative nodeCount", () => {
        expect(() => buildCSR(-1, [])).toThrow(/nodeCount/i);
    });
});
