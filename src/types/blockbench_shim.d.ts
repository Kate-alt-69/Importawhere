/**
 * Ambient TypeScript helpers for Blockbench globals and optional runtime fields
 * that may vary slightly across Blockbench 4.x / 5.x versions.
 */

export {};

declare global {
	// Blockbench exposes Three.js globally at runtime
	const THREE: typeof import('three');
}
