/**
 * Importawhere Build Script (esbuild)
 *
 * Bundles src/index.ts into dist/importawhere.js while aliasing the core `three`
 * package to Blockbench's built-in global `THREE` object. This avoids duplicating
 * Three.js inside the plugin bundle, satisfying Blockbench Plugin Store rules and
 * keeping the final output well under the 2 MB limit.
 */

import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const isWatchMode = process.argv.includes('--watch');
const MAX_STORE_BYTES = 2 * 1024 * 1024; // 2 MB Blockbench store hard cap

/**
 * Custom esbuild plugin that redirects bare `import ... from 'three'` calls
 * to Blockbench's global `THREE` namespace, while still allowing esbuild to
 * bundle individual lightweight loaders from `three/addons/loaders/*`.
 */
const blockbenchGlobalThreePlugin = {
	name: 'blockbench-global-three',
	setup(build) {
		// Intercept exact 'three' imports (but NOT 'three/addons/...' or 'three/examples/...')
		build.onResolve({ filter: /^three$/ }, (args) => ({
			path: args.path,
			namespace: 'bb-global-three',
		}));

		// Re-export Blockbench's runtime global THREE object for ESM loader consumers
		build.onLoad({ filter: /.*/, namespace: 'bb-global-three' }, () => ({
			contents: [
				'const T = globalThis.THREE;',
				'export default T;',
				'export const {',
				'	AnimationClip, Bone, Box3, BufferAttribute, BufferGeometry,',
				'	ClampToEdgeWrapping, Color, DataTexture, DoubleSide, Euler,',
				'	ExtrudeGeometry, FileLoader, Float32BufferAttribute, FrontSide,',
				'	Group, ImageBitmapLoader, InstancedMesh, Int32BufferAttribute,',
				'	InterpolateDiscrete, InterpolateLinear, Line, LineBasicMaterial,',
				'	LineSegments, LinearFilter, LinearMipmapLinearFilter, Loader,',
				'	LoaderUtils, Material, Matrix3, Matrix4, Mesh, MeshBasicMaterial,',
				'	MeshLambertMaterial, MeshPhongMaterial, MeshPhysicalMaterial,',
				'	MeshStandardMaterial, MirroredRepeatWrapping, NearestFilter,',
				'	NumberKeyframeTrack, Object3D, ObjectLoader, OrthographicCamera,',
				'	PerspectiveCamera, PointLight, Points, PointsMaterial,',
				'	PropertyBinding, Quaternion, QuaternionKeyframeTrack,',
				'	RepeatWrapping, RGBAFormat, SRGBColorSpace, Shape, ShapePath,',
				'	ShapeUtils, Skeleton, SkinnedMesh, Sphere, SpotLight, Texture,',
				'	TextureLoader, TriangleFanDrawMode, TriangleStripDrawMode,',
				'	Uint16BufferAttribute, Uint32BufferAttribute, Vector2, Vector3,',
				'	Vector4, VectorKeyframeTrack, VertexColors, DirectionalLight,',
				'	AmbientLight, MathUtils, ColorManagement, NoColorSpace',
				'} = T;',
			].join('\n'),
			loader: 'js',
		}));

		// Map JSZip to Blockbench's built-in global JSZip if any loader requests it
		build.onResolve({ filter: /^jszip$/ }, (args) => ({
			path: args.path,
			namespace: 'bb-global-jszip',
		}));

		build.onLoad({ filter: /.*/, namespace: 'bb-global-jszip' }, () => ({
			contents: 'export default globalThis.JSZip;',
			loader: 'js',
		}));
	},
};

/**
 * Checks bundle size after build and warns if approaching the 2 MB store limit.
 */
function reportBundleSize(outputPath) {
	if (!fs.existsSync(outputPath)) {
		return;
	}
	const sizeBytes = fs.statSync(outputPath).size;
	const sizeKB = (sizeBytes / 1024).toFixed(1);
	const pct = ((sizeBytes / MAX_STORE_BYTES) * 100).toFixed(1);
	console.log(`[Importawhere] Built ${outputPath} (${sizeKB} KB — ${pct}% of 2 MB Blockbench store cap)`);
	if (sizeBytes > MAX_STORE_BYTES) {
		console.error('[Importawhere] WARNING: Bundle exceeds the 2 MB Blockbench Plugin Store limit!');
		process.exitCode = 1;
	}
}

const buildOptions = {
	entryPoints: ['src/index.ts'],
	bundle: true,
	format: 'iife',
	platform: 'browser',
	target: ['es2022'],
	minify: !isWatchMode,
	sourcemap: isWatchMode ? 'inline' : false,
	outfile: path.join('dist', 'importawhere.js'),
	plugins: [blockbenchGlobalThreePlugin],
	define: {
		'process.env.NODE_ENV': JSON.stringify(isWatchMode ? 'development' : 'production'),
	},
};

if (isWatchMode) {
	const ctx = await esbuild.context(buildOptions);
	await ctx.watch();
	console.log('[Importawhere] Watching src/ for changes...');
} else {
	await esbuild.build(buildOptions);
	reportBundleSize(buildOptions.outfile);
}
