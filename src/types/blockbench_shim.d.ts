/**
 * Ambient TypeScript shims for Blockbench runtime globals and Electron helpers
 * whose declarations vary slightly across Blockbench 4.x / 5.x type packages.
 */

export {};

/** Normalized file payload returned by Blockbench.import and drag handlers */
export interface BlockbenchFileResult {
	name: string;
	path: string;
	content: string | ArrayBuffer | ArrayBufferView;
}

declare global {
	// Blockbench exposes Three.js and JSZip globally at runtime
	const THREE: typeof import('three');
	const JSZip: {
		new (): {
			loadAsync(data: ArrayBuffer | Uint8Array): Promise<{
				files: Record<string, {
					dir: boolean;
					async(type: 'string'): Promise<string>;
					async(type: 'uint8array'): Promise<Uint8Array>;
					async(type: 'arraybuffer'): Promise<ArrayBuffer>;
				}>;
				file(name: string): {
					async(type: 'string'): Promise<string>;
					async(type: 'uint8array'): Promise<Uint8Array>;
					async(type: 'arraybuffer'): Promise<ArrayBuffer>;
				} | null;
			}>;
		};
		loadAsync(data: ArrayBuffer | Uint8Array): Promise<{
			files: Record<string, {
				dir: boolean;
				async(type: 'string'): Promise<string>;
				async(type: 'uint8array'): Promise<Uint8Array>;
				async(type: 'arraybuffer'): Promise<ArrayBuffer>;
			}>;
			file(name: string): {
				async(type: 'string'): Promise<string>;
				async(type: 'uint8array'): Promise<Uint8Array>;
				async(type: 'arraybuffer'): Promise<ArrayBuffer>;
			} | null;
		}>;
	};

	// True on Blockbench Desktop (Electron), false on Web / PWA / Mobile
	const isApp: boolean;

	// Electron's runtime Node require exposed in Blockbench Desktop
	const requireNativeModule: ((id: string) => unknown) | undefined;

	interface Dialog {
		object?: HTMLElement;
	}

	interface PluginStatic {
		register(id: string, options: PluginOptions & { onload?: () => void; onunload?: () => void }): void;
	}

	interface OutlinerElement {
		visibility?: boolean;
	}
}
