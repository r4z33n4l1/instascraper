// InstaTracker Background Service Worker
// Handles all Instagram API calls and data management

const IG_APP_ID = '936619743392459';
const REQUEST_DELAY = 1500; // ms between paginated requests
const MAX_SNAPSHOTS = 100;
const MAX_CHANGES = 1000;
const MAX_RETRIES = 3;
const INITIAL_BACKOFF = 5000; // 5s for rate limit backoff

// ============ Cookie & Auth Helpers ============

async function getCsrfToken() {
  const cookie = await chrome.cookies.get({
    url: 'https://www.instagram.com',
    name: 'csrftoken'
  });
  return cookie?.value || null;
}

async function getHeaders() {
  const csrfToken = await getCsrfToken();
  if (!csrfToken) {
    throw new Error('Not logged in - no CSRF token');
  }
  return {
    'X-CSRFToken': csrfToken,
    'X-IG-App-ID': IG_APP_ID,
    'X-Requested-With': 'XMLHttpRequest'
  };
}

// ============ API Helpers ============

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options, retries = MAX_RETRIES, backoff = INITIAL_BACKOFF) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, options);

      if (response.status === 429) {
        // Rate limited
        if (attempt < retries) {
          console.log(`Rate limited, waiting ${backoff}ms before retry...`);
          await delay(backoff);
          backoff *= 2; // Exponential backoff
          continue;
        }
        throw new Error('Rate limited by Instagram. Please try again later.');
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error('Session expired. Please log in to Instagram again.');
      }

      if (!response.ok) {
        throw new Error(`HTTP error: ${response.status}`);
      }

      return response;
    } catch (error) {
      if (attempt === retries) {
        throw error;
      }
      console.log(`Request failed, retrying... (${attempt + 1}/${retries})`);
      await delay(1000);
    }
  }
}

// ============ Instagram API Methods ============

async function checkLoginStatus() {
  try {
    const csrfToken = await getCsrfToken();
    if (!csrfToken) {
      return { loggedIn: false };
    }

    const headers = await getHeaders();
    const response = await fetchWithRetry(
      'https://www.instagram.com/api/v1/accounts/edit/web_form_data/',
      { headers, credentials: 'include' }
    );

    const data = await response.json();
    if (data.form_data?.username) {
      return {
        loggedIn: true,
        username: data.form_data.username
      };
    }

    return { loggedIn: false };
  } catch (error) {
    console.error('Login check failed:', error);
    return { loggedIn: false, error: error.message };
  }
}

async function getCurrentUserProfile() {
  const loginStatus = await checkLoginStatus();
  if (!loginStatus.loggedIn) {
    throw new Error('Not logged in to Instagram');
  }

  const headers = await getHeaders();
  const response = await fetchWithRetry(
    `https://www.instagram.com/api/v1/users/web_profile_info/?username=${loginStatus.username}`,
    { headers, credentials: 'include' }
  );

  const data = await response.json();
  const user = data.data?.user;

  if (!user) {
    throw new Error('Failed to fetch user profile');
  }

  return {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    profilePicUrl: user.profile_pic_url,
    followerCount: user.edge_followed_by?.count || 0,
    followingCount: user.edge_follow?.count || 0,
    isPrivate: user.is_private
  };
}

async function fetchFollowers(userId, onProgress) {
  const headers = await getHeaders();
  const followers = [];
  let maxId = null;
  let page = 0;

  do {
    const url = new URL(`https://www.instagram.com/api/v1/friendships/${userId}/followers/`);
    url.searchParams.set('count', '50');
    if (maxId) {
      url.searchParams.set('max_id', maxId);
    }

    const response = await fetchWithRetry(url.toString(), {
      headers,
      credentials: 'include'
    });

    const data = await response.json();

    if (data.users) {
      for (const user of data.users) {
        followers.push({
          id: user.pk?.toString() || user.id?.toString(),
          username: user.username,
          fullName: user.full_name,
          profilePicUrl: user.profile_pic_url,
          isPrivate: user.is_private,
          isVerified: user.is_verified
        });
      }
    }

    maxId = data.next_max_id || null;
    page++;

    if (onProgress) {
      onProgress({ type: 'followers', count: followers.length, page });
    }

    if (maxId) {
      await delay(REQUEST_DELAY);
    }
  } while (maxId);

  return followers;
}

async function fetchFollowing(userId, onProgress) {
  const headers = await getHeaders();
  const following = [];
  let maxId = null;
  let page = 0;

  do {
    const url = new URL(`https://www.instagram.com/api/v1/friendships/${userId}/following/`);
    url.searchParams.set('count', '50');
    if (maxId) {
      url.searchParams.set('max_id', maxId);
    }

    const response = await fetchWithRetry(url.toString(), {
      headers,
      credentials: 'include'
    });

    const data = await response.json();

    if (data.users) {
      for (const user of data.users) {
        following.push({
          id: user.pk?.toString() || user.id?.toString(),
          username: user.username,
          fullName: user.full_name,
          profilePicUrl: user.profile_pic_url,
          isPrivate: user.is_private,
          isVerified: user.is_verified
        });
      }
    }

    maxId = data.next_max_id || null;
    page++;

    if (onProgress) {
      onProgress({ type: 'following', count: following.length, page });
    }

    if (maxId) {
      await delay(REQUEST_DELAY);
    }
  } while (maxId);

  return following;
}

// ============ Snapshot & Change Detection ============

async function takeSnapshot(onProgress) {
  const profile = await getCurrentUserProfile();

  if (onProgress) {
    onProgress({ stage: 'profile', message: 'Got profile info' });
  }

  const followers = await fetchFollowers(profile.id, (p) => {
    if (onProgress) {
      onProgress({ stage: 'followers', ...p });
    }
  });

  if (onProgress) {
    onProgress({ stage: 'followers_done', count: followers.length });
  }

  const following = await fetchFollowing(profile.id, (p) => {
    if (onProgress) {
      onProgress({ stage: 'following', ...p });
    }
  });

  if (onProgress) {
    onProgress({ stage: 'following_done', count: following.length });
  }

  const snapshot = {
    timestamp: Date.now(),
    userId: profile.id,
    username: profile.username,
    followers: followers,
    following: following,
    followerCount: followers.length,
    followingCount: following.length
  };

  // Store snapshot and detect changes
  await storeSnapshot(snapshot);

  if (onProgress) {
    onProgress({ stage: 'complete', snapshot });
  }

  return snapshot;
}

async function storeSnapshot(snapshot) {
  const storage = await chrome.storage.local.get(['snapshots', 'changes']);
  let snapshots = storage.snapshots || [];
  let changes = storage.changes || { followers: [], following: [] };

  // Detect changes if we have a previous snapshot
  if (snapshots.length > 0) {
    const lastSnapshot = snapshots[snapshots.length - 1];
    const detectedChanges = detectChanges(lastSnapshot, snapshot);

    // Add new changes
    changes.followers = [...changes.followers, ...detectedChanges.followers].slice(-MAX_CHANGES);
    changes.following = [...changes.following, ...detectedChanges.following].slice(-MAX_CHANGES);

    // Update badge if there are new changes
    const newChangesCount = detectedChanges.followers.length + detectedChanges.following.length;
    if (newChangesCount > 0) {
      await updateBadge(newChangesCount);
    }
  }

  // Add new snapshot and trim to max
  snapshots.push(snapshot);
  if (snapshots.length > MAX_SNAPSHOTS) {
    snapshots = snapshots.slice(-MAX_SNAPSHOTS);
  }

  await chrome.storage.local.set({ snapshots, changes });
}

function detectChanges(oldSnapshot, newSnapshot) {
  const changes = {
    followers: [],
    following: []
  };

  const timestamp = newSnapshot.timestamp;

  // Detect follower changes
  const oldFollowerIds = new Set(oldSnapshot.followers.map(u => u.id));
  const newFollowerIds = new Set(newSnapshot.followers.map(u => u.id));

  // New followers (gained)
  for (const user of newSnapshot.followers) {
    if (!oldFollowerIds.has(user.id)) {
      changes.followers.push({
        type: 'gained',
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        profilePicUrl: user.profilePicUrl,
        timestamp
      });
    }
  }

  // Lost followers
  for (const user of oldSnapshot.followers) {
    if (!newFollowerIds.has(user.id)) {
      changes.followers.push({
        type: 'lost',
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        profilePicUrl: user.profilePicUrl,
        timestamp
      });
    }
  }

  // Detect following changes
  const oldFollowingIds = new Set(oldSnapshot.following.map(u => u.id));
  const newFollowingIds = new Set(newSnapshot.following.map(u => u.id));

  // New following (started following)
  for (const user of newSnapshot.following) {
    if (!oldFollowingIds.has(user.id)) {
      changes.following.push({
        type: 'gained',
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        profilePicUrl: user.profilePicUrl,
        timestamp
      });
    }
  }

  // Unfollowed
  for (const user of oldSnapshot.following) {
    if (!newFollowingIds.has(user.id)) {
      changes.following.push({
        type: 'lost',
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        profilePicUrl: user.profilePicUrl,
        timestamp
      });
    }
  }

  return changes;
}

// ============ Badge Management ============

async function updateBadge(count) {
  if (count > 0) {
    await chrome.action.setBadgeText({ text: count.toString() });
    await chrome.action.setBadgeBackgroundColor({ color: '#E1306C' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

async function clearBadge() {
  await chrome.action.setBadgeText({ text: '' });
}

// ============ Storage Helpers ============

async function getSnapshots() {
  const storage = await chrome.storage.local.get(['snapshots']);
  return storage.snapshots || [];
}

async function getChanges() {
  const storage = await chrome.storage.local.get(['changes']);
  return storage.changes || { followers: [], following: [] };
}

async function getSettings() {
  const storage = await chrome.storage.local.get(['settings']);
  return storage.settings || {
    notifications: true,
    autoSnapshot: false,
    autoSnapshotInterval: 86400000 // 24 hours
  };
}

async function saveSettings(settings) {
  await chrome.storage.local.set({ settings });
}

async function clearAllData() {
  await chrome.storage.local.clear();
  await clearBadge();
}

async function getStorageStats() {
  const storage = await chrome.storage.local.get(null);
  const snapshots = storage.snapshots || [];
  const changes = storage.changes || { followers: [], following: [] };

  return {
    snapshotCount: snapshots.length,
    followerChangesCount: changes.followers.length,
    followingChangesCount: changes.following.length,
    lastSnapshot: snapshots.length > 0 ? snapshots[snapshots.length - 1] : null
  };
}

// ============ Message Handler ============

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handleMessage = async () => {
    try {
      switch (message.action) {
        case 'checkLogin':
          return await checkLoginStatus();

        case 'getProfile':
          return await getCurrentUserProfile();

        case 'takeSnapshot':
          // For progress updates, we need to handle this differently
          // The popup will poll for progress
          return await takeSnapshot();

        case 'getSnapshots':
          return await getSnapshots();

        case 'getChanges':
          return await getChanges();

        case 'getSettings':
          return await getSettings();

        case 'saveSettings':
          await saveSettings(message.settings);
          return { success: true };

        case 'clearData':
          await clearAllData();
          return { success: true };

        case 'clearBadge':
          await clearBadge();
          return { success: true };

        case 'getStorageStats':
          return await getStorageStats();

        default:
          throw new Error(`Unknown action: ${message.action}`);
      }
    } catch (error) {
      console.error('Message handler error:', error);
      return { error: error.message };
    }
  };

  handleMessage().then(sendResponse);
  return true; // Keep the message channel open for async response
});

// ============ Auto-Snapshot Alarm ============

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'autoSnapshot') {
    console.log('Running auto-snapshot...');
    try {
      const settings = await getSettings();
      if (settings.autoSnapshot) {
        await takeSnapshot();
        console.log('Auto-snapshot completed');
      }
    } catch (error) {
      console.error('Auto-snapshot failed:', error);
    }
  }
});

async function setupAutoSnapshot() {
  const settings = await getSettings();

  // Clear existing alarm
  await chrome.alarms.clear('autoSnapshot');

  if (settings.autoSnapshot) {
    // Create new alarm
    chrome.alarms.create('autoSnapshot', {
      periodInMinutes: settings.autoSnapshotInterval / 60000
    });
    console.log('Auto-snapshot alarm set');
  }
}

// Initialize on install/update
chrome.runtime.onInstalled.addListener(async () => {
  console.log('InstaTracker installed/updated');
  await setupAutoSnapshot();
});

// Log when service worker starts
console.log('InstaTracker background service worker started');
