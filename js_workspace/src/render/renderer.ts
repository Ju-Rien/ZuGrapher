// Graph visualizer — data-driven renderer.
//
// Pipeline summary:
//   Two render pipelines share one render pass:
//     1. Edge pipeline  — one quad per edge  (triangle-strip, 4 verts × edgeCount instances)
//     2. Node pipeline  — one quad per node  (triangle-strip, 4 verts × nodeCount instances)
//   Edges are drawn first so nodes occlude edge endpoints.
//
// GPU resources (SoA / indexed layout):
//   globals   (uniform,  binding 0) — Globals struct: resolution + style constants.
//                                     Shared by both pipelines. Rewritten on resize.
//   positions (storage,  binding 1) — array<vec2f>, one NDC center per node id.
//                                     Shared by both pipelines; shaders index by
//                                     instance_index (nodes) or edge endpoint id (edges).
//   edges     (storage,  binding 2) — array<vec2u>, one (u,v) node-index pair per edge.
//                                     Edge pipeline only; sourced from edgeList(graph).
//
// The Globals struct layout is mirrored in both .wgsl files — keep them identical.
// Globals JS mirror (Float32Array(12), all little-endian f32):
//   [0,1] resolution (vec2f) — updated on resize
//   [2]   nodeRadius (f32)
//   [3]   edgeWidth  (f32)
//   [4-7] nodeColor  (vec4f)
//   [8-11]edgeColor  (vec4f)

import nodeWGSL from "../shaders/node.wgsl?raw";
import edgeWGSL from "../shaders/edge.wgsl?raw";
import { loadGraph, edgeList } from "../graph/csr";
import { gridLayout } from "../layout/grid";

// ---------------------------------------------------------------------------
// Visual constants (tweak here for design iteration)
// ---------------------------------------------------------------------------
const NODE_RADIUS_PX = 36;      // circle radius in physical pixels
const EDGE_WIDTH_PX  = 4;       // edge stroke width in physical pixels

// Node color — soft white
const NODE_COLOR = [0.92, 0.92, 0.94, 1.0] as const;
// Edge — light grey
const EDGE_COLOR = [0.75, 0.75, 0.78, 1.0] as const;

// ---------------------------------------------------------------------------

export async function initGraphRenderer(canvas: HTMLCanvasElement): Promise<void> {
  // 1. Feature-detect WebGPU.
  if (!navigator.gpu) {
    throw new Error(
      "WebGPU is not available in this browser. Try a recent Chrome/Edge, or enable the WebGPU flag.",
    );
  }

  // 2. Adapter (physical GPU choice) → device (logical resource/command handle).
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    throw new Error(
      "No suitable GPU adapter found (navigator.gpu.requestAdapter returned null).",
    );
  }
  const device = await adapter.requestDevice();

  // 3. WebGPU context, configured with the platform's preferred format.
  const rawContext = canvas.getContext("webgpu");
  if (!rawContext) {
    throw new Error("Failed to get a WebGPU context from the canvas.");
  }
  // Re-bind as non-nullable so TypeScript preserves the type inside closures.
  const context: GPUCanvasContext = rawContext;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  // -------------------------------------------------------------------------
  // 4. Load graph data and compute dummy positions.
  // -------------------------------------------------------------------------
  const graph     = await loadGraph("/graphs/c5.json");
  const positions = gridLayout(graph.nodeCount);
  const edges     = edgeList(graph);
  const nodeCount = graph.nodeCount;
  const edgeCount = edges.length / 2;

  // -------------------------------------------------------------------------
  // 5. GPU buffers
  // -------------------------------------------------------------------------

  // Globals uniform — 48 B. Style fields are written once; resize updates [0,1].
  // Float32Array(12) layout:
  //   [0,1] = resolution   [2] = nodeRadius   [3] = edgeWidth
  //   [4-7] = nodeColor    [8-11] = edgeColor
  const globalsData = new Float32Array(12);
  globalsData[2] = NODE_RADIUS_PX;
  globalsData[3] = EDGE_WIDTH_PX;
  globalsData.set(NODE_COLOR, 4);
  globalsData.set(EDGE_COLOR, 8);
  const globalsBuffer = device.createBuffer({
    size:  globalsData.byteLength,   // 48 B
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  // Positions storage buffer — array<vec2f>, shared by both pipelines.
  // gridLayout() returns a Float32Array that maps directly; no reshaping.
  const positionBuffer = device.createBuffer({
    size:              Math.max(positions.byteLength, 8),
    usage:             GPUBufferUsage.STORAGE,
    mappedAtCreation:  true,
  });
  new Float32Array(positionBuffer.getMappedRange()).set(positions);
  positionBuffer.unmap();

  // Edges storage buffer — array<vec2u>, edge pipeline only.
  // edgeList() returns a flat Uint32Array [u0,v0, u1,v1, …]; each consecutive
  // pair maps directly to one vec2u with zero reshaping.
  const edgesBuffer = device.createBuffer({
    size:              Math.max(edges.byteLength, 8),
    usage:             GPUBufferUsage.STORAGE,
    mappedAtCreation:  true,
  });
  new Uint32Array(edgesBuffer.getMappedRange()).set(edges);
  edgesBuffer.unmap();

  // -------------------------------------------------------------------------
  // 6. Resize handler — sizes canvas backing store + writes globals uniform.
  //    Called once at startup and on every window resize.
  // -------------------------------------------------------------------------
  function resize(): void {
    const dpr    = window.devicePixelRatio || 1;
    const width  = Math.max(1, Math.floor(canvas.clientWidth  * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width  = width;
      canvas.height = height;
    }
    // Update resolution fields; style fields are already set and unchanged.
    globalsData[0] = canvas.width;
    globalsData[1] = canvas.height;
    device.queue.writeBuffer(globalsBuffer, 0, globalsData);
  }
  resize();

  // -------------------------------------------------------------------------
  // 7. Shader modules
  // -------------------------------------------------------------------------
  const nodeModule = device.createShaderModule({ code: nodeWGSL });
  const edgeModule = device.createShaderModule({ code: edgeWGSL });

  // Premultiplied-alpha blend: shaders output rgb*a so we use (one, 1-src-alpha).
  const blendState: GPUBlendState = {
    color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  };

  // -------------------------------------------------------------------------
  // 8. Render pipelines
  // -------------------------------------------------------------------------
  const nodePipeline = device.createRenderPipeline({
    layout:   "auto",
    vertex:   { module: nodeModule, entryPoint: "vs_main" },
    fragment: { module: nodeModule, entryPoint: "fs_main",
                targets: [{ format, blend: blendState }] },
    primitive: { topology: "triangle-strip" },
  });

  const edgePipeline = device.createRenderPipeline({
    layout:   "auto",
    vertex:   { module: edgeModule, entryPoint: "vs_main" },
    fragment: { module: edgeModule, entryPoint: "fs_main",
                targets: [{ format, blend: blendState }] },
    primitive: { topology: "triangle-strip" },
  });

  // -------------------------------------------------------------------------
  // 9. Bind groups
  //    Node: globals (0) + positions (1)
  //    Edge: globals (0) + positions (1) + edges (2)
  // -------------------------------------------------------------------------
  const nodeBindGroup = device.createBindGroup({
    layout: nodePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: globalsBuffer  } },
      { binding: 1, resource: { buffer: positionBuffer } },
    ],
  });

  const edgeBindGroup = device.createBindGroup({
    layout: edgePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: globalsBuffer  } },
      { binding: 1, resource: { buffer: positionBuffer } },
      { binding: 2, resource: { buffer: edgesBuffer    } },
    ],
  });

  // -------------------------------------------------------------------------
  // 10. Frame — one render pass: edges first (drawn under nodes), then nodes.
  //     No per-frame allocations beyond the command encoder + render pass
  //     (required by the API; reuse is not possible in WebGPU).
  //     draw(4, 0) when edgeCount===0 is a GPU no-op.
  // -------------------------------------------------------------------------
  function frame(): void {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view:       context.getCurrentTexture().createView(),
        clearValue: { r: 0.05, g: 0.05, b: 0.08, a: 1.0 },
        loadOp:     "clear",
        storeOp:    "store",
      }],
    });

    // Edges — N instances, 4 vertices each. draw(4, 0) is a no-op for empty graphs.
    pass.setPipeline(edgePipeline);
    pass.setBindGroup(0, edgeBindGroup);
    pass.draw(4, edgeCount);

    // Nodes — N instances, 4 vertices each.
    pass.setPipeline(nodePipeline);
    pass.setBindGroup(0, nodeBindGroup);
    pass.draw(4, nodeCount);

    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  frame();

  // Resize + redraw on window size changes.
  window.addEventListener("resize", () => {
    resize();
    frame();
  });
}
