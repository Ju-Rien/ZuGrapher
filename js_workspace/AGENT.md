# Graph Visualization — agent/dev notes

Interactive, fast, reactive WebGPU visualizer for large graphs (target: millions of
nodes/edges; 3D scene, camera control, physics-based layout). Pure client-side.

## Stack / constraints
- **TypeScript**, no framework (no React/three.js). WebGL2 and three.js are deprecated.
- **Vite** is the only toolchain: dev server (localhost context WebGPU requires),
  on-the-fly TS transpile, HMR, and static `dist/` build. No backend, no SSR.
- **`@webgpu/types`** supplies the WebGPU API types (not in TS's built-in DOM lib).
  `tsconfig.json` sets `types: ["@webgpu/types"]`; `src/vite-env.d.ts` adds
  `vite/client` so the `?raw` import typechecks.
- **Performance bar:** this is meant for very large graphs. Avoid per-frame
  allocations, copies, and unnecessary CPU work; prefer GPU-side data and instancing.

## Commands (run in this directory)
- `npm install` — once.
- `npm run dev` — dev server with HMR.
- `npm run build` — static production bundle into `dist/`.
- `npm run preview` — serve the built `dist/`.
- `npm run typecheck` — `tsc --noEmit`. Vite/esbuild do NOT typecheck, so run this.
- `npm test` — `vitest run`; pure-TS unit tests (no GPU required).

## Graph data format

### Internal representation
Graphs are stored as **symmetric CSR** (Compressed Sparse Row):

```ts
interface CSRGraph {
  nodeCount: number;
  rowOffsets: Uint32Array;  // length: nodeCount + 1
  colIndices: Uint32Array;  // length: 2 * edgeCount (each undirected edge stored twice)
}
```

Node identities are **contiguous 0-based integers**. No positions are stored here —
positions are computed by the Fiedler layout (Phase 2). `rowOffsets[i]` is the start
index of node `i`'s neighbours in `colIndices`; `rowOffsets[nodeCount]` equals
`colIndices.length`. Each undirected edge `(u, v)` with `u ≠ v` appears in both
`adj(u)` and `adj(v)`; neighbour rows are sorted ascending for determinism.

This is exactly the layout consumed by the GPU Laplacian / SpMV pass (Phase 2.x).

### File formats

**JSON node-link** (`.json`) — hand-authorable, small graphs:
```json
{
  "directed": false,
  "nodes": [ {}, {}, {} ],
  "edges": [ [0, 1], [1, 2] ]
}
```
`nodeCount = nodes.length`. `nodes[i]` may carry future attributes (label, weight).
`directed: true` throws — directed graphs are not supported.

**Binary CSR** (`.csr.bin` / `.csr`) — compact, GPU-ready, scalable to millions:
| offset | bytes              | field                           |
|--------|--------------------|---------------------------------|
| 0      | 4                  | magic `"GCSR"` (0x47435352)     |
| 4      | 4 (u32 LE)         | version = 1                     |
| 8      | 4 (u32 LE)         | nodeCount                       |
| 12     | 4 (u32 LE)         | nnz = colIndices.length         |
| 16     | 4*(nodeCount+1)    | rowOffsets (u32[], LE)          |
| …      | 4*nnz              | colIndices (u32[], LE)          |

All integers are unsigned 32-bit little-endian. Header is 16 B (4-aligned) so both
arrays are naturally aligned for direct `Uint32Array` views.

### Mirroring rule
**Any change to the internal `CSRGraph` representation MUST be mirrored in:**
- `serializeCSR` / `parseCSR` in `src/graph/csr.ts`
- `parseNodeLink` in `src/graph/csr.ts`
- The round-trip tests in `src/graph/csr.test.ts`
- The committed binary `public/graphs/c5.csr.bin` (regenerate via `serializeCSR`)

### Loader
`loadGraph(url)` dispatches by extension: `.json` → node-link parser,
`.csr.bin` / `.csr` → binary parser.

### Test fixtures
- `public/graphs/c5.json` — 5-node cycle C5, JSON node-link format.
- `public/graphs/c5.csr.bin` — same graph serialized to binary CSR. Regenerable from
  the JSON via `serializeCSR(parseNodeLink(c5Json))`.

## Rendering data flow

Node positions, edge connectivity, and style constants are held in three GPU buffers
shared across pipelines:

| Buffer     | Binding | Type             | Source                   |
|------------|---------|------------------|--------------------------|
| `globals`  | 0       | uniform (48 B)   | style constants + resize |
| `positions`| 1       | `array<vec2f>`   | `gridLayout(nodeCount)`  |
| `edges`    | 2       | `array<vec2u>`   | `edgeList(graph)`        |

- **`globals`** holds `resolution` (updated on resize) + `nodeRadius`, `edgeWidth`,
  `nodeColor`, `edgeColor` (written once). Both pipelines share it at binding 0.
- **`positions`** is indexed by node id: node pipeline uses `instance_index` directly;
  edge pipeline uses `edges[instance_index].x` / `.y` to look up endpoint positions.
  Shared at binding 1 between both pipelines — positions are never duplicated.
- **`edges`** holds `(u, v)` node-index pairs. `edgeList(graph)` returns a flat
  `Uint32Array [u0,v0, u1,v1, …]` that maps **directly** to `array<vec2u>` with zero
  reshaping. Edge pipeline only, binding 2.
- **`gridLayout`** (`src/layout/grid.ts`) provides dummy 4×4-grid NDC positions for
  ≤16 nodes. Phase 2 Fiedler positioning replaces this module.

### Globals struct mirroring rule
The `Globals` WGSL struct is **identical** in `node.wgsl` and `edge.wgsl`. Any layout
change (field add/reorder/resize) MUST be applied to **both** shader files and to the
`Float32Array(12)` JS mirror in `renderer.ts` simultaneously.

## Conventions
- **Shaders live in separate `.wgsl` files** under `src/shaders/`, imported via Vite's
  `?raw` (`import src from './x.wgsl?raw'`) — bundled as a string, HMR-aware. Do not
  inline WGSL in TS.
- Canvas is `#gpu-canvas`, sized to CSS size × `devicePixelRatio`, re-sized on
  `resize`.

## Verification note
Headless/automated render checks are unreliable here (WebGPU on Linux/Intel often needs
browser flags). On-screen confirmation in a WebGPU-capable browser is the manual gate;
`typecheck` + `build` cover the toolchain.
