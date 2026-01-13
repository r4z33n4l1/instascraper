"""Session management for Instagram authentication."""

import json
import asyncio
from pathlib import Path
from typing import Optional
from datetime import datetime

from playwright.async_api import async_playwright, Browser, BrowserContext, Page

from .config import Config, DEFAULT_SESSION_FILE


class SessionManager:
    """Manages Instagram browser sessions with persistence."""

    INSTAGRAM_URL = "https://www.instagram.com"
    LOGIN_URL = "https://www.instagram.com/accounts/login/"

    def __init__(self, config: Config):
        self.config = config
        self.session_file = config.session_file
        self._playwright = None
        self._browser: Optional[Browser] = None
        self._context: Optional[BrowserContext] = None
        self._page: Optional[Page] = None

    async def __aenter__(self):
        await self.start()
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        await self.close()

    async def start(self):
        """Start the browser instance."""
        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(
            headless=self.config.headless,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
            ]
        )

    async def close(self):
        """Close all browser resources."""
        if self._context:
            await self._context.close()
        if self._browser:
            await self._browser.close()
        if self._playwright:
            await self._playwright.stop()

    async def _create_context(self) -> BrowserContext:
        """Create a new browser context with saved state if available."""
        if self.session_file.exists():
            try:
                return await self._browser.new_context(
                    storage_state=str(self.session_file),
                    viewport={"width": 1280, "height": 720},
                    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                )
            except Exception:
                pass

        return await self._browser.new_context(
            viewport={"width": 1280, "height": 720},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )

    async def get_context(self) -> BrowserContext:
        """Get or create browser context."""
        if not self._context:
            self._context = await self._create_context()
        return self._context

    async def get_page(self) -> Page:
        """Get or create the main page."""
        if not self._page:
            context = await self.get_context()
            self._page = await context.new_page()
        return self._page

    async def save_session(self):
        """Save the current session state to file."""
        if self._context:
            await self._context.storage_state(path=str(self.session_file))

    async def is_logged_in(self) -> bool:
        """Check if the user is currently logged into Instagram."""
        page = await self.get_page()

        try:
            await page.goto(self.INSTAGRAM_URL, wait_until="networkidle", timeout=self.config.browser_timeout)

            # Check for logged-in indicators
            # Look for the profile link or home feed elements
            logged_in = await page.evaluate("""
                () => {
                    // Check if we're redirected to login page
                    if (window.location.pathname.includes('/accounts/login')) {
                        return false;
                    }
                    // Check for logged-in elements
                    const hasNavBar = document.querySelector('nav[role="navigation"]') !== null;
                    const hasCreateButton = document.querySelector('svg[aria-label="New post"]') !== null ||
                                           document.querySelector('[aria-label="Home"]') !== null;
                    return hasNavBar || hasCreateButton || !window.location.pathname.includes('/accounts/');
                }
            """)

            # Also verify by checking cookies
            cookies = await self._context.cookies()
            session_cookie = any(c["name"] == "sessionid" for c in cookies)

            return logged_in and session_cookie

        except Exception as e:
            return False

    async def login_interactive(self, callback=None) -> bool:
        """
        Open browser for interactive login.

        Args:
            callback: Optional callback function for status updates

        Returns:
            True if login successful, False otherwise
        """
        # Force non-headless for interactive login
        if self._browser:
            await self._browser.close()

        self._browser = await self._playwright.chromium.launch(
            headless=False,  # Always show browser for login
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
            ]
        )

        # Reset context for fresh login
        self._context = await self._browser.new_context(
            viewport={"width": 1280, "height": 720},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
        self._page = await self._context.new_page()

        if callback:
            callback("Opening Instagram login page...")

        await self._page.goto(self.LOGIN_URL, wait_until="networkidle")

        if callback:
            callback("Please log in to Instagram in the browser window.")
            callback("The tool will automatically detect when you're logged in.")

        # Wait for login to complete (check periodically)
        max_wait = 300  # 5 minutes
        check_interval = 2
        waited = 0

        while waited < max_wait:
            await asyncio.sleep(check_interval)
            waited += check_interval

            try:
                cookies = await self._context.cookies()
                session_cookie = any(c["name"] == "sessionid" for c in cookies)

                if session_cookie:
                    current_url = self._page.url
                    if not "/accounts/login" in current_url:
                        if callback:
                            callback("Login detected! Saving session...")
                        await self.save_session()
                        return True
            except Exception:
                continue

        return False

    async def get_csrf_token(self) -> Optional[str]:
        """Get the CSRF token from cookies."""
        if not self._context:
            return None

        cookies = await self._context.cookies()
        for cookie in cookies:
            if cookie["name"] == "csrftoken":
                return cookie["value"]
        return None

    async def get_session_id(self) -> Optional[str]:
        """Get the session ID from cookies."""
        if not self._context:
            return None

        cookies = await self._context.cookies()
        for cookie in cookies:
            if cookie["name"] == "sessionid":
                return cookie["value"]
        return None

    def has_saved_session(self) -> bool:
        """Check if there's a saved session file."""
        return self.session_file.exists()

    def clear_session(self):
        """Delete the saved session file."""
        if self.session_file.exists():
            self.session_file.unlink()
