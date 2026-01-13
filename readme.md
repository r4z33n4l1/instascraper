# InstaTracker

A Chrome browser extension that tracks Instagram follower/following changes by taking periodic snapshots and detecting differences.

## Features

- **Login Detection**: Automatically detects your Instagram session (no separate login needed)
- **Snapshot System**: Captures your complete followers and following lists
- **Change Detection**: Identifies who followed/unfollowed you between snapshots
- **Clean UI**: Instagram-inspired design with easy-to-use dashboard
- **Full History**: Detailed history page with search, filtering, and CSV export
- **Rate Limit Handling**: Built-in delays and retry logic to avoid Instagram rate limits

## Installation

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions`
3. Enable "Developer mode" (toggle in the top right)
4. Click "Load unpacked"
5. Select the `instascraper` folder

## Usage

1. **Log in to Instagram** in your browser first
2. Click the InstaTracker extension icon
3. Click **"Take Snapshot"** to capture your current followers/following
4. Take additional snapshots over time to track changes
5. View changes directly in the popup or click **"View Full History"** for detailed analysis

## File Structure

```
instascraper/
├── manifest.json      # Extension manifest (v3)
├── background.js      # Service worker - API calls & data logic
├── popup.html         # Main popup UI
├── popup.css          # Popup styles
├── popup.js           # Popup logic
├── content.js         # Content script for Instagram pages
├── history.html       # Full history page
├── history.js         # History page logic
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── readme.md
```

## How It Works

The extension uses Instagram's private web API to fetch your followers and following lists. It stores snapshots locally in Chrome's storage and compares consecutive snapshots to detect changes.

### API Endpoints Used

- `/api/v1/accounts/edit/web_form_data/` - Get current user info
- `/api/v1/users/web_profile_info/` - Get user profile details
- `/api/v1/friendships/{userId}/followers/` - Paginated followers list
- `/api/v1/friendships/{userId}/following/` - Paginated following list

### Data Storage

All data is stored locally using `chrome.storage.local`:
- Up to 100 snapshots are retained
- Up to 1000 changes per category (followers/following)
- Settings for notifications and auto-snapshot

## Rate Limiting

Instagram has aggressive rate limiting. The extension implements:
- 1.5 second delay between paginated requests
- Exponential backoff on 429 errors (starting at 5 seconds)
- Maximum 3 retries per request

**Note**: For accounts with many followers, initial snapshots may take several minutes.

## Privacy

- All data is stored locally in your browser
- No data is sent to external servers
- The extension only accesses Instagram when you explicitly take a snapshot

## Requirements

- Google Chrome (Manifest V3 compatible)
- Active Instagram session in the browser

## Limitations

- Only tracks your own account (the one logged in)
- Instagram may change their API, which could break functionality
- Very large accounts (10k+ followers) may experience longer snapshot times

## License

MIT License
