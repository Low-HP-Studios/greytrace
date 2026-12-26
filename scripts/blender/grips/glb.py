"""Reads what the grip maker needs from a GLB, without importing it into the scene."""

import json
import struct

import numpy as np

COMPONENT = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
FULL = {5121: 255, 5123: 65535, 5120: 127, 5122: 32767}


def quat_matrix(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def matrix_quat(m):
    """Unit quaternion (x, y, z, w), w not negative."""
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
    else:
        i = int(np.argmax(np.diag(m)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = np.sqrt(1 + m[i, i] - m[j, j] - m[k, k]) * 2
        q = [0, 0, 0, (m[k, j] - m[j, k]) / s]
        q[i], q[j], q[k] = s / 4, (m[j, i] + m[i, j]) / s, (m[k, i] + m[i, k]) / s
    q = np.array(q) / np.linalg.norm(q)
    return q if q[3] >= 0 else -q


class Glb:
    def __init__(self, path):
        with open(path, "rb") as f:
            data = f.read()
        size = struct.unpack("<I", data[12:16])[0]
        self.json = json.loads(data[20:20 + size])
        start = 20 + size
        self.bin = data[start + 8:start + 8 + struct.unpack("<I", data[start:start + 4])[0]]
        self.nodes = self.json["nodes"]

    def accessor(self, index):
        a = self.json["accessors"][index]
        view = self.json["bufferViews"][a["bufferView"]]
        kind = np.dtype("<" + COMPONENT[a["componentType"]])
        width = WIDTH[a["type"]]
        offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = view.get("byteStride") or kind.itemsize * width
        out = np.zeros((a["count"], width))
        for k in range(width):
            out[:, k] = np.ndarray(a["count"], kind, self.bin, offset + k * kind.itemsize, (stride,))
        return out / FULL[a["componentType"]] if a.get("normalized") else out

    def local(self, node):
        m = np.eye(4)
        if "matrix" in node:
            return np.array(node["matrix"]).reshape(4, 4).T
        m[:3, :3] = quat_matrix(node.get("rotation", [0, 0, 0, 1])) * np.array(node.get("scale", [1, 1, 1]))
        m[:3, 3] = node.get("translation", [0, 0, 0])
        return m

    def parts(self):
        """Triangles of every mesh node in the root's frame {name: (n, 3, 3)}, and the place of every node."""
        parts, places = {}, {}

        def walk(index, above):
            node = self.nodes[index]
            m = above @ self.local(node)
            places[node.get("name")] = m[:3, 3]
            for prim in self.json["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
                points = self.accessor(prim["attributes"]["POSITION"]) @ m[:3, :3].T + m[:3, 3]
                faces = self.accessor(prim["indices"]).astype(int).reshape(-1, 3)
                name = node.get("name")
                parts[name] = np.concatenate([parts[name], points[faces]]) if name in parts else points[faces]
            for child in node.get("children", []):
                walk(child, m)
        for root in self.json["scenes"][0]["nodes"]:
            walk(root, np.eye(4))
        return parts, places

    def faces(self):
        """For the same triangles in the same order, all parts after each other: their places in the texture (n, 3, 2) and their materials."""
        uv, materials = {}, {}

        def walk(index):
            node = self.nodes[index]
            for prim in self.json["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
                corners = self.accessor(prim["indices"]).astype(int).reshape(-1, 3)
                uv.setdefault(node.get("name"), []).append(self.accessor(prim["attributes"]["TEXCOORD_0"])[corners])
                materials.setdefault(node.get("name"), []).append(np.full(len(corners), prim.get("material", 0)))
            for child in node.get("children", []):
                walk(child)
        for root in self.json["scenes"][0]["nodes"]:
            walk(root)
        return [np.concatenate([a for part in kept.values() for a in part]) for kept in (uv, materials)]
