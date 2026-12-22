# 5. Own WebGL layers inside MapLibre

**Status:** accepted

## Context

The atlas needs a globe and a flat map, terrain, labels, and effects that no map library has. Writing a
map engine from scratch would take the time that should go into history. Styling only what a library
offers would look like every other map.

## Decision

MapLibre provides camera, projection, terrain colours and labels. History is drawn by our own WebGL2
layers in its render loop, using its projection so that globe and flat map share the same shaders.
The engine has no dependency on React.

## Consequences

- States are painted into a texture first. Borders are found in screen space and stay sharp at every
  zoom.
- Layers have to follow MapLibre's internal projection interface and need a look when it is updated.
- The engine can be used without the interface, for example in an exhibition.
