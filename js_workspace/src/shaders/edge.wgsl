// Instanced quad-expanded thick edge.
//
// Each edge instance is a 4-vertex quad (triangle-strip) that wraps the a→b
// segment. The vertex shader works in pixel space (NDC-oriented, y-up) so that
// width is measured in physical pixels and stays constant on any aspect ratio.
// The fragment shader anti-aliases the two long edges with a fwidth-based
// smoothstep over the perpendicular coordinate.
//
// Each edge is a vec2u (u, v) node-index pair. The vertex shader looks up
// endpoint NDC positions from the shared positions buffer by node id.
//
// Pixel-space derivation (identical x/y scale, no y-flip needed):
//   px = (ndc + 1) * 0.5 * resolution    (maps [-1,1] → [0, res])
//   direction and normal computed at px scale → true pixel distances
//   ndc = px / resolution * 2.0 - 1.0    (back to clip space)
//
// Vertex layout (triangle-strip, indices 0..3):
//   0: a + n*w/2   1: a - n*w/2   2: b + n*w/2   3: b - n*w/2
// Triangles: (0,1,2) and (1,3,2) cover the full rectangle.
//
// Bindings (group 0):
//   0 — globals uniform (Globals struct — must be identical in both .wgsl files)
//   1 — positions storage buffer (array<vec2f>: NDC center per node, shared with node pipeline)
//   2 — edges storage buffer (array<vec2u>: (u, v) node-index pair per edge)

struct Globals {
  resolution : vec2f,
  nodeRadius : f32,
  edgeWidth  : f32,
  nodeColor  : vec4f,
  edgeColor  : vec4f,
}

@group(0) @binding(0) var<uniform>       globals   : Globals;
@group(0) @binding(1) var<storage, read> positions : array<vec2f>;
@group(0) @binding(2) var<storage, read> edges     : array<vec2u>;

struct VertexOutput {
  @builtin(position) position : vec4f,
  // Perpendicular coordinate in [-1,1]: +1 at one long edge, -1 at the other.
  // Used in the fragment stage to anti-alias the long edges.
  @location(0)       n_pos    : f32,
  @location(1)       color    : vec4f,
}

@vertex
fn vs_main(
  @builtin(vertex_index)   vertex_index   : u32,
  @builtin(instance_index) instance_index : u32,
) -> VertexOutput {
  let e = edges[instance_index];
  let a = positions[e.x];
  let b = positions[e.y];

  // vertex_index decomposition:
  //   ab_side: which endpoint (0=a, 1=b) — bit 1
  //   n_side : which normal side (+1 or -1) — bit 0 inverted
  let ab_side = f32(vertex_index >> 1u);               // 0, 0, 1, 1
  let n_side  = 1.0 - 2.0 * f32(vertex_index & 1u);   // +1, -1, +1, -1

  // Convert NDC endpoints to pixel space (y-up, consistent convention).
  let a_px = (a + 1.0) * 0.5 * globals.resolution;
  let b_px = (b + 1.0) * 0.5 * globals.resolution;

  // Direction and right-hand perpendicular normal, both in pixel units.
  let dir_px = normalize(b_px - a_px);
  let n_px   = vec2f(-dir_px.y, dir_px.x);

  // Offset this corner: choose endpoint, then offset ±half-width along normal.
  let endpoint_px = mix(a_px, b_px, ab_side);
  let pos_px      = endpoint_px + n_px * (globals.edgeWidth * 0.5 * n_side);

  // Back to NDC.
  let ndc = pos_px / globals.resolution * 2.0 - 1.0;

  var out : VertexOutput;
  out.position = vec4f(ndc, 0.0, 1.0);
  out.n_pos    = n_side;
  out.color    = globals.edgeColor;
  return out;
}

@fragment
fn fs_main(in : VertexOutput) -> @location(0) vec4f {
  // Anti-alias the two long edges.
  let abs_n = abs(in.n_pos);
  let fw    = fwidth(in.n_pos);
  let alpha = 1.0 - smoothstep(1.0 - fw, 1.0 + fw, abs_n);
  if alpha <= 0.0 { discard; }
  return vec4f(in.color.rgb * alpha, alpha);
}
