EVIVor — Independent TFLite Reference Parity Check

Purpose
Run the exact packaged evivor_model.tflite against the same eight raw 100x6 validation windows used by the Pico Replay firmware. This isolates whether the saved expected_q=-58 for sample 4 matches the shipped TFLite model.

Files
- evivor_model.tflite: exact deployed model binary (SHA-256 in ARTIFACT_SHA256 below)
- evivor_config.json: exact normalization and quantization constants
- replay_reference_inputs.npz: 8 raw windows, labels and expected outputs from the Replay header
- run_reference_check.py: independent TensorFlow Lite reference runner

Google Colab steps
1. Upload this ZIP to a Colab session and unzip it.
2. In a code cell run:
   !python /content/EVIVor_Reference_Parity_Check_v1/run_reference_check.py
   (Adjust the path if Colab extracted it elsewhere.)
3. Send the full output, especially sample index 4 and TFLITE_REFERENCE_SUMMARY.

Interpretation
- If TFLite also outputs -62 for sample 4, the replay header's expected -58 is stale or came from a different inference/preprocessing state; this is not a Pico runtime mismatch.
- If TFLite outputs -58 while the Pico outputs -62, there is a true TFLM-vs-TFLite discrepancy, and we will then isolate input quantization vs kernel/runtime behavior.

The script explicitly uses float32 preprocessing and tries TensorFlow Lite BUILTIN_REF first. It does not change the model, threshold, firmware or labels.

This is parity debugging only, not real-world fall-detection validation.
