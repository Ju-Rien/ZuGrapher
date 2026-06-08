// Instanced SDF-circle node billboard.
//
// Each node instance is a 4-vertex quad (triangle-strip). The vertex shader
// places the quad so it tightly fits the circle (center = positions[id],
// half-extent = globals.nodeRadius pixels, converted to NDC via
// globals.resolution so circles stay round on any aspect ratio). The fragment
// shader computes the distance from the quad center in [-1,1] UV space. A
// fwidth-based smoothstep over ~1px gives smooth edges; premultiplied-alpha
// output eliminates the dark-fringe artifact.
//
// Bindings (group 0):
//   0 — globals uniform (Globals struct — must be identical in both .wgsl files)
//   1 — positions storage buffer (array<vec2f>: NDC center per node, indexed by node id)

struct Globals {
  resolution : vec2f,
  nodeRadius : f32,
  edgeWidth  : f32,
  nodeColor  : vec4f,
  edgeColor  : vec4f,
}

@group(0) @binding(0) var<uniform>       globals   : Globals;
@group(0) @binding(1) var<storage, read> positions : array<vec2f>;

struct VertexOutput {
  @builtin(position) position : vec4f,
  @location(0)       uv       : vec2f,  // [-1,1] in quad space — center = (0,0)
  @location(1)       color    : vec4f,
}

@vertex
fn vs_main(
  @builtin(vertex_index)   vertex_index   : u32,
  @builtin(instance_index) instance_index : u32,
) -> VertexOutput {
  let center = positions[instance_index];

  // Triangle-strip quad corners from vertex index 0..3:
  //   0 → (-1,-1)   1 → (+1,-1)   2 → (-1,+1)   3 → (+1,+1)
  // Triangles: (0,1,2) bottom-left, (1,3,2) top-right.
  let cx = f32(vertex_index & 1u) * 2.0 - 1.0;
  let cy = f32((vertex_index >> 1u) & 1u) * 2.0 - 1.0;
  let corner = vec2f(cx, cy);

  // Radius in pixels → NDC per-axis offset (aspect-corrects automatically).
  let ndc_r = vec2f(
    globals.nodeRadius * 2.0 / globals.resolution.x,
    globals.nodeRadius * 2.0 / globals.resolution.y,
  );

  var out : VertexOutput;
  out.position = vec4f(center + corner * ndc_r, 0.0, 1.0);
  out.uv       = corner;
  out.color    = globals.nodeColor;
  return out;
}

@fragment
fn fs_main(in : VertexOutput) -> @location(0) vec4f {
  let dist  = length(in.uv);
  let fw    = fwidth(dist);
  // ~1 px smooth falloff at the circle boundary.
  let alpha = 1.0 - smoothstep(1.0 - fw, 1.0 + fw, dist);
  if alpha <= 0.0 { discard; }
  // Premultiplied-alpha output: avoids dark fringe when composited over the background.
  return vec4f(in.color.rgb * alpha, alpha);
}
