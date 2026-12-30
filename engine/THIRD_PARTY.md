# Third-party components

| Component | Use | Licence | Notes |
| --- | --- | --- | --- |
| @mediapipe/tasks-vision 0.10.20 | Face/Hand Landmarker (browser) | Apache-2.0 | WASM + `.task` models fetched from Google CDNs at runtime |
| fflate | zip read/write | MIT | |
| OpenAI gpt-image-2.5-sunburst | Decomposition + extras (`ai/pipeline`) | API terms of use | Hosted API; no weights distributed. Users need their own key |
| See-through (shitagaki-lab) | Planned decomposer | Code Apache-2.0; weights: **check before use** | Weights are SDXL-based and trained on data bootstrapped from commercial Live2D models — confirm terms; download at install time, never redistribute |
| NumPy, SciPy, OpenCV, Pillow | Image processing | BSD / Apache-2.0 / HPND | |
| FastAPI, Uvicorn | Job server | MIT / BSD | |
| Vite, Vitest, TypeScript, tsx | Tooling | MIT / Apache-2.0 | |

Users must own or have rights to the art they upload; uploads are never used for training without opt-in.
