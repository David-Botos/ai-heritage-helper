"""Makes the two files in public/faces/, with the numbers in the order lib/face-net.ts reads them.

pip install onnx numpy, then:
  python tools/faces.py find face_detection_yunet_2023mar.onnx public/faces/yunet.bin
  python tools/faces.py know face_recognition_sface_2021dec.onnx public/faces/sface.bin
Where the models come from is in public/faces/SOURCE.md. After changing a file, raise its ?v= in lib/faces.worker.ts.
"""
import sys
import numpy as np
import onnx
from onnx import numpy_helper

what, source, target = sys.argv[1:]
graph = onnx.load(source).graph
saved = {t.name: numpy_helper.to_array(t) for t in graph.initializer}


def find():
    layers = [n for n in graph.node if n.op_type == "Conv"]
    # Where the eyes, nose and mouth are comes last, because it's only worked out when asked for.
    layers.sort(key=lambda n: "multi_level_kps" in n.input[1])
    flat = np.concatenate([saved[name].ravel() for n in layers for name in n.input[1:]]).astype("<f4")
    flat.tofile(target)
    print(len(layers), "layers,", flat.size, "numbers")


def know():
    """Each step is a mix, a rescale and a bend. The rescale joins the mix, and the mix is kept as whole numbers from -127 to 127 with one scale for each channel, which makes the file four times smaller."""
    floats, bytes_ = [], []

    def keep(w, add, bend=None):
        scale = np.abs(w.reshape(len(w), -1)).max(1) / 127
        scale[scale == 0] = 1
        floats.extend([scale, add] + ([bend] if bend is not None else []))
        bytes_.append(np.round(w.reshape(len(w), -1) / scale[:, None]).astype(np.int8).ravel())

    def rescale(node):
        scale, add, mean, var = (saved[i].astype(np.float64) for i in node.input[1:])
        eps = next(a.f for a in node.attribute if a.name == "epsilon")
        k = scale / np.sqrt(var + eps)
        return k, add - mean * k

    nodes, steps = list(graph.node), 0
    for i, n in enumerate(nodes):
        if n.op_type == "Conv":
            assert len(n.input) == 2 and nodes[i + 1].op_type == "BatchNormalization" and nodes[i + 2].op_type == "PRelu"
            k, add = rescale(nodes[i + 1])
            keep(saved[n.input[1]].astype(np.float64) * k[:, None, None, None], add, saved[nodes[i + 2].input[1]].ravel())
            steps += 1
        elif n.op_type == "Gemm":
            before, after = [rescale(x) for x in nodes if x.op_type == "BatchNormalization" and x not in [nodes[j + 1] for j, m in enumerate(nodes) if m.op_type == "Conv"]]
            w, b = saved[n.input[1]].astype(np.float64), saved[n.input[2]].astype(np.float64)
            each = w.shape[1] // len(before[0])
            b = b + w @ np.repeat(before[1], each)
            keep(w * np.repeat(before[0], each) * after[0][:, None], b * after[0] + after[1])
            steps += 1
    f, b = np.concatenate(floats).astype("<f4"), np.concatenate(bytes_)
    with open(target, "wb") as out:
        out.write(np.array([f.size], "<u4").tobytes() + f.tobytes() + b.tobytes())
    print(steps, "steps,", f.size, "numbers and", b.size, "small ones")


{"find": find, "know": know}[what]()
