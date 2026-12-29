# Importawhere Companion Bridge Protocol

The optional **Importawhere Companion** is a standalone desktop server (Python or Rust) installed separately by the user. It listens on `http://127.0.0.1:47291` and exchanges **pure data only** (JSON + `.glb`) with the Blockbench plugin.

## Endpoints

### `GET /health`
Returns `200 OK` with `{ "status": "ok", "version": "0.2.0" }`.

### `POST /inspect`
Request body:
```json
{
	"filePath": "D:\\Projects\\base-cherectors-file.blend"
}
```
Behavior (for `.blend`): Invokes local Blender safely via:
`blender --background --disable-autoexec "<filePath>" --python inspect_blend.py`

Response body:
```json
{
	"fileName": "base-cherectors-file.blend",
	"engine": "blender",
	"items": [
		{
			"id": "cherector-default-base.high-mid",
			"name": "cherector-default-base.high-mid",
			"type": "ARMATURE",
			"parent": null,
			"triangleCount": 0
		}
	]
}
```

### `POST /extract`
Request body:
```json
{
	"filePath": "D:\\Projects\\base-cherectors-file.blend",
	"objectNames": ["cherector-default-base.high-mid"]
}
```
Response body: Raw binary `model/gltf-binary` (`.glb`) containing only the requested objects, which the Blockbench plugin feeds straight into `GLTFLoader`.
