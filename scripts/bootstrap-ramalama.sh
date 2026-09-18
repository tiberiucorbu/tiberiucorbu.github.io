#!/bin/bash
# scripts/bootstrap-ramalama.sh

# Exit on error
set -e

# Default model, can be overridden by environment variable
# Qwen2.5-VL-3B is a very robust vision model.
# We use --device none to hide the unstable Intel iGPU from the container.
# This forces a pure, stable CPU environment.
MODEL=${RAMALAMA_MODEL:-"qwen2.5vl:3b"}
CTX_SIZE=${RAMALAMA_CTX_SIZE:-4096}
NGL=${RAMALAMA_NGL:-0}

echo "🦙 RamaLama Bootstrap"
echo "────────────────────────────────────────"

# Check if ramalama is installed
if ! command -v ramalama &> /dev/null; then
    echo "❌ Error: ramalama is not installed."
    echo "Please install it first: https://github.com/containers/ramalama"
    exit 1
fi

# Pull the model if not present
echo "🔍 Checking for model: $MODEL"
if ! ramalama list | grep -q "$MODEL"; then
    echo "📥 Pulling $MODEL (this may take a while)..."
    ramalama pull "$MODEL"
else
    echo "✅ Model $MODEL already available."
fi

# Stop existing container if running
if ramalama containers | grep -q "ramalama-server"; then
    echo "🛑 Stopping existing ramalama-server..."
    ramalama stop ramalama-server || true
fi

echo "🚀 Starting RamaLama server on http://localhost:8080"
echo "📝 Mode: Pure CPU (Isolated from GPU)"
echo "📝 Context: $CTX_SIZE tokens"
echo "────────────────────────────────────────"

# Run the model in serve mode
# Using --device none to ensure the container doesn't try to touch the GPU
ramalama serve --name ramalama-server --port 8080 --device none "$MODEL" -c "$CTX_SIZE" --ngl "$NGL" --detach

echo "✅ RamaLama is starting in the background."
echo "   Use 'ramalama containers' to check status."
echo "   Use 'podman logs -f ramalama-server' to see logs."
echo "   Use 'ramalama stop ramalama-server' to stop."
echo "────────────────────────────────────────"
