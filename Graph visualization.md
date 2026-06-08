# Graph visualization tool

This project's goal is to make a graph visualizer that is interactive, fast and reactive.

## Tech stack

- HTML page
- WebGPU for rendering

# Plan, theory, maths, algorithms

## Undirected graph $G=(V,E)$ with $∣V∣$,$∣E∣$ large

$G$ is an undirected graph, V and E could both be huge in size (millions).

## Ideas
- Initial conditions based on Fiedler vectors (see [[Spectral Graph Theory]])
- The nodes could have mass and try to find an equilibrium based on physical principles.
  - Dampening should be added... You don't want a diverging or wiggling graph.


## Criterias
- Visuals in a 3D scene with camera control and interactivity
  - Node interactivity: hover, click (select), drag
  - Edge interactivity: None
- We cannot expect edges not to cross (some graphs are not planar).
- We expect visualization to be optimized for large number of nodes and edges.
	- We might have to dig for a solid initial condition.
- We expect no node collisions at equilibrium.
 - Drawn nodes have a collision radius.
- Frustum culling (not printing what's away from the camera).


## Open questions
- What algorithms exist in terms of graph visualization?

# Deprecated ideas
- three.js
- WebGL2
