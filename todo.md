
# Phase 0: setting up and hello world

- [x] Scaffold `index.html`
- [x] Print a triangle using WebGPU

# Phase 1: Load graph data, print nodes and edges with naive geometry
## 1.1 Basic node and edge draw
- [x] Deprecate triangle drawing ✅ 2026-06-08
- [x] Draw draw two circles ✅ 2026-06-08
- [x] Draw a line between them ✅ 2026-06-08
- [x] Iterate initial designs of nodes and edges with user. ✅ 2026-06-08

## 1.2 Graph format
- [x] Decide data format ✅ 2026-06-08
	- [x] Research graph data format, their pros and cons ✅ 2026-06-08
	- Don't include positions in format, they will be decided from an algorithm.
- [x] Create basic test node/edge json file (5 nodes cyclic graph) ✅ 2026-06-08

## 1.3 Draw nodes and edges from data
- [x] Load node positions and connectivity data towards shaders for drawing ✅ 2026-06-08
- [x] Implement function to draw nodes and edges from data. Use dummy positions to begin with (4x4 grid of non-overlapping nodes, don't draw over 16 nodes). ✅ 2026-06-08

# Phase 2: Initial positioning of nodes

## 2.1 1st and 2nd Fiedler eigen vector estimation
- [ ] Design thoroughly, with user's input (he's a mathematician), the Fiedler eigen vectors estimation algorithms. Has to run on GPU.
- [ ] Implement.

## 2.2 Use these eigen vectors for a geometrical base for positioning
- [ ] Identify nodes 2D position from eigen vectors.
- [ ] Feed as initial positions in graph visualization.

# Phase 3: 3D drawing

## 3.1 Decide camera and projection style
- [ ] Isometric or pinhole? Anything else?
- [ ] Change current visualization for the camera style, in 3D.
	- Draw spheres instead of circles
	- Stick with panel quads facing camera for edges

## 3.2 Quaternion based rotation
- [ ] Add interactivity for rotation. Must be quaternion based as to not get stuck at zenith. Middle point is graph's center of gravity.

# Eventually

## Add saving graph in CSR format for faster loading
- [ ] Add functionality to save graph in CSR format