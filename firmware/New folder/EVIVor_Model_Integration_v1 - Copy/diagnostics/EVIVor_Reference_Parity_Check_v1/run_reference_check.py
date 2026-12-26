#!/usr/bin/env python3
"""Independent full-TFLite reference check for the EVIVor Pico replay vectors."""
from pathlib import Path
import json
import numpy as np

HERE = Path(__file__).resolve().parent
MODEL = HERE / "evivor_model.tflite"
CONFIG = json.loads((HERE / "evivor_config.json").read_text(encoding="utf-8"))
DATA = np.load(HERE / "replay_reference_inputs.npz")

try:
    import tensorflow as tf
    Interpreter = tf.lite.Interpreter
    try:
        RESOLVER = tf.lite.experimental.OpResolverType.BUILTIN_REF
        interpreter = Interpreter(
            model_path=str(MODEL),
            experimental_op_resolver_type=RESOLVER,
            num_threads=1,
        )
        resolver_name = "BUILTIN_REF"
    except (AttributeError, TypeError, ValueError):
        interpreter = Interpreter(model_path=str(MODEL), num_threads=1)
        resolver_name = "TensorFlow Lite default resolver (BUILTIN_REF unavailable)"
except ImportError:
    try:
        from tflite_runtime.interpreter import Interpreter
        interpreter = Interpreter(model_path=str(MODEL), num_threads=1)
        resolver_name = "tflite_runtime default resolver"
    except ImportError as exc:
        raise SystemExit(
            "TensorFlow Lite Interpreter is unavailable. In Colab, run: !pip install tensorflow"
        ) from exc

interpreter.allocate_tensors()
in_detail = interpreter.get_input_details()[0]
out_detail = interpreter.get_output_details()[0]
print("EVIVor independent TFLite reference check")
print("Model SHA-256:", __import__("hashlib").sha256(MODEL.read_bytes()).hexdigest())
print("Resolver:", resolver_name)
print("Input:", in_detail["shape"], in_detail["dtype"], "quantization=", in_detail["quantization"])
print("Output:", out_detail["shape"], out_detail["dtype"], "quantization=", out_detail["quantization"])

raw = DATA["raw"].astype(np.float32, copy=False)
labels = DATA["actual_label"]
expected_q = DATA["expected_output_q"]
expected_pred = DATA["expected_prediction"]
mean = np.asarray(CONFIG["normalization_mean"], dtype=np.float32)
std = np.asarray(CONFIG["normalization_std"], dtype=np.float32)
input_scale, input_zero_point = in_detail["quantization"]
output_scale, output_zero_point = out_detail["quantization"]
if in_detail["dtype"] != np.int8 or out_detail["dtype"] != np.int8:
    raise SystemExit("Unexpected model I/O dtype: expected full INT8")

results=[]
print("\nindex,label,expected_q,tflite_q,probability,expected_class,tflite_class,q_match,prediction_match")
for i in range(len(raw)):
    # Explicit float32 stages mirror the Pico C++ normalization arithmetic.
    normalized = np.empty((100, 6), dtype=np.float32)
    for ch in range(6):
        normalized[:, ch] = np.float32(
            np.float32(raw[i, :, ch] - mean[ch]) / std[ch]
        )
    scaled = np.float32(
        normalized / np.float32(input_scale) + np.float32(input_zero_point)
    )
    quantized = np.clip(np.rint(scaled), -128, 127).astype(np.int8)
    interpreter.set_tensor(in_detail["index"], quantized.reshape(1,100,6))
    interpreter.invoke()
    q = int(interpreter.get_tensor(out_detail["index"]).reshape(-1)[0])
    probability = max(0.0, min(1.0, (q - int(output_zero_point))*float(output_scale)))
    predicted = int(q >= int(CONFIG["decision_threshold_int8"]))
    q_match = q == int(expected_q[i])
    pred_match = predicted == int(expected_pred[i])
    results.append((q, predicted, probability))
    print(f"{i},{'FALL' if labels[i] else 'ADL'},{int(expected_q[i])},{q},{probability:.6f},"
          f"{'FALL' if expected_pred[i] else 'ADL'},{'FALL' if predicted else 'ADL'},"
          f"{int(q_match)},{int(pred_match)}")

exact = sum(r[0] == int(expected_q[i]) for i,r in enumerate(results))
within1 = sum(abs(r[0] - int(expected_q[i])) <= 1 for i,r in enumerate(results))
predictions = sum(r[1] == int(expected_pred[i]) for i,r in enumerate(results))
print(f"\nTFLITE_REFERENCE_SUMMARY | predictions={predictions}/8 | outputs_within_1={within1}/8 | exact_q={exact}/8")
print("\nReplay sample index 4 (zero-based) details:")
print("expected_q:", int(expected_q[4]), "tflite_q:", results[4][0], "difference:", results[4][0]-int(expected_q[4]))
print("This compares the packaged model to the saved replay expectations; it does not validate real sensor placement/performance.")
