# InstaTracker

Track Instagram follower/following changes by taking periodic snapshots and detecting differences. Available as both a **CLI tool** (for automation and headless use) and a **Chrome extension** (for browser-based tracking).

## Quick Start (CLI Tool)

```bash
# Install dependencies
cd snapshot_tool
pip install -r requirements.txt
playwright install chromium

# Login to Instagram (opens browser window)
./instatracker login

# Take a snapshot
./instatracker snapshot

# View changes
./instatracker history
```

## CLI Tool Features

- **Headless or Headed Mode**: Run with or without a visible browser
- **Session Persistence**: Login once, reuse session for future snapshots
- **Automatic Change Detection**: Compares snapshots and shows who followed/unfollowed
- **CSV Export**: Export followers, following, and change history
- **Rich Terminal UI**: Beautiful progress indicators and formatted output

### Installation

```bash
# Navigate to the snapshot_tool directory
cd snapshot_tool

# Install Python dependencies
pip install -r requirements.txt

# Install Playwright browsers (required for browser automation)
playwright install chromium
```

### Commands

| Command | Description |
|---------|-------------|
| `./instatracker login` | Login to Instagram (opens browser for interactive login) |
| `./instatracker logout` | Clear saved session |
| `./instatracker snapshot` | Take a new snapshot of followers/following |
| `./instatracker history` | Show recent changes |
| `./instatracker snapshots` | List all saved snapshots |
| `./instatracker status` | Check login status and show summary |
| `./instatracker export FILE` | Export data to CSV |
| `./instatracker config-show` | Show current configuration |

### Usage Examples

```bash
# Login to Instagram (opens a browser window)
./instatracker login

# Take a snapshot in headless mode (after logging in once)
./instatracker --headless snapshot

# View the last 50 changes
./instatracker history --limit 50

# Export all changes to CSV
./instatracker export changes.csv --type changes

# Export current followers/following to CSV
./instatracker export followers.csv --type snapshot
```

### Headless Mode

After your initial login, you can run snapshots in headless mode (no browser window):

```bash
# Take snapshot without showing browser
./instatracker --headless snapshot
```

This is useful for:
- Running on servers without a display
- Automated/scheduled snapshots
- Faster execution

### Data Storage

All data is stored locally in `~/.instatracker/`:

```
~/.instatracker/
├── session.json      # Saved browser session (cookies, etc.)
├── config.json       # User configuration
├── changes.json      # Historical changes log
└── snapshots/        # Individual snapshot files
    ├── snapshot_1234567890.json
    └── ...
```

### Running as a Module

You can also run the tool as a Python module:

```bash
python -m snapshot_tool login
python -m snapshot_tool snapshot
```

---

## Chrome Extension

The Chrome extension provides a browser-based UI for tracking changes.

### Extension Features

- **Login Detection**: Automatically detects your Instagram session
- **Snapshot System**: Captures your complete followers and following lists
- **Change Detection**: Identifies who followed/unfollowed you between snapshots
- **Clean UI**: Instagram-inspired design with easy-to-use dashboard
- **Full History**: Detailed history page with search, filtering, and CSV export

### Extension Installation

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions`
3. Enable "Developer mode" (toggle in the top right)
4. Click "Load unpacked"
5. Select the `instascraper` folder

### Extension Usage

1. **Log in to Instagram** in your browser first
2. Click the InstaTracker extension icon
3. Click **"Take Snapshot"** to capture your current followers/following
4. Take additional snapshots over time to track changes
5. View changes directly in the popup or click **"View Full History"** for detailed analysis

---

## File Structure

```
instascraper/
├── instatracker           # CLI entry point script
├── snapshot_tool/         # Python CLI tool
│   ├── __init__.py
│   ├── __main__.py
│   ├── cli.py             # CLI commands
│   ├── config.py          # Configuration management
│   ├── instagram.py       # Instagram API client
│   ├── session.py         # Browser session management
│   ├── storage.py         # Snapshot storage
│   └── requirements.txt   # Python dependencies
├── manifest.json          # Chrome extension manifest (v3)
├── background.js          # Service worker - API calls & data logic
├── popup.html             # Main popup UI
├── popup.css              # Popup styles
├── popup.js               # Popup logic
├── content.js             # Content script for Instagram pages
├── history.html           # Full history page
├── history.js             # History page logic
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── readme.md
```

## How It Works

Both tools use Instagram's private web API to fetch your followers and following lists. Data is stored locally and compared between snapshots to detect changes.

### API Endpoints Used

- `/api/v1/accounts/edit/web_form_data/` - Get current user info
- `/api/v1/users/web_profile_info/` - Get user profile details
- `/api/v1/friendships/{userId}/followers/` - Paginated followers list
- `/api/v1/friendships/{userId}/following/` - Paginated following list

## Rate Limiting

Instagram has aggressive rate limiting. Both tools implement:
- 1.5 second delay between paginated requests
- Exponential backoff on 429 errors (starting at 5 seconds)
- Maximum 3 retries per request

**Note**: For accounts with many followers, initial snapshots may take several minutes.

## Privacy

- All data is stored locally (browser storage for extension, file system for CLI)
- No data is sent to external servers
- Only accesses Instagram when you explicitly take a snapshot

## Requirements

### CLI Tool
- Python 3.8+
- Playwright
- Chromium browser (installed via Playwright)

### Chrome Extension
- Google Chrome (Manifest V3 compatible)
- Active Instagram session in the browser

## Limitations

- Only tracks your own account (the one logged in)
- Instagram may change their API, which could break functionality
- Very large accounts (10k+ followers) may experience longer snapshot times

## Troubleshooting

### CLI Tool

**"Session expired" error**
- Run `./instatracker login` to refresh your session

**Snapshot takes too long**
- This is normal for accounts with many followers
- Each page of 50 users has a 1.5s delay to avoid rate limits

**Browser not found**
- Run `playwright install chromium` to install the browser

### Chrome Extension

**"Not logged in" message**
- Make sure you're logged into Instagram in the same browser
- Try refreshing Instagram and clicking "Retry"

## License

MIT License
