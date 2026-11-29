#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
.venv/bin/python -m pip install 'faster-whisper>=1.1,<2' 'kokoro-onnx>=0.4,<0.5' 'soundfile>=0.13,<0.14' 'av==16.1.0'
mkdir -p runtime/models
curl --fail --location --retry 2 https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx -o runtime/models/kokoro-v1.0.onnx
curl --fail --location --retry 2 https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin -o runtime/models/voices-v1.0.bin
.venv/bin/python -c 'from faster_whisper import WhisperModel; WhisperModel("tiny.en",device="cpu",compute_type="int8")'
.venv/bin/python -m pip freeze | sed 's|^-e file:.*|-e .|' > requirements-voice.lock
echo "Local speech models ready. First synthesis can take a few seconds."
