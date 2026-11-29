"""Export the exact API schemas for frontend consumers and review."""

import json
from pathlib import Path
from apps.api.main import app as incident
from apps.pulse_api.main import app as pulse

for name, app in (("incident", incident), ("pulse", pulse)):
    Path(f"packages/contracts/{name}.openapi.json").write_text(json.dumps(app.openapi(), indent=2))
