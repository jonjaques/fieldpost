import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type { Viewer } from './viewer';

/**
 * react-three-fiber hosts the WebGL canvas, resize handling and the on-demand
 * frame loop. The scene itself is the engine's own object graph, mounted as a
 * primitive: hundreds of tiles come and go every second while zooming, which
 * is work for an imperative cache, not for React reconciliation.
 */
function Scene({ viewer }: { viewer: Viewer }) {
  const size = useThree((state) => state.size);

  useEffect(() => {
    viewer.resize(size.width, size.height);
  }, [viewer, size.width, size.height]);

  useFrame((state) => {
    const now = performance.now();
    const dpr = state.viewport.dpr;
    const moving = viewer.controls.tick(now);
    // True while tiles fade in. Loading progress reaches the UI through the
    // viewer store instead (see Viewer.afterFrame), debounced off this loop.
    const fading = viewer.engine.update(now, dpr);
    viewer.afterFrame(dpr);
    if (moving || fading) state.invalidate();
  });

  return <primitive object={viewer.engine.root} />;
}

/**
 * An event layer that is switched off and connects to nothing. Leaving the
 * `events` prop undefined would not do: r3f then falls back to its own pointer
 * events and listens on the canvas all the same.
 */
const NO_EVENTS = () => ({ enabled: false, priority: 0 });

export function SkyCanvas({ viewer }: { viewer: Viewer }) {
  return (
    <Canvas
      frameloop="demand"
      flat
      dpr={[1, 2]}
      camera={viewer.engine.camera}
      gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
      // The engine handles its own pointer input, so skip r3f's raycasting events.
      events={NO_EVENTS}
    >
      <color attach="background" args={['#000000']} />
      <Scene viewer={viewer} />
    </Canvas>
  );
}
