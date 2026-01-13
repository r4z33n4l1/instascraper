"""Storage management for snapshots and changes."""

import json
from pathlib import Path
from typing import List, Optional
from datetime import datetime

from .config import Config
from .instagram import Snapshot, Changes


class SnapshotStorage:
    """Manages storage and retrieval of snapshots."""

    def __init__(self, config: Config):
        self.config = config
        self.snapshots_dir = config.snapshots_dir
        self.changes_file = config.data_dir / "changes.json"

    def _get_snapshot_path(self, timestamp: int) -> Path:
        """Get the file path for a snapshot."""
        return self.snapshots_dir / f"snapshot_{timestamp}.json"

    def save_snapshot(self, snapshot: Snapshot) -> Path:
        """Save a snapshot to disk."""
        path = self._get_snapshot_path(snapshot.timestamp)
        with open(path, "w") as f:
            json.dump(snapshot.to_dict(), f, indent=2)

        # Cleanup old snapshots if needed
        self._cleanup_old_snapshots()

        return path

    def load_snapshot(self, timestamp: int) -> Optional[Snapshot]:
        """Load a snapshot from disk."""
        path = self._get_snapshot_path(timestamp)
        if not path.exists():
            return None

        with open(path) as f:
            data = json.load(f)
            return Snapshot.from_dict(data)

    def get_latest_snapshot(self) -> Optional[Snapshot]:
        """Get the most recent snapshot."""
        snapshots = self.list_snapshots()
        if not snapshots:
            return None
        return self.load_snapshot(snapshots[0])

    def get_previous_snapshot(self) -> Optional[Snapshot]:
        """Get the second most recent snapshot."""
        snapshots = self.list_snapshots()
        if len(snapshots) < 2:
            return None
        return self.load_snapshot(snapshots[1])

    def list_snapshots(self) -> List[int]:
        """List all snapshot timestamps, newest first."""
        if not self.snapshots_dir.exists():
            return []

        snapshots = []
        for path in self.snapshots_dir.glob("snapshot_*.json"):
            try:
                timestamp = int(path.stem.replace("snapshot_", ""))
                snapshots.append(timestamp)
            except ValueError:
                continue

        return sorted(snapshots, reverse=True)

    def delete_snapshot(self, timestamp: int) -> bool:
        """Delete a specific snapshot."""
        path = self._get_snapshot_path(timestamp)
        if path.exists():
            path.unlink()
            return True
        return False

    def _cleanup_old_snapshots(self):
        """Remove old snapshots beyond the max limit."""
        snapshots = self.list_snapshots()
        if len(snapshots) > self.config.max_snapshots:
            for ts in snapshots[self.config.max_snapshots:]:
                self.delete_snapshot(ts)

    def save_changes(self, changes: Changes):
        """Save detected changes to the changes file."""
        all_changes = self.load_all_changes()

        # Add new changes with timestamps
        for follower in changes.gained_followers:
            all_changes["gained_followers"].append({
                **follower,
                "detectedAt": changes.timestamp
            })
        for follower in changes.lost_followers:
            all_changes["lost_followers"].append({
                **follower,
                "detectedAt": changes.timestamp
            })
        for following in changes.started_following:
            all_changes["started_following"].append({
                **following,
                "detectedAt": changes.timestamp
            })
        for following in changes.stopped_following:
            all_changes["stopped_following"].append({
                **following,
                "detectedAt": changes.timestamp
            })

        # Trim to max changes
        max_changes = 1000
        for key in all_changes:
            if len(all_changes[key]) > max_changes:
                all_changes[key] = all_changes[key][-max_changes:]

        with open(self.changes_file, "w") as f:
            json.dump(all_changes, f, indent=2)

    def load_all_changes(self) -> dict:
        """Load all saved changes."""
        if not self.changes_file.exists():
            return {
                "gained_followers": [],
                "lost_followers": [],
                "started_following": [],
                "stopped_following": [],
            }

        with open(self.changes_file) as f:
            return json.load(f)

    def get_summary(self) -> dict:
        """Get a summary of stored data."""
        snapshots = self.list_snapshots()
        changes = self.load_all_changes()

        latest = self.get_latest_snapshot()

        return {
            "total_snapshots": len(snapshots),
            "latest_timestamp": snapshots[0] if snapshots else None,
            "latest_date": datetime.fromtimestamp(snapshots[0] / 1000).isoformat() if snapshots else None,
            "current_followers": latest.follower_count if latest else 0,
            "current_following": latest.following_count if latest else 0,
            "total_gained_followers": len(changes["gained_followers"]),
            "total_lost_followers": len(changes["lost_followers"]),
            "total_started_following": len(changes["started_following"]),
            "total_stopped_following": len(changes["stopped_following"]),
        }

    def export_to_csv(self, output_path: Path, data_type: str = "changes") -> Path:
        """Export data to CSV format."""
        import csv

        if data_type == "changes":
            changes = self.load_all_changes()
            rows = []

            for category, items in changes.items():
                for item in items:
                    rows.append({
                        "type": category,
                        "username": item.get("username", ""),
                        "full_name": item.get("fullName", ""),
                        "id": item.get("id", ""),
                        "detected_at": datetime.fromtimestamp(
                            item.get("detectedAt", 0) / 1000
                        ).isoformat() if item.get("detectedAt") else "",
                    })

            with open(output_path, "w", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=["type", "username", "full_name", "id", "detected_at"])
                writer.writeheader()
                writer.writerows(rows)

        elif data_type == "snapshot":
            latest = self.get_latest_snapshot()
            if not latest:
                raise ValueError("No snapshots available")

            rows = []
            for follower in latest.followers:
                rows.append({
                    "type": "follower",
                    "username": follower.get("username", ""),
                    "full_name": follower.get("fullName", ""),
                    "id": follower.get("id", ""),
                })
            for following in latest.following:
                rows.append({
                    "type": "following",
                    "username": following.get("username", ""),
                    "full_name": following.get("fullName", ""),
                    "id": following.get("id", ""),
                })

            with open(output_path, "w", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=["type", "username", "full_name", "id"])
                writer.writeheader()
                writer.writerows(rows)

        return output_path
