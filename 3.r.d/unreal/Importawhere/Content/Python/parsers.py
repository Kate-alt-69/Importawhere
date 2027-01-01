"""
Static Blockbench (.bbmodel) & Wavefront (.obj) Converters for Unreal Engine 5
(3.r.d/unreal/Importawhere/Content/Python/parsers.py)

Provides pure-Python static conversion between Blockbench `.bbmodel` JSON and
Unreal Engine `StaticMeshActor` bounds/transforms (100 cm = 1 m = 16 Blockbench units).
"""

import json
import os
import uuid


def export_actors_to_bbmodel(mesh_actors, output_filepath):
	"""Exports selected Unreal StaticMeshActors as Blockbench `.bbmodel` cube elements."""
	elements = []
	outliner = []
	# Unreal uses centimeters (100 cm = 1 m); Blockbench uses 16 units = 1 m
	cm_to_bb = 16.0 / 100.0

	for actor in mesh_actors:
		origin, extent = actor.get_actor_bounds(only_colliding_components=False)
		f_pt = [
			round((origin.x - extent.x) * cm_to_bb, 4),
			round((origin.z - extent.z) * cm_to_bb, 4),
			round(-(origin.y + extent.y) * cm_to_bb, 4),
		]
		t_pt = [
			round((origin.x + extent.x) * cm_to_bb, 4),
			round((origin.z + extent.z) * cm_to_bb, 4),
			round(-(origin.y - extent.y) * cm_to_bb, 4),
		]
		elem_id = str(uuid.uuid4())
		elements.append({
			"name": actor.get_actor_label(),
			"type": "cube",
			"uuid": elem_id,
			"from": f_pt,
			"to": t_pt,
			"faces": {
				face: {"uv": [0, 0, 16, 16], "texture": 0}
				for face in ("north", "east", "south", "west", "up", "down")
			},
		})
		outliner.append(elem_id)

	doc = {
		"meta": {"format_version": "4.10", "model_format": "free", "box_uv": False},
		"name": os.path.splitext(os.path.basename(output_filepath))[0],
		"resolution": {"width": 16, "height": 16},
		"elements": elements,
		"outliner": outliner,
		"textures": [],
	}
	with open(output_filepath, "w", encoding="utf-8") as fh:
		json.dump(doc, fh, indent="\t")
