import requests
import json
import base64
import os
import sys
import io
from PIL import Image

def analyze_document(image_path, endpoint="http://localhost:8080/v1/chat/completions", model="qwen2.5vl:3b"):
    """
    Sends a document image to the RamaLama agent and extracts parameters as JSON.
    """
    if not os.path.exists(image_path):
        print(f"Error: File {image_path} not found.")
        return None

    # Resize image to stay under 500KB and reasonable dimensions
    try:
        with Image.open(image_path) as img:
            # Max dimensions to avoid tokenization/memory issues
            max_dim = 512
            if img.width > max_dim or img.height > max_dim:
                img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
            
            # Save to buffer with quality adjustment to hit < 500KB
            quality = 90
            buffer = io.BytesIO()
            img.convert("RGB").save(buffer, format="JPEG", quality=quality)
            
            while buffer.tell() > 500 * 1024 and quality > 10:
                quality -= 15
                buffer = io.BytesIO()
                img.convert("RGB").save(buffer, format="JPEG", quality=quality)
            
            image_data = base64.b64encode(buffer.getvalue()).decode("utf-8")
    except Exception as e:
        print(f"⚠️ Warning: Could not resize image: {e}. Sending original.")
        with open(image_path, "rb") as f:
            image_data = base64.b64encode(f.read()).decode("utf-8")

    payload = {
        "model": model,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text", 
                        "text": "Extract doc info to JSON. Rules: 1. Issuer: provider (logo/header). 2. Recipient: parties named. 3. IDs/Dates: context-aware labels (e.g. invoice_no, expiry). Schema: { \"document_type\": \"string\", \"issuer\": { \"name\": \"string\", \"source\": \"H|S|F\" }, \"recipients\": [ { \"name\": \"string\", \"type\": \"I|G\" } ], \"ids\": [ { \"type\": \"string\", \"value\": \"string\" } ], \"dates\": [ { \"type\": \"string\", \"value\": \"YYYY-MM-DD\", \"context\": \"string\" } ] }"
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/jpeg;base64,{image_data}"}
                    }
                ]
            }
        ],
        "temperature": 0.1,
        "max_tokens": 512,
        "stream": False
    }

    print(f"🚀 Sending {image_path} to agent ({model})...")
    try:
        response = requests.post(endpoint, json=payload)
        response.raise_for_status()
        result = response.json()
        content = result['choices'][0]['message']['content']
        
        # Try to parse JSON from response (it might be wrapped in markdown)
        try:
            if "```json" in content:
                content = content.split("```json")[1].split("```")[0].strip()
            elif "```" in content:
                content = content.split("```")[1].split("```")[0].strip()
            
            return json.loads(content)
        except Exception as e:
            print(f"⚠️ Failed to parse JSON from response: {e}")
            print(f"Raw content: {content}")
            return None

    except Exception as e:
        print(f"❌ Error communicating with RamaLama: {e}")
        return None

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python doc-agent.py <image_path>")
        sys.exit(1)

    image_path = sys.argv[1]
    data = analyze_document(image_path)
    if data:
        print("\n✅ Extracted Parameters:")
        print(json.dumps(data, indent=2))
    else:
        print("\n❌ Failed to extract parameters.")
