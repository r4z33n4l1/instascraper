"""Configuration management for InstaTracker Snapshot Tool."""

import json
import os
from pathlib import Path
from typing import Optional

# Default paths
DEFAULT_DATA_DIR = Path.home() / ".instatracker"
DEFAULT_SESSION_FILE = DEFAULT_DATA_DIR / "session.json"
DEFAULT_SNAPSHOTS_DIR = DEFAULT_DATA_DIR / "snapshots"
DEFAULT_CONFIG_FILE = DEFAULT_DATA_DIR / "config.json"

# Instagram API constants
IG_APP_ID = "936619743392459"
REQUEST_DELAY = 1.5  # seconds between paginated requests
MAX_RETRIES = 3
INITIAL_BACKOFF = 5  # seconds for rate limit backoff

# Default config values
DEFAULT_CONFIG = {
    "headless": False,
    "max_snapshots": 100,
    "request_delay": REQUEST_DELAY,
    "browser_timeout": 60000,  # 60 seconds
}


class Config:
    """Configuration manager for the snapshot tool."""

    def __init__(self, config_path: Optional[Path] = None):
        self.config_path = config_path or DEFAULT_CONFIG_FILE
        self.data_dir = DEFAULT_DATA_DIR
        self.session_file = DEFAULT_SESSION_FILE
        self.snapshots_dir = DEFAULT_SNAPSHOTS_DIR
        self._config = DEFAULT_CONFIG.copy()
        self._ensure_dirs()
        self._load()

    def _ensure_dirs(self):
        """Ensure all required directories exist."""
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.snapshots_dir.mkdir(parents=True, exist_ok=True)

    def _load(self):
        """Load configuration from file."""
        if self.config_path.exists():
            try:
                with open(self.config_path) as f:
                    saved = json.load(f)
                    self._config.update(saved)
            except (json.JSONDecodeError, IOError):
                pass

    def save(self):
        """Save current configuration to file."""
        with open(self.config_path, "w") as f:
            json.dump(self._config, f, indent=2)

    def get(self, key: str, default=None):
        """Get a configuration value."""
        return self._config.get(key, default)

    def set(self, key: str, value):
        """Set a configuration value."""
        self._config[key] = value

    @property
    def headless(self) -> bool:
        return self._config.get("headless", False)

    @headless.setter
    def headless(self, value: bool):
        self._config["headless"] = value

    @property
    def max_snapshots(self) -> int:
        return self._config.get("max_snapshots", 100)

    @property
    def request_delay(self) -> float:
        return self._config.get("request_delay", REQUEST_DELAY)

    @property
    def browser_timeout(self) -> int:
        return self._config.get("browser_timeout", 60000)
