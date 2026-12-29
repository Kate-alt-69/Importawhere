/**
 * Ambient TypeScript helpers for Blockbench globals and optional runtime fields
 * that may vary slightly across Blockbench versions.
 */

export {};

declare global {
	// Blockbench exposes Three.js globally at runtime
	const THREE: typeof import('three');

	// Minimal helper for Blockbench's MeshFace constructor & Mesh helpers when strict types vary
	interface ImportawhereTextureData {
		name: string;
		source: string;
	}
}
