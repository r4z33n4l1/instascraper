"""Instagram API client for fetching user data."""

import asyncio
import json
from typing import Optional, List, Dict, Any, Callable
from dataclasses import dataclass, asdict
from datetime import datetime

from playwright.async_api import Page

from .config import Config, IG_APP_ID, MAX_RETRIES, INITIAL_BACKOFF
from .session import SessionManager


@dataclass
class UserInfo:
    """Instagram user information."""
    id: str
    username: str
    full_name: str
    profile_pic_url: str
    is_private: bool = False
    is_verified: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class Snapshot:
    """A snapshot of followers/following at a point in time."""
    timestamp: int
    user_id: str
    username: str
    followers: List[Dict[str, Any]]
    following: List[Dict[str, Any]]
    follower_count: int
    following_count: int

    def to_dict(self) -> Dict[str, Any]:
        return {
            "timestamp": self.timestamp,
            "userId": self.user_id,
            "username": self.username,
            "followers": self.followers,
            "following": self.following,
            "followerCount": self.follower_count,
            "followingCount": self.following_count,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Snapshot":
        return cls(
            timestamp=data["timestamp"],
            user_id=data["userId"],
            username=data["username"],
            followers=data["followers"],
            following=data["following"],
            follower_count=data["followerCount"],
            following_count=data["followingCount"],
        )


@dataclass
class Changes:
    """Changes detected between two snapshots."""
    gained_followers: List[Dict[str, Any]]
    lost_followers: List[Dict[str, Any]]
    started_following: List[Dict[str, Any]]
    stopped_following: List[Dict[str, Any]]
    timestamp: int

    def to_dict(self) -> Dict[str, Any]:
        return {
            "gainedFollowers": self.gained_followers,
            "lostFollowers": self.lost_followers,
            "startedFollowing": self.started_following,
            "stoppedFollowing": self.stopped_following,
            "timestamp": self.timestamp,
        }

    @property
    def has_changes(self) -> bool:
        return bool(
            self.gained_followers
            or self.lost_followers
            or self.started_following
            or self.stopped_following
        )


class InstagramClient:
    """Client for interacting with Instagram's API."""

    BASE_URL = "https://www.instagram.com"

    def __init__(self, session: SessionManager, config: Config):
        self.session = session
        self.config = config
        self._csrf_token: Optional[str] = None

    async def _get_headers(self) -> Dict[str, str]:
        """Get headers for Instagram API requests."""
        if not self._csrf_token:
            self._csrf_token = await self.session.get_csrf_token()

        return {
            "X-CSRFToken": self._csrf_token or "",
            "X-IG-App-ID": IG_APP_ID,
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded",
        }

    async def _api_request(
        self,
        endpoint: str,
        method: str = "GET",
        params: Optional[Dict] = None
    ) -> Optional[Dict[str, Any]]:
        """Make an API request with retry logic."""
        page = await self.session.get_page()
        headers = await self._get_headers()

        url = f"{self.BASE_URL}{endpoint}"
        if params:
            query = "&".join(f"{k}={v}" for k, v in params.items())
            url = f"{url}?{query}"

        backoff = INITIAL_BACKOFF

        for attempt in range(MAX_RETRIES):
            try:
                response = await page.evaluate(
                    """
                    async ([url, headers]) => {
                        try {
                            const resp = await fetch(url, {
                                method: 'GET',
                                headers: headers,
                                credentials: 'include'
                            });

                            if (!resp.ok) {
                                return { error: true, status: resp.status };
                            }

                            const data = await resp.json();
                            return { error: false, data: data };
                        } catch (e) {
                            return { error: true, message: e.toString() };
                        }
                    }
                    """,
                    [url, headers]
                )

                if not response.get("error"):
                    return response.get("data")

                status = response.get("status")
                if status == 429:  # Rate limited
                    await asyncio.sleep(backoff)
                    backoff *= 2
                    continue
                elif status in (401, 403):  # Auth error
                    raise AuthenticationError("Session expired or invalid")
                else:
                    await asyncio.sleep(1)
                    continue

            except Exception as e:
                if attempt == MAX_RETRIES - 1:
                    raise
                await asyncio.sleep(1)

        return None

    async def get_current_user(self) -> Optional[UserInfo]:
        """Get the currently logged in user's information."""
        data = await self._api_request("/api/v1/accounts/edit/web_form_data/")

        if not data or "form_data" not in data:
            return None

        form_data = data["form_data"]

        # Get additional info from profile
        username = form_data.get("username")
        if username:
            profile_data = await self._api_request(
                "/api/v1/users/web_profile_info/",
                params={"username": username}
            )
            if profile_data and "data" in profile_data:
                user = profile_data["data"].get("user", {})
                return UserInfo(
                    id=user.get("id", ""),
                    username=username,
                    full_name=user.get("full_name", form_data.get("first_name", "")),
                    profile_pic_url=user.get("profile_pic_url", ""),
                    is_private=user.get("is_private", False),
                    is_verified=user.get("is_verified", False),
                )

        return None

    async def get_user_id(self, username: str) -> Optional[str]:
        """Get user ID from username."""
        data = await self._api_request(
            "/api/v1/users/web_profile_info/",
            params={"username": username}
        )

        if data and "data" in data:
            return data["data"].get("user", {}).get("id")
        return None

    async def fetch_followers(
        self,
        user_id: str,
        progress_callback: Optional[Callable[[int, int], None]] = None
    ) -> List[Dict[str, Any]]:
        """Fetch all followers for a user."""
        return await self._fetch_paginated(
            f"/api/v1/friendships/{user_id}/followers/",
            "users",
            progress_callback
        )

    async def fetch_following(
        self,
        user_id: str,
        progress_callback: Optional[Callable[[int, int], None]] = None
    ) -> List[Dict[str, Any]]:
        """Fetch all accounts the user is following."""
        return await self._fetch_paginated(
            f"/api/v1/friendships/{user_id}/following/",
            "users",
            progress_callback
        )

    async def _fetch_paginated(
        self,
        endpoint: str,
        data_key: str,
        progress_callback: Optional[Callable[[int, int], None]] = None
    ) -> List[Dict[str, Any]]:
        """Fetch all pages of a paginated endpoint."""
        all_items = []
        max_id = None
        page = 0

        while True:
            params = {"count": "50"}
            if max_id:
                params["max_id"] = max_id

            data = await self._api_request(endpoint, params=params)

            if not data:
                break

            items = data.get(data_key, [])
            if not items:
                break

            # Normalize user data
            for item in items:
                all_items.append({
                    "id": item.get("pk_id") or item.get("pk") or item.get("id"),
                    "username": item.get("username"),
                    "fullName": item.get("full_name", ""),
                    "profilePicUrl": item.get("profile_pic_url", ""),
                    "isPrivate": item.get("is_private", False),
                    "isVerified": item.get("is_verified", False),
                })

            page += 1
            if progress_callback:
                progress_callback(len(all_items), page)

            # Check if there are more pages
            next_max_id = data.get("next_max_id")
            if not next_max_id or next_max_id == max_id:
                break

            max_id = next_max_id

            # Respect rate limits
            await asyncio.sleep(self.config.request_delay)

        return all_items

    async def take_snapshot(
        self,
        progress_callback: Optional[Callable[[str, int, int], None]] = None
    ) -> Snapshot:
        """
        Take a complete snapshot of followers and following.

        Args:
            progress_callback: Callback with (stage, count, page) updates
        """
        # Get current user
        user = await self.get_current_user()
        if not user:
            raise AuthenticationError("Could not get current user info")

        def followers_progress(count, page):
            if progress_callback:
                progress_callback("followers", count, page)

        def following_progress(count, page):
            if progress_callback:
                progress_callback("following", count, page)

        # Fetch followers
        if progress_callback:
            progress_callback("followers", 0, 0)
        followers = await self.fetch_followers(user.id, followers_progress)

        # Fetch following
        if progress_callback:
            progress_callback("following", 0, 0)
        following = await self.fetch_following(user.id, following_progress)

        return Snapshot(
            timestamp=int(datetime.now().timestamp() * 1000),
            user_id=user.id,
            username=user.username,
            followers=followers,
            following=following,
            follower_count=len(followers),
            following_count=len(following),
        )


def detect_changes(old_snapshot: Snapshot, new_snapshot: Snapshot) -> Changes:
    """Detect changes between two snapshots."""
    old_follower_ids = {f["id"] for f in old_snapshot.followers}
    new_follower_ids = {f["id"] for f in new_snapshot.followers}
    old_following_ids = {f["id"] for f in old_snapshot.following}
    new_following_ids = {f["id"] for f in new_snapshot.following}

    # Create lookup maps
    old_followers_map = {f["id"]: f for f in old_snapshot.followers}
    new_followers_map = {f["id"]: f for f in new_snapshot.followers}
    old_following_map = {f["id"]: f for f in old_snapshot.following}
    new_following_map = {f["id"]: f for f in new_snapshot.following}

    # Find changes
    gained_ids = new_follower_ids - old_follower_ids
    lost_ids = old_follower_ids - new_follower_ids
    started_ids = new_following_ids - old_following_ids
    stopped_ids = old_following_ids - new_following_ids

    return Changes(
        gained_followers=[new_followers_map[id] for id in gained_ids],
        lost_followers=[old_followers_map[id] for id in lost_ids],
        started_following=[new_following_map[id] for id in started_ids],
        stopped_following=[old_following_map[id] for id in stopped_ids],
        timestamp=new_snapshot.timestamp,
    )


class AuthenticationError(Exception):
    """Raised when authentication fails."""
    pass
