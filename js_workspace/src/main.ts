// Entry point. Looks up the canvas, kicks off the renderer, and surfaces any
// initialisation error as a visible DOM message.

import { initGraphRenderer } from "./render/renderer";

/** Render a fatal error in the DOM and stop. */
function fail(message: string): never {
  document.body.innerHTML = `<pre style="color:#f88;padding:1rem;font:14px monospace">${message}</pre>`;
  throw new Error(message);
}

const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement | null;
if (!canvas) fail("Canvas element #gpu-canvas not found.");

initGraphRenderer(canvas).catch((err) => fail(String(err)));
