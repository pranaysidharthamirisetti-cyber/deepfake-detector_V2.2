# 🧠 Deepfake Detector – Chrome Extension (Manifest V3)

A browser extension that brings the DeepfakeDetector model directly into your browser.

## Folder Structure

```
deepfake-detector-extension/
├── manifest.json           ← Manifest V3 entry point
├── background/
│   ├── service_worker.js   ← Handles context menus, inference requests, history
│   └── context_menus.js    ← Right-click menu registration
├── content/
│   ├── content.js          ← Injects result badges on page images
│   └── overlay.css         ← Badge / overlay styles
├── popup/
│   ├── popup.html          ← Extension popup UI
│   ├── popup.css           ← Dark-theme popup styles
│   └── popup.js            ← Tab switching, file/URL analysis, stats
├── pages/
│   ├── settings.html       ← Backend URL + detection options
│   └── history.html        ← Last 100 scan results
└── icons/
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

## Setup & Installation

### Step 1 – Start your Python backend

The extension sends requests to your local **web-app.py** server.
You need to expose a `/api/predict` endpoint. A FastAPI wrapper is the easiest path:

```bash
pip install fastapi uvicorn torch torchvision pillow opencv-python
```

Add this to **web-app.py** (or create `api_server.py`):

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import base64, io, torch
from PIL import Image
from torchvision import transforms
from torchvision.models import efficientnet_b0

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

def load_model():
    model = efficientnet_b0()
    model.classifier[1] = torch.nn.Linear(model.classifier[1].in_features, 2)
    model.load_state_dict(torch.load("models/best_model-v3.pt", map_location="cpu"))
    model.eval()
    return model

model = load_model()
preprocess = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize([0.485,0.456,0.406],[0.229,0.224,0.225])
])

class PredictRequest(BaseModel):
    image: str   # base64 data URL
    advanced: bool = False
    checks: list = []

@app.post("/api/predict")
def predict(req: PredictRequest):
    header, data = req.image.split(",", 1)
    img = Image.open(io.BytesIO(base64.b64decode(data))).convert("RGB")
    tensor = preprocess(img).unsqueeze(0)
    with torch.no_grad():
        out = model(tensor)
        probs = torch.softmax(out, dim=1)[0]
        pred = torch.argmax(probs).item()
    return {
        "label": "Deepfake" if pred == 1 else "Real",
        "is_fake": pred == 1,
        "confidence": float(probs[pred]),
        "real_prob": float(probs[0]),
        "fake_prob": float(probs[1]),
        "checks": {}
    }
```

Run: `uvicorn api_server:app --port 7860`

### Step 2 – Load the extension in Chrome

1. Open `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `deepfake-detector-extension/` folder

### Step 3 – Use it

| How | What to do |
|-----|-----------|
| **Popup** | Click the extension icon → Upload tab or URL tab |
| **Right-click image** | Right-click any image → 🧠 Deepfake Detector → Analyze this Image |
| **Scan whole page** | Right-click page → 🧠 Deepfake Detector → Scan All Images on Page |

## Advanced Detection Checks

The backend can return these optional sub-checks (set `advanced: true` in request):

| Check | What it detects |
|-------|----------------|
| `frequency_analysis` | GAN fingerprints in DCT/FFT spectrum |
| `compression_artifacts` | Double-compression or re-encoding patterns |
| `face_consistency` | Facial landmark consistency across video frames |
| `metadata` | Suspicious EXIF / encoding metadata |

Enable/disable checks in **Settings** (⚙️ icon in popup).

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| Backend URL | `http://localhost:7860` | Python FastAPI server address |
| Video Frame Count | `16` | Frames sampled per video for analysis |
| Show badges | On | Overlay results on page images |
| Auto-dismiss real | On | Hide green badges after 6s |

## History

Click 📋 in the popup to see the last 100 scan results with timestamps and confidence scores.
