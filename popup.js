// InstaTracker Popup Logic

// DOM Elements
const views = {
  loading: document.getElementById('loading-view'),
  login: document.getElementById('login-view'),
  main: document.getElementById('main-view'),
  progress: document.getElementById('progress-view')
};

const elements = {
  userAvatar: document.getElementById('user-avatar'),
  userName: document.getElementById('user-name'),
  userHandle: document.getElementById('user-handle'),
  followerCount: document.getElementById('follower-count'),
  followingCount: document.getElementById('following-count'),
  lastSnapshot: document.getElementById('last-snapshot'),
  snapshotBtn: document.getElementById('snapshot-btn'),
  snapshotBtnText: document.querySelector('#snapshot-btn .btn-text'),
  snapshotBtnLoading: document.querySelector('#snapshot-btn .btn-loading'),
  snapshotProgress: document.getElementById('snapshot-progress'),
  followerChanges: document.getElementById('follower-changes'),
  followingChanges: document.getElementById('following-changes'),
  followerChangesBadge: document.getElementById('follower-changes-badge'),
  followingChangesBadge: document.getElementById('following-changes-badge'),
  historyBtn: document.getElementById('history-btn'),
  clearBtn: document.getElementById('clear-btn'),
  progressMessage: document.getElementById('progress-message'),
  progressFill: document.getElementById('progress-fill'),
  progressDetail: document.getElementById('progress-detail')
};

const tabs = document.querySelectorAll('.tab');
const tabContents = {
  followers: document.getElementById('followers-tab'),
  following: document.getElementById('following-tab')
};

// State
let currentProfile = null;
let isSnapshotting = false;

// ============ Utility Functions ============

function showView(viewName) {
  Object.values(views).forEach(view => view.classList.add('hidden'));
  views[viewName].classList.remove('hidden');
}

function formatNumber(num) {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + 'M';
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'K';
  }
  return num.toString();
}

function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
  });
}

function getDefaultAvatar() {
  return 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1NiIgaGVpZ2h0PSI1NiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSIjZGJkYmRiIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjgiIHI9IjQiLz48cGF0aCBkPSJNMTIgMTRjLTYuNjMgMC0xMiAyLjY5LTEyIDZ2MmgyNHYtMmMwLTMuMzEtNS4zNy02LTEyLTZ6Ii8+PC9zdmc+';
}

// ============ API Communication ============

async function sendMessage(action, data = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action, ...data }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else if (response?.error) {
        reject(new Error(response.error));
      } else {
        resolve(response);
      }
    });
  });
}

// ============ UI Updates ============

function updateUserCard(profile) {
  elements.userAvatar.src = profile.profilePicUrl || getDefaultAvatar();
  elements.userAvatar.onerror = () => {
    elements.userAvatar.src = getDefaultAvatar();
  };
  elements.userName.textContent = profile.fullName || profile.username;
  elements.userHandle.textContent = `@${profile.username}`;
  elements.followerCount.textContent = formatNumber(profile.followerCount);
  elements.followingCount.textContent = formatNumber(profile.followingCount);
}

function updateLastSnapshot(stats) {
  if (stats.lastSnapshot) {
    elements.lastSnapshot.textContent = `Last: ${formatTimestamp(stats.lastSnapshot.timestamp)}`;
  } else {
    elements.lastSnapshot.textContent = 'No snapshots yet';
  }
}

function renderChanges(changes) {
  // Clear badge
  sendMessage('clearBadge');

  // Render follower changes
  const followerChanges = changes.followers.slice().reverse().slice(0, 50);
  const followingChanges = changes.following.slice().reverse().slice(0, 50);

  // Update badges
  if (followerChanges.length > 0) {
    elements.followerChangesBadge.textContent = followerChanges.length;
    elements.followerChangesBadge.classList.remove('hidden');
  } else {
    elements.followerChangesBadge.classList.add('hidden');
  }

  if (followingChanges.length > 0) {
    elements.followingChangesBadge.textContent = followingChanges.length;
    elements.followingChangesBadge.classList.remove('hidden');
  } else {
    elements.followingChangesBadge.classList.add('hidden');
  }

  // Render lists
  elements.followerChanges.innerHTML = renderChangesList(followerChanges, 'follower');
  elements.followingChanges.innerHTML = renderChangesList(followingChanges, 'following');
}

function renderChangesList(changes, type) {
  if (changes.length === 0) {
    return '<p class="empty-state">No changes detected yet. Take your first snapshot!</p>';
  }

  return changes.map(change => `
    <div class="change-item">
      <img
        class="change-avatar"
        src="${change.profilePicUrl || getDefaultAvatar()}"
        alt="${change.username}"
        onerror="this.src='${getDefaultAvatar()}'"
      >
      <div class="change-info">
        <div class="change-username">
          <a href="https://www.instagram.com/${change.username}" target="_blank">
            ${change.username}
          </a>
        </div>
        <div class="change-time">${formatTimestamp(change.timestamp)}</div>
      </div>
      <span class="change-type ${change.type}">
        ${change.type === 'gained' ? (type === 'follower' ? 'New' : 'Followed') : (type === 'follower' ? 'Lost' : 'Unfollowed')}
      </span>
    </div>
  `).join('');
}

function setSnapshotLoading(loading, message = 'Taking snapshot...') {
  isSnapshotting = loading;
  elements.snapshotBtn.disabled = loading;

  if (loading) {
    elements.snapshotBtnText.classList.add('hidden');
    elements.snapshotBtnLoading.classList.remove('hidden');
    elements.snapshotProgress.textContent = message;
  } else {
    elements.snapshotBtnText.classList.remove('hidden');
    elements.snapshotBtnLoading.classList.add('hidden');
  }
}

function updateProgress(stage, message, percent) {
  elements.progressMessage.textContent = message;
  elements.progressFill.style.width = `${percent}%`;

  if (stage) {
    elements.progressDetail.textContent = stage;
  }
}

// ============ Tab Handling ============

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const tabName = tab.dataset.tab;

    // Update tab states
    tabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');

    // Update content visibility
    Object.keys(tabContents).forEach(key => {
      tabContents[key].classList.toggle('hidden', key !== tabName);
      tabContents[key].classList.toggle('active', key === tabName);
    });
  });
});

// ============ Event Handlers ============

elements.snapshotBtn.addEventListener('click', async () => {
  if (isSnapshotting) return;

  try {
    setSnapshotLoading(true, 'Starting...');
    showView('progress');
    updateProgress('Initializing', 'Fetching profile...', 5);

    const snapshot = await sendMessage('takeSnapshot');

    if (snapshot) {
      // Update UI with new data
      updateProgress('Complete', 'Snapshot complete!', 100);

      // Update profile counts
      if (currentProfile) {
        currentProfile.followerCount = snapshot.followerCount;
        currentProfile.followingCount = snapshot.followingCount;
        updateUserCard(currentProfile);
      }

      // Refresh changes
      const changes = await sendMessage('getChanges');
      renderChanges(changes);

      // Update last snapshot time
      const stats = await sendMessage('getStorageStats');
      updateLastSnapshot(stats);

      // Short delay to show completion
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    showView('main');
  } catch (error) {
    console.error('Snapshot failed:', error);
    alert(`Snapshot failed: ${error.message}`);
    showView('main');
  } finally {
    setSnapshotLoading(false);
  }
});

elements.historyBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: 'history.html' });
});

elements.clearBtn.addEventListener('click', async () => {
  if (confirm('Are you sure you want to clear all data? This cannot be undone.')) {
    try {
      await sendMessage('clearData');
      renderChanges({ followers: [], following: [] });
      updateLastSnapshot({ lastSnapshot: null });
      alert('All data cleared.');
    } catch (error) {
      console.error('Clear failed:', error);
      alert(`Failed to clear data: ${error.message}`);
    }
  }
});

// ============ Initialization ============

async function initialize() {
  showView('loading');

  try {
    // Check login status
    const loginStatus = await sendMessage('checkLogin');

    if (!loginStatus.loggedIn) {
      showView('login');
      return;
    }

    // Get user profile
    const profile = await sendMessage('getProfile');
    currentProfile = profile;
    updateUserCard(profile);

    // Get storage stats
    const stats = await sendMessage('getStorageStats');
    updateLastSnapshot(stats);

    // Get changes
    const changes = await sendMessage('getChanges');
    renderChanges(changes);

    // Clear badge when popup opens
    await sendMessage('clearBadge');

    showView('main');
  } catch (error) {
    console.error('Initialization failed:', error);

    if (error.message.includes('Not logged in') || error.message.includes('Session expired')) {
      showView('login');
    } else {
      alert(`Error: ${error.message}`);
      showView('login');
    }
  }
}

// Start initialization when popup opens
document.addEventListener('DOMContentLoaded', initialize);
