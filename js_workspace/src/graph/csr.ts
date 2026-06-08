/**
 * CSR (Compressed Sparse Row) graph representation.
 *
 * The internal representation is a *symmetric* CSR — every undirected edge
 * (u, v) appears in both u's neighbour row and v's neighbour row. This is
 * the exact layout consumed by the GPU Fiedler / Laplacian SpMV pass (2.x).
 * The unique render edge list is recoverable via `edgeList()`.
 *
 * Mirroring rule: any change to CSRGraph MUST be reflected in
 * `serializeCSR`, `parseCSR`, `parseNodeLink`, and the round-trip tests.
 *
 * Binary `.csr.bin` layout (all fields little-endian u32):
 *   offset  0  4 B   magic = "GCSR" (0x47435352)
 *   offset  4  4 B   version = 1
 *   offset  8  4 B   nodeCount
 *   offset 12  4 B   nnz = colIndices.length  (= 2 * edgeCount)
 *   offset 16  4*(nodeCount+1) B   rowOffsets
 *   offset 16+4*(nodeCount+1)  4*nnz B   colIndices
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CSRGraph {
    readonly nodeCount: number;
    /** Length: nodeCount + 1. rowOffsets[i] is the start of node i's neighbours. */
    readonly rowOffsets: Uint32Array;
    /** Length: 2 * edgeCount. Each undirected edge appears in both directions. */
    readonly colIndices: Uint32Array;
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

/**
 * Construct a symmetric CSR from a raw edge list.
 *
 * Validates:
 *  - every endpoint in [0, nodeCount)
 *  - no self-loops
 *  - no duplicate edges (canonical form u < v)
 *
 * Neighbour rows are sorted ascending for determinism.
 */
export function buildCSR(
    nodeCount: number,
    edges: ReadonlyArray<readonly [number, number]>,
): CSRGraph {
    if (!Number.isInteger(nodeCount) || nodeCount < 0) {
        throw new Error(
            `buildCSR: nodeCount must be a non-negative integer, got ${nodeCount}`,
        );
    }

    // Validate and deduplicate edges in canonical (lo < hi) form.
    const seen = new Map<number, Set<number>>();
    const canonEdges: Array<readonly [number, number]> = [];

    for (const edge of edges) {
        const u = edge[0];
        const v = edge[1];
        if (!Number.isInteger(u) || u < 0 || u >= nodeCount) {
            throw new Error(
                `buildCSR: edge endpoint ${u} out of range [0, ${nodeCount})`,
            );
        }
        if (!Number.isInteger(v) || v < 0 || v >= nodeCount) {
            throw new Error(
                `buildCSR: edge endpoint ${v} out of range [0, ${nodeCount})`,
            );
        }
        if (u === v) {
            throw new Error(`buildCSR: self-loop at node ${u} not allowed`);
        }
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;

        let nbrs = seen.get(lo);
        if (nbrs === undefined) {
            nbrs = new Set();
            seen.set(lo, nbrs);
        }
        if (nbrs.has(hi)) {
            throw new Error(`buildCSR: duplicate edge (${lo}, ${hi})`);
        }
        nbrs.add(hi);
        canonEdges.push([lo, hi]);
    }

    // Build per-node adjacency lists (symmetric) then sort each.
    const adjLists: number[][] = Array.from({ length: nodeCount }, () => []);
    for (const [lo, hi] of canonEdges) {
        adjLists[lo].push(hi);
        adjLists[hi].push(lo);
    }
    for (const row of adjLists) {
        row.sort((a, b) => a - b);
    }

    // Flatten into typed arrays.
    const nnz = canonEdges.length * 2;
    const rowOffsets = new Uint32Array(nodeCount + 1);
    const colIndices = new Uint32Array(nnz);

    let pos = 0;
    for (let i = 0; i < nodeCount; i++) {
        rowOffsets[i] = pos;
        for (const nbr of adjLists[i]) {
            colIndices[pos++] = nbr;
        }
    }
    rowOffsets[nodeCount] = pos;

    return { nodeCount, rowOffsets, colIndices };
}

// ---------------------------------------------------------------------------
// JSON node-link parser
// ---------------------------------------------------------------------------

/**
 * Parse a JSON node-link object into a CSRGraph.
 *
 * Schema:
 *   { "directed": false,
 *     "nodes": [ {}, … ],          // nodeCount = nodes.length
 *     "edges": [ [u, v], … ] }     // 0-based integer indices
 *
 * `directed` defaults to false; `directed: true` throws (not supported).
 */
export function parseNodeLink(json: unknown): CSRGraph {
    if (typeof json !== "object" || json === null || Array.isArray(json)) {
        throw new Error("parseNodeLink: expected a JSON object");
    }
    const obj = json as Record<string, unknown>;

    if (obj["directed"] === true) {
        throw new Error(
            "parseNodeLink: directed graphs are not supported yet",
        );
    }

    if (!Array.isArray(obj["nodes"])) {
        throw new Error(
            "parseNodeLink: missing or invalid 'nodes' array",
        );
    }
    const nodeCount = (obj["nodes"] as unknown[]).length;

    if (!Array.isArray(obj["edges"])) {
        throw new Error(
            "parseNodeLink: missing or invalid 'edges' array",
        );
    }

    const edges: Array<readonly [number, number]> = [];
    for (let i = 0; i < (obj["edges"] as unknown[]).length; i++) {
        const e = (obj["edges"] as unknown[])[i];
        if (
            !Array.isArray(e) ||
            e.length < 2 ||
            typeof e[0] !== "number" ||
            typeof e[1] !== "number"
        ) {
            throw new Error(
                `parseNodeLink: edges[${i}] must be a [number, number] pair`,
            );
        }
        edges.push([e[0], e[1]]);
    }

    return buildCSR(nodeCount, edges);
}

// ---------------------------------------------------------------------------
// Binary CSR serializer / parser
// ---------------------------------------------------------------------------

const MAGIC = 0x47435352; // "GCSR"
const VERSION = 1;

/** Serialize a CSRGraph to the binary `.csr.bin` format. */
export function serializeCSR(g: CSRGraph): ArrayBuffer {
    const nnz = g.colIndices.length;
    const headerBytes = 16;
    const rowOffsetBytes = (g.nodeCount + 1) * 4;
    const colIndexBytes = nnz * 4;
    const totalBytes = headerBytes + rowOffsetBytes + colIndexBytes;

    const buf = new ArrayBuffer(totalBytes);
    const view = new DataView(buf);

    view.setUint32(0, MAGIC, /* littleEndian */ true);
    view.setUint32(4, VERSION, true);
    view.setUint32(8, g.nodeCount, true);
    view.setUint32(12, nnz, true);

    // rowOffsets and colIndices are naturally 4-byte-aligned at their offsets.
    new Uint32Array(buf, headerBytes, g.nodeCount + 1).set(g.rowOffsets);
    new Uint32Array(buf, headerBytes + rowOffsetBytes, nnz).set(g.colIndices);

    return buf;
}

/** Parse a binary `.csr.bin` buffer into a CSRGraph. Checks magic + version. */
export function parseCSR(buf: ArrayBuffer): CSRGraph {
    if (buf.byteLength < 16) {
        throw new Error(
            `parseCSR: buffer too small for header (${buf.byteLength} B)`,
        );
    }
    const view = new DataView(buf);

    const magic = view.getUint32(0, true);
    if (magic !== MAGIC) {
        throw new Error(
            `parseCSR: bad magic 0x${magic.toString(16).toUpperCase()}, expected 0x47435352 ("GCSR")`,
        );
    }

    const version = view.getUint32(4, true);
    if (version !== VERSION) {
        throw new Error(
            `parseCSR: unsupported version ${version}, expected ${VERSION}`,
        );
    }

    const nodeCount = view.getUint32(8, true);
    const nnz = view.getUint32(12, true);

    const expectedBytes = 16 + (nodeCount + 1) * 4 + nnz * 4;
    if (buf.byteLength < expectedBytes) {
        throw new Error(
            `parseCSR: buffer too small: ${buf.byteLength} B, need ${expectedBytes} B`,
        );
    }

    // Copy typed arrays so the returned graph owns its data independently of buf.
    const rowOffsets = new Uint32Array(
        buf.slice(16, 16 + (nodeCount + 1) * 4),
    );
    const colIndices = new Uint32Array(
        buf.slice(16 + (nodeCount + 1) * 4, 16 + (nodeCount + 1) * 4 + nnz * 4),
    );

    return { nodeCount, rowOffsets, colIndices };
}

// ---------------------------------------------------------------------------
// Edge list (for the renderer)
// ---------------------------------------------------------------------------

/**
 * Return a flat Uint32Array of unique edge pairs with u < v.
 * Layout: [u0, v0, u1, v1, …]. Length = 2 * edgeCount.
 *
 * Used by the 1.3 renderer to upload an index pair per edge instance.
 */
export function edgeList(g: CSRGraph): Uint32Array {
    // Count unique edges first (u < v entries in the symmetric CSR).
    let count = 0;
    for (let u = 0; u < g.nodeCount; u++) {
        for (let j = g.rowOffsets[u]; j < g.rowOffsets[u + 1]; j++) {
            if (g.colIndices[j] > u) count++;
        }
    }

    const result = new Uint32Array(count * 2);
    let pos = 0;
    for (let u = 0; u < g.nodeCount; u++) {
        for (let j = g.rowOffsets[u]; j < g.rowOffsets[u + 1]; j++) {
            const v = g.colIndices[j];
            if (v > u) {
                result[pos++] = u;
                result[pos++] = v;
            }
        }
    }

    return result;
}

// ---------------------------------------------------------------------------
// Network loader
// ---------------------------------------------------------------------------

/**
 * Fetch and parse a graph by URL.
 * Dispatches by extension:
 *   `.json`     → parseNodeLink
 *   `.csr.bin`  → parseCSR
 *   `.csr`      → parseCSR
 */
export async function loadGraph(url: string): Promise<CSRGraph> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(
            `loadGraph: fetch failed for ${url}: ${response.status} ${response.statusText}`,
        );
    }

    if (url.endsWith(".json")) {
        const json = (await response.json()) as unknown;
        return parseNodeLink(json);
    } else if (url.endsWith(".csr.bin") || url.endsWith(".csr")) {
        const buf = await response.arrayBuffer();
        return parseCSR(buf);
    } else {
        throw new Error(
            `loadGraph: unrecognised extension for "${url}"; expected .json, .csr.bin, or .csr`,
        );
    }
}
